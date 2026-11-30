import { Prisma } from '@prisma/client';
import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TenantAccessService } from '../auth/tenant-access.service';
import { ExternalCompetitionService } from './external-competition.service';
import {
  claimSync,
  competitionSourceKey,
  eligibleStaff,
  linkIdentity,
  notificationPlan,
  planBulkAssignment,
  syncPlan,
} from '../federation/competition-platform.logic';
import { scheduleConflict } from '../federation/competition-monitor.logic';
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

  async enableInternal(body: { tenantId: string; competition: string; season: number; category?: string | null; scope?: string | null; coordinatorUserId?: string | null }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    this.tenants.assertCanAccessTenant(allowed, body.tenantId);
    const sourceKey = competitionSourceKey('internal', String(body.season), body.competition);
    const competition = await this.prisma.externalCompetition.upsert({
      where: { tenantId_sourceKey: { tenantId: body.tenantId, sourceKey } },
      create: {
        tenantId: body.tenantId,
        federation: 'fmf',
        sourceKey,
        name: body.competition,
        season: String(body.season),
        origin: 'internal',
        category: body.category ?? null,
        monitoringScope: body.scope ?? 'both',
        coordinatorUserId: body.coordinatorUserId ?? actorId,
        methodologyNote: 'Monitoramento ligado a jogos já importados da FMF. Notas operacionais não são copiadas.',
        syncEnabled: false,
      },
      update: {
        origin: 'internal',
        category: body.category ?? undefined,
        monitoringScope: body.scope ?? 'both',
        coordinatorUserId: body.coordinatorUserId ?? actorId,
      },
    });
    const reports = await this.prisma.fmfMatchReport.findMany({
      where: { tenantId: body.tenantId, competition: body.competition, season: body.season, ...(body.category ? { category: body.category } : {}) },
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

  async createManual(body: { tenantId: string; name: string; season: string; country?: string | null; organizer?: string | null; category?: string | null; teams?: string[] }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    this.tenants.assertCanAccessTenant(allowed, body.tenantId);
    const sourceKey = competitionSourceKey('manual', body.season, body.name);
    const competition = await this.prisma.externalCompetition.upsert({
      where: { tenantId_sourceKey: { tenantId: body.tenantId, sourceKey } },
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
        coordinatorUserId: actorId,
        provenance: { manual: true, verifiedByFederation: false },
        syncEnabled: false,
      },
      update: { name: body.name, category: body.category ?? undefined },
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
    try {
      linkIdentity({ sameSource: false, nameSimilar: athlete.name.trim().toLowerCase() === player.name.trim().toLowerCase(), confirmed: body.confirmed });
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Vínculo recusado.');
    }
    const history = Array.isArray(athlete.identityHistory) ? athlete.identityHistory : [];
    return this.prisma.externalCompetitionAthlete.update({
      where: { id: athlete.id },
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
      include: { competition: true, homeClub: true, awayClub: true },
      orderBy: { dateLabel: 'asc' },
      take: 200,
    });
    return {
      coaches,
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
      include: { _count: { select: { clubs: true, groups: true, fixtures: true } }, fixtures: { include: { assignments: true, evaluations: true } } },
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
      readiness: competitions.map((item) => ({
        id: item.id,
        name: item.name,
        season: item.season,
        origin: item.origin,
        federation: item.federation,
        teams: item._count.clubs,
        groups: item._count.groups,
        fixtures: item._count.fixtures,
        reports: item.fixtures.filter((fixture) => fixture.fmfMatchReportId || fixture.homeScore != null).length,
        unassigned: item.fixtures.filter((fixture) => fixture.assignments.length === 0).length,
        evaluations: item.fixtures.reduce((sum, fixture) => sum + fixture.evaluations.length, 0),
        lastSyncStatus: item.lastSyncStatus,
        lastSyncError: item.lastSyncError,
        syncEnabled: item.syncEnabled,
        fixturesPending: item._count.fixtures === 0,
      })),
    };
  }

  async bulkAssign(body: { fixtureIds: string[]; userIds: string[]; confirm: boolean }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const existing = await this.prisma.externalMatchAssignment.findMany({
      where: { userId: { in: body.userIds } },
      include: { fixture: true },
    });
    const conflicts: string[] = [];
    for (const fixtureId of body.fixtureIds) {
      const fixture = await this.prisma.externalCompetitionFixture.findUnique({ where: { id: fixtureId }, include: { competition: true } });
      if (!fixture) continue;
      this.tenants.assertCanAccessTenant(allowed, fixture.competition.tenantId);
      for (const userId of body.userIds) {
        const conflict = scheduleConflict(
          existing.map((row) => ({ userId: row.userId, fixtureId: row.fixtureId, kickoffMs: row.fixture.kickoffAt?.getTime() ?? null })),
          { userId, fixtureId, kickoffMs: fixture.kickoffAt?.getTime() ?? null },
        );
        if (conflict) conflicts.push(`${userId}:${fixtureId}`);
      }
    }
    try {
      planBulkAssignment({ confirm: body.confirm, coordinator, conflicts });
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Designação recusada.');
    }
    let created = 0;
    for (const fixtureId of body.fixtureIds) {
      for (const userId of body.userIds) {
        const current = await this.prisma.externalMatchAssignment.findUnique({
          where: { fixtureId_userId: { fixtureId, userId } },
        });
        if (current) continue;
        await this.competitions.assign(fixtureId, { userId, deadlineAt: null }, actorId, allowed);
        created += 1;
      }
    }
    return { created, notifications: 0 };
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

  async planNotice(body: { recipientUserId: string; kind: string; subjectId: string; alreadySent?: string[] }) {
    return notificationPlan({ ...body, alreadySent: body.alreadySent ?? [] });
  }

  async manualSync(competitionId: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    const competition = await this.prisma.externalCompetition.findUnique({ where: { id: competitionId } });
    if (!competition) throw new BadRequestException('Competição não encontrada.');
    this.tenants.assertCanAccessTenant(allowed, competition.tenantId);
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

  private guard(coordinator: boolean) {
    try {
      assertCanManageOpportunity(coordinator);
    } catch {
      throw new ForbiddenException('Recurso restrito à coordenação.');
    }
  }
}
