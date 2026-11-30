import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TenantAccessService } from '../auth/tenant-access.service';
import { parseFpfGroupBulletin } from '../federation/fpf/fpf-group.parser';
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
    const current = existing.find((row) => row.fixtureId === fixtureId);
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
        status: 'pending',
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
      orderBy: { assignedAt: 'desc' },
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
        return { ...row, evaluatedCount: coverage.evaluated, remainingCount: coverage.untouched };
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
    if (own?.status === 'completed' && !coordinator) {
      throw new BadRequestException('A avaliação está concluída. Peça a reabertura.');
    }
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
      await this.prisma.externalMatchAssignment.update({
        where: { id: own.id },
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
    return {
      ...fixture,
      officialReportAvailable: false,
      transmissionUrl: null,
      liveExternalFeed: false,
      canCoordinate: coordinator,
      myEvaluations: mine,
      coverage: { home: cover(fixture.homeClubId), away: cover(fixture.awayClubId) },
    };
  }

  async addProvisionalPlayer(fixtureId: string, body: {
    clubId: string;
    sourceAthleteId: string;
    name: string;
    shirtNumber?: number | null;
    role: 'starter' | 'substitute';
    position?: string | null;
  }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const fixture = await this.workspace(fixtureId, actorId, allowed, coordinator);
    const club = await this.prisma.externalCompetitionClub.findUnique({
      where: { id: body.clubId },
      select: { name: true },
    });
    const athlete = await this.registerAthlete(fixture.competition.tenantId, {
      sourceAthleteId: body.sourceAthleteId,
      name: body.name,
      currentClub: club?.name,
      position: body.position ?? undefined,
    }, allowed);
    return this.prisma.externalCompetitionRosterEntry.upsert({
      where: { fixtureId_athleteId: { fixtureId, athleteId: athlete.id } },
      create: {
        fixtureId,
        clubId: body.clubId,
        athleteId: athlete.id,
        shirtNumber: body.shirtNumber ?? null,
        role: body.role,
        provisional: true,
      },
      update: { shirtNumber: body.shirtNumber ?? null, role: body.role, provisional: true },
    });
  }

  async addObservation(fixtureId: string, athleteId: string, body: { minute: number; text: string }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    await this.workspace(fixtureId, actorId, allowed, coordinator);
    const current = await this.prisma.externalMatchEvaluation.findUnique({
      where: { fixtureId_athleteId_evaluatorUserId: { fixtureId, athleteId, evaluatorUserId: actorId } },
    });
    const roster = await this.prisma.externalCompetitionRosterEntry.findFirst({ where: { fixtureId, athleteId } });
    if (!roster) throw new BadRequestException('Atleta fora da lista deste jogo.');
    const history = Array.isArray(current?.observations) ? current.observations : [];
    const observations = appendObservation(history, {
      minute: body.minute,
      text: body.text.trim(),
      at: new Date().toISOString(),
    }) as Prisma.InputJsonValue;
    if (!current) {
      return this.prisma.externalMatchEvaluation.create({
        data: {
          fixtureId,
          athleteId,
          clubId: roster.clubId,
          evaluatorUserId: actorId,
          score: null,
          observations,
          status: 'draft',
        },
      });
    }
    return this.prisma.externalMatchEvaluation.update({
      where: { id: current.id },
      data: { observations },
    });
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
