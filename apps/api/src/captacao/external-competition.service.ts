import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TenantAccessService } from '../auth/tenant-access.service';
import { parseFpfGroupBulletin } from '../federation/fpf/fpf-group.parser';
import { parseFpfFixtureTable } from '../federation/fpf/fpf-fixture.parser';
import { COPINHA_2027_GROUP_BULLETIN } from '../federation/fpf/copinha-2027-bulletin';
import {
  assignmentNotice,
  assertSeasonIsolation,
  externalAthleteKey,
  scheduleConflict,
  starsFromScore,
} from '../federation/competition-monitor.logic';

const COPINHA_2027 = {
  sourceKey: 'fpf:copinha-sil:2027',
  federation: 'fpf',
  name: 'Copinha Sil 2027',
  season: '2027',
  startsOn: new Date('2027-01-02T12:00:00.000Z'),
  endsOn: new Date('2027-01-25T12:00:00.000Z'),
  sourceUrl: 'https://futebolpaulista.com.br/Repositorio/Noticia/33614/33614_0.pdf',
  announcementUrl: 'https://www.futebolpaulista.com.br/Noticias/Detalhe.aspx?Noticia=33614',
};

@Injectable()
export class ExternalCompetitionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantAccessService,
  ) {}

  private guard(allowed: string[] | null, tenantId: string) {
    this.tenants.assertCanAccessTenant(allowed, tenantId);
  }

  async syncOfficialGroups(tenantId: string, allowed: string[] | null) {
    this.guard(allowed, tenantId);
    const groups = parseFpfGroupBulletin(COPINHA_2027_GROUP_BULLETIN);
    const competition = await this.prisma.externalCompetition.upsert({
      where: { tenantId_sourceKey: { tenantId, sourceKey: COPINHA_2027.sourceKey } },
      create: {
        tenantId,
        federation: COPINHA_2027.federation,
        sourceKey: COPINHA_2027.sourceKey,
        name: COPINHA_2027.name,
        season: COPINHA_2027.season,
        startsOn: COPINHA_2027.startsOn,
        endsOn: COPINHA_2027.endsOn,
        sourceUrl: COPINHA_2027.sourceUrl,
        provenance: { announcementUrl: COPINHA_2027.announcementUrl, bulletin: '33614_0.pdf' },
        lastSyncAt: new Date(),
        lastSyncStatus: 'groups_imported',
        lastSyncError: null,
      },
      update: {
        name: COPINHA_2027.name,
        lastSyncAt: new Date(),
        lastSyncStatus: 'groups_imported',
        lastSyncError: null,
      },
    });
    for (const group of groups) {
      const row = await this.prisma.externalCompetitionGroup.upsert({
        where: { competitionId_sourceKey: { competitionId: competition.id, sourceKey: group.sourceKey } },
        create: { competitionId: competition.id, sourceKey: group.sourceKey, name: `Grupo ${group.number}`, city: group.city, sortOrder: group.number },
        update: { city: group.city, name: `Grupo ${group.number}` },
      });
      for (const club of group.clubs) {
        await this.prisma.externalCompetitionClub.upsert({
          where: { competitionId_sourceKey: { competitionId: competition.id, sourceKey: club.sourceKey } },
          create: { competitionId: competition.id, groupId: row.id, sourceKey: club.sourceKey, name: club.name, state: club.state },
          update: { groupId: row.id, name: club.name, state: club.state },
        });
      }
    }
    return { competitionId: competition.id, groups: groups.length, clubs: groups.reduce((sum, group) => sum + group.clubs.length, 0), fixtureListAvailable: false };
  }

  async list(tenantId: string, allowed: string[] | null) {
    this.guard(allowed, tenantId);
    return this.prisma.externalCompetition.findMany({
      where: { tenantId },
      include: { _count: { select: { groups: true, clubs: true, fixtures: true } } },
      orderBy: { season: 'desc' },
    });
  }

  async detail(id: string, allowed: string[] | null) {
    const row = await this.prisma.externalCompetition.findUnique({
      where: { id },
      include: {
        groups: { orderBy: { sortOrder: 'asc' }, include: { clubs: { orderBy: { name: 'asc' } } } },
        fixtures: { orderBy: [{ dateLabel: 'asc' }, { matchNumber: 'asc' }], include: { assignments: true, homeClub: true, awayClub: true } },
      },
    });
    if (!row) throw new NotFoundException('Competição não encontrada.');
    this.guard(allowed, row.tenantId);
    return { ...row, fixtureListAvailable: row.fixtures.length > 0, liveScoreFeed: false };
  }

  async importFixtureDocument(id: string, text: string, allowed: string[] | null) {
    const competition = await this.prisma.externalCompetition.findUnique({ where: { id } });
    if (!competition) throw new NotFoundException('Competição não encontrada.');
    this.guard(allowed, competition.tenantId);
    const parsed = parseFpfFixtureTable(text);
    if (!parsed.season) throw new BadRequestException('A fonte não informa a temporada.');
    try {
      assertSeasonIsolation(competition.season, parsed.season);
    } catch (error) {
      await this.prisma.externalCompetition.update({
        where: { id },
        data: { lastSyncAt: new Date(), lastSyncStatus: 'rejected', lastSyncError: error instanceof Error ? error.message : 'Temporada divergente.' },
      });
      throw new BadRequestException(error instanceof Error ? error.message : 'Temporada divergente.');
    }
    const clubs = await this.prisma.externalCompetitionClub.findMany({ where: { competitionId: id } });
    const byName = new Map(clubs.map((club) => [club.name.toLowerCase(), club.id]));
    for (const fixture of parsed.fixtures) {
      await this.prisma.externalCompetitionFixture.upsert({
        where: { competitionId_sourceKey: { competitionId: id, sourceKey: fixture.sourceKey } },
        create: {
          competitionId: id,
          sourceKey: fixture.sourceKey,
          matchNumber: fixture.matchNumber,
          dateLabel: fixture.dateLabel,
          timeLabel: fixture.timeLabel,
          venue: fixture.venue,
          homeLabel: fixture.home,
          awayLabel: fixture.away,
          homeClubId: byName.get(fixture.home.toLowerCase()) ?? null,
          awayClubId: byName.get(fixture.away.toLowerCase()) ?? null,
          status: 'scheduled',
        },
        update: {
          dateLabel: fixture.dateLabel,
          timeLabel: fixture.timeLabel,
          venue: fixture.venue,
          homeLabel: fixture.home,
          awayLabel: fixture.away,
        },
      });
    }
    await this.prisma.externalCompetition.update({
      where: { id },
      data: { lastSyncAt: new Date(), lastSyncStatus: 'fixtures_imported', lastSyncError: null },
    });
    return { imported: parsed.fixtures.length, season: parsed.season };
  }

  async createOpenFixture(id: string, body: { label: string }, allowed: string[] | null) {
    const competition = await this.prisma.externalCompetition.findUnique({ where: { id } });
    if (!competition) throw new NotFoundException('Competição não encontrada.');
    this.guard(allowed, competition.tenantId);
    const sourceKey = `fpf:${competition.season}:mata:${body.label.trim().toLowerCase().replace(/\s+/g, '-')}`;
    return this.prisma.externalCompetitionFixture.upsert({
      where: { competitionId_sourceKey: { competitionId: id, sourceKey } },
      create: {
        competitionId: id,
        sourceKey,
        phase: 'knockout',
        homeLabel: 'A definir',
        awayLabel: 'A definir',
        dateLabel: body.label,
        status: 'pending_teams',
      },
      update: { phase: 'knockout' },
    });
  }

  async assign(fixtureId: string, body: { userId: string; deadlineAt?: string | null }, actorId: string, allowed: string[] | null) {
    const fixture = await this.prisma.externalCompetitionFixture.findUnique({
      where: { id: fixtureId },
      include: { competition: true },
    });
    if (!fixture) throw new NotFoundException('Jogo não encontrado.');
    this.guard(allowed, fixture.competition.tenantId);
    const existing = await this.prisma.externalMatchAssignment.findMany({
      where: { userId: body.userId },
      include: { fixture: true },
    });
    const conflict = scheduleConflict(
      existing.map((row) => ({ userId: row.userId, fixtureId: row.fixtureId, kickoffMs: row.fixture.kickoffAt?.getTime() ?? null })),
      { userId: body.userId, fixtureId, kickoffMs: fixture.kickoffAt?.getTime() ?? null },
    );
    if (conflict) throw new BadRequestException('O avaliador já tem outro jogo nesse horário.');
    const notice = assignmentNotice({
      matchLabel: `${fixture.homeLabel ?? 'Mandante'} x ${fixture.awayLabel ?? 'Visitante'}`,
      deadline: body.deadlineAt ?? null,
    });
    const current = existing.find((row) => row.fixtureId === fixtureId);
    const history = Array.isArray(current?.history) ? current.history : [];
    return this.prisma.externalMatchAssignment.upsert({
      where: { fixtureId_userId: { fixtureId, userId: body.userId } },
      create: {
        fixtureId,
        userId: body.userId,
        deadlineAt: body.deadlineAt ? new Date(body.deadlineAt) : null,
        status: 'pending',
        history: [{ at: new Date().toISOString(), actorId, action: 'assigned' }],
        notice,
      },
      update: {
        deadlineAt: body.deadlineAt ? new Date(body.deadlineAt) : null,
        status: 'pending',
        history: [...history, { at: new Date().toISOString(), actorId, action: 'reassigned' }],
        notice,
      },
    });
  }

  async myAssignments(userId: string, allowed: string[] | null) {
    const rows = await this.prisma.externalMatchAssignment.findMany({
      where: { userId },
      include: { fixture: { include: { competition: true } } },
      orderBy: { assignedAt: 'desc' },
    });
    return rows.filter((row) => this.tenants.canAccessTenant(allowed, row.fixture.competition.tenantId));
  }

  async saveEvaluation(body: {
    fixtureId: string;
    athleteId: string;
    clubId: string;
    evaluatorUserId: string;
    score?: number | null;
    position?: string | null;
    observation?: string | null;
    recommendation?: string | null;
    status?: 'draft' | 'completed';
  }, allowed: string[] | null) {
    const fixture = await this.prisma.externalCompetitionFixture.findUnique({
      where: { id: body.fixtureId },
      include: { competition: true },
    });
    if (!fixture) throw new NotFoundException('Jogo não encontrado.');
    this.guard(allowed, fixture.competition.tenantId);
    const stars = starsFromScore(body.score ?? null);
    return this.prisma.externalMatchEvaluation.upsert({
      where: {
        fixtureId_athleteId_evaluatorUserId: {
          fixtureId: body.fixtureId,
          athleteId: body.athleteId,
          evaluatorUserId: body.evaluatorUserId,
        },
      },
      create: {
        fixtureId: body.fixtureId,
        athleteId: body.athleteId,
        clubId: body.clubId,
        evaluatorUserId: body.evaluatorUserId,
        score: body.score ?? null,
        position: body.position ?? null,
        observation: body.observation ?? null,
        recommendation: body.recommendation ?? null,
        status: body.status ?? 'draft',
      },
      update: {
        score: body.score ?? null,
        position: body.position ?? null,
        observation: body.observation ?? null,
        recommendation: body.recommendation ?? null,
        status: body.status ?? 'draft',
      },
    }).then((row) => ({ ...row, stars }));
  }

  async registerAthlete(tenantId: string, body: { registrationId?: string; sourceAthleteId?: string; name: string; currentClub?: string; position?: string }, allowed: string[] | null) {
    this.guard(allowed, tenantId);
    const sourceIdentity = externalAthleteKey(body);
    if (!sourceIdentity) throw new BadRequestException('O atleta externo precisa de identificador da fonte.');
    return this.prisma.externalCompetitionAthlete.upsert({
      where: { tenantId_federation_sourceIdentity: { tenantId, federation: 'fpf', sourceIdentity } },
      create: { tenantId, federation: 'fpf', sourceIdentity, name: body.name, currentClub: body.currentClub, position: body.position },
      update: { currentClub: body.currentClub, position: body.position },
    });
  }

  async promote(athleteId: string, allowed: string[] | null) {
    const athlete = await this.prisma.externalCompetitionAthlete.findUnique({ where: { id: athleteId } });
    if (!athlete) throw new NotFoundException('Atleta externo não encontrado.');
    this.guard(allowed, athlete.tenantId);
    if (athlete.prospectId) return { prospectId: athlete.prospectId, created: false };
    const prospect = await this.prisma.scoutingProspect.create({
      data: {
        tenantId: athlete.tenantId,
        name: athlete.name,
        position: athlete.position,
        currentClub: athlete.currentClub,
        source: 'torneio',
        sourceDetails: `${athlete.federation}:${athlete.sourceIdentity}`,
        stage: 'identificado',
      },
    });
    await this.prisma.externalCompetitionAthlete.update({ where: { id: athlete.id }, data: { prospectId: prospect.id } });
    return { prospectId: prospect.id, created: true, playerId: null };
  }
}
