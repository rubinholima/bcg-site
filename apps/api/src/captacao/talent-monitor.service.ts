import { canonicalId, identityEvent, linkedParticipants, lockFixture, provisionalKey } from './jersey-identity';
import { assessmentKind } from './copinha-access';
import { liveSlots } from './coverage-plan';
import { scheduleConflict } from '../federation/competition-monitor.logic';
import { COPINHA_KEY } from '../federation/fpf/copinha-2027';
import { metadataConflict } from './competition-metadata';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { deliverScoutingNotice } from '../federation/competition-intelligence.logic';
import * as XLSX from 'xlsx';
import { PrismaService } from '../prisma/prisma.service';
import { TenantAccessService } from '../auth/tenant-access.service';
import { ExternalCompetitionService } from './external-competition.service';
import { aggregateAthletes, type RankingMark } from '../federation/competition-ranking.logic';
import {
  appendHistory,
  assertCanManageOpportunity,
  assertTransition,
  countInterests,
  filterMonitors,
  handoffPlan,
  participationState,
  planMonitor,
} from '../federation/talent-monitor.logic';

type MonitorQuery = {
  tenantId?: string;
  stage?: string;
  interest?: string;
  priority?: string;
  coordinatorUserId?: string;
  overdue?: string;
  name?: string;
  athleteId?: string;
};

@Injectable()
export class TalentMonitorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenants: TenantAccessService,
    private readonly competitions: ExternalCompetitionService,
  ) {}

  async list(query: MonitorQuery, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    if (!query.tenantId) throw new BadRequestException('Informe o clube.');
    this.tenants.assertCanAccessTenant(allowed, query.tenantId);
    const monitors = await this.prisma.talentMonitor.findMany({
      where: { tenantId: query.tenantId, athlete: { tenantId: query.tenantId }, status: 'active', ...(query.athleteId ? { athleteId: query.athleteId } : {}) },
      include: { athlete: true, interests: true, tasks: true },
      orderBy: { updatedAt: 'desc' },
    });
    const preliminary = monitors.filter(row => row.stage === 'preliminar').map(row => ({
      id: row.id, name: row.athlete.name, club: row.athlete.currentClub,
      reasons: Array.isArray(row.history) ? row.history.flatMap(h => h && typeof h === 'object' && !Array.isArray(h) &&
        h.action === 'highlight' && typeof h.reason === 'string' ? [h.reason] : []) : [],
      fixtureId: Array.isArray(row.history) ? row.history.flatMap(h => h && typeof h === 'object' && !Array.isArray(h) &&
        h.action === 'highlight' && typeof h.fixtureId === 'string' ? [h.fixtureId] : [])[0] : null,
    }));
    const identified = monitors.filter(row => row.stage !== 'preliminar');
    const ratings = await this.ratings(query.tenantId, identified.map((row) => row.athleteId));
    const now = Date.now();
    const shaped = identified.map((row) => this.shape(row, ratings.get(row.athleteId), now));
    const rows = filterMonitors(shaped, {
      stage: query.stage || null,
      interest: query.interest || null,
      priority: query.priority || null,
      coordinatorUserId: query.coordinatorUserId || null,
      overdue: query.overdue === '1',
      name: query.name || null,
    });
    const interests = countInterests(rows.map((row) => ({ athleteId: row.athleteId, kinds: row.kinds })));
    return {
      rows, preliminary,
      metrics: {
        monitored: rows.length,
        identified: rows.filter((row) => row.stage === 'identificado').length,
        secondEvaluation: rows.filter((row) => row.stage === 'segunda_avaliacao').length,
        review: rows.filter((row) => row.stage === 'analise').length,
        forwarded: rows.filter((row) => row.stage === 'encaminhado').length,
        overdue: rows.filter((row) => row.overdue).length,
        ...interests,
      },
      clubs: await this.clubs(allowed),
    };
  }

  async fromMatch(fixtureId: string, athleteId: string, actorId: string, allowed: string[] | null, coordinator: boolean, reason?: string) {
    const match = await this.competitions.workspace(fixtureId, actorId, allowed, coordinator);
    if (match.myStatus === 'completed' || !match.roster.some(slot =>
      slot.athleteId === athleteId && slot.athlete.tenantId === match.competition.tenantId)) {
      throw new BadRequestException('Atleta indisponível para monitoramento neste jogo.');
    }
    if (reason != null && (typeof reason !== 'string' || reason.length > 500)) {
      throw new BadRequestException('Informe um motivo de até 500 caracteres.');
    }
    const tenantId = match.competition.tenantId;
    const event = { at: new Date().toISOString(), action: 'highlight', actorId, fixtureId, reason: reason?.trim() || null };
    const slot = match.roster.find(s => s.athleteId === athleteId)!;
    if (slot.identityConflict) throw new ConflictException('Confira a camisa com a coordenação.');
    if (provisionalKey(slot.athlete.sourceIdentity)) {
      return this.prisma.$transaction(async tx => {
        await lockFixture(tx, fixtureId);
        const source = await tx.externalCompetitionAthlete.findFirstOrThrow({
          where: { id: athleteId, tenantId, roster: { some: { fixtureId } } },
        });
        if (identityEvent(source, fixtureId)?.action === 'shirt_conflict') throw new ConflictException('Confira a camisa com a coordenação.');
        const id = canonicalId(source, fixtureId);
        const key = { tenantId, athleteId: id ?? source.id };
        const existing = await tx.talentMonitor.findUnique({ where: { tenantId_athleteId: key } });
        if (existing && existing.status !== 'active') throw new ConflictException('Confira o monitoramento com a coordenação.');
        const history = Array.isArray(existing?.history) ? existing.history : [];
        if (history.some(h => h && typeof h === 'object' && !Array.isArray(h) && h.action === 'highlight' &&
          h.actorId === actorId && h.fixtureId === fixtureId)) return { active: true };
        if (existing) {
          await tx.talentMonitor.update({ where: { id: existing.id, updatedAt: existing.updatedAt },
            data: { history: [...history, event] as Prisma.InputJsonValue } });
        } else {
          await tx.talentMonitor.create({ data: { ...key, stage: id ? 'identificado' : 'preliminar',
            evaluatorUserId: actorId, coordinatorUserId: coordinator ? actorId : null, history: [event] } });
        }
        return { active: true };
      }).catch(metadataConflict);
    }
    const where = { tenantId_athleteId: { tenantId, athleteId } };
    const existing = await this.prisma.talentMonitor.findUnique({ where });
    if (existing) {
      const archived = existing.status !== 'active';
      if (archived && !coordinator) throw new ForbiddenException('Peça a reativação à coordenação.');
      if (!archived && Array.isArray(existing.history) && existing.history.some(item =>
        item && typeof item === 'object' && !Array.isArray(item) && item.action === 'highlight' &&
        item.actorId === actorId && item.fixtureId === fixtureId)) return { active: true };
      const updated = await this.prisma.talentMonitor.updateMany({
        where: { id: existing.id, updatedAt: existing.updatedAt },
        data: {
          ...(archived ? { status: 'active', stage: 'identificado', startedAt: new Date(), coordinatorUserId: actorId } : {}),
          history: appendHistory(existing.history, event) as Prisma.InputJsonValue,
        },
      });
      if (!updated.count) throw new ConflictException('O monitoramento mudou. Atualize o jogo e tente novamente.');
    } else {
      const competition = await this.prisma.externalCompetition.findUniqueOrThrow({ where: { id: match.competition.id } });
      const { prospectId } = await this.competitions.promote(athleteId, [tenantId]);
      await this.prisma.talentMonitor.create({
        data: { tenantId, athleteId, prospectId, evaluatorUserId: actorId,
          coordinatorUserId: coordinator ? actorId : competition.coordinatorUserId,
          history: [{ at: event.at, actorId, action: 'create' }, event] },
      });
    }
    return { active: true };
  }

  async start(athleteId: string, actorId: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    const athlete = await this.athlete(athleteId, allowed);
    const promoted = await this.competitions.promote(athleteId, allowed);
    const existing = await this.prisma.talentMonitor.findUnique({ where: { tenantId_athleteId: { tenantId: athlete.tenantId, athleteId } } });
    let action: 'create' | 'reactivate';
    try {
      action = planMonitor(existing);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Atleta já está em monitoramento.');
    }
    const history = appendHistory(existing?.history, { at: new Date().toISOString(), actorId, action }) as Prisma.InputJsonValue;
    if (action === 'reactivate' && existing) {
      return this.prisma.talentMonitor.update({
        where: { id: existing.id },
        data: { status: 'active', stage: 'identificado', startedAt: new Date(), coordinatorUserId: actorId, prospectId: promoted.prospectId, history },
      });
    }
    return this.prisma.talentMonitor.create({
      data: {
        tenantId: athlete.tenantId,
        athleteId,
        prospectId: promoted.prospectId,
        coordinatorUserId: actorId,
        history,
      },
    });
  }

  async archive(id: string, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const row = await this.load(id, allowed, coordinator);
    return this.prisma.talentMonitor.update({
      where: { id: row.id },
      data: {
        status: 'archived',
        history: appendHistory(row.history, { at: new Date().toISOString(), actorId, action: 'archived' }) as Prisma.InputJsonValue,
      },
    });
  }

  async transition(id: string, body: { stage: string; reason?: string | null; nextAction?: string | null; nextReviewAt?: string | null }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const row = await this.load(id, allowed, coordinator);
    try {
      assertTransition({ current: row.stage, next: body.stage, reason: body.reason, guardianAuthorization: row.guardianAuthorization });
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Transição não autorizada.');
    }
    return this.prisma.talentMonitor.update({
      where: { id: row.id },
      data: {
        stage: body.stage,
        closeReason: body.stage === 'encerrado' ? body.reason : row.closeReason,
        nextAction: body.nextAction ?? row.nextAction,
        nextReviewAt: body.nextReviewAt ? new Date(body.nextReviewAt) : row.nextReviewAt,
        history: appendHistory(row.history, {
          at: new Date().toISOString(),
          actorId,
          from: row.stage,
          to: body.stage,
          reason: body.reason ?? null,
        }) as Prisma.InputJsonValue,
      },
    });
  }

  async saveInterests(id: string, interests: Array<{ kind: string; targetTenantId?: string | null; targetCategory?: string | null; targetPosition?: string | null; justification?: string | null; priority?: string | null; nextAction?: string | null }>, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const row = await this.load(id, allowed, coordinator);
    const kinds = ['captacao_bcg', 'agenciamento', 'monitoramento_futuro'];
    for (const interest of interests) {
      if (!kinds.includes(interest.kind)) throw new BadRequestException('Interesse inválido.');
      if (interest.targetTenantId) this.tenants.assertCanAccessTenant(allowed, interest.targetTenantId);
      await this.prisma.talentInterest.upsert({
        where: { monitorId_kind: { monitorId: row.id, kind: interest.kind } },
        create: { monitorId: row.id, kind: interest.kind, targetTenantId: interest.targetTenantId, targetCategory: interest.targetCategory, targetPosition: interest.targetPosition, justification: interest.justification, priority: interest.priority ?? 'media', coordinatorUserId: actorId, nextAction: interest.nextAction },
        update: { targetTenantId: interest.targetTenantId, targetCategory: interest.targetCategory, targetPosition: interest.targetPosition, justification: interest.justification, priority: interest.priority ?? 'media', nextAction: interest.nextAction },
      });
    }
    return this.prisma.talentInterest.findMany({ where: { monitorId: row.id } });
  }

  async saveSafeguards(id: string, body: { legalStatus?: string; eligibilityStatus?: string; existingRepresentation?: string; guardianAuthorization?: string; notes?: string | null }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const row = await this.load(id, allowed, coordinator);
    return this.prisma.talentMonitor.update({
      where: { id: row.id },
      data: {
        legalStatus: body.legalStatus ?? row.legalStatus,
        eligibilityStatus: body.eligibilityStatus ?? row.eligibilityStatus,
        existingRepresentation: body.existingRepresentation ?? row.existingRepresentation,
        guardianAuthorization: body.guardianAuthorization ?? row.guardianAuthorization,
        notes: body.notes ?? row.notes,
        history: appendHistory(row.history, { at: new Date().toISOString(), actorId, action: 'safeguards' }) as Prisma.InputJsonValue,
      },
    });
  }

  async addTask(id: string, body: { title: string; assigneeUserId?: string | null; deadlineAt?: string | null; priority?: string | null }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const row = await this.load(id, allowed, coordinator);
    return this.prisma.talentTask.create({
      data: {
        monitorId: row.id,
        title: body.title.trim(),
        assigneeUserId: body.assigneeUserId ?? actorId,
        deadlineAt: body.deadlineAt ? new Date(body.deadlineAt) : null,
        priority: body.priority ?? 'media',
        history: [{ at: new Date().toISOString(), actorId, action: 'created' }],
      },
    });
  }

  async completeTask(taskId: string, notes: string | null, actorId: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    const task = await this.prisma.talentTask.findUnique({ where: { id: taskId }, include: { monitor: true } });
    if (!task) throw new NotFoundException('Tarefa não encontrada.');
    this.tenants.assertCanAccessTenant(allowed, task.monitor.tenantId);
    return this.prisma.talentTask.update({
      where: { id: task.id },
      data: {
        status: 'concluida',
        notes,
        history: appendHistory(task.history, { at: new Date().toISOString(), actorId, action: 'completed', notes }) as Prisma.InputJsonValue,
      },
    });
  }

  async requestSecondEvaluation(id: string, body: { userId: string; fixtureId: string; objectives: string; deadlineAt?: string | null }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const row = await this.load(id, allowed, coordinator);
    return this.prisma.$transaction(async tx => {
      const fixture = await tx.externalCompetitionFixture.findUnique({ where: { id: body.fixtureId }, include: { competition: true } });
      if (!fixture || fixture.competition.tenantId !== row.tenantId || fixture.status === 'pending_teams') {
        throw new BadRequestException('Selecione um jogo oficial disponível.');
      }
      const current = await tx.externalMatchAssignment.findUnique({ where: { fixtureId_userId: { fixtureId: body.fixtureId, userId: body.userId } } });
      if (!current && fixture.competition.sourceKey === COPINHA_KEY && scheduleConflict(await liveSlots(tx, [body.userId]), {
        userId: body.userId, fixtureId: fixture.id, kickoffMs: fixture.kickoffAt?.getTime() ?? null, copinha: true,
      })) throw new BadRequestException('Há conflito na agenda. Planeje a reprise na cobertura antes de solicitar a avaliação.');
      const history = appendHistory(current?.history, { at: new Date().toISOString(), actorId, action: 'targeted', athleteId: row.athleteId }) as Prisma.InputJsonValue;
      const saved = current
        ? await tx.externalMatchAssignment.update({
          where: { id: current.id },
          data: { targetAthleteId: row.athleteId, objectives: body.objectives, deadlineAt: body.deadlineAt ? new Date(body.deadlineAt) : current.deadlineAt, history },
        })
        : await tx.externalMatchAssignment.create({
          data: {
            fixtureId: body.fixtureId,
            userId: body.userId,
            targetAthleteId: row.athleteId,
            objectives: body.objectives,
            deadlineAt: body.deadlineAt ? new Date(body.deadlineAt) : null,
            status: 'pending',
            history,
            notice: { ...deliverScoutingNotice({ recipientUserId: body.userId, kind: 'second-evaluation', subjectId: body.fixtureId, alreadySent: [], inApp: true, email: false, transport: 'mock' }),
              href: '/dashboard/futebol/captacao/competicoes/jogos/' + body.fixtureId },
          },
        });
      await tx.talentMonitor.update({
        where: { id: row.id },
        data: { evaluatorUserId: body.userId, history: appendHistory(row.history, { at: new Date().toISOString(), actorId, action: 'second_evaluation', fixtureId: body.fixtureId }) as Prisma.InputJsonValue },
      });
      return saved;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(metadataConflict);
  }

  async upcoming(id: string, allowed: string[] | null, coordinator: boolean) {
    const row = await this.load(id, allowed, coordinator);
    const club = row.athlete.currentClub?.trim();
    if (!club) return [];
    const fixtures = await this.prisma.externalCompetitionFixture.findMany({
      where: { competition: { tenantId: row.tenantId }, status: { not: 'pending_teams' } },
      include: { competition: true, homeClub: true, awayClub: true, roster: true, assignments: { include: { user: { select: { name: true } } } } },
    });
    return fixtures.filter((fixture) => fixture.homeClub?.name === club || fixture.awayClub?.name === club).map((fixture) => {
      const confirmed = fixture.roster.some((slot) => slot.athleteId === row.athleteId);
      const opponent = fixture.homeClub?.name === club ? (fixture.awayClub?.name ?? fixture.awayLabel) : (fixture.homeClub?.name ?? fixture.homeLabel);
      return {
        fixtureId: fixture.id,
        competition: fixture.competition.name,
        dateLabel: fixture.dateLabel,
        timeLabel: fixture.timeLabel,
        opponent: opponent ?? 'Adversário não informado',
        evaluators: fixture.assignments.map((item) => item.user.name).filter(Boolean),
        participation: participationState(confirmed),
      };
    });
  }

  async handoff(id: string, body: { targetTenantId: string; targetCategory?: string | null }, actorId: string, allowed: string[] | null, coordinator: boolean) {
    const row = await this.load(id, allowed, coordinator);
    this.tenants.assertCanAccessTenant(allowed, body.targetTenantId);
    const plan = handoffPlan(row.prospectId ?? row.athlete.prospectId);
    const prospectId = plan.prospectId ?? (await this.competitions.promote(row.athleteId, allowed)).prospectId;
    const prospect = await this.prisma.scoutingProspect.findUnique({ where: { id: prospectId } });
    if (!prospect) throw new NotFoundException('Prospecto não encontrado.');
    if (prospect.stage === 'identificado') {
      await this.prisma.scoutingProspect.update({ where: { id: prospectId }, data: { stage: 'em_observacao', targetCategory: body.targetCategory ?? prospect.targetCategory } });
    } else if (body.targetCategory) {
      await this.prisma.scoutingProspect.update({ where: { id: prospectId }, data: { targetCategory: body.targetCategory } });
    }
    return this.prisma.talentMonitor.update({
      where: { id: row.id },
      data: {
        prospectId,
        stage: 'encaminhado',
        handoffAt: new Date(),
        handoffByUserId: actorId,
        handoffTenantId: body.targetTenantId,
        handoffCategory: body.targetCategory ?? null,
        history: appendHistory(row.history, { at: new Date().toISOString(), actorId, action: 'handoff', prospectId, playerId: null }) as Prisma.InputJsonValue,
      },
    });
  }

  async export(query: MonitorQuery, format: 'csv' | 'xlsx', allowed: string[] | null, coordinator: boolean) {
    const data = await this.list(query, allowed, coordinator);
    const rows = data.rows.map((row) => ({
      atleta: row.name,
      clube: row.clubName ?? 'Clube não informado',
      etapa: row.stage,
      prioridade: row.priority,
      interesses: row.kinds.join(', '),
      media: row.displayAverage ?? '',
      jogos: row.matches,
      avaliadores: row.evaluators,
      proxima: row.nextAction ?? '',
      atraso: row.overdue ? 'sim' : 'nao',
    }));
    if (format === 'csv') {
      const header = Object.keys(rows[0] ?? { atleta: '' });
      return [header.join(','), ...rows.map((row) => header.map((key) => JSON.stringify(row[key as keyof typeof row] ?? '')).join(','))].join('\n');
    }
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows), 'Monitorados');
    return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  }

  private shape(row: {
    id: string;
    athleteId: string;
    prospectId: string | null;
    status: string;
    stage: string;
    priority: string;
    coordinatorUserId: string | null;
    evaluatorUserId: string | null;
    notes: string | null;
    nextAction: string | null;
    nextReviewAt: Date | null;
    startedAt: Date;
    closeReason: string | null;
    history: Prisma.JsonValue;
    handoffAt: Date | null;
    legalStatus: string;
    eligibilityStatus: string;
    existingRepresentation: string;
    guardianAuthorization: string;
    athlete: { name: string; currentClub: string | null; position: string | null; birthDate: string | null };
    interests: Array<{ kind: string; targetTenantId: string | null; targetCategory: string | null; targetPosition: string | null; justification: string | null; priority: string; nextAction: string | null }>;
    tasks: Array<{ id: string; title: string; status: string; deadlineAt: Date | null; priority: string; notes: string | null }>;
  }, rating: { displayAverage: string | null; matches: number; evaluators: number; stars: number | null } | undefined, now: number) {
    const taskOverdue = row.tasks.some((task) => task.status !== 'concluida' && task.deadlineAt && task.deadlineAt.getTime() < now);
    return {
      id: row.id,
      athleteId: row.athleteId,
      prospectId: row.prospectId,
      status: row.status,
      stage: row.stage,
      priority: row.priority,
      coordinatorUserId: row.coordinatorUserId,
      evaluatorUserId: row.evaluatorUserId,
      notes: row.notes,
      nextAction: row.nextAction,
      nextReviewAt: row.nextReviewAt,
      startedAt: row.startedAt,
      closeReason: row.closeReason,
      history: row.history,
      handoffAt: row.handoffAt,
      legalStatus: row.legalStatus,
      eligibilityStatus: row.eligibilityStatus,
      existingRepresentation: row.existingRepresentation,
      guardianAuthorization: row.guardianAuthorization,
      name: row.athlete.name,
      clubName: row.athlete.currentClub,
      position: row.athlete.position,
      birthDate: row.athlete.birthDate,
      kinds: row.interests.map((interest) => interest.kind),
      interests: row.interests,
      tasks: row.tasks,
      overdue: row.status === 'active' && (taskOverdue || (row.nextReviewAt != null && row.nextReviewAt.getTime() < now && row.stage !== 'concluido' && row.stage !== 'encerrado')),
      displayAverage: rating?.displayAverage ?? null,
      matches: rating?.matches ?? 0,
      evaluators: rating?.evaluators ?? 0,
      stars: rating?.stars ?? null,
    };
  }

  private async ratings(tenantId: string, athleteIds: string[]) {
    const map = new Map<string, { displayAverage: string | null; matches: number; evaluators: number; stars: number | null }>();
    if (!athleteIds.length) return map;
    const aliases = await linkedParticipants(this.prisma, tenantId, athleteIds);
    const evaluations = await this.prisma.externalMatchEvaluation.findMany({
      where: { athleteId: { in: [...athleteIds, ...aliases.map(a => a.id)] }, athlete: { tenantId }, fixture: { competition: { tenantId } } },
      include: { fixture: { include: { assignments: true, homeClub: true, awayClub: true, group: true } }, evaluator: { select: { name: true } }, athlete: true },
    });
    const marks: RankingMark[] = evaluations.filter(e => canonicalId(e.athlete, e.fixtureId)).map((evaluation) => ({
      athleteId: canonicalId(evaluation.athlete, evaluation.fixtureId)!,
      athleteName: evaluation.athlete.name,
      clubName: evaluation.athlete.currentClub,
      position: evaluation.athlete.position,
      birthDate: evaluation.athlete.birthDate,
      fixtureId: evaluation.fixtureId,
      phase: evaluation.fixture.phase,
      groupName: evaluation.fixture.group?.name ?? null,
      matchLabel: `${evaluation.fixture.homeClub?.name ?? evaluation.fixture.homeLabel ?? 'Mandante'} x ${evaluation.fixture.awayClub?.name ?? evaluation.fixture.awayLabel ?? 'Visitante'}`,
      opponent: null,
      kickoffMs: evaluation.fixture.kickoffAt?.getTime() ?? null,
      dateLabel: evaluation.fixture.dateLabel,
      homeScore: evaluation.fixture.homeScore,
      awayScore: evaluation.fixture.awayScore,
      evaluatorUserId: evaluation.evaluatorUserId,
      evaluatorName: evaluation.evaluator.name,
      score: evaluation.score,
      participation: evaluation.participation,
      assessmentKind: assessmentKind(evaluation.revisions),
      evaluationStatus: evaluation.status,
      assignmentStatus: evaluation.fixture.assignments.find((item) => item.userId === evaluation.evaluatorUserId)?.status ?? null,
      updatedAtMs: evaluation.updatedAt.getTime(),
      observation: evaluation.observation,
      technicalNotes: evaluation.technicalNotes,
      observations: null,
      videoNote: null,
    }));
    for (const athlete of aggregateAthletes([], marks, { mode: 'finalized', competitionSeason: marks[0] ? '2027' : '2027' })) {
      map.set(athlete.athleteId, { displayAverage: athlete.displayAverage, matches: athlete.matches, evaluators: athlete.evaluators, stars: athlete.stars });
    }
    return map;
  }

  private async athlete(athleteId: string, allowed: string[] | null) {
    const athlete = await this.prisma.externalCompetitionAthlete.findUnique({ where: { id: athleteId } });
    if (!athlete) throw new NotFoundException('Atleta externo não encontrado.');
    this.tenants.assertCanAccessTenant(allowed, athlete.tenantId);
    return athlete;
  }

  private async load(id: string, allowed: string[] | null, coordinator: boolean) {
    this.guard(coordinator);
    const row = await this.prisma.talentMonitor.findUnique({ where: { id }, include: { athlete: true } });
    if (!row) throw new NotFoundException('Monitoramento não encontrado.');
    this.tenants.assertCanAccessTenant(allowed, row.tenantId);
    if (row.stage === 'preliminar') throw new BadRequestException('Identifique o atleta antes de avançar o monitoramento.');
    return row;
  }

  private guard(coordinator: boolean) {
    try {
      assertCanManageOpportunity(coordinator);
    } catch {
      throw new ForbiddenException('Oportunidade restrita à coordenação.');
    }
  }

  private async clubs(allowed: string[] | null) {
    return this.prisma.tenant.findMany({
      where: allowed === null ? {} : { id: { in: allowed } },
      select: { id: true, name: true, categories: true },
      orderBy: { name: 'asc' },
    });
  }
}
