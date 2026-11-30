import { classifyAverage, formatAverage, isEligibleMark, paginateRanking, sortAthletes, type AthleteRanking, type RankingMark, type RankingMode } from './competition-ranking.logic';
import { claimSync, notificationPlan } from './competition-platform.logic';

export type ScoredMark = RankingMark & {
  canonicalMatchKey?: string | null;
  competitionId?: string | null;
  competitionName?: string | null;
  season?: string | null;
  category?: string | null;
  source?: 'operational' | 'scouting' | null;
  internalAthlete?: boolean;
};

export function collapseMarks(marks: ScoredMark[]): ScoredMark[] {
  const operational = new Set(
    marks
      .filter((mark) => mark.source === 'operational')
      .map((mark) => `${mark.canonicalMatchKey ?? mark.fixtureId}:${mark.athleteId}:${mark.evaluatorUserId}`),
  );
  const unique = new Map<string, ScoredMark>();
  for (const mark of marks) {
    const matchKey = mark.canonicalMatchKey ?? mark.fixtureId;
    if (mark.source === 'scouting' && operational.has(`${matchKey}:${mark.athleteId}:${mark.evaluatorUserId}`)) continue;
    const collapsed = { ...mark, fixtureId: matchKey };
    const key = `${collapsed.fixtureId}:${collapsed.athleteId}:${collapsed.evaluatorUserId}:${collapsed.source ?? 'scouting'}`;
    const previous = unique.get(key);
    if (!previous || collapsed.updatedAtMs >= previous.updatedAtMs) unique.set(key, collapsed);
  }
  return [...unique.values()];
}

export function competitionContext(rows: AthleteRanking[], marks: ScoredMark[], mode: RankingMode, minCompetitions: number | null) {
  return rows.flatMap((row) => {
    const own = marks.filter((mark) => mark.athleteId === row.athleteId && isEligibleMark(mark, mode));
    const byCompetition = new Map<string, { name: string; season: string | null; category: string | null; matches: Map<string, number[]> }>();
    for (const mark of own) {
      const id = mark.competitionId ?? 'competicao';
      const bucket = byCompetition.get(id) ?? { name: mark.competitionName ?? 'Competição', season: mark.season ?? null, category: mark.category ?? null, matches: new Map() };
      const scores = bucket.matches.get(mark.fixtureId) ?? [];
      if (mark.score != null) scores.push(mark.score);
      bucket.matches.set(mark.fixtureId, scores);
      byCompetition.set(id, bucket);
    }
    const competitionAverages = [...byCompetition.entries()].map(([id, bucket]) => {
      const matchAverages = [...bucket.matches.values()].filter((scores) => scores.length).map((scores) => scores.reduce((sum, score) => sum + score, 0) / scores.length);
      const average = matchAverages.length ? matchAverages.reduce((sum, value) => sum + value, 0) / matchAverages.length : null;
      return { id, name: bucket.name, season: bucket.season, category: bucket.category, matches: matchAverages.length, average, displayAverage: formatAverage(average) };
    });
    if (minCompetitions != null && competitionAverages.length < minCompetitions) return [];
    return [{ ...row, competitions: competitionAverages.length, competitionAverages }];
  });
}

export function pageContext<T extends AthleteRanking>(rows: T[], page?: number, pageSize?: number) {
  const sorted = sortAthletes(rows, 'average');
  const paged = paginateRanking(sorted, page, pageSize);
  return {
    ...paged,
    rows: paged.rows.map((row, index) => ({ ...row, positionRank: (paged.page - 1) * paged.pageSize + index + 1 })),
    dataset: sorted,
    bands: {
      above_7: sorted.filter((row) => classifyAverage(row.average) === 'above_7').length,
      from_5_to_7: sorted.filter((row) => classifyAverage(row.average) === 'from_5_to_7').length,
      below_5: sorted.filter((row) => classifyAverage(row.average) === 'below_5').length,
      unevaluated: sorted.filter((row) => classifyAverage(row.average) === 'unevaluated').length,
    },
  };
}

export function assertGroupScope(allowed: string[] | null, requested: string[]) {
  if (allowed === null) return requested;
  if (requested.some((tenantId) => !allowed.includes(tenantId))) throw new Error('Sem acesso a outra empresa.');
  if (requested.length > 1 && allowed.length < 2) throw new Error('Visão de grupo exige acesso explícito a mais de uma empresa.');
  return requested;
}

export type GroupFact = {
  tenantId: string;
  competitionId: string;
  origin: string;
  fixtureKey: string;
  assigned: boolean;
  evaluated: boolean;
  athleteId: string | null;
  internal: boolean;
  average: number | null;
  monitored: boolean;
  interests: string[];
  secondPending: boolean;
  taskOverdue: boolean;
};

export function groupIndicators(facts: GroupFact[]) {
  const fixtures = new Map<string, { assigned: boolean; evaluated: boolean }>();
  const athletes = new Map<string, { internal: boolean; average: number | null; monitored: boolean; interests: Set<string>; secondPending: boolean }>();
  let overdue = 0;
  for (const fact of facts) {
    const fixture = fixtures.get(fact.fixtureKey) ?? { assigned: false, evaluated: false };
    fixture.assigned = fixture.assigned || fact.assigned;
    fixture.evaluated = fixture.evaluated || fact.evaluated;
    fixtures.set(fact.fixtureKey, fixture);
    if (!fact.athleteId) continue;
    const athlete = athletes.get(fact.athleteId) ?? { internal: fact.internal, average: fact.average, monitored: fact.monitored, interests: new Set<string>(), secondPending: fact.secondPending };
    athlete.monitored = athlete.monitored || fact.monitored;
    athlete.secondPending = athlete.secondPending || fact.secondPending;
    for (const interest of fact.interests) athlete.interests.add(interest);
    athletes.set(fact.athleteId, athlete);
    if (fact.taskOverdue) overdue += 1;
  }
  const people = [...athletes.values()];
  const band = (name: ReturnType<typeof classifyAverage>) => people.filter((athlete) => classifyAverage(athlete.average) === name).length;
  return {
    competitions: new Set(facts.map((fact) => fact.competitionId)).size,
    internalCompetitions: new Set(facts.filter((fact) => fact.origin === 'internal').map((fact) => fact.competitionId)).size,
    externalCompetitions: new Set(facts.filter((fact) => fact.origin !== 'internal').map((fact) => fact.competitionId)).size,
    matches: fixtures.size,
    assignedMatches: [...fixtures.values()].filter((fixture) => fixture.assigned).length,
    unassignedMatches: [...fixtures.values()].filter((fixture) => !fixture.assigned).length,
    evaluatedMatches: [...fixtures.values()].filter((fixture) => fixture.evaluated).length,
    internalAthletes: people.filter((athlete) => athlete.internal).length,
    externalAthletes: people.filter((athlete) => !athlete.internal).length,
    above7: band('above_7'),
    from5to7: band('from_5_to_7'),
    below5: band('below_5'),
    monitored: people.filter((athlete) => athlete.monitored).length,
    recruitmentInterests: people.filter((athlete) => athlete.interests.has('captacao_bcg')).length,
    representationInterests: people.filter((athlete) => athlete.interests.has('agenciamento')).length,
    pendingSecond: people.filter((athlete) => athlete.secondPending).length,
    overdueTasks: overdue,
    uniqueAthletes: people.length,
  };
}

export function deliverScoutingNotice(input: {
  recipientUserId: string;
  kind: string;
  subjectId: string;
  alreadySent: string[];
  inApp: boolean;
  email: boolean;
  transport: 'mock' | 'live';
}) {
  const plan = notificationPlan(input);
  if (plan.duplicate || !input.inApp) return { ...plan, delivered: false, channel: 'in_app' as const };
  if (input.email || input.transport === 'live') return { ...plan, delivered: false, channel: 'in_app' as const, emailBlocked: true };
  return { ...plan, delivered: true, channel: 'in_app' as const, dispatch: false as const };
}

export function selectDueNotices(items: Array<{ recipientUserId: string; kind: string; subjectId: string; dueMs: number | null; open: boolean }>, nowMs: number, alreadySent: string[]) {
  const windowMs = 24 * 60 * 60 * 1000;
  return items.flatMap((item) => {
    const upcoming = item.dueMs != null && item.dueMs >= nowMs && item.dueMs - nowMs <= windowMs;
    const overdue = item.open && item.dueMs != null && item.dueMs < nowMs;
    const immediate = item.kind === 'schedule-change' || item.kind === 'second-evaluation';
    if (!upcoming && !overdue && !immediate) return [];
    const kind = overdue && !immediate ? `${item.kind}-overdue` : item.kind;
    return [{ ...deliverScoutingNotice({ recipientUserId: item.recipientUserId, kind, subjectId: item.subjectId, alreadySent, inApp: true, email: false, transport: 'mock' }), kind }];
  });
}

export function scheduledSyncDecision(input: { environmentEnabled: boolean; syncEnabled: boolean; nextSyncAtMs: number | null; lockUntilMs: number | null; nowMs: number; failed: boolean; intervalHours: number }) {
  if (!input.environmentEnabled) return { run: false as const, reason: 'agenda desligada no ambiente' };
  if (!input.syncEnabled) return { run: false as const, reason: 'competição sem agenda' };
  try {
    claimSync({ lockUntilMs: input.lockUntilMs, nowMs: input.nowMs });
  } catch {
    return { run: false as const, reason: 'sincronização em andamento' };
  }
  if (input.nextSyncAtMs != null && input.nextSyncAtMs > input.nowMs) return { run: false as const, reason: 'ainda não venceu' };
  const wait = (input.failed ? input.intervalHours * 2 : input.intervalHours) * 60 * 60 * 1000;
  return { run: true as const, nextSyncAtMs: input.nowMs + wait };
}
