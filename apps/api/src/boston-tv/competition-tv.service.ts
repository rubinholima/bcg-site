import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CompetitionRankingService } from '../captacao/competition-ranking.service';
import { resolveFixtureBroadcast } from '../federation/fixture-broadcast';
import type { Coverage } from '../captacao/match-coverage';

export const CENTER = 'competition_center';
const hash = (value: string) => createHash('sha256').update(value).digest('hex');

// O sufixo detecta código digitado na tela ou no item errado. A leitura exige
// a chave aleatória completa do navegador e a autorização ainda vigente.
function pairingCode(prefix: string, token: string, screen: string, item: string, config: string) {
  const check = createHmac('sha256', token).update(JSON.stringify([screen, item, config, prefix])).digest('hex');
  return prefix + check.slice(0, 4);
}

// O campo URL do item contém apenas uma referência interna, nunca uma URL navegável.
function parseConfig(value: string) {
  const parsed = /^([a-zA-Z0-9_-]{1,100})\|(today|competition|scouting|executive)\|([0-9]{1,3})$/.exec(value);
  if (!parsed || Number(parsed[3]) < 5 || Number(parsed[3]) > 300) {
    throw new BadRequestException('Confira a competição, o modo e a rotação (5 a 300 segundos).');
  }
  return { competitionId: parsed[1], mode: parsed[2], rotation: Number(parsed[3]),
    restricted: parsed[2] === 'scouting' || parsed[2] === 'executive' };
}

@Injectable()
export class CompetitionTvService {
  constructor(private readonly db: PrismaService, private readonly ranking: CompetitionRankingService) {}

  async validate(tenantId: string, value: string, duration?: number | null) {
    const config = parseConfig(value);
    if (!duration || !Number.isInteger(duration) || duration < config.rotation || duration > 86400) {
      throw new BadRequestException('A duração deve comportar uma página e ser de até 24 horas.');
    }
    const competition = await this.db.externalCompetition.findFirst({
      where: { id: config.competitionId, tenantId }, select: { id: true },
    });
    if (!competition) throw new NotFoundException('Competição não disponível para esta empresa.');
  }

  async options(tenantId: string, allowed: string[] | null) {
    if (!tenantId || (allowed && !allowed.includes(tenantId))) throw new ForbiddenException();
    return this.db.externalCompetition.findMany({
      where: { tenantId }, select: { id: true, name: true, season: true }, orderBy: { season: 'desc' },
    });
  }

  private async privateItem(itemId: string, allowed: string[] | null) {
    const item = await this.db.bostonTvPlaylistItem.findUnique({
      where: { id: itemId }, include: { playlist: { select: { tenantId: true } } },
    });
    if (!item || item.contentType !== CENTER || !parseConfig(item.url).restricted ||
        (allowed && !allowed.includes(item.playlist.tenantId))) throw new ForbiddenException();
    return item;
  }

  async devices(itemId: string, allowed: string[] | null) {
    const item = await this.privateItem(itemId, allowed);
    const screens = await this.db.bostonTvScreen.findMany({
      where: { tenantId: item.playlist.tenantId }, orderBy: { name: 'asc' },
      select: { id: true, name: true, competitionGrants: { where: { itemId }, select: { updatedAt: true } } },
    });
    return screens.map(s => ({ id: s.id, name: s.name, authorized: s.competitionGrants.length > 0 }));
  }

  async authorize(itemId: string, screenId: string, code: unknown, actor: string, allowed: string[] | null) {
    const item = await this.privateItem(itemId, allowed);
    const screen = await this.db.bostonTvScreen.findFirst({
      where: { id: screenId, tenantId: item.playlist.tenantId }, select: { id: true, playerToken: true },
    });
    if (!screen) throw new ForbiddenException();
    if (code === null) {
      await this.db.bostonTvCompetitionGrant.deleteMany({ where: { screenId, itemId } });
      return { authorized: false };
    }
    if (typeof code !== 'string' || !/^[a-f0-9]{24}$/i.test(code) ||
        pairingCode(code.toLowerCase().slice(0, 20), screen.playerToken, screenId, itemId, item.url) !== code.toLowerCase()) {
      throw new BadRequestException('Confira o código, a tela e o item da playlist.');
    }
    const data = { digest: hash(code.toLowerCase()), approvedBy: actor };
    await this.db.bostonTvCompetitionGrant.upsert({
      where: { itemId_screenId: { itemId, screenId } }, create: { itemId, screenId, ...data }, update: data,
    });
    return { authorized: true };
  }

  async display(tenantId: string, screenId: string, token: string, itemId: string, value: string, device: unknown) {
    const { competitionId, mode, rotation, restricted } = parseConfig(value);
    const where = { id: competitionId, tenantId };
    const header = { mode, rotation, updatedAt: new Date().toISOString() };
    if (restricted) {
      if (typeof device !== 'string' || !/^[0-9a-f]{64}$/.test(device)) throw new ForbiddenException();
      // A posse da URL da TV não autoriza outro navegador. O código não funciona como chave de leitura.
      const prefix = hash(JSON.stringify([tenantId, screenId, token, itemId, value, device])).slice(0, 20);
      const code = pairingCode(prefix, token, screenId, itemId, value);
      const grant = await this.db.bostonTvCompetitionGrant.findUnique({ where: { itemId_screenId: { itemId, screenId } } });
      if (!grant || grant.digest !== hash(code)) return { locked: true, code };
      const report = await this.ranking.consolidated(tenantId, {
        competitions: competitionId, mode: 'finalized', pageSize: '20',
      }, [tenantId], true);
      if (report.competition.id !== competitionId) throw new NotFoundException();
      const stillAllowed = await this.db.bostonTvCompetitionGrant.findFirst({
        where: { itemId, screenId, digest: grant.digest, screen: { tenantId, playerToken: token },
          item: { contentType: CENTER, url: value, playlist: { tenantId } } },
        select: { itemId: true },
      });
      if (!stillAllowed) throw new ForbiddenException();
      const base = { ...header, name: report.competition.name, season: report.competition.season };
      if (mode === 'scouting') {
        return { ...base, matches: report.metrics.officialMatches, unassigned: report.metrics.unassignedMatches,
          completed: report.metrics.completedMatches, athletes: report.metrics.athletesEvaluated,
          evaluators: report.evaluators.map(({ name, assigned, completed, pending, percentage, athletes }) =>
            ({ name, assigned, completed, pending, percentage, athletes })) };
      }
      return { ...base, athletes: report.metrics.athletesEvaluated, highlights: report.metrics.above7,
        monitored: report.metrics.monitored, pending: report.metrics.pendingSecond,
        talents: report.rows.map(({ name, crestUrl, clubName, displayAverage, matches, position }) =>
          ({ name, crestUrl, clubName, displayAverage, matches, position })) };
    }

    // Projeção pública por lista positiva. Sem escalações, eventos livres ou dados de avaliação.
    const competition = await this.db.externalCompetition.findFirst({
      where, select: {
        name: true, season: true, provenance: true,
        groups: { select: { id: true, name: true }, orderBy: { sortOrder: 'asc' } },
        fixtures: {
          orderBy: [{ kickoffAt: 'asc' }, { dateLabel: 'asc' }, { timeLabel: 'asc' }],
          select: {
            homeClubId: true, awayClubId: true,
            id: true, sourceKey: true, phase: true, groupId: true, dateLabel: true, timeLabel: true,
            homeLabel: true, awayLabel: true, homeScore: true, awayScore: true, status: true, manualLive: true,
            homeClub: { select: { competitionId: true, name: true, crestUrl: true } },
            awayClub: { select: { competitionId: true, name: true, crestUrl: true } },
          },
        },
      },
    });
    if (!competition) throw new NotFoundException();
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    return {
      ...header, name: competition.name, season: competition.season, groups: competition.groups, today,
      fixtures: competition.fixtures.filter(f => mode !== 'today' || f.dateLabel === today).map(f => {
        const broadcast = resolveFixtureBroadcast(competition.provenance, f.sourceKey);
        const home = f.homeClub?.competitionId === competitionId ? f.homeClub : null;
        const away = f.awayClub?.competitionId === competitionId ? f.awayClub : null;
        const live = f.homeScore == null && f.awayScore == null ? f.manualLive as Coverage | null : null;
        return {
          id: f.id, phase: f.phase, groupId: f.groupId, dateLabel: f.dateLabel, timeLabel: f.timeLabel,
          homeLabel: f.homeLabel ?? home?.name, awayLabel: f.awayLabel ?? away?.name,
          homeClubId: home ? f.homeClubId : null, awayClubId: away ? f.awayClubId : null,
          homeCrest: home?.crestUrl, awayCrest: away?.crestUrl,
          status: f.status, homeScore: f.homeScore, awayScore: f.awayScore,
          manual: live ? { home: live.home, away: live.away, stage: live.stage } : null,
          broadcaster: broadcast.broadcaster, broadcastStatus: broadcast.broadcastStatus,
        };
      }),
    };
  }
}
