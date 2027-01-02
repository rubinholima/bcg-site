import { canonicalId, projectIdentities } from './jersey-identity';
import { competitionVersion, metadataConflict, metadataJson, metadataObject } from './competition-metadata';
import { Prisma, type ExternalCompetition } from '@prisma/client';
import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TenantAccessService } from '../auth/tenant-access.service';
import { ExternalCompetitionService } from './external-competition.service';
import {
  assertCoordinatorCandidate,
  claimSync,
  competitionSourceKey,
  decideCoordinator,
  describeCompetitionReadiness,
  eligibleStaff,
  linkIdentity,
  planBulkAssignment,
  syncPlan,
  withCoordinatorHistory,
} from '../federation/competition-platform.logic';
import { COPINHA_KEY, type ScheduleCorrection } from '../federation/fpf/copinha-2027';
import { isDashboardRole } from '../roles/roles.cache';
import { makeAssignmentNotice, liveSlots, coveragePlan, type CoverageRequest } from './coverage-plan';
import { scheduleConflict } from '../federation/competition-monitor.logic';
import { assertGroupScope, deliverScoutingNotice, groupIndicators, scheduledSyncDecision, selectDueNotices, type GroupFact } from '../federation/competition-intelligence.logic';
import { assertCanManageOpportunity } from '../federation/talent-monitor.logic';

@Injectable()
export class CompetitionPlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantAccessService,
    private readonly competitions: ExternalCompetitionService,
  ) {}

  async internalCompetitions(tenantId: string, allowed: string[] | null) {
    this.tenants.assertCanAccessTenant(allowed, tenantId);
    const rows = await this.prisma.fmfMatchReport.findMany({
      where: { tenantId },
      select: { competition: true, season: true, category: true, externalMatchId: true },
    });
    const grouped = new Map<string, { competition: string; season: number; category: string; matches: number }>();
    for (const row of rows) {
      const key = `${row.season}:${row.competition}:${row.category}`;
      const current = grouped.get(key) ?? { competition: row.competition, season: row.season, category: row.category, matches: 0 };
      current.matches += 1;
      grouped.set(key, current);
    }
    return [...grouped.values()];
  }

  // Não usar upsert aqui: uma criação concorrente não pode receber um histórico calculado sem a linha.
  private activate(existing: ExternalCompetition | null, data: {
    create: Prisma.ExternalCompetitionUncheckedCreateInput;
    update: Prisma.ExternalCompetitionUncheckedUpdateInput;
  }) {
    return existing
      ? this.prisma.externalCompetition.update({ where: competitionVersion(existing), data: data.update }).catch(metadataConflict)
      : this.prisma.externalCompetition.create({ data: data.create }).catch(metadataConflict);
  }

  async enableInternal(body: { tenantId: string; competition: string; season: number; category?: string | null; scope?: string | null; coordinatorUserId?: string | null }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    this.tenants.assertCanAccessTenant(allowed, body.tenantId);
    const sourceKey = competitionSourceKey('internal', String(body.season), body.competition);
    const existing = await this.prisma.externalCompetition.findUnique({ where: { tenantId_sourceKey: { tenantId: body.tenantId, sourceKey } } });
    if (existing) await this.competitions.assertMatchEdit(actorId, coordinator, existing);
    const provided = Object.prototype.hasOwnProperty.call(body, 'coordinatorUserId');
    const decision = decideCoordinator({ provided, value: body.coordinatorUserId, existing: existing?.coordinatorUserId ?? null, operatorId: actorId });
    if (provided && decision.next) await this.assertEligibleCoordinator(decision.next, body.tenantId, allowed);
    const reports = await this.prisma.fmfMatchReport.findMany({
      where: { tenantId: body.tenantId, competition: body.competition, season: body.season },
    });
    const categories = [...new Set(reports.map((report) => report.category).filter(Boolean))];
    const category = categories.length > 1 ? (existing?.category ?? null) : (body.category?.trim() || existing?.category || categories[0] || null);
    const history = decision.changed ? { at: new Date().toISOString(), actorId, previous: existing?.coordinatorUserId ?? null, next: decision.next } : null;
    const competition = await this.activate(existing, {
      create: {
        tenantId: body.tenantId,
        federation: 'fmf',
        sourceKey,
        name: body.competition,
        season: String(body.season),
        origin: 'internal',
        category,
        monitoringScope: body.scope ?? 'both',
        coordinatorUserId: decision.next,
        methodologyNote: 'Monitoramento ligado a jogos já importados da FMF. Notas operacionais não são copiadas.',
        provenance: metadataJson(withCoordinatorHistory({}, history)),
        syncEnabled: false,
      },
      update: {
        origin: 'internal',
        ...(category ? { category } : {}),
        monitoringScope: body.scope ?? 'both',
        ...(decision.changed ? { coordinatorUserId: decision.next, provenance: metadataJson(withCoordinatorHistory(metadataObject(existing?.provenance), history)) } : {}),
      },
    });
    let linked = 0;
    for (const report of reports) {
      await this.prisma.externalCompetitionFixture.upsert({
        where: { competitionId_sourceKey: { competitionId: competition.id, sourceKey: `fmf-report:${report.externalMatchId}` } },
        create: {
          competitionId: competition.id,
          sourceKey: `fmf-report:${report.externalMatchId}`,
          fmfMatchReportId: report.id,
          phase: report.phase ?? 'group',
          dateLabel: report.matchDate.toISOString().slice(0, 10),
          timeLabel: report.kickoffTime,
          homeLabel: report.homeTeam,
          awayLabel: report.awayTeam,
          homeScore: report.homeScore,
          awayScore: report.awayScore,
          status: report.homeScore == null ? 'scheduled' : 'finished',
          sourceUrl: report.sourceUrl,
        },
        update: {
          fmfMatchReportId: report.id,
          homeScore: report.homeScore,
          awayScore: report.awayScore,
        },
      });
      linked += 1;
    }
    return { competitionId: competition.id, linked, createdEvaluations: 0 };
  }

  async createManual(body: { tenantId: string; name: string; season: string; country?: string | null; organizer?: string | null; category?: string | null; teams?: string[]; coordinatorUserId?: string | null }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    this.tenants.assertCanAccessTenant(allowed, body.tenantId);
    const sourceKey = competitionSourceKey('manual', body.season, body.name);
    const existing = await this.prisma.externalCompetition.findUnique({ where: { tenantId_sourceKey: { tenantId: body.tenantId, sourceKey } } });
    if (existing) await this.competitions.assertMatchEdit(actorId, coordinator, existing);
    const provided = Object.prototype.hasOwnProperty.call(body, 'coordinatorUserId');
    const decision = decideCoordinator({ provided, value: body.coordinatorUserId, existing: existing?.coordinatorUserId ?? null, operatorId: actorId });
    if (provided && decision.next) await this.assertEligibleCoordinator(decision.next, body.tenantId, allowed);
    const history = decision.changed ? { at: new Date().toISOString(), actorId, previous: existing?.coordinatorUserId ?? null, next: decision.next } : null;
    const competition = await this.activate(existing, {
      create: {
        tenantId: body.tenantId,
        federation: 'manual',
        sourceKey,
        name: body.name,
        season: body.season,
        origin: 'manual',
        country: body.country ?? null,
        organizer: body.organizer ?? null,
        category: body.category ?? null,
        monitoringScope: 'both',
        coordinatorUserId: decision.next,
        provenance: metadataJson(withCoordinatorHistory({ manual: true, verifiedByFederation: false }, history)),
        syncEnabled: false,
      },
      update: {
        name: body.name,
        category: body.category ?? undefined,
        ...(decision.changed ? { coordinatorUserId: decision.next, provenance: metadataJson(withCoordinatorHistory(metadataObject(existing?.provenance), history)) } : {}),
      },
    });
    for (const team of body.teams ?? []) {
      const clubKey = team.trim().toLowerCase().replace(/\s+/g, '-');
      await this.prisma.externalCompetitionClub.upsert({
        where: { competitionId_sourceKey: { competitionId: competition.id, sourceKey: clubKey } },
        create: { competitionId: competition.id, sourceKey: clubKey, name: team.trim(), state: null },
        update: { name: team.trim() },
      });
    }
    return { competitionId: competition.id, manual: true, verifiedByFederation: false };
  }

  async linkAthlete(body: { athleteId: string; playerId: string; confirmed: boolean }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    const athlete = await this.prisma.externalCompetitionAthlete.findUnique({ where: { id: body.athleteId } });
    const player = await this.prisma.player.findUnique({ where: { id: body.playerId } });
    if (!athlete || !player) throw new BadRequestException('Atleta não encontrado.');
    this.tenants.assertCanAccessTenant(allowed, athlete.tenantId);
    this.tenants.assertCanAccessTenant(allowed, player.tenantId);
    if (canonicalId(athlete) !== athlete.id || athlete.tenantId !== player.tenantId) throw new BadRequestException('Confira a identidade e o clube do atleta.');
    try {
      linkIdentity({ sameSource: false, nameSimilar: athlete.name.trim().toLowerCase() === player.name.trim().toLowerCase(), confirmed: body.confirmed });
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Vínculo recusado.');
    }
    const history = Array.isArray(athlete.identityHistory) ? athlete.identityHistory : [];
    return this.prisma.externalCompetitionAthlete.update({
      where: { id: athlete.id, tenantId: athlete.tenantId, updatedAt: athlete.updatedAt },
      data: {
        playerId: player.id,
        identityHistory: [...history, { at: new Date().toISOString(), actorId, playerId: player.id, sourceIdentity: athlete.sourceIdentity }] as Prisma.InputJsonValue,
      },
    });
  }

  async selectors(tenantId: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    this.tenants.assertCanAccessTenant(allowed, tenantId);
    const links = await this.prisma.userTenant.findMany({
      where: { tenantId },
      include: { user: { select: { id: true, name: true, role: true, blocked: true } }, tenant: { select: { name: true } } },
    });
    const coaches = eligibleStaff(links.map((link) => ({
      id: link.user.id,
      name: link.user.name ?? 'Sem nome',
      role: link.user.role ?? 'usuario',
      blocked: link.user.blocked,
      tenantName: link.tenant.name,
    })));
    const fixtures = await this.prisma.externalCompetitionFixture.findMany({
      where: { competition: { tenantId }, status: { not: 'pending_teams' } },
      select: {
        id: true, homeLabel: true, awayLabel: true, dateLabel: true, timeLabel: true, venue: true, status: true,
        competition: { select: { name: true, category: true, season: true } },
        homeClub: { select: { name: true } }, awayClub: { select: { name: true } },
      },
      orderBy: [{ dateLabel: 'asc' }, { timeLabel: 'asc' }],
    });
    return {
      coaches,
      evaluators: coaches.filter(c => isDashboardRole(links.find(link => link.user.id === c.id)?.user.role)),
      matches: fixtures.map((fixture) => ({
        id: fixture.id,
        label: `${fixture.competition.name} · ${fixture.competition.season} · ${fixture.homeClub?.name ?? fixture.homeLabel ?? 'A definir'} x ${fixture.awayClub?.name ?? fixture.awayLabel ?? 'A definir'} · ${fixture.dateLabel ?? 'Data não publicada'} ${fixture.timeLabel ?? ''} · ${fixture.venue ?? 'Local não publicado'} · ${fixture.status}`,
      })),
    };
  }

  async dashboard(tenantId: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    this.tenants.assertCanAccessTenant(allowed, tenantId);
    const competitions = await this.prisma.externalCompetition.findMany({
      where: { tenantId },
      include: { _count: { select: { clubs: true, groups: true, fixtures: true } }, fixtures: { include: { assignments: true, evaluations: true, roster: true } } },
    });
    const monitors = await this.prisma.talentMonitor.count({ where: { tenantId, status: 'active' } });
    return {
      tenantId,
      competitions: competitions.length,
      internal: competitions.filter((item) => item.origin === 'internal').length,
      external: competitions.filter((item) => item.origin === 'external').length,
      manual: competitions.filter((item) => item.origin === 'manual').length,
      fixtures: competitions.reduce((sum, item) => sum + item._count.fixtures, 0),
      monitoredTalents: monitors,
      readiness: competitions.map((item) => {
        const evaluations = item.fixtures.reduce((sum, fixture) => sum + fixture.evaluations.length, 0);
        const readiness = describeCompetitionReadiness({
          monitoringScope: item.monitoringScope,
          coordinatorUserId: item.coordinatorUserId,
          fixtures: item._count.fixtures,
          evaluations,
          syncEnabled: item.syncEnabled,
        });
        return {
          id: item.id,
          name: item.name,
          season: item.season,
          origin: item.origin,
          federation: item.federation,
          teams: item._count.clubs,
          groups: item._count.groups,
          fixtures: item._count.fixtures,
          reports: item.fixtures.filter((fixture) => fixture.fmfMatchReportId || fixture.homeScore != null).length,
          lineups: item.fixtures.filter((fixture) => fixture.roster.some((slot) => slot.provisional === false)).length,
          unassigned: item.fixtures.filter((fixture) => fixture.assignments.length === 0).length,
          evaluations,
          lastSyncStatus: item.lastSyncStatus,
          lastSyncError: item.lastSyncError,
          sourceKey: item.sourceKey,
          lineupsPending: item.federation === 'fpf' && item.fixtures.every((fixture) => fixture.roster.every((slot) => slot.provisional !== false)),
          limitation: item.federation === 'fpf' && item._count.fixtures === 0 ? 'Tabela ainda não importada. Confira a prévia da sincronização.' : null,
          syncEnabled: item.syncEnabled,
          fixturesPending: item._count.fixtures === 0,
          monitoringStatus: readiness.monitoringStatus,
          coordinatorStatus: readiness.coordinatorStatus,
          pendingCoordinator: readiness.pendingCoordinator,
          technicalFailure: readiness.technicalFailure,
        };
      }),
    };
  }

  async coveragePlan(id: string, body: CoverageRequest, actorId: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    return this.prisma.$transaction(tx => coveragePlan(tx, id, actorId, body,
      tenantId => this.tenants.assertCanAccessTenant(allowed, tenantId)),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 }).catch(metadataConflict);
  }

  async bulkAssign(body: { fixtureIds: string[]; userIds: string[]; confirm: boolean }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    const fixtureIds = [...new Set(body.fixtureIds)];
    const userIds = [...new Set(body.userIds)];
    if (!fixtureIds.length || !userIds.length) throw new BadRequestException('Selecione jogos e avaliadores.');
    return this.prisma.$transaction(async tx => {
      const existing = await tx.externalMatchAssignment.findMany({
        where: { userId: { in: userIds }, fixtureId: { in: fixtureIds } },
        select: { userId: true, fixtureId: true },
      });
      const conflicts: string[] = [];
      const pending: Prisma.ExternalMatchAssignmentCreateManyInput[] = [];
      const at = new Date().toISOString();
      const slots = await liveSlots(tx, userIds, { includeLegacyCompleted: true });
      const fixtures = await tx.externalCompetitionFixture.findMany({
        where: { id: { in: fixtureIds } }, include: { competition: { select: { tenantId: true, sourceKey: true } } },
      });
      if (fixtures.length !== fixtureIds.length) throw new BadRequestException('Jogo não encontrado.');
      for (const tenantId of new Set(fixtures.map((item) => item.competition.tenantId))) {
        this.tenants.assertCanAccessTenant(allowed, tenantId);
        const eligible = await tx.userTenant.count({
          where: { tenantId, userId: { in: userIds }, user: { blocked: false } },
        });
        if (eligible !== userIds.length) throw new BadRequestException('Avaliador indisponível para o clube.');
      }
      for (const fixture of fixtures) {
        for (const userId of userIds) {
          if (existing.some((row) => row.userId === userId && row.fixtureId === fixture.id)) continue;
          const slot = { userId, fixtureId: fixture.id, copinha: fixture.competition.sourceKey === COPINHA_KEY, kickoffMs: fixture.kickoffAt?.getTime() ?? null };
          if (scheduleConflict(slots, slot)) conflicts.push(userId + ':' + fixture.id);
          slots.push(slot);
          pending.push({
            userId, fixtureId: fixture.id, history: [{ at, actorId, action: 'assigned' }],
            notice: makeAssignmentNotice(fixture, userId, null),
          });
        }
      }
      try {
        planBulkAssignment({ confirm: body.confirm, coordinator, conflicts });
      } catch (error) {
        throw new BadRequestException(error instanceof Error ? error.message : 'Designação recusada.');
      }
      if (pending.length) await tx.externalMatchAssignment.createMany({ data: pending });
      return { created: pending.length, notifications: 0 };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 15000 }).catch(metadataConflict);
  }

  async dailyPlan(tenantId: string, date: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    this.tenants.assertCanAccessTenant(allowed, tenantId);
    const fixtures = await this.prisma.externalCompetitionFixture.findMany({
      where: { dateLabel: date, competition: { tenantId } },
      include: { competition: true, assignments: true, homeClub: true, awayClub: true },
      orderBy: { timeLabel: 'asc' },
    });
    return {
      date,
      matches: fixtures.map((fixture) => ({
        id: fixture.id,
        competition: fixture.competition.name,
        season: fixture.competition.season,
        category: fixture.competition.category,
        home: fixture.homeClub?.name ?? fixture.homeLabel,
        away: fixture.awayClub?.name ?? fixture.awayLabel,
        time: fixture.timeLabel,
        venue: fixture.venue,
        status: fixture.status,
        evaluators: fixture.assignments.length,
        unassigned: fixture.assignments.length === 0,
      })),
      unassigned: fixtures.filter((fixture) => fixture.assignments.length === 0).length,
    };
  }

  async group(input: { tenantId?: string; tenantIds?: string }, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    const requested = (input.tenantIds ?? input.tenantId ?? '').split(',').map((item) => item.trim()).filter(Boolean);
    const scope = allowed === null
      ? requested.length ? requested : (await this.prisma.externalCompetition.findMany({ distinct: ['tenantId'], select: { tenantId: true } })).map((item) => item.tenantId)
      : requested.length ? requested : allowed;
    try {
      assertGroupScope(allowed, scope);
    } catch (error) {
      throw new ForbiddenException(error instanceof Error ? error.message : 'Acesso recusado.');
    }
    const competitions = await this.prisma.externalCompetition.findMany({
      where: { tenantId: { in: scope } },
      include: { fixtures: { include: { assignments: true, evaluations: true, roster: { include: { athlete: true } } } }, tenant: { select: { id: true, name: true } } },
    });
    await projectIdentities(this.prisma, competitions);
    const monitors = await this.prisma.talentMonitor.findMany({
      where: { tenantId: { in: scope }, status: 'active' },
      include: { interests: true, tasks: true },
    });
    const facts: GroupFact[] = [];
    for (const competition of competitions) {
      for (const fixture of competition.fixtures) {
        const key = fixture.fmfMatchReportId ? `fmf:${fixture.fmfMatchReportId}` : fixture.sourceKey;
        const evaluatedAthletes = new Set(fixture.evaluations.filter((item) => item.score != null).map((item) => item.athleteId));
        if (!fixture.roster.length) {
          facts.push({ tenantId: competition.tenantId, competitionId: competition.id, origin: competition.origin, fixtureKey: key, assigned: fixture.assignments.length > 0, evaluated: evaluatedAthletes.size > 0, athleteId: null, internal: false, average: null, monitored: false, interests: [], secondPending: false, taskOverdue: false });
        }
        for (const slot of fixture.roster) {
          const scores = fixture.evaluations.filter((item) => item.athleteId === slot.athleteId && item.score != null).map((item) => item.score as number);
          const monitor = monitors.find((item) => item.athleteId === slot.athleteId);
          facts.push({
            tenantId: competition.tenantId,
            competitionId: competition.id,
            origin: competition.origin,
            fixtureKey: key,
            assigned: fixture.assignments.length > 0,
            evaluated: scores.length > 0,
            athleteId: slot.athleteId,
            internal: Boolean(slot.athlete.playerId),
            average: scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null,
            monitored: Boolean(monitor),
            interests: monitor?.interests.map((item) => item.kind) ?? [],
            secondPending: fixture.assignments.some((item) => item.targetAthleteId === slot.athleteId && item.status !== 'completed'),
            taskOverdue: monitor?.tasks.some((task) => task.status !== 'concluida' && task.deadlineAt != null && task.deadlineAt.getTime() < Date.now()) ?? false,
          });
        }
      }
    }
    const indicators = groupIndicators(facts);
    const base = `/dashboard/futebol/captacao/competicoes`;
    const tenant = scope[0] ?? '';
    return {
      tenants: [...new Map(competitions.map((item) => [item.tenant.id, item.tenant.name])).entries()].map(([id, name]) => ({ id, name })),
      indicators,
      links: {
        competitions: `${base}?tenantId=${tenant}`,
        above7: `${base}/ranking?tenantId=${tenant}&band=above_7`,
        from5to7: `${base}/ranking?tenantId=${tenant}&band=from_5_to_7`,
        below5: `${base}/ranking?tenantId=${tenant}&band=below_5`,
        monitored: `/dashboard/futebol/captacao/monitorados?tenantId=${tenant}`,
        recruitment: `/dashboard/futebol/captacao/monitorados?tenantId=${tenant}&interest=captacao_bcg`,
        representation: `/dashboard/futebol/captacao/monitorados?tenantId=${tenant}&interest=agenciamento`,
        unassigned: `${base}?tenantId=${tenant}`,
      },
    };
  }

  async runScheduled(now = new Date()) {
    const environmentEnabled = process.env.SCOUTING_SYNC_ENABLED === '1';
    if (!environmentEnabled) return { executed: 0, scheduled: false, notices: 0 };
    const due = await this.prisma.externalCompetition.findMany({ where: { syncEnabled: true } });
    let executed = 0;
    for (const competition of due) {
      const decision = scheduledSyncDecision({
        environmentEnabled,
        syncEnabled: competition.syncEnabled,
        nextSyncAtMs: competition.nextSyncAt?.getTime() ?? null,
        lockUntilMs: competition.syncLockUntil?.getTime() ?? null,
        nowMs: now.getTime(),
        failed: Boolean(competition.lastSyncError),
        intervalHours: competition.syncIntervalHours ?? 24,
      });
      if (!decision.run) continue;
      if (competition.sourceKey === COPINHA_KEY) {
        try {
          await this.competitions.syncCopinha(competition.id, [competition.tenantId], undefined, now);
          executed++;
        } catch (error) {
          await this.prisma.externalCompetition.updateMany({
            where: { id: competition.id, updatedAt: competition.updatedAt },
            data: { lastSyncStatus: 'rejected', lastSyncError: error instanceof BadRequestException ? error.message : 'Falha na sincronização FPF.',
              nextSyncAt: new Date(decision.nextSyncAtMs) },
          });
        }
        continue;
      }
      const fixtures = await this.prisma.externalCompetitionFixture.count({ where: { competitionId: competition.id } });
      await this.prisma.externalCompetition.update({
        where: { id: competition.id },
        data: {
          syncLockUntil: new Date(now.getTime() + 60_000),
          lastSyncAt: now,
          lastSyncStatus: 'incremental',
          lastSyncError: null,
          nextSyncAt: new Date(decision.nextSyncAtMs),
        },
      });
      executed += fixtures >= 0 ? 1 : 0;
    }
    const assignments = await this.prisma.externalMatchAssignment.findMany({ include: { fixture: true } });
    const tasks = await this.prisma.talentTask.findMany();
    const notices = selectDueNotices([
      ...assignments.map((item) => ({ recipientUserId: item.userId, kind: item.targetAthleteId ? 'second-evaluation' : 'upcoming-assignment', subjectId: item.fixtureId, dueMs: item.deadlineAt?.getTime() ?? item.fixture.kickoffAt?.getTime() ?? null, open: item.status !== 'completed' })),
      ...tasks.map((item) => ({ recipientUserId: item.assigneeUserId ?? '', kind: 'task-deadline', subjectId: item.id, dueMs: item.deadlineAt?.getTime() ?? null, open: item.status !== 'concluida' })),
    ].filter((item) => item.recipientUserId), now.getTime(), []);
    return { executed, scheduled: true, notices: notices.filter((item) => item.delivered).length };
  }

  noticeFor(input: { recipientUserId: string; kind: string; subjectId: string; alreadySent?: string[] }) {
    return deliverScoutingNotice({ ...input, alreadySent: input.alreadySent ?? [], inApp: true, email: false, transport: 'mock' });
  }

  async manualSync(competitionId: string, allowed: string[] | null, coordinator: boolean, actorId: string, token?: string, correction?: ScheduleCorrection) {
    this.guard(coordinator);
    const competition = await this.prisma.externalCompetition.findUnique({ where: { id: competitionId } });
    if (!competition) throw new BadRequestException('Competição não encontrada.');
    this.tenants.assertCanAccessTenant(allowed, competition.tenantId);
    await this.competitions.assertMatchEdit(actorId, coordinator, competition);
    if (competition.sourceKey === COPINHA_KEY) {
      return this.competitions.syncCopinha(competitionId, allowed, token, undefined, correction, actorId);
    }
    try {
      syncPlan({ enabled: competition.syncEnabled, manual: true });
      claimSync({ lockUntilMs: competition.syncLockUntil?.getTime() ?? null, nowMs: Date.now() });
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Sincronização recusada.');
    }
    await this.prisma.externalCompetition.update({
      where: { id: competition.id },
      data: {
        syncLockUntil: new Date(Date.now() + 60_000),
        lastSyncAt: new Date(),
        lastSyncStatus: competition.federation === 'fpf' ? 'manual' : 'vinculo-local',
        nextSyncAt: null,
        syncEnabled: false,
      },
    });
    return { scheduled: false, syncEnabled: false, mode: 'manual' };
  }

  async setCoordinator(competitionId: string, coordinatorUserId: string | null, actorId: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    const competition = await this.prisma.externalCompetition.findUnique({ where: { id: competitionId } });
    if (!competition) throw new BadRequestException('Competição não encontrada.');
    this.tenants.assertCanAccessTenant(allowed, competition.tenantId);
    await this.competitions.assertMatchEdit(actorId, coordinator, competition);
    const decision = decideCoordinator({ provided: true, value: coordinatorUserId, existing: competition.coordinatorUserId, operatorId: actorId });
    if (decision.next) await this.assertEligibleCoordinator(decision.next, competition.tenantId, allowed);
    if (!decision.changed) return { competitionId, coordinatorUserId: decision.next, changed: false };
    const history = { at: new Date().toISOString(), actorId, previous: competition.coordinatorUserId, next: decision.next };
    await this.prisma.externalCompetition.update({
      where: competitionVersion(competition),
      data: {
        coordinatorUserId: decision.next,
        provenance: metadataJson(withCoordinatorHistory(metadataObject(competition.provenance), history)),
      },
    }).catch(metadataConflict);
    return { competitionId, coordinatorUserId: decision.next, changed: true };
  }

  private async assertEligibleCoordinator(userId: string, tenantId: string, allowed: string[] | null) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { blocked: true, userTenants: { select: { tenantId: true } } },
    });
    try {
      assertCoordinatorCandidate({
        user: user ? { blocked: user.blocked, tenantIds: user.userTenants.map((link) => link.tenantId) } : null,
        competitionTenantId: tenantId,
        allowedTenantIds: allowed,
      });
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Coordenador recusado.');
    }
  }

  private guard(coordinator: boolean) {
    try {
      assertCanManageOpportunity(coordinator);
    } catch {
      throw new ForbiddenException('Recurso restrito à coordenação.');
    }
  }
}
