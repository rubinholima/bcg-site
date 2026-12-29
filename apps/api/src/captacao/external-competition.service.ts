import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TenantAccessService } from '../auth/tenant-access.service';
import { parseFpfGroupBulletin } from '../federation/fpf/fpf-group.parser';
import { COPINHA_KEY, FPF_REPORTS, TABLE_URL, copinhaMetadata, planCopinha, type ScheduleCorrection } from '../federation/fpf/copinha-2027';
import { parseFpfFixtureTable } from '../federation/fpf/fpf-fixture.parser';
import { COPINHA_2027_GROUP_BULLETIN } from '../federation/fpf/copinha-2027-bulletin';
import {
  appendObservation,
  appendRevision,
  assertCanEvaluate,
  assignmentNotice,
  assertSeasonIsolation,
  classifyRating,
  externalAthleteKey,
  matchesAssignmentFilter,
  nextAssignmentStatus,
  normalizeScore,
  scheduleConflict,
  starsFromScore,
  teamCoverage,
} from '../federation/competition-monitor.logic';
import { deliverScoutingNotice } from '../federation/competition-intelligence.logic';

export type FpfReview = {
  reportUrl: string;
  confirm: boolean;
  homeScore?: number;
  awayScore?: number;
  player?: { athleteId: string; registrationId: string; clubId: string; role: 'starter' | 'substitute'; shirtNumber: number };
};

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
    const registered = await this.prisma.externalCompetition.findUnique({
      where: { tenantId_sourceKey: { tenantId, sourceKey: COPINHA_KEY } },
      include: { _count: { select: { groups: true, clubs: true, fixtures: true } } },
    });
    if (registered?._count.fixtures) {
      return { competitionId: registered.id, ...registered._count, fixtureListAvailable: true };
    }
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
        update: {},
      });
      for (const club of group.clubs) {
        await this.prisma.externalCompetitionClub.upsert({
          where: { competitionId_sourceKey: { competitionId: competition.id, sourceKey: club.sourceKey } },
          create: { competitionId: competition.id, groupId: row.id, sourceKey: club.sourceKey, name: club.name, state: club.state },
          update: {},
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
        fixtures: { orderBy: [{ dateLabel: 'asc' }, { matchNumber: 'asc' }], include: { assignments: { include: { user: { select: { name: true } } } }, homeClub: true, awayClub: true } },
      },
    });
    if (!row) throw new NotFoundException('Competição não encontrada.');
    this.guard(allowed, row.tenantId);
    const fixtures = row.fixtures.map((fixture) => ({
      ...fixture, ...copinhaMetadata(row.provenance, fixture.sourceKey),
    })).sort((a, b) => (a.kickoffAt?.getTime() ?? Infinity) - (b.kickoffAt?.getTime() ?? Infinity));
    return {
      ...row,
      fixtures,
      fixtureListAvailable: fixtures.length > 0,
      liveScoreFeed: false,
      features: { officialTableSync: row.sourceKey === COPINHA_KEY },
    };
  }

  async syncCopinha(id: string, allowed: string[] | null, token?: string, scheduledAt?: Date, correction?: ScheduleCorrection) {
    return this.prisma.$transaction(async (tx) => {
      const competition = await tx.externalCompetition.findUnique({
        where: { id }, include: { groups: { include: { clubs: true } }, fixtures: true },
      });
      if (!competition) throw new NotFoundException('Competição não encontrada.');
      this.guard(allowed, competition.tenantId);
      if (scheduledAt && (process.env.SCOUTING_SYNC_ENABLED !== '1' || !competition.syncEnabled ||
        (competition.nextSyncAt && competition.nextSyncAt > scheduledAt))) {
        throw new BadRequestException('Sincronização automática não autorizada ou ainda não prevista.');
      }
      let plan: ReturnType<typeof planCopinha>;
      try {
        plan = planCopinha(competition, correction);
      } catch (error) {
        throw new BadRequestException(error instanceof Error ? error.message : 'Tabela inválida.');
      }
      if (!token && !scheduledAt) return { ...plan.preview, applied: false };
      if (!scheduledAt && token !== plan.preview.token) {
        throw new BadRequestException('Prévia desatualizada. Confira novamente as alterações.');
      }
      if (competition.syncLockUntil && competition.syncLockUntil > new Date()) {
        throw new BadRequestException('Sincronização em andamento.');
      }
      const previous = competition.provenance;
      const provenance = previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {};
      await tx.externalCompetition.update({
        where: { id, updatedAt: competition.updatedAt },
        data: {
          sourceUrl: TABLE_URL, provenance: { ...provenance, copinha: plan.snapshot } as Prisma.InputJsonValue,
          lastSyncAt: new Date(), lastSyncStatus: 'fixtures_imported', lastSyncError: null,
          ...(scheduledAt ? { nextSyncAt: new Date(scheduledAt.getTime() + (competition.syncIntervalHours ?? 24) * 3600000) } : {}),
        },
      });
      for (const row of plan.cityUpdates) {
        await tx.externalCompetitionGroup.update({ where: { id: row.id }, data: { city: row.city } });
      }
      for (const [clubId, name] of plan.renames) {
        await tx.externalCompetitionClub.update({ where: { id: clubId }, data: { name } });
      }
      if (plan.creates.length) {
        await tx.externalCompetitionFixture.createMany({
          data: plan.creates.map(({ sourceKey, fields }) => ({ competitionId: id, sourceKey, ...fields })),
        });
      }
      for (const { sourceKey, fields } of plan.updates) {
        await tx.externalCompetitionFixture.update({
          where: { competitionId_sourceKey: { competitionId: id, sourceKey } }, data: fields,
        });
      }
      return { ...plan.preview, applied: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 });
  }

  async importFixtureDocument(id: string, text: string, allowed: string[] | null) {
    const competition = await this.prisma.externalCompetition.findUnique({ where: { id } });
    if (!competition) throw new NotFoundException('Competição não encontrada.');
    this.guard(allowed, competition.tenantId);
    if (competition.sourceKey === COPINHA_KEY) {
      throw new BadRequestException('Use a prévia da tabela oficial da Copinha 2027.');
    }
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
    if (fixture.competition.sourceKey === COPINHA_KEY && (!body.userId || !await this.prisma.userTenant.findFirst({
      where: { userId: body.userId, tenantId: fixture.competition.tenantId, user: { blocked: false } },
    }))) throw new BadRequestException('Avaliador indisponível para o clube.');
    const existing = await this.prisma.externalMatchAssignment.findMany({
      where: { userId: body.userId },
      include: { fixture: true },
    });
    const conflict = scheduleConflict(
      existing.map((row) => ({ userId: row.userId, fixtureId: row.fixtureId, kickoffMs: row.fixture.kickoffAt?.getTime() ?? null })),
      { userId: body.userId, fixtureId, kickoffMs: fixture.kickoffAt?.getTime() ?? null },
    );
    if (conflict) throw new BadRequestException('O avaliador já tem outro jogo nesse horário.');
    const current = existing.find((row) => row.fixtureId === fixtureId);
    if (current && (current.deadlineAt?.getTime() ?? null) === (body.deadlineAt ? Date.parse(body.deadlineAt) : null)) return current;
    const history = Array.isArray(current?.history) ? current.history : [];
    const sent = current?.notice && typeof current.notice === 'object' && !Array.isArray(current.notice) && Array.isArray((current.notice as { sentKeys?: unknown }).sentKeys)
      ? (current.notice as { sentKeys: string[] }).sentKeys
      : [];
    const delivery = deliverScoutingNotice({
      recipientUserId: body.userId,
      kind: current ? 'reassignment' : 'assignment',
      subjectId: fixtureId,
      alreadySent: sent,
      inApp: true,
      email: false,
      transport: 'mock',
    });
    const notice = { ...assignmentNotice({ matchLabel: `${fixture.homeLabel ?? 'Mandante'} x ${fixture.awayLabel ?? 'Visitante'}`, deadline: body.deadlineAt ?? null }), ...delivery, sentKeys: delivery.duplicate ? sent : [...sent, delivery.key] };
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
        history: [...history, { at: new Date().toISOString(), actorId, action: 'reassigned' }],
        notice,
      },
    });
  }

  async myAssignments(userId: string, allowed: string[] | null, filter = 'all') {
    const rows = await this.prisma.externalMatchAssignment.findMany({
      where: { userId },
      include: {
        targetAthlete: { select: { id: true, name: true } },
        fixture: {
          include: {
            competition: true,
            group: true,
            homeClub: true,
            awayClub: true,
            roster: true,
            evaluations: { where: { evaluatorUserId: userId } },
          },
        },
      },
      orderBy: { fixture: { kickoffAt: 'asc' } },
    });
    return rows
      .filter((row) => this.tenants.canAccessTenant(allowed, row.fixture.competition.tenantId))
      .filter((row) => matchesAssignmentFilter({
        status: row.status,
        kickoffMs: row.fixture.kickoffAt?.getTime() ?? null,
      }, filter, Date.now()))
      .map((row) => {
        const coverage = teamCoverage(
          row.fixture.roster.map((player) => player.athleteId),
          row.fixture.evaluations.map((mark) => ({ athleteId: mark.athleteId, score: mark.score, status: mark.participation ?? mark.status })),
        );
        const { competition, ...fixture } = row.fixture;
        const { provenance, ...summary } = competition;
        return { ...row, fixture: { ...fixture, competition: summary, ...copinhaMetadata(provenance, fixture.sourceKey) },
          evaluatedCount: coverage.evaluated, remainingCount: coverage.untouched };
      });
  }

  async saveEvaluation(body: {
    fixtureId: string;
    athleteId: string;
    clubId: string;
    score?: number | null;
    position?: string | null;
    observation?: string | null;
    recommendation?: string | null;
    technicalNotes?: string | null;
    videoRef?: string | null;
    matchMinute?: number | null;
    participation?: string | null;
    status?: string;
  }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const fixture = await this.prisma.externalCompetitionFixture.findUnique({
      where: { id: body.fixtureId },
      include: { competition: true, assignments: true },
    });
    if (!fixture) throw new NotFoundException('Jogo não encontrado.');
    this.guard(allowed, fixture.competition.tenantId);
    try {
      assertCanEvaluate({ actorId, assignedIds: fixture.assignments.map((row) => row.userId), coordinator });
    } catch {
      throw new ForbiddenException('Sem designação para este jogo.');
    }
    const own = fixture.assignments.find((row) => row.userId === actorId);
    if (own?.status === 'completed') {
      throw new BadRequestException('A avaliação está concluída. Peça a reabertura.');
    }
    const slot = await this.prisma.externalCompetitionRosterEntry.findUnique({
      where: { fixtureId_athleteId: { fixtureId: body.fixtureId, athleteId: body.athleteId } },
    });
    if (!slot || slot.clubId !== body.clubId) throw new BadRequestException('Atleta fora da equipe neste jogo.');
    const participation = body.participation ?? null;
    const score = participation === 'did_not_play' || participation === 'insufficient' ? null : normalizeScore(body.score ?? null);
    const where = {
      fixtureId_athleteId_evaluatorUserId: {
        fixtureId: body.fixtureId,
        athleteId: body.athleteId,
        evaluatorUserId: actorId,
      },
    };
    const existing = await this.prisma.externalMatchEvaluation.findUnique({ where });
    const changed = existing != null && (
      existing.score !== score
      || (existing.observation ?? '') !== (body.observation ?? '')
      || (existing.participation ?? '') !== (participation ?? '')
    );
    const revisions = changed
      ? appendRevision(existing.revisions, {
        at: new Date().toISOString(),
        evaluatorUserId: actorId,
        score: existing.score,
        observation: existing.observation,
        participation: existing.participation,
      }) as Prisma.InputJsonValue
      : undefined;
    const saved = await this.prisma.externalMatchEvaluation.upsert({
      where,
      create: {
        fixtureId: body.fixtureId,
        athleteId: body.athleteId,
        clubId: body.clubId,
        evaluatorUserId: actorId,
        score,
        position: body.position ?? null,
        observation: body.observation ?? null,
        recommendation: body.recommendation ?? null,
        technicalNotes: body.technicalNotes ?? null,
        videoRef: body.videoRef ?? null,
        matchMinute: body.matchMinute ?? null,
        participation,
        status: body.status ?? 'draft',
      },
      update: {
        score,
        position: body.position ?? null,
        observation: body.observation ?? null,
        recommendation: body.recommendation ?? null,
        technicalNotes: body.technicalNotes ?? null,
        videoRef: body.videoRef ?? null,
        matchMinute: body.matchMinute ?? null,
        participation,
        status: body.status ?? 'draft',
        ...(revisions ? { revisions } : {}),
      },
    });
    if (own && (own.status === 'pending' || own.status === 'reopened')) {
      await this.prisma.externalMatchAssignment.updateMany({
        where: { id: own.id, status: { in: ['pending', 'reopened'] } },
        data: { status: 'in_progress' },
      });
    }
    return { ...saved, stars: starsFromScore(saved.score) };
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

  async workspace(fixtureId: string, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const fixture = await this.prisma.externalCompetitionFixture.findUnique({
      where: { id: fixtureId },
      include: {
        competition: true,
        group: true,
        homeClub: true,
        awayClub: true,
        assignments: { include: { user: { select: { id: true, name: true } } } },
        roster: { include: { athlete: true, club: true }, orderBy: [{ role: 'asc' }, { shirtNumber: 'asc' }] },
        evaluations: coordinator ? true : { where: { evaluatorUserId: actorId } },
      },
    });
    if (!fixture) throw new NotFoundException('Jogo não encontrado.');
    this.guard(allowed, fixture.competition.tenantId);
    try {
      assertCanEvaluate({ actorId, assignedIds: fixture.assignments.map((row) => row.userId), coordinator });
    } catch {
      throw new ForbiddenException('Sem designação para este jogo.');
    }
    const mine = fixture.evaluations.filter((row) => row.evaluatorUserId === actorId);
    const cover = (clubId: string | null) => teamCoverage(
      fixture.roster.filter((row) => row.clubId === clubId).map((row) => row.athleteId),
      mine.map((row) => ({ athleteId: row.athleteId, score: row.score, status: row.participation ?? row.status })),
    );
    const reports = (fixture.competition.provenance as { reports?: Record<string, { url: string }> } | null)?.reports;
    const reportUrl = reports?.[fixture.sourceKey]?.url ?? null;
    const previous = fixture.competition.sourceKey === COPINHA_KEY
      ? await this.prisma.externalCompetitionRosterEntry.findMany({
          where: {
            fixture: { competitionId: fixture.competitionId }, fixtureId: { not: fixtureId },
            clubId: { in: [fixture.homeClubId, fixture.awayClubId].filter((club): club is string => !!club) },
            athlete: { tenantId: fixture.competition.tenantId },
          },
          select: { clubId: true, athleteId: true, shirtNumber: true, athlete: { select: { name: true } } },
          distinct: ['athleteId'],
        })
      : [];
    return {
      ...fixture,
      previous: previous.filter((p) => !fixture.roster.some((slot) => slot.athleteId === p.athleteId)),
      reportUrl, officialReportAvailable: !!reportUrl,
      reportIndex: fixture.competition.sourceKey === COPINHA_KEY ? FPF_REPORTS : null,
      transmissionUrl: null,
      ...copinhaMetadata(fixture.competition.provenance, fixture.sourceKey),
      myStatus: fixture.assignments.find((row) => row.userId === actorId)?.status ?? null,
      liveExternalFeed: false,
      canCoordinate: coordinator,
      myEvaluations: mine,
      coverage: { home: cover(fixture.homeClubId), away: cover(fixture.awayClubId) },
    };
  }

  async reconcileFpf(fixtureId: string, body: FpfReview, actorId: string, allowed: string[] | null, coordinator: boolean) {
    if (!coordinator || body.confirm !== true) throw new ForbiddenException('Confirmação da coordenação obrigatória.');
    const url = URL.canParse(body.reportUrl) ? new URL(body.reportUrl) : null;
    if (!url || url.protocol !== 'https:' || !/^(www\.)?futebolpaulista\.com\.br$/.test(url.hostname) ||
        url.username || url.password || url.port || url.pathname === '/' || url.href === TABLE_URL || url.href === FPF_REPORTS) {
      throw new BadRequestException('Informe o link da súmula individual no site da FPF.');
    }
    const player = body.player;
    const result = body.homeScore != null || body.awayScore != null;
    if ((!result && !player) || (result && ![body.homeScore, body.awayScore].every((n) =>
      typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 99))) {
      throw new BadRequestException('Confira os dois placares finais ou indique o atleta da súmula.');
    }
    return this.prisma.$transaction(async (tx) => {
      const fixture = await tx.externalCompetitionFixture.findUnique({
        where: { id: fixtureId }, include: { competition: true },
      });
      if (!fixture || fixture.competition.sourceKey !== COPINHA_KEY || !fixture.kickoffAt || fixture.kickoffAt > new Date()) {
        throw new BadRequestException('Jogo FPF indisponível para conferência.');
      }
      const { tenantId, provenance } = fixture.competition;
      this.guard(allowed, tenantId);
      const base = (provenance ?? {}) as Prisma.JsonObject;
      const reports = (base.reports ?? {}) as Prisma.JsonObject;
      const before = reports[fixture.sourceKey] as Prisma.JsonObject | undefined;
      const at = new Date().toISOString();
      if (player) {
        const registrationId = player.registrationId?.trim();
        if (!registrationId || !player.athleteId || !['starter', 'substitute'].includes(player.role) ||
          !Number.isInteger(player.shirtNumber) || player.shirtNumber < 1 || player.shirtNumber > 999 ||
          ![fixture.homeClubId, fixture.awayClubId].includes(player.clubId)) {
          throw new BadRequestException('Confira registro, equipe, camisa e participação.');
        }
        const slot = await tx.externalCompetitionRosterEntry.findUnique({
          where: { fixtureId_athleteId: { fixtureId, athleteId: player.athleteId } }, include: { athlete: true },
        });
        if (!slot || slot.clubId !== player.clubId || slot.athlete.tenantId !== tenantId || slot.athlete.federation !== 'fpf') {
          throw new BadRequestException('Atleta fora da equipe.');
        }
        const sourceIdentity = 'reg:' + registrationId;
        if (slot.athlete.sourceIdentity !== sourceIdentity) {
          const existing = await tx.externalCompetitionAthlete.findUnique({
            where: { tenantId_federation_sourceIdentity: { tenantId, federation: 'fpf', sourceIdentity } },
          });
          if (existing || !slot.provisional || !slot.athlete.sourceIdentity.startsWith('src:')) {
            throw new BadRequestException('Conflito de identidade. Nenhum histórico foi mesclado.');
          }
          const history = Array.isArray(slot.athlete.identityHistory) ? slot.athlete.identityHistory : [];
          await tx.externalCompetitionAthlete.update({
            where: { id: slot.athleteId }, data: { sourceIdentity, identityHistory: [
              ...history, { at, actorId, fixtureId, sourceIdentity: slot.athlete.sourceIdentity, report: url.href },
            ] as Prisma.InputJsonValue },
          });
        }
        await tx.externalCompetitionRosterEntry.update({
          where: { id: slot.id }, data: { provisional: false, role: player.role, shirtNumber: player.shirtNumber },
        });
      }
      if (result) {
        await tx.externalCompetitionFixture.update({
          where: { id: fixtureId }, data: { homeScore: body.homeScore, awayScore: body.awayScore, status: 'finished' },
        });
      }
      const history = Array.isArray(before?.history) ? before.history : [];
      const entry = { actorId, url: url.href, player: player ?? null, homeScore: body.homeScore ?? null, awayScore: body.awayScore ?? null };
      const last = before?.last as typeof entry | undefined;
      if (last?.actorId !== actorId || last.url !== entry.url || last.homeScore !== entry.homeScore ||
        last.awayScore !== entry.awayScore || last.player?.athleteId !== player?.athleteId ||
        last.player?.role !== player?.role || last.player?.shirtNumber !== player?.shirtNumber ||
        last.player?.registrationId !== player?.registrationId) {
        await tx.externalCompetition.update({
          where: { id: fixture.competitionId },
          data: { provenance: { ...base, reports: { ...reports, [fixture.sourceKey]: {
            url: url.href, last: entry, history: [...history, { ...entry, at }],
          } } } as Prisma.InputJsonValue },
        });
      }
      return { confirmed: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async addProvisionalPlayer(fixtureId: string, body: {
    athleteId?: string;
    clubId: string;
    sourceAthleteId: string;
    name: string;
    shirtNumber?: number | null;
    role: 'starter' | 'substitute';
    position?: string | null;
  }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const fixture = await this.workspace(fixtureId, actorId, allowed, coordinator);
    const club = [fixture.homeClub, fixture.awayClub].find((item) => item?.id === body.clubId);
    if (!club || !body.name?.trim() || !['starter', 'substitute'].includes(body.role) ||
      (body.shirtNumber != null && (!Number.isInteger(body.shirtNumber) || body.shirtNumber < 1 || body.shirtNumber > 999))) {
      throw new BadRequestException('Confira a equipe, nome e camisa.');
    }
    let athleteId = body.athleteId;
    if (fixture.competition.sourceKey === COPINHA_KEY) {
      const normalized = body.name.trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR');
      if (athleteId && !fixture.previous.some((p) => p.athleteId === athleteId && p.clubId === club.id)) {
        throw new BadRequestException('Vínculo de atleta inválido.');
      }
      if (!athleteId && fixture.previous.some((p) => p.clubId === club.id && p.athlete.name.trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR') === normalized)) {
        throw new BadRequestException('Selecione o atleta já registrado para a equipe.');
      }
      const duplicate = fixture.roster.find((p) => p.clubId === club.id &&
        (p.athlete.name.trim().toLocaleUpperCase('pt-BR') === normalized || (body.shirtNumber != null && p.shirtNumber === body.shirtNumber)));
      if (duplicate) throw new BadRequestException('Nome ou camisa já consta na lista. Confira o cadastro.');
      body.sourceAthleteId = 'provisional:' + club.id + ':' + normalized;
    } else {
      athleteId = undefined;
    }
    if (!athleteId) {
      const athlete = await this.registerAthlete(fixture.competition.tenantId, {
        sourceAthleteId: body.sourceAthleteId, name: body.name.trim(), currentClub: club.name, position: body.position ?? undefined,
      }, allowed);
      athleteId = athlete.id;
    }
    const existing = fixture.roster.find((p) => p.athleteId === athleteId);
    if (existing && (!existing.provisional || existing.clubId !== club.id)) throw new BadRequestException('Vínculo protegido.');
    return this.prisma.externalCompetitionRosterEntry.upsert({
      where: { fixtureId_athleteId: { fixtureId, athleteId } },
      create: {
        fixtureId,
        clubId: body.clubId,
        athleteId,
        shirtNumber: body.shirtNumber ?? null,
        role: body.role,
        provisional: true,
      },
      update: { shirtNumber: body.shirtNumber ?? null, role: body.role, provisional: true },
    });
  }

  async addObservation(fixtureId: string, athleteId: string, body: { minute: number; text: string }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const workspace = await this.workspace(fixtureId, actorId, allowed, coordinator);
    if (workspace.myStatus === 'completed') throw new BadRequestException('Avaliação já concluída.');
    const current = await this.prisma.externalMatchEvaluation.findUnique({
      where: { fixtureId_athleteId_evaluatorUserId: { fixtureId, athleteId, evaluatorUserId: actorId } },
    });
    const roster = await this.prisma.externalCompetitionRosterEntry.findFirst({ where: { fixtureId, athleteId } });
    if (!roster) throw new BadRequestException('Atleta fora da lista deste jogo.');
    if (!body.text?.trim() || !Number.isInteger(body.minute) || body.minute < 0) {
      throw new BadRequestException('Informe o minuto e a anotação.');
    }
    const history = Array.isArray(current?.observations) ? current.observations : [];
    const observations = appendObservation(history, {
      minute: body.minute,
      text: body.text.trim(),
      at: new Date().toISOString(),
    }) as Prisma.InputJsonValue;
    const saved = await this.prisma.externalMatchEvaluation.upsert({
      where: { fixtureId_athleteId_evaluatorUserId: { fixtureId, athleteId, evaluatorUserId: actorId } },
      create: { fixtureId, athleteId, clubId: roster.clubId, evaluatorUserId: actorId, score: null, observations, status: 'draft' },
      update: { observations },
    });
    if (workspace.myStatus === 'pending' || workspace.myStatus === 'reopened') {
      await this.prisma.externalMatchAssignment.updateMany({
        where: { fixtureId, userId: actorId, status: { in: ['pending', 'reopened'] } },
        data: { status: 'in_progress' },
      });
    }
    return saved;
  }

  async setAssignmentStatus(fixtureId: string, action: 'start' | 'complete' | 'reopen', actorId: string, allowed: string[] | null, coordinator: boolean, targetUserId?: string) {
    if (action === 'reopen' && !coordinator) throw new ForbiddenException('Só a coordenação reabre a avaliação.');
    const assignment = await this.prisma.externalMatchAssignment.findFirst({
      where: { fixtureId, userId: action === 'reopen' ? (targetUserId ?? actorId) : actorId },
      include: { fixture: { include: { competition: true, roster: true } } },
    });
    if (!assignment) throw new NotFoundException('Designação não encontrada.');
    this.guard(allowed, assignment.fixture.competition.tenantId);
    const status = nextAssignmentStatus(assignment.status, action);
    const history = Array.isArray(assignment.history) ? assignment.history : [];
    return this.prisma.externalMatchAssignment.update({
      where: { id: assignment.id },
      data: {
        status,
        history: [...history, { at: new Date().toISOString(), actorId, action }],
      },
    });
  }

  async evaluationSummary(competitionId: string, allowed: string[] | null) {
    const competition = await this.prisma.externalCompetition.findUnique({
      where: { id: competitionId },
      include: {
        fixtures: {
          include: {
            assignments: { include: { user: { select: { id: true, name: true } } } },
            roster: true,
            evaluations: true,
            homeClub: true,
            awayClub: true,
          },
        },
      },
    });
    if (!competition) throw new NotFoundException('Competição não encontrada.');
    this.guard(allowed, competition.tenantId);
    return competition.fixtures.map((fixture) => {
      const bands = { above_7: 0, from_5_to_7: 0, below_5: 0, unevaluated: 0, did_not_play: 0, insufficient: 0 };
      const seen = new Set<string>();
      for (const mark of fixture.evaluations) {
        const key = `${mark.evaluatorUserId}:${mark.athleteId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        bands[classifyRating({ athleteId: mark.athleteId, score: mark.score, status: mark.participation ?? mark.status })] += 1;
      }
      const listed = new Set(fixture.roster.map((row) => row.athleteId));
      const touched = new Set(fixture.evaluations.map((row) => row.athleteId));
      bands.unevaluated += [...listed].filter((id) => !touched.has(id)).length;
      return {
        fixtureId: fixture.id,
        home: fixture.homeLabel ?? fixture.homeClub?.name ?? 'A definir',
        away: fixture.awayLabel ?? fixture.awayClub?.name ?? 'A definir',
        coaches: fixture.assignments.map((row) => ({ id: row.userId, name: row.user.name, status: row.status })),
        bands,
        coverage: teamCoverage(fixture.roster.map((row) => row.athleteId), fixture.evaluations.map((row) => ({
          athleteId: row.athleteId,
          score: row.score,
          status: row.participation ?? row.status,
        }))),
      };
    });
  }
}
