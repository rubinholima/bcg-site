import { createHash } from 'node:crypto';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma, type ExternalMatchAssignment } from '@prisma/client';
import { assignmentNotice, scheduleIssues, type CoverageSlot } from '../federation/competition-monitor.logic';
import { deliverScoutingNotice } from '../federation/competition-intelligence.logic';
import { isDashboardRole } from '../roles/roles.cache';
import { blocksLive } from '../federation/coverage-window';
import { COPINHA_KEY, copinhaMetadata } from '../federation/fpf/copinha-2027';

type Choice = {
  fixtureId: string;
  sourceKey: string;
  groupId: string | null;
  userId: string;
  replaceId?: string;
  replay: boolean;
  round?: number;
  kickoffAt: string | null;
};
export type CoverageRequest = { choices: Choice[]; confirm?: boolean; version?: string };

export function assignmentMode(history: Prisma.JsonValue) {
  const entry =
    Array.isArray(history) &&
    [...history]
      .reverse()
      .find((item) => item && typeof item === 'object' && !Array.isArray(item) && typeof item.replay === 'boolean');
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return { replay: false };
  return { replay: entry.replay === true, round: typeof entry.round === 'number' ? entry.round : undefined };
}

export function substitution(history: Prisma.JsonValue) {
  if (!Array.isArray(history)) return null;
  for (const event of [...history].reverse()) {
    if (!event || typeof event !== 'object' || Array.isArray(event)) continue;
    if ((event.action === 'reassigned' && event.previousUserId) || event.action === 'complete') return null;
    if (
      event.action === 'substitution' &&
      typeof event.reason === 'string' &&
      typeof event.requestId === 'string' &&
      (event.state === 'requested' || event.state === 'approved' || event.state === 'rejected')
    ) {
      return { requestId: event.requestId, reason: event.reason, state: event.state };
    }
  }
  return null;
}

export async function liveSlots(
  tx: Prisma.TransactionClient,
  users: string[],
  { choices = [], includeLegacyCompleted = false }: { choices?: Choice[]; includeLegacyCompleted?: boolean } = {},
) {
  const existing = await tx.externalMatchAssignment.findMany({
    where: {
      userId: { in: users },
      OR: [
        { status: { not: 'completed' } },
        ...(includeLegacyCompleted ? [{ fixture: { competition: { sourceKey: { not: COPINHA_KEY } } } }] : []),
      ],
    },
    orderBy: { id: 'asc' },
    select: {
      fixtureId: true,
      userId: true,
      history: true,
      fixture: { select: { kickoffAt: true, competition: { select: { sourceKey: true } } } },
    },
  });
  return existing
    .filter(
      (a) =>
        !assignmentMode(a.history).replay &&
        !choices.some((row) => row.fixtureId === a.fixtureId && row.replaceId === a.userId),
    )
    .map(
      (a): CoverageSlot => ({
        fixtureId: a.fixtureId,
        userId: a.userId,
        kickoffMs: a.fixture.kickoffAt?.getTime() ?? null,
        copinha: a.fixture.competition.sourceKey === COPINHA_KEY,
      }),
    );
}

export function makeAssignmentNotice(
  fixture: { id: string; homeLabel: string | null; awayLabel: string | null },
  userId: string,
  deadline: string | null,
  current?: ExternalMatchAssignment,
) {
  const prior = current?.notice;
  const sent =
    prior && typeof prior === 'object' && !Array.isArray(prior) && Array.isArray(prior.sentKeys)
      ? prior.sentKeys.filter((key): key is string => typeof key === 'string')
      : [];
  const delivery = deliverScoutingNotice({
    recipientUserId: userId,
    kind: current ? 'reassignment' : 'assignment',
    subjectId: fixture.id,
    alreadySent: sent,
    inApp: true,
    email: false,
    transport: 'mock',
  });
  return {
    ...assignmentNotice({
      matchLabel: `${fixture.homeLabel ?? 'Mandante'} x ${fixture.awayLabel ?? 'Visitante'}`,
      deadline,
    }),
    ...delivery,
    href: '/dashboard/futebol/captacao/competicoes/jogos/' + fixture.id,
    sentKeys: delivery.duplicate ? sent : [...sent, delivery.key],
  };
}

// A prévia não reserva jogos. A confirmação recalcula a mesma agenda na transação de gravação.
export async function coveragePlan(
  tx: Prisma.TransactionClient,
  competitionId: string,
  actorId: string,
  body: CoverageRequest,
  authorize: (tenantId: string) => void,
) {
  const choices = body?.choices;
  if (
    !Array.isArray(choices) ||
    !choices.length ||
    choices.length > 1000 ||
    choices.some(
      (row) =>
        !row ||
        typeof row.fixtureId !== 'string' ||
        typeof row.userId !== 'string' ||
        !row.userId ||
        typeof row.replay !== 'boolean' ||
        (row.replaceId !== undefined && (typeof row.replaceId !== 'string' || !row.replaceId)) ||
        (row.round !== undefined && (!Number.isSafeInteger(row.round) || row.round < 1)),
    )
  ) {
    throw new BadRequestException('Confira os jogos e os vínculos dos avaliadores.');
  }
  const ids = choices.map((row) => row.fixtureId);
  if (new Set(ids).size !== ids.length) throw new BadRequestException('Jogo duplicado na prévia.');
  const competition = await tx.externalCompetition.findUniqueOrThrow({
    where: { id: competitionId },
    select: { tenantId: true, provenance: true, sourceKey: true },
  });
  authorize(competition.tenantId);
  const users = [...new Set(choices.map((row) => row.userId))];
  const eligible = await tx.userTenant.findMany({
    where: { tenantId: competition.tenantId, userId: { in: users }, user: { blocked: false } },
    select: { user: { select: { role: true } } },
  });
  if (eligible.length !== users.length || eligible.some((link) => !isDashboardRole(link.user.role))) {
    throw new BadRequestException(
      'Confira se os avaliadores têm conta desbloqueada, vínculo com o clube e acesso ao painel.',
    );
  }
  const matches = await tx.externalCompetitionFixture.findMany({
    where: { competitionId, id: { in: ids } },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      sourceKey: true,
      groupId: true,
      homeLabel: true,
      awayLabel: true,
      kickoffAt: true,
      status: true,
      assignments: { orderBy: { id: 'asc' } },
      evaluations: { select: { evaluatorUserId: true }, orderBy: { id: 'asc' } },
    },
  });
  if (matches.length !== ids.length) throw new BadRequestException('Jogo fora da competição.');
  const fixtures = new Map(matches.map((match) => [match.id, match]));
  const slots = await liveSlots(tx, users, { choices });
  const copinha = competition.sourceKey === COPINHA_KEY;
  const prepared = choices.map((choice) => {
    const fixture = fixtures.get(choice.fixtureId)!;
    const round = copinhaMetadata(competition.provenance, fixture.sourceKey)?.round;
    if (
      fixture.sourceKey !== choice.sourceKey ||
      fixture.groupId !== choice.groupId ||
      (round && choice.round !== round) ||
      (fixture.kickoffAt?.toISOString() ?? null) !== choice.kickoffAt
    ) {
      throw new ConflictException('A identificação, a rodada ou o horário mudou. Atualize a competição.');
    }
    const current = fixture.assignments.find((a) => a.userId === choice.replaceId);
    const modeChange =
      current && choice.userId === current.userId && choice.replay !== assignmentMode(current.history).replay;
    const duplicate = !modeChange && fixture.assignments.some((a) => a.userId === choice.userId);
    const request = current && substitution(current.history);
    const approved = copinha && request?.state === 'approved';
    const protectedWork =
      current &&
      (current.status !== 'pending' ||
        current.targetAthleteId ||
        fixture.evaluations.some((mark) => mark.evaluatorUserId === current.userId));
    if (
      choice.replaceId &&
      (!current ||
        duplicate ||
        current.status === 'completed' ||
        (protectedWork && !approved && !(copinha && modeChange)))
    ) {
      throw new ConflictException('Confira o vínculo. Tarefas iniciadas ou individuais exigem substituição aprovada.');
    }
    const slot = {
      fixtureId: fixture.id,
      userId: choice.userId,
      kickoffMs: fixture.kickoffAt?.getTime() ?? null,
      copinha,
    };
    if (!duplicate && !choice.replay) slots.push(slot);
    return { fixture, current, choice, duplicate, slot, modeChange, request };
  });
  const rows = prepared.map(({ fixture, slot, duplicate, choice }) => {
    const issues = duplicate || choice.replay ? [] : scheduleIssues(slots, slot);
    return {
      fixtureId: fixture.id,
      duplicate,
      existing: fixture.assignments.map((a) => a.userId),
      issues: [...new Set(issues.map((i) => i.kind))],
      conflict: issues.some((i) => blocksLive(i.kind)),
    };
  });
  const version = createHash('sha256')
    .update(JSON.stringify([competitionId, actorId, choices, matches, slots]))
    .digest('hex');
  const summary = { rows, version, changed: rows.filter((row) => !row.duplicate).length };
  if (body.confirm !== true) return summary;
  if (version !== body.version) throw new ConflictException('A agenda mudou. Gere uma nova prévia.');
  if (rows.some((row) => row.conflict))
    throw new BadRequestException('Indique reprise ou troque o avaliador nos conflitos.');
  const creates: Prisma.ExternalMatchAssignmentCreateManyInput[] = [];
  const at = new Date().toISOString();
  for (const { fixture, choice, current, duplicate, modeChange, request } of prepared) {
    if (duplicate) continue;
    const history = Array.isArray(current?.history) ? current.history : [];
    const data = {
      userId: choice.userId,
      status: current && !modeChange ? 'pending' : undefined,
      assignedAt: modeChange ? undefined : new Date(at),
      history: [
        ...history,
        {
          at,
          actorId,
          action: modeChange ? 'replay_changed' : current ? 'reassigned' : 'assigned',
          previousStatus: current?.status ?? null,
          previousAssignedAt: current?.assignedAt.toISOString() ?? null,
          substitutionId: !modeChange && request && request.state !== 'rejected' ? request.requestId : null,
          previousUserId: current?.userId ?? null,
          userId: choice.userId,
          replay: choice.replay,
          round: choice.round ?? (current && assignmentMode(current.history).round) ?? null,
        },
      ],
      notice: modeChange
        ? undefined
        : makeAssignmentNotice(fixture, choice.userId, current?.deadlineAt?.toISOString() ?? null, current),
    };
    if (current) {
      await tx.externalMatchAssignment.update({
        where: { id: current.id, status: current.status, userId: current.userId },
        data,
      });
    } else creates.push({ ...data, fixtureId: fixture.id });
  }
  if (creates.length) await tx.externalMatchAssignment.createMany({ data: creates });
  return summary;
}
