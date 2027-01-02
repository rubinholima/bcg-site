import { canonicalId, identityEvent, identifyShirt, jerseyKey, jerseyLabel, linkedParticipants, lockFixture, provisionalKey, sameName, validShirt, type Identification } from './jersey-identity';
import { CopinhaLibraryService } from './copinha-library.service';
import { assertCompetitionReader, originEvent } from './copinha-access';
import { randomUUID } from 'node:crypto';
import { S3Service } from '../s3/s3.service';
import { acceptsCoverage, nextCoverage, type LiveUpdate, type Coverage } from './match-coverage';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TenantAccessService } from '../auth/tenant-access.service';
import { parseFpfGroupBulletin } from '../federation/fpf/fpf-group.parser';
import { COPINHA_KEY, FPF_REPORTS, TABLE_URL, planCopinha, type ScheduleCorrection } from '../federation/fpf/copinha-2027';
import { mergeBroadcastOverride, resolveFixtureBroadcast, type BroadcastEdit } from '../federation/fixture-broadcast';
import { competitionVersion, metadataConflict, metadataJson, metadataObject } from './competition-metadata';
import { parseFpfFixtureTable } from '../federation/fpf/fpf-fixture.parser';
import { COPINHA_2027_GROUP_BULLETIN } from '../federation/fpf/copinha-2027-bulletin';
import {
  appendObservation,
  appendRevision,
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
import { assignmentMode, makeAssignmentNotice, liveSlots, substitution } from './coverage-plan';
import { CompetitionMatchEditAccessService } from './competition-match-edit-access.service';
import {
  buildMatchEditPreview,
  conflictsForScheduleChange,
  isSupervisorMatchLocked,
  mergeMatchEditBroadcast,
  applySupervisorMatchToProvenance,
  snapshotFromFixture,
  supervisorMatchFromProvenance,
  validateMatchEditInput,
  type MatchEditInput,
  type SupervisorMatchRecord,
} from './competition-match-edit.util';
import { notifyScheduleChange } from './competition-schedule-notice';
import { isDashboardRole } from '../roles/roles.cache';

export type FpfReview = {
  reportUrl: string;
  confirm: boolean;
  reviewedVersion?: number;
  resolveConflict?: boolean;
  homeScore?: number;
  awayScore?: number;
  player?: { athleteId?: string; name?: string; registrationId: string; clubId: string; role: 'starter' | 'substitute'; shirtNumber: number };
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
    private readonly s3: S3Service,
    private readonly library: CopinhaLibraryService,
    private readonly matchEditAccess: CompetitionMatchEditAccessService,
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

  async assertMatchEdit(
    actorId: string,
    coordinatorModule: boolean,
    competition: { tenantId: string; coordinatorUserId: string | null },
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const auth = await this.matchEditAccess.resolveAuth(
      actorId, competition.tenantId, coordinatorModule, competition.coordinatorUserId, db,
    );
    if (!auth.canEdit) throw new ForbiddenException('Sem permissão para editar partidas desta competição.');
  }

  private editorFields(provenance: Prisma.JsonValue, sourceKey: string) {
    const record = supervisorMatchFromProvenance(provenance, sourceKey);
    return { editVersion: record?.version ?? 0, adminNotes: record?.adminNotes ?? null,
      ...(record?.city ? { city: record.city } : {}) };
  }

  // A supervisão sem módulo de Captação vê apenas a agenda que pode editar.
  async editableSchedule(tenantId: string, allowed: string[] | null, actorId: string, coordinatorModule: boolean) {
    if (!tenantId || typeof tenantId !== 'string') throw new BadRequestException('Selecione o clube.');
    this.guard(allowed, tenantId);
    const access = await this.matchEditAccess.resolveAuth(actorId, tenantId, coordinatorModule, null);
    const competitions = await this.prisma.externalCompetition.findMany({
      where: { tenantId, ...(access.canEdit ? {} : { coordinatorUserId: actorId }) },
      select: { id: true, name: true, provenance: true, coordinatorUserId: true, tenantId: true,
        fixtures: {
          orderBy: { kickoffAt: 'asc' },
          select: { id: true, sourceKey: true, matchNumber: true, homeLabel: true, awayLabel: true,
            dateLabel: true, timeLabel: true, kickoffAt: true, venue: true, status: true },
        },
      },
    });
    return Promise.all(competitions.map(async competition => {
      if (!access.canEdit) await this.assertMatchEdit(actorId, coordinatorModule, competition);
      const broadcast = await this.library.verifiedBroadcasts(tenantId, competition.provenance);
      return { id: competition.id, name: competition.name, fixtures: competition.fixtures.map(game => ({
        ...game, ...broadcast(game.sourceKey), ...this.editorFields(competition.provenance, game.sourceKey),
      })) };
    }));
  }

  async detail(
    id: string,
    allowed: string[] | null,
    actorId?: string | null,
    coordinatorModule = false,
  ) {
    const row = await this.prisma.externalCompetition.findUnique({
      where: { id },
      include: {
        clubs: { orderBy: { name: 'asc' } },
        groups: { orderBy: { sortOrder: 'asc' }, include: { clubs: { orderBy: { name: 'asc' } } } },
        fixtures: { orderBy: [{ dateLabel: 'asc' }, { matchNumber: 'asc' }], include: { assignments: { include: { user: { select: { name: true } } } }, homeClub: true, awayClub: true } },
      },
    });
    if (!row) throw new NotFoundException('Competição não encontrada.');
    this.guard(allowed, row.tenantId);
    const capabilities = actorId
      ? await this.matchEditAccess.resolveAuth(actorId, row.tenantId, coordinatorModule, row.coordinatorUserId)
      : { canEdit: false, footballSupervisor: false };
    const broadcast = await this.library.verifiedBroadcasts(row.tenantId, row.provenance);
    const fixtures = row.fixtures.map((fixture) => ({
      ...fixture, ...broadcast(fixture.sourceKey),
      ...(capabilities.canEdit ? this.editorFields(row.provenance, fixture.sourceKey) : {}),
      competition: { sourceKey: row.sourceKey },
      assignments: fixture.assignments.map(a => ({ ...a, ...assignmentMode(a.history), substitution: substitution(a.history) })),
    })).sort((a, b) => (a.kickoffAt?.getTime() ?? Infinity) - (b.kickoffAt?.getTime() ?? Infinity));
    return {
      ...row,
      fixtures,
      fixtureListAvailable: fixtures.length > 0,
      liveScoreFeed: false,
      features: { officialTableSync: row.sourceKey === COPINHA_KEY },
      capabilities: { canEditMatch: capabilities.canEdit, footballSupervisor: capabilities.footballSupervisor },
    };
  }

  async syncCopinha(id: string, allowed: string[] | null, token?: string, scheduledAt?: Date, correction?: ScheduleCorrection, actorId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const competition = await tx.externalCompetition.findUnique({
        where: { id }, include: { groups: { include: { clubs: true } }, fixtures: true },
      });
      if (!competition) throw new NotFoundException('Competição não encontrada.');
      this.guard(allowed, competition.tenantId);
      if (!scheduledAt) {
        if (!actorId) throw new ForbiddenException();
        await this.assertMatchEdit(actorId, true, competition, tx);
      }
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
      const provenance = metadataObject(competition.provenance);
      await tx.externalCompetition.update({
        where: competitionVersion(competition),
        data: {
          sourceUrl: TABLE_URL, provenance: metadataJson({ ...provenance, copinha: { ...metadataObject(provenance.copinha), ...plan.snapshot } }),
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
      for (const game of plan.updates) {
        if (isSupervisorMatchLocked(competition.provenance, game.sourceKey)) continue;
        const previous = competition.fixtures.find(f => f.sourceKey === game.sourceKey)!;
        const saved = await tx.externalCompetitionFixture.update({
          where: { competitionId_sourceKey: { competitionId: id, sourceKey: game.sourceKey } },
          data: { ...game.fields, ...(game.fixtureStatus ? { status: game.fixtureStatus } : {}) },
        });
        await notifyScheduleChange(tx, previous, saved, actorId ?? competition.coordinatorUserId);
      }
      return { ...plan.preview, applied: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 }).catch(metadataConflict);
  }

  async importFixtureDocument(id: string, text: string, allowed: string[] | null, actorId: string) {
    const competition = await this.prisma.externalCompetition.findUnique({ where: { id } });
    if (!competition) throw new NotFoundException('Competição não encontrada.');
    this.guard(allowed, competition.tenantId);
    await this.assertMatchEdit(actorId, true, competition);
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
    // Sem identificador externo, aceite apenas correspondência exata e única na edição.
    const resolveClub = (label: string) => {
      const exact = clubs.filter(club => club.name === label);
      return exact.length === 1 ? exact[0].id : null;
    };
    await this.prisma.$transaction(async tx => {
      const current = await tx.externalCompetition.findUniqueOrThrow({ where: { id } });
      await this.assertMatchEdit(actorId, true, current, tx);
      for (const fixture of parsed.fixtures) {
        if (isSupervisorMatchLocked(current.provenance, fixture.sourceKey)) continue;
        const previous = await tx.externalCompetitionFixture.findUnique({
          where: { competitionId_sourceKey: { competitionId: id, sourceKey: fixture.sourceKey } },
        });
        const saved = await tx.externalCompetitionFixture.upsert({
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
            homeClubId: resolveClub(fixture.home),
            awayClubId: resolveClub(fixture.away),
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
        if (previous) await notifyScheduleChange(tx, previous, saved, actorId);
      }
      await tx.externalCompetition.update({
        where: competitionVersion(current),
        data: { lastSyncAt: new Date(), lastSyncStatus: 'fixtures_imported', lastSyncError: null },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 30000 }).catch(metadataConflict);
    return { imported: parsed.fixtures.length, season: parsed.season };
  }

  async createOpenFixture(id: string, body: { label: string }, allowed: string[] | null, actorId: string) {
    const competition = await this.prisma.externalCompetition.findUnique({ where: { id } });
    if (!competition) throw new NotFoundException('Competição não encontrada.');
    this.guard(allowed, competition.tenantId);
    await this.assertMatchEdit(actorId, true, competition);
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
    return this.prisma.$transaction(async tx => {
      const fixture = await tx.externalCompetitionFixture.findUnique({
        where: { id: fixtureId },
        include: { competition: true },
      });
      if (!fixture) throw new NotFoundException('Jogo não encontrado.');
      this.guard(allowed, fixture.competition.tenantId);
      if (fixture.competition.sourceKey === COPINHA_KEY && (!body.userId || !await tx.userTenant.findFirst({
        where: { userId: body.userId, tenantId: fixture.competition.tenantId, user: { blocked: false } },
      }))) throw new BadRequestException('Avaliador indisponível para o clube.');
      const current = await tx.externalMatchAssignment.findUnique({
        where: { fixtureId_userId: { fixtureId, userId: body.userId } },
      });
      if (!current && scheduleConflict(await liveSlots(tx, [body.userId], { includeLegacyCompleted: true }), {
        userId: body.userId, fixtureId, kickoffMs: fixture.kickoffAt?.getTime() ?? null,
        copinha: fixture.competition.sourceKey === COPINHA_KEY,
      })) throw new BadRequestException('Há conflito na agenda. Planeje uma reprise ou troque o avaliador.');
      if (current && (current.deadlineAt?.getTime() ?? null) === (body.deadlineAt ? Date.parse(body.deadlineAt) : null)) return current;
      const history = Array.isArray(current?.history) ? current.history : [];
      const notice = makeAssignmentNotice(fixture, body.userId, body.deadlineAt ?? null, current ?? undefined);
      return tx.externalMatchAssignment.upsert({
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
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(metadataConflict);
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
            roster: { include: { athlete: { select: { name: true } } } },
            evaluations: { where: { evaluatorUserId: userId } },
          },
        },
      },
      orderBy: { fixture: { kickoffAt: 'asc' } },
    });
    const visible = rows.filter(row => this.tenants.canAccessTenant(allowed, row.fixture.competition.tenantId));
    const highlights = await this.prisma.talentMonitor.findMany({
      where: { tenantId: { in: [...new Set(visible.map(row => row.fixture.competition.tenantId))] },
        history: { array_contains: [{ actorId: userId }] }, athlete: { tenantId: { in: [...new Set(visible.map(row => row.fixture.competition.tenantId))] } } },
      select: { tenantId: true, athleteId: true, history: true, athlete: { select: { name: true } } },
    });
    const competitions = new Map(visible.map(row => [row.fixture.competitionId, row.fixture.competition]));
    const broadcasts = new Map(await Promise.all([...competitions.values()].map(async c =>
      [c.id, await this.library.verifiedBroadcasts(c.tenantId, c.provenance)] as const)));
    return visible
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
        const mode = assignmentMode(row.history);
        const broadcast = broadcasts.get(competition.id)!(fixture.sourceKey);
        const highlighted = highlights.filter(h => h.tenantId === competition.tenantId && Array.isArray(h.history) && h.history.some(event =>
          event && typeof event === 'object' && !Array.isArray(event) && event.fixtureId === fixture.id &&
          event.actorId === userId && (event.action === 'highlight' || event.action === 'create')))
          .map(h => ({ id: h.athleteId, name: h.athlete.name }));
        const evaluated = fixture.evaluations.filter(mark => mark.score != null)
          .map(mark => ({ id: mark.athleteId, name: fixture.roster.find(p => p.athleteId === mark.athleteId)?.athlete.name ?? 'Atleta', status: mark.status }));
        const { history, ...assignment } = row;
        return { ...assignment, substitution: substitution(history), replay: mode.replay, highlighted, evaluated, fixture: { ...fixture, competition: summary,
          ...broadcast, round: broadcast.round ?? mode.round },
          evaluatedCount: coverage.evaluated, remainingCount: coverage.untouched };
      });
  }

  async saveEvaluation(body: {
    fixtureId: string;
    tenantId?: string;
    viewerId?: string;
    athleteId: string;
    clubId: string;
    score?: number | null;
    position?: string | null;
    observation?: string | null;
    recommendation?: string | null;
    technicalNotes?: string | null;
    strengths?: string | null;
    improvements?: string | null;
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
    await assertCompetitionReader(this.prisma, fixture.competition, actorId, coordinator,
      fixture.assignments.some(row => row.userId === actorId));
    if ((body.viewerId !== undefined && body.viewerId !== actorId) ||
        (body.tenantId !== undefined && body.tenantId !== fixture.competition.tenantId)) {
      throw new ConflictException('O avaliador ou a empresa mudou. Reabra a partida.');
    }
    if (fixture.competition.sourceKey === COPINHA_KEY && body.status !== undefined && body.status !== 'draft' && body.status !== 'completed') {
      throw new BadRequestException('Estado de avaliação inválido.');
    }
    const own = fixture.assignments.find((row) => row.userId === actorId);
    if (own?.status === 'completed') {
      throw new BadRequestException('A avaliação está concluída. Peça a reabertura.');
    }
    const slot = await this.prisma.externalCompetitionRosterEntry.findUnique({
      where: { fixtureId_athleteId: { fixtureId: body.fixtureId, athleteId: body.athleteId },
        athlete: { tenantId: fixture.competition.tenantId }, club: { competitionId: fixture.competitionId } },
      include: { athlete: { select: { id: true, sourceIdentity: true, identityHistory: true } } },
    });
    if (!slot || slot.clubId !== body.clubId) throw new BadRequestException('Atleta fora da equipe neste jogo.');
    if (identityEvent(slot.athlete, fixture.id)?.action === 'shirt_conflict' ||
        (slot.shirtNumber != null && await this.prisma.externalCompetitionRosterEntry.findFirst({
          where: { fixtureId: fixture.id, clubId: slot.clubId, shirtNumber: slot.shirtNumber, id: { not: slot.id } },
          select: { id: true },
        }))) throw new ConflictException('Conflito de identificação. Confira a camisa com a coordenação.');
    const participation = body.participation ?? null;
    const score = participation === 'did_not_play' || participation === 'insufficient' ? null : normalizeScore(body.score ?? null);
    if (body.status === 'completed' && score == null && !['did_not_play', 'insufficient'].includes(participation ?? '')) {
      throw new BadRequestException('Informe a nota ou a participação antes de concluir o atleta.');
    }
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
    const fields = {
      score,
      position: body.position ?? null,
      observation: body.observation ?? null,
      recommendation: body.recommendation ?? null,
      technicalNotes: body.technicalNotes ?? null,
      strengths: body.strengths,
      improvements: body.improvements,
      videoRef: body.videoRef ?? null,
      matchMinute: body.matchMinute ?? null,
      participation,
      status: body.status ?? 'draft',
    };
    const saved = await this.prisma.$transaction(async tx => {
      if (own) {
        // Uma substituição não pode transferir o progresso do avaliador anterior.
        const claimed = await tx.externalMatchAssignment.updateMany({
          where: { id: own.id, userId: actorId, status: { in: ['pending', 'reopened', 'in_progress'] } },
          data: { status: 'in_progress' },
        });
        if (!claimed.count) throw new ConflictException('Designação alterada. Atualize a partida.');
      }
      return tx.externalMatchEvaluation.upsert({
        where,
        create: { ...where.fixtureId_athleteId_evaluatorUserId, clubId: body.clubId, ...fields,
          ...(fixture.competition.sourceKey === COPINHA_KEY ? { revisions: [originEvent(!!own)] } : {}) },
        update: { ...fields, ...(revisions ? { revisions } : {}) },
      });
    });
    return { ...saved, stars: starsFromScore(saved.score) };
  }

  async registerAthlete(tenantId: string, body: { registrationId?: string; sourceAthleteId?: string; name: string; currentClub?: string; position?: string }, allowed: string[] | null) {
    this.guard(allowed, tenantId);
    const sourceIdentity = externalAthleteKey(body);
    if (!sourceIdentity || provisionalKey(sourceIdentity)) throw new BadRequestException('O atleta externo precisa de identificador da fonte.');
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
    if (canonicalId(athlete) !== athlete.id) throw new BadRequestException('Identifique o atleta no cadastro principal antes de promover.');
    if (athlete.prospectId) return { prospectId: athlete.prospectId, created: false };
    return this.prisma.$transaction(async tx => {
      const prospect = await tx.scoutingProspect.create({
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
      const linked = await tx.externalCompetitionAthlete.updateMany({
        where: { id: athlete.id, tenantId: athlete.tenantId, prospectId: null }, data: { prospectId: prospect.id },
      });
      if (!linked.count) throw new ConflictException('Atleta já vinculado. Atualize a partida.');
      return { prospectId: prospect.id, created: true, playerId: null };
    });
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
    await assertCompetitionReader(this.prisma, fixture.competition, actorId, coordinator,
      fixture.assignments.some(row => row.userId === actorId));
    const { canEdit } = await this.matchEditAccess.resolveAuth(
      actorId, fixture.competition.tenantId, coordinator, fixture.competition.coordinatorUserId,
    );
    if (fixture.roster.some(s => s.athlete.tenantId !== fixture.competition.tenantId || s.club.competitionId !== fixture.competitionId)) {
      throw new ConflictException('Confira o clube dos atletas da escalação.');
    }
    const mine = fixture.evaluations.filter((row) => row.evaluatorUserId === actorId);
    const cover = (clubId: string | null) => teamCoverage(
      fixture.roster.filter((row) => row.clubId === clubId).map((row) => row.athleteId),
      mine.map((row) => ({ athleteId: row.athleteId, score: row.score, status: row.participation ?? row.status })),
    );
    const reports = (fixture.competition.provenance as { reports?: Record<string, { url: string }> } | null)?.reports;
    const reportUrl = reports?.[fixture.sourceKey]?.url ?? null;
    const localIds = new Map(fixture.roster.map(p => [canonicalId(p.athlete, fixtureId) ?? p.athleteId, p.athleteId]));
    const ids = [...localIds.keys()];
    const aliases = await linkedParticipants(this.prisma, fixture.competition.tenantId, ids);
    const participantIds = new Map(localIds);
    for (const alias of aliases) participantIds.set(alias.id, localIds.get(canonicalId(alias)!)!);
    const history = await this.prisma.externalMatchEvaluation.findMany({
      where: {
        evaluatorUserId: actorId, athleteId: { in: [...participantIds.keys()] }, fixtureId: { not: fixtureId },
        fixture: { competition: { tenantId: fixture.competition.tenantId } },
        athlete: { tenantId: fixture.competition.tenantId },
      },
      orderBy: { updatedAt: 'desc' },
      select: {
        athleteId: true, score: true, participation: true, observation: true, position: true, observations: true,
        strengths: true, improvements: true, recommendation: true, technicalNotes: true,
        fixture: { select: { homeLabel: true, awayLabel: true, dateLabel: true } },
      },
    });
    const monitors = await this.prisma.talentMonitor.findMany({
      where: { tenantId: fixture.competition.tenantId, athleteId: { in: ids }, status: 'active' },
      select: { athleteId: true, history: true },
    });
    const highlighted = monitors.filter(m => Array.isArray(m.history) && m.history.some(item =>
      item && typeof item === 'object' && !Array.isArray(item) && item.action === 'highlight' &&
      item.actorId === actorId && item.fixtureId === fixtureId)).map(m => localIds.get(m.athleteId)!);
    const resolve = await this.library.verifiedBroadcasts(fixture.competition.tenantId, fixture.competition.provenance);
    const broadcast = resolve(fixture.sourceKey);
    const previous = fixture.homeClubId || fixture.awayClubId
      ? await this.prisma.externalCompetitionRosterEntry.findMany({
          where: {
            fixture: { competitionId: fixture.competitionId }, fixtureId: { not: fixtureId },
            clubId: { in: [fixture.homeClubId, fixture.awayClubId].filter((club): club is string => !!club) },
            athlete: { tenantId: fixture.competition.tenantId, NOT: { sourceIdentity: { startsWith: 'jersey:' } } },
          },
          select: { clubId: true, athleteId: true, shirtNumber: true, athlete: { select: { name: true } } },
          distinct: ['athleteId'],
        })
      : [];
    return {
      ...fixture,
      roster: fixture.roster.map(slot => ({
        ...slot,
        identityConflict: identityEvent(slot.athlete, fixtureId)?.action === 'shirt_conflict' ||
          (slot.shirtNumber != null && fixture.roster.some(s => s.id !== slot.id && s.clubId === slot.clubId && s.shirtNumber === slot.shirtNumber)),
        athlete: { ...slot.athlete, identityHistory: undefined },
      })),
      competition: { id: fixture.competition.id, name: fixture.competition.name, tenantId: fixture.competition.tenantId,
        sourceKey: fixture.competition.sourceKey, federation: fixture.competition.federation, origin: fixture.competition.origin },
      assignments: fixture.assignments.map(({ userId, status, user }) => ({ userId, status, user })),
      viewerId: actorId, history: history.map(e => ({ ...e, athleteId: participantIds.get(e.athleteId)! })), highlighted,
      monitored: !coordinator && fixture.competition.sourceKey === COPINHA_KEY ? highlighted : monitors.map(p => localIds.get(p.athleteId)!),
      canUpdateLive: acceptsCoverage(fixture) && ((coordinator && canEdit) || fixture.assignments.some(a => a.userId === actorId && a.status !== 'completed')),
      previous: previous.filter((p) => !fixture.roster.some((slot) => slot.athleteId === p.athleteId || canonicalId(slot.athlete, fixtureId) === p.athleteId)),
      canUseShirt: !fixture.fmfMatchReportId && fixture.assignments.find(a => a.userId === actorId)?.status !== 'completed' &&
        (fixture.competition.sourceKey === COPINHA_KEY || fixture.assignments.some(a => a.userId === actorId) || (coordinator && canEdit)),
      reportUrl, officialReportAvailable: !!reportUrl,
      reportIndex: fixture.competition.sourceKey === COPINHA_KEY ? FPF_REPORTS : null,
      ...broadcast,
      complementary: fixture.competition.sourceKey === COPINHA_KEY && !fixture.assignments.some(a => a.userId === actorId),
      myReplay: assignmentMode(fixture.assignments.find(a => a.userId === actorId)?.history ?? null).replay,
      myStatus: fixture.assignments.find((row) => row.userId === actorId)?.status ?? null,
      liveExternalFeed: false,
      canCoordinate: coordinator,
      canEditMatch: canEdit,
      ...(canEdit ? this.editorFields(fixture.competition.provenance, fixture.sourceKey) : {}),
      myEvaluations: mine,
      coverage: { home: cover(fixture.homeClubId), away: cover(fixture.awayClubId) },
    };
  }

  async registerCrest(competitionId: string, clubId: string, file: { buffer: Buffer; mimetype: string } | undefined,
    authorized: string, actorId: string, allowed: string[] | null, coordinator: boolean) {
    if (!coordinator || authorized !== 'true') throw new ForbiddenException('Confirme a autorização de uso.');
    const club = await this.prisma.externalCompetitionClub.findFirst({
      where: { id: clubId, competitionId }, include: { competition: { select: { tenantId: true } } },
    });
    if (!club) throw new NotFoundException('Clube não encontrado.');
    this.guard(allowed, club.competition.tenantId);
    const signature = file?.buffer.subarray(0, 8).toString('hex');
    if (!file || !(file.mimetype === 'image/png' && signature === '89504e470d0a1a0a' ||
        file.mimetype === 'image/jpeg' && signature?.startsWith('ffd8ff') ||
        file.mimetype === 'image/webp' && signature?.startsWith('52494646') && file.buffer.toString('ascii', 8, 12) === 'WEBP')) {
      throw new BadRequestException('Use um escudo em PNG, JPEG ou WebP.');
    }
    const { url } = await this.s3.uploadMedia(file.buffer, file.mimetype, 'escudos_competicoes');
    return this.prisma.externalCompetitionClub.update({
      where: { id: club.id, competitionId }, data: { crestUrl: url, crestVerifiedBy: actorId }, select: { crestUrl: true },
    });
  }

  async updateTransmission(fixtureId: string, body: BroadcastEdit, actorId: string, allowed: string[] | null, coordinator: boolean, analysis = false) {
    if (!coordinator) throw new ForbiddenException('Somente a coordenação pode atualizar o link da transmissão.');
    const fixture = await this.prisma.externalCompetitionFixture.findUnique({
      where: { id: fixtureId }, include: { competition: true },
    });
    if (!fixture) throw new NotFoundException('Jogo não encontrado.');
    this.guard(allowed, fixture.competition.tenantId);
    const { competition, sourceKey } = fixture;
    await this.assertMatchEdit(actorId, coordinator, competition);
    const current = resolveFixtureBroadcast(competition.provenance, sourceKey);
    if (body.broadcastVersion !== current.broadcastVersion) {
      throw new ConflictException('A transmissão mudou. Atualize a partida antes de editar o link.');
    }
    if ((body.broadcaster !== undefined && (typeof body.broadcaster !== 'string' || body.broadcaster.length > 200)) ||
        (body.recordingUrl !== undefined && (competition.sourceKey !== COPINHA_KEY || typeof body.recordingUrl !== 'string')) ||
        (body.transmissionUrl !== undefined && typeof body.transmissionUrl !== 'string')) {
      throw new BadRequestException('Confira a emissora e o link da transmissão.');
    }
    if (competition.sourceKey !== COPINHA_KEY && [body.live, body.recordingState, body.expiresAt, body.analysisVideoId].some(v => v !== undefined)) {
      throw new BadRequestException('Biblioteca disponível apenas na Copinha.');
    }
    if (body.recordingState === 'internal' && !body.analysisVideoId && !current.archiveAvailable && !current.uploadedArchive) {
      throw new BadRequestException('Selecione novamente o vídeo privado autorizado.');
    }
    if ((body.analysisVideoId !== undefined || body.recordingState === 'internal' || body.recordingState === 'available' || body.recordingState === 'limited' ||
        !!body.recordingUrl?.trim()) && body.authorized !== true) throw new ForbiddenException('Confirme o uso autorizado.');
    const archive = body.analysisVideoId !== undefined ?
      await this.library.authorizeSource(competition.tenantId, body.analysisVideoId, analysis) : undefined;
    let merged: ReturnType<typeof mergeBroadcastOverride>;
    try {
      merged = mergeBroadcastOverride(competition.provenance, sourceKey, body, actorId, archive);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Link inválido.');
    }
    await this.prisma.externalCompetition.update({
      where: competitionVersion(competition),
      data: { provenance: metadataJson(merged.provenance) },
    }).catch(metadataConflict);
    return merged.broadcast;
  }

  async updateLive(fixtureId: string, body: LiveUpdate, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const game = await this.workspace(fixtureId, actorId, allowed, coordinator);
    if (!game.canUpdateLive) throw new ForbiddenException('Cobertura indisponível.');
    const manualLive = nextCoverage(game, body, actorId);
    const saved = await this.prisma.externalCompetitionFixture.updateMany({
      where: { id: fixtureId, liveVersion: body.version, status: 'scheduled', homeScore: null, awayScore: null,
        ...(!(coordinator && game.canEditMatch) ? { assignments: { some: { userId: actorId, status: { not: 'completed' } } } } : {}) },
      data: { manualLive, liveVersion: { increment: 1 } },
    });
    if (!saved.count) throw new ConflictException('Atualize a partida e confira a cobertura antes de repetir.');
    return { version: body.version + 1 };
  }

  async reconcileFpf(fixtureId: string, body: FpfReview, actorId: string, allowed: string[] | null, coordinator: boolean) {
    if (!coordinator || body.confirm !== true) throw new ForbiddenException('Confirmação da coordenação obrigatória.');
    const url = URL.canParse(body.reportUrl) ? new URL(body.reportUrl) : null;
    if (!url || url.protocol !== 'https:' || !/^(www\.)?futebolpaulista\.com\.br$/.test(url.hostname) ||
        url.username || url.password || url.port || url.pathname === '/' || url.href === TABLE_URL || /^\/Competicoes\/(Tabela|Sumulas)\.aspx$/i.test(url.pathname)) {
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
      await this.assertMatchEdit(actorId, coordinator, fixture.competition, tx);
      await lockFixture(tx, fixtureId);
      const base = metadataObject(provenance);
      const reports = metadataObject(base.reports);
      const before = metadataObject(reports[fixture.sourceKey]);
      const manual = fixture.manualLive as Coverage | null;
      const home = fixture.homeScore ?? manual?.home;
      const away = fixture.awayScore ?? manual?.away;
      const conflict = result && home != null && (home !== body.homeScore || away !== body.awayScore);
      const at = new Date().toISOString();
      if (!player && before.url === url.href && fixture.status === 'finished' &&
          fixture.homeScore === body.homeScore && fixture.awayScore === body.awayScore) return { confirmed: true };
      if (player) {
        if (typeof player.registrationId !== 'string' || !player.registrationId.trim() ||
            !['starter', 'substitute'].includes(player.role)) throw new BadRequestException('Confira registro e participação.');
        const identified = await identifyShirt(tx, fixture, {
          athleteId: player.athleteId, registrationId: player.registrationId, role: player.role,
          name: player.name, clubId: player.clubId, shirtNumber: player.shirtNumber, resolveConflict: body.resolveConflict,
        }, actorId, url.href);
        if (identified.unchanged && before.url === url.href && (!result || (home === body.homeScore && away === body.awayScore))) {
          return { confirmed: true };
        }
        if (identified.conflict) {
          if (body.reviewedVersion !== fixture.liveVersion) throw new ConflictException('Atualize a súmula.');
          return { confirmed: false, conflict: true };
        }
      }
      if (body.reviewedVersion !== fixture.liveVersion ||
          ((conflict || (before?.url && before.url !== url.href)) && body.resolveConflict !== true)) {
        throw new ConflictException('Confira os dados divergentes e a versão da partida.');
      }
      await tx.externalCompetitionFixture.update({
        where: { id: fixtureId, liveVersion: fixture.liveVersion },
        data: {
          liveVersion: { increment: 1 },
          ...(result ? { homeScore: body.homeScore, awayScore: body.awayScore, status: 'finished' } : {}),
        },
      });
      const history = Array.isArray(before?.history) ? before.history : [];
      const entry = { actorId, url: url.href, player: player ?? null, homeScore: body.homeScore ?? null, awayScore: body.awayScore ?? null };
      const last = metadataObject(before.last);
      const lastPlayer = metadataObject(last.player);
      if (last.actorId !== actorId || last.url !== entry.url || last.homeScore !== entry.homeScore ||
        last.awayScore !== entry.awayScore || lastPlayer.athleteId !== player?.athleteId ||
        lastPlayer.role !== player?.role || lastPlayer.shirtNumber !== player?.shirtNumber ||
        lastPlayer.registrationId !== player?.registrationId || lastPlayer.name !== player?.name || lastPlayer.clubId !== player?.clubId) {
        await tx.externalCompetition.update({
          where: competitionVersion(fixture.competition),
          data: { provenance: metadataJson({ ...base, reports: { ...reports, [fixture.sourceKey]: {
            ...before, url: url.href, last: entry, history: [...history, { ...entry, at }],
          } } }) },
        });
      }
      return { confirmed: true };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(metadataConflict);
  }

  async selectShirt(fixtureId: string, input: {
    clubId: string; shirtNumber: number; name?: string; position?: string;
  }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const { clubId, shirtNumber } = input;
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    const position = typeof input.position === 'string' ? input.position.trim() : '';
    if (!clubId || !validShirt(shirtNumber) || name.length > 180 || position.length > 80) {
      throw new BadRequestException('Confira a equipe e a camisa de 1 a 999.');
    }
    // A segunda solicitação lê a escalação já gravada pela primeira, inclusive no modo complementar.
    const result = await this.prisma.$transaction(async tx => {
      await lockFixture(tx, fixtureId);
      const fixture = await tx.externalCompetitionFixture.findUnique({
        where: { id: fixtureId }, include: { competition: true, homeClub: true, awayClub: true,
          assignments: { where: { userId: actorId } } },
      });
      if (!fixture) throw new NotFoundException('Jogo não encontrado.');
      const { competition, assignments: [own] } = fixture;
      const { tenantId, federation } = competition;
      this.guard(allowed, tenantId);
      await assertCompetitionReader(tx, competition, actorId, coordinator, !!own);
      if (!own && competition.sourceKey !== COPINHA_KEY) await this.assertMatchEdit(actorId, coordinator, competition, tx);
      if (own?.status === 'completed' || fixture.fmfMatchReportId) throw new ForbiddenException('Escalação bloqueada.');
      const club = [fixture.homeClub, fixture.awayClub].find(team => team?.id === clubId && team.competitionId === competition.id);
      if (!club) throw new BadRequestException('Equipe fora da partida.');
      const slots = await tx.externalCompetitionRosterEntry.findMany({
        where: { fixtureId, clubId, shirtNumber }, include: { athlete: true },
      });
      const sourceIdentity = jerseyKey(fixtureId, clubId, shirtNumber);
      if (slots.length) {
        const { athlete } = slots[0];
        if (slots.length !== 1 || athlete.tenantId !== tenantId || athlete.federation !== federation ||
            identityEvent(athlete, fixtureId)?.action === 'shirt_conflict') {
          throw new ConflictException('Conflito de identificação. Confira a camisa com a coordenação.');
        }
        const unnamed = athlete.name === jerseyLabel(shirtNumber);
        if (name && !unnamed && !sameName(name, athlete.name)) {
          if (slots[0].provisional && athlete.sourceIdentity === sourceIdentity) {
            const history = Array.isArray(athlete.identityHistory) ? athlete.identityHistory : [];
            await tx.externalCompetitionAthlete.update({ where: { id: athlete.id, tenantId },
              data: { identityHistory: [...history, { action: 'shirt_conflict', actorId, fixtureId, clubId,
                shirtNumber, name, at: new Date().toISOString() }] as Prisma.InputJsonValue } });
          }
          return null;
        }
        if (slots[0].provisional && athlete.sourceIdentity === sourceIdentity && ((name && unnamed) || (position && !athlete.position))) {
          const history = Array.isArray(athlete.identityHistory) ? athlete.identityHistory : [];
          await tx.externalCompetitionAthlete.update({ where: { id: athlete.id, tenantId },
            data: { ...(unnamed && name ? { name } : {}), ...(!athlete.position && position ? { position } : {}),
              identityHistory: [...history, { action: 'shirt_hint', actorId, fixtureId, name, position, at: new Date().toISOString() }] as Prisma.InputJsonValue } });
        }
        return { athleteId: athlete.id };
      }
      const athlete = await tx.externalCompetitionAthlete.create({
        data: { tenantId, federation, sourceIdentity, currentClub: club.name, name: name || jerseyLabel(shirtNumber),
          position: position || null, identityHistory: [{ action: 'shirt_created', at: new Date().toISOString(),
            actorId, fixtureId, clubId, shirtNumber, name, position }] },
      });
      return tx.externalCompetitionRosterEntry.create({
        data: { fixtureId, clubId, athleteId: athlete.id, shirtNumber, role: 'unknown', provisional: true },
        select: { athleteId: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }).catch(metadataConflict);
    if (!result) throw new ConflictException('Camisa em uso por outro nome. Confira a escalação com a coordenação.');
    return result;
  }

  async identities(competitionId: string, actorId: string, allowed: string[] | null, coordinator: boolean, search?: string) {
    const competition = await this.prisma.externalCompetition.findUnique({ where: { id: competitionId } });
    if (!competition || !coordinator) throw new ForbiddenException('Acesso restrito à coordenação.');
    const { tenantId, federation } = competition;
    this.guard(allowed, tenantId);
    await this.assertMatchEdit(actorId, coordinator, competition);
    if (search !== undefined) {
      if (typeof search !== 'string' || search.trim().length < 2) return [];
      const term = search.trim().slice(0, 180);
      return this.prisma.externalCompetitionAthlete.findMany({
        where: { tenantId, federation, NOT: [{ sourceIdentity: { startsWith: 'jersey:' } }, { sourceIdentity: { startsWith: 'src:provisional:' } }],
          OR: [{ name: { contains: term, mode: 'insensitive' } }, { sourceIdentity: { contains: term, mode: 'insensitive' } }] },
        select: { id: true, sourceIdentity: true, name: true, currentClub: true }, orderBy: { name: 'asc' }, take: 40,
      });
    }
    const games = await this.prisma.externalCompetitionFixture.findMany({
      where: { competitionId, roster: { some: { shirtNumber: { not: null } } } }, orderBy: { kickoffAt: 'desc' },
      include: {
        roster: { where: { athlete: { tenantId, federation }, club: { competitionId } }, include: { club: true, athlete: true } },
        evaluations: { where: { athlete: { tenantId } }, select: { athleteId: true, evaluator: { select: { name: true } } } },
      },
    });
    return games.flatMap(game => game.roster.filter(s => s.shirtNumber != null).map(slot => {
      const event = identityEvent(slot.athlete, game.id);
      const duplicate = game.roster.some(s => s.id !== slot.id && s.shirtNumber === slot.shirtNumber && s.clubId === slot.clubId);
      const evaluators = game.evaluations.filter(e => e.athleteId === slot.athleteId).map(e => e.evaluator.name ?? 'Avaliador');
      return {
        fixtureId: game.id, match: [game.dateLabel, game.homeLabel, '×', game.awayLabel, game.matchNumber && '#' + game.matchNumber].filter(Boolean).join(' '),
        clubId: slot.clubId, team: slot.club.name, athleteId: slot.athleteId, name: slot.athlete.name, shirtNumber: slot.shirtNumber,
        evaluators, status: duplicate || event?.action === 'shirt_conflict' ? 'conflict' : slot.provisional ? 'pending' : 'identified',
        duplicate, proposed: event?.action === 'shirt_conflict' ? [event.requestedName || event.name, event.target].filter(Boolean).join(' · ') : null,
      };
    }));
  }

  async identify(fixtureId: string, input: Identification, actorId: string, allowed: string[] | null, coordinator: boolean) {
    if (!coordinator || input.confirm !== true || !input.athleteId) throw new ForbiddenException('Confirmação da coordenação obrigatória.');
    return this.prisma.$transaction(async tx => {
      await lockFixture(tx, fixtureId);
      const fixture = await tx.externalCompetitionFixture.findUnique({ where: { id: fixtureId }, include: { competition: true } });
      if (!fixture || fixture.fmfMatchReportId) throw new BadRequestException('Jogo indisponível para identificação.');
      this.guard(allowed, fixture.competition.tenantId);
      await this.assertMatchEdit(actorId, coordinator, fixture.competition, tx);
      return identifyShirt(tx, fixture, input, actorId);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(metadataConflict);
  }

  async addProvisionalPlayer(fixtureId: string, body: {
    athleteId?: string;
    clubId: string;
    name: string;
    shirtNumber?: number | null;
    role: 'starter' | 'substitute';
    position?: string | null;
  }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const fixture = await this.workspace(fixtureId, actorId, allowed, coordinator);
    const manager = coordinator && fixture.canEditMatch;
    if ((!manager && !fixture.myStatus) || fixture.myStatus === 'completed' || fixture.fmfMatchReportId ||
        (fixture.status === 'finished' && !manager)) throw new ForbiddenException('Escalação bloqueada.');
    const club = [fixture.homeClub, fixture.awayClub].find((item) => item?.id === body.clubId && item.competitionId === fixture.competition.id);
    if (!club || !body.name?.trim() || !['starter', 'substitute'].includes(body.role) ||
      (body.shirtNumber != null && (!Number.isInteger(body.shirtNumber) || body.shirtNumber < 1 || body.shirtNumber > 999))) {
      throw new BadRequestException('Confira a equipe, nome e camisa.');
    }
    return this.prisma.$transaction(async tx => {
      await lockFixture(tx, fixtureId);
      let athleteId = body.athleteId;
      const normalized = body.name.trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR');
      if (athleteId && !fixture.previous.some((p) => p.athleteId === athleteId && p.clubId === club.id)) {
        throw new BadRequestException('Vínculo de atleta inválido.');
      }
      if (!athleteId && fixture.previous.some((p) => p.clubId === club.id && p.athlete.name.trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR') === normalized)) {
        throw new BadRequestException('Selecione o atleta já registrado para a equipe.');
      }
      const current = await tx.externalCompetitionRosterEntry.findMany({
        where: { fixtureId }, include: { athlete: true },
      });
      if (current.some(p => p.athleteId === athleteId || canonicalId(p.athlete, fixtureId) === athleteId || (p.clubId === club.id &&
          (p.athlete.name.trim().replace(/\s+/g, ' ').toLocaleUpperCase('pt-BR') === normalized ||
          (body.shirtNumber != null && p.shirtNumber === body.shirtNumber))))) {
        throw new ConflictException('Atleta ou camisa já consta na lista. Confira o cadastro.');
      }
      if (!athleteId) {
        const { tenantId, federation } = fixture.competition;
        const sourceIdentity = 'src:provisional:' + club.id + ':' + normalized;
        // Conflito de identidade nunca altera a ficha já cadastrada.
        const existing = await tx.externalCompetitionAthlete.findUnique({
          where: { tenantId_federation_sourceIdentity: { tenantId, federation, sourceIdentity } },
        });
        if (existing) throw new ConflictException('Atualize e selecione o atleta já cadastrado.');
        const athlete = await tx.externalCompetitionAthlete.create({
          data: { tenantId, federation, sourceIdentity, name: body.name.trim(), currentClub: club.name, position: body.position?.trim() || null },
        });
        athleteId = athlete.id;
      }
      return tx.externalCompetitionRosterEntry.create({
        data: { fixtureId, athleteId, clubId: club.id, shirtNumber: body.shirtNumber ?? null, role: body.role, provisional: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted }).catch(metadataConflict);
  }

  async addObservation(fixtureId: string, athleteId: string, body: { minute: number; text: string; tenantId: string; viewerId: string }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const workspace = await this.workspace(fixtureId, actorId, allowed, coordinator);
    if (body.viewerId !== actorId || body.tenantId !== workspace.competition.tenantId) {
      throw new ConflictException('O avaliador ou a empresa mudou. Reabra a partida.');
    }
    if (workspace.myStatus === 'completed') throw new BadRequestException('Avaliação já concluída.');
    if (workspace.roster.find(s => s.athleteId === athleteId)?.identityConflict) throw new ConflictException('Confira a camisa com a coordenação.');
    const current = await this.prisma.externalMatchEvaluation.findUnique({
      where: { fixtureId_athleteId_evaluatorUserId: { fixtureId, athleteId, evaluatorUserId: actorId } },
    });
    const roster = await this.prisma.externalCompetitionRosterEntry.findFirst({ where: { fixtureId, athleteId,
      athlete: { tenantId: workspace.competition.tenantId }, club: { competitionId: workspace.competition.id } } });
    if (!roster) throw new BadRequestException('Atleta fora da lista deste jogo.');
    if (!body.text?.trim() || !Number.isInteger(body.minute) || body.minute < 0 || body.minute > 150) {
      throw new BadRequestException('Informe o minuto e a anotação.');
    }
    const history = Array.isArray(current?.observations) ? current.observations : [];
    const observations = appendObservation(history, {
      minute: body.minute,
      text: body.text.trim(),
      at: new Date().toISOString(),
    }) as Prisma.InputJsonValue;
    return this.prisma.$transaction(async tx => {
      if (workspace.myStatus) {
        const claimed = await tx.externalMatchAssignment.updateMany({
          where: { fixtureId, userId: actorId, status: { in: ['pending', 'reopened', 'in_progress'] } },
          data: { status: 'in_progress' },
        });
        if (!claimed.count) throw new ConflictException('Designação alterada. Atualize a partida.');
      }
      return current
        ? tx.externalMatchEvaluation.update({
            where: { id: current.id, updatedAt: current.updatedAt }, data: { observations },
          })
        : tx.externalMatchEvaluation.create({
            data: { fixtureId, athleteId, clubId: roster.clubId, evaluatorUserId: actorId, score: null, observations, status: 'draft',
              ...(workspace.competition.sourceKey === COPINHA_KEY ? { revisions: [originEvent(!workspace.complementary)] } : {}) },
          });
    }).catch(metadataConflict);
  }

  async changeSubstitution(id: string, body: { action: 'request' | 'approve' | 'reject'; reason?: string; requestId?: string },
    actorId: string, allowed: string[] | null, coordinator: boolean) {
    const row = await this.prisma.externalMatchAssignment.findUnique({
      where: { id }, include: { fixture: { select: { competition: { select: { tenantId: true, sourceKey: true } } } } },
    });
    if (!row || row.fixture.competition.sourceKey !== COPINHA_KEY) throw new NotFoundException('Designação não encontrada.');
    this.guard(allowed, row.fixture.competition.tenantId);
    const requesting = body?.action === 'request';
    if (requesting ? actorId !== row.userId : !coordinator) throw new ForbiddenException('Ação indisponível.');
    if (row.status === 'completed') throw new ConflictException('Avaliação já concluída.');
    const prior = substitution(row.history);
    const reason = requesting ? (typeof body.reason === 'string' ? body.reason.trim() : '') : prior?.reason;
    if (requesting) {
      if (prior && prior.state !== 'rejected') throw new ConflictException('Já existe uma solicitação aberta.');
      if (!reason || reason.length > 500) throw new BadRequestException('Informe o motivo em até 500 caracteres.');
    } else if (!['approve', 'reject'].includes(body?.action) || !prior || prior.state !== 'requested' || prior.requestId !== body.requestId) {
      throw new ConflictException('Solicitação alterada. Atualize a cobertura.');
    }
    const event = {
      action: 'substitution', actorId, userId: row.userId, at: new Date().toISOString(),
      state: requesting ? 'requested' : body.action === 'approve' ? 'approved' : 'rejected',
      requestId: requesting ? randomUUID() : prior!.requestId, reason,
    };
    await this.prisma.externalMatchAssignment.update({
      where: { id, userId: row.userId, status: row.status, history: { equals: row.history ?? Prisma.AnyNull } },
      data: { history: [...(Array.isArray(row.history) ? row.history : []), event] },
    }).catch(metadataConflict);
    return { state: event.state };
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
      where: { id: assignment.id, userId: assignment.userId, status: assignment.status, history: { equals: assignment.history ?? Prisma.AnyNull } },
      data: {
        status,
        history: [...history, { at: new Date().toISOString(), actorId, action }],
      },
      select: { id: true, status: true, userId: true, fixtureId: true },
    }).catch(metadataConflict);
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

  async previewMatchEdit(
    fixtureId: string,
    body: MatchEditInput & { expectedVersion?: number },
    actorId: string,
    allowed: string[] | null,
    coordinatorModule: boolean,
  ) {
    const fixture = await this.prisma.externalCompetitionFixture.findUnique({
      where: { id: fixtureId },
      include: {
        competition: true,
        assignments: { include: { user: { select: { id: true, name: true } } } },
      },
    });
    if (!fixture) throw new NotFoundException('Jogo não encontrado.');
    this.guard(allowed, fixture.competition.tenantId);
    await this.assertMatchEdit(actorId, coordinatorModule, fixture.competition);
    const input = validateMatchEditInput(body);
    const resolve = await this.library.verifiedBroadcasts(fixture.competition.tenantId, fixture.competition.provenance);
    const before = snapshotFromFixture(fixture, fixture.competition.provenance, (key) => resolve(key));
    if (body.broadcastVersion !== resolve(fixture.sourceKey).broadcastVersion) {
      throw new ConflictException('Transmissão alterada. Recarregue a partida.');
    }
    if (input.recordingUrl && before.recordingUrl !== input.recordingUrl && body.recordingAuthorized !== true) {
      throw new ForbiddenException('Confirme a autorização de uso da gravação.');
    }
    const { after, kickoffMs } = buildMatchEditPreview(before, input, fixture.sourceKey, fixture.competition.provenance);
    const current = supervisorMatchFromProvenance(fixture.competition.provenance, fixture.sourceKey);
    const expectedVersion = body.expectedVersion ?? current?.version ?? 0;
    if (expectedVersion !== (current?.version ?? 0)) {
      throw new ConflictException('Outra pessoa atualizou esta partida. Recarregue e tente novamente.');
    }
    const copinha = fixture.competition.sourceKey === COPINHA_KEY;
    const tenantCoaches = await this.prisma.userTenant.findMany({
      where: { tenantId: fixture.competition.tenantId, user: { blocked: false } },
      select: { userId: true, user: { select: { name: true, role: true } } },
    });
    const slots = await liveSlots(this.prisma, [...new Set([
      ...fixture.assignments.map(a => a.userId), ...tenantCoaches.map(c => c.userId),
    ])], { includeLegacyCompleted: true });
    const conflicts = fixture.assignments.map((row) => {
      if (assignmentMode(row.history).replay || row.status === 'completed') return null;
      const issue = conflictsForScheduleChange(slots, fixture.id, row.userId, kickoffMs, copinha);
      if (!issue) return null;
      return { ...issue, userName: row.user.name };
    }).filter((row): row is NonNullable<typeof row> => !!row);
    const assignedIds = new Set(fixture.assignments.map((a) => a.userId));
    const replacementCandidates = tenantCoaches
      .filter((link) => isDashboardRole(link.user.role) && !assignedIds.has(link.userId))
      .map((link) => {
        const issue = conflictsForScheduleChange(slots, fixture.id, link.userId, kickoffMs, copinha);
        return {
          userId: link.userId,
          name: link.user.name,
          available: !issue?.blocking,
          kinds: issue?.kinds ?? [],
        };
      })
      .filter((row) => row.available)
      .slice(0, 12);
    return {
      fixtureId,
      expectedVersion,
      broadcastVersion: resolve(fixture.sourceKey).broadcastVersion,
      before,
      after,
      affectedEvaluators: fixture.assignments.map((a) => ({
        userId: a.userId,
        name: a.user.name,
        status: a.status,
        replay: assignmentMode(a.history).replay,
      })),
      conflicts,
      unresolvedConflicts: conflicts.filter((c) => c.blocking),
      replacementCandidates,
      coverageEditorHref: `/dashboard/futebol/captacao/competicoes/${fixture.competition.id}?tab=coverage&tenantId=${fixture.competition.tenantId}`,
    };
  }

  async applyMatchEdit(
    fixtureId: string,
    body: MatchEditInput & { expectedVersion?: number; confirm?: boolean },
    actorId: string,
    allowed: string[] | null,
    coordinatorModule: boolean,
  ) {
    if (body.confirm !== true) throw new BadRequestException('Confirme a alteração oficial da partida.');
    if (!Number.isSafeInteger(body.expectedVersion)) throw new BadRequestException('Confira a prévia antes de confirmar.');
    const preview = await this.previewMatchEdit(fixtureId, body, actorId, allowed, coordinatorModule);
    const actor = await this.prisma.user.findUnique({ where: { id: actorId }, select: { name: true } });
    const input = validateMatchEditInput(body);
    const kickoffAt = new Date(preview.after.kickoffAt!);
    const nextVersion = preview.expectedVersion + 1;
    const record: SupervisorMatchRecord = {
      locked: true,
      version: nextVersion,
      dateLabel: input.dateLabel,
      timeLabel: input.timeLabel,
      venue: input.venue,
      city: input.city,
      broadcaster: input.broadcaster,
      transmissionUrl: input.transmissionUrl ?? null,
      recordingUrl: input.recordingUrl ?? null,
      status: input.status,
      adminNotes: input.adminNotes ?? null,
      updatedAt: new Date().toISOString(),
      updatedBy: actorId,
      updatedByName: actor?.name ?? null,
    };
    return this.prisma.$transaction(async (tx) => {
      const fixture = await tx.externalCompetitionFixture.findUniqueOrThrow({
        where: { id: fixtureId }, include: { competition: true },
      });
      const { competition, sourceKey } = fixture;
      this.guard(allowed, competition.tenantId);
      await this.assertMatchEdit(actorId, coordinatorModule, competition, tx);
      const current = supervisorMatchFromProvenance(competition.provenance, sourceKey);
      if ((current?.version ?? 0) !== preview.expectedVersion ||
          resolveFixtureBroadcast(competition.provenance, sourceKey).broadcastVersion !== preview.broadcastVersion ||
          (fixture.kickoffAt?.toISOString() ?? null) !== preview.before.kickoffAt ||
          fixture.dateLabel !== preview.before.dateLabel || fixture.timeLabel !== preview.before.timeLabel ||
          fixture.status !== preview.before.status || fixture.venue !== preview.before.venue) {
        throw new ConflictException('Partida alterada. Atualize a prévia.');
      }
      let provenance = applySupervisorMatchToProvenance(competition.provenance, fixture.sourceKey, record, {
        at: record.updatedAt,
        by: actorId,
        byName: actor?.name ?? null,
        before: preview.before,
        after: preview.after,
      });
      provenance = mergeMatchEditBroadcast(provenance, fixture.sourceKey, input, actorId, preview.before);
      await tx.externalCompetition.update({
        where: competitionVersion(competition),
        data: { provenance: metadataJson(provenance) },
      });
      const saved = await tx.externalCompetitionFixture.update({
        where: { id: fixtureId },
        data: {
          dateLabel: input.dateLabel,
          timeLabel: input.timeLabel,
          kickoffAt,
          venue: input.venue,
          status: input.status,
        },
      });
      await notifyScheduleChange(tx, fixture, saved, actorId);
      return { applied: true, fixtureId, version: nextVersion, preview };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 }).catch(metadataConflict);
  }
}
