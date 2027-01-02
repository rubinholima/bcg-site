import { blocksLive, coverageWindow, type CoverageWindow } from './coverage-window';

export type RosterSlot = {
  id: string;
  athleteKey: string;
  provisional: boolean;
};

export function externalAthleteKey(input: { registrationId?: string | null; sourceAthleteId?: string | null }): string | null {
  const registration = input.registrationId?.trim();
  const source = input.sourceAthleteId?.trim();
  if (registration) return `reg:${registration}`;
  if (source) return `src:${source}`;
  return null;
}

export function assertSeasonIsolation(targetSeason: string, documentSeason: string) {
  if (targetSeason !== documentSeason) {
    throw new Error(`Temporada ${documentSeason} não entra na competição ${targetSeason}.`);
  }
}

export function planUpsert(existingKeys: string[], incomingKeys: string[]) {
  const existing = new Set(existingKeys);
  return {
    create: incomingKeys.filter((key) => !existing.has(key)),
    update: incomingKeys.filter((key) => existing.has(key)),
  };
}

export function planRosterReconciliation(current: RosterSlot[], officialKeys: string[]) {
  const official = new Set(officialKeys);
  return {
    // Uma camisa sem registro oficial pode ter avaliações e rascunhos de vários autores.
    removeProvisionalIds: current.filter((slot) => slot.provisional && !slot.athleteKey.startsWith('jersey:') &&
      !slot.athleteKey.startsWith('src:provisional:') && !official.has(slot.athleteKey)).map((slot) => slot.id),
    keepOfficialIds: current.filter((slot) => official.has(slot.athleteKey)).map((slot) => slot.id),
    preservedEvaluations: true,
  };
}

export type CoverageSlot = {
  userId: string;
  fixtureId: string;
  kickoffMs: number | null;
  copinha?: boolean;
};

export function scheduleIssues(slots: CoverageSlot[], next: CoverageSlot): { slot: CoverageSlot; kind: CoverageWindow }[] {
  const kickoff = next.kickoffMs;
  if (kickoff == null) return [];
  return slots.flatMap(slot => {
    if (slot.userId !== next.userId || slot.fixtureId === next.fixtureId || slot.kickoffMs == null) return [];
    const kind = coverageWindow(slot.kickoffMs - kickoff, !!slot.copinha && !!next.copinha);
    return kind === 'consecutive' ? [] : [{ slot, kind }];
  });
}

export function scheduleConflict(slots: CoverageSlot[], next: CoverageSlot) {
  return scheduleIssues(slots, next).find(issue => blocksLive(issue.kind))?.slot ?? null;
}

export function normalizeScore(score: number | null): number | null {
  if (score == null) return null;
  if (score < 0 || score > 10) throw new Error('Nota fora de 0 a 10.');
  const steps = Math.round(score * 2);
  if (Math.abs(steps / 2 - score) > 0.001) throw new Error('Use intervalos de 0,5.');
  return steps / 2;
}

export function starsFromScore(score: number | null): number | null {
  const normalized = normalizeScore(score);
  return normalized == null ? null : normalized / 2;
}

export type PlayerMark = { athleteId: string; score: number | null; status: string | null };

export function classifyRating(mark: PlayerMark | null): 'above_7' | 'from_5_to_7' | 'below_5' | 'unevaluated' | 'did_not_play' | 'insufficient' {
  if (!mark) return 'unevaluated';
  if (mark.status === 'did_not_play') return 'did_not_play';
  if (mark.status === 'insufficient') return 'insufficient';
  if (mark.score == null) return 'unevaluated';
  if (mark.score > 7) return 'above_7';
  if (mark.score >= 5) return 'from_5_to_7';
  return 'below_5';
}

export function teamCoverage(playerIds: string[], marks: PlayerMark[]) {
  const byId = new Map(marks.map((mark) => [mark.athleteId, mark]));
  let evaluated = 0;
  let untouched = 0;
  for (const athleteId of playerIds) {
    const mark = byId.get(athleteId);
    if (!mark || (mark.score == null && mark.status !== 'did_not_play' && mark.status !== 'insufficient')) untouched += 1;
    else if (mark.score != null) evaluated += 1;
  }
  return { listed: playerIds.length, evaluated, untouched };
}

export function matchesAssignmentFilter(
  row: { status: string; kickoffMs: number | null },
  filter: string,
  nowMs: number,
) {
  if (!filter || filter === 'all') return true;
  if (filter === 'pending') return row.status === 'pending';
  if (filter === 'in_progress') return row.status === 'in_progress' || row.status === 'reopened';
  if (filter === 'completed') return row.status === 'completed';
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(nowMs);
  const start = new Date(day + 'T00:00:00-03:00');
  const end = start.getTime() + 24 * 60 * 60 * 1000;
  if (filter === 'today') return row.kickoffMs != null && row.kickoffMs >= start.getTime() && row.kickoffMs < end;
  if (filter === 'upcoming') return row.status !== 'completed' && (row.kickoffMs == null || row.kickoffMs >= start.getTime());
  return true;
}

export function mergeDraft<T>(saved: T | null, local: T | null, dirty: boolean): T | null {
  if (dirty && local) return local;
  return saved ?? local;
}

export function appendObservation<T>(current: T[], next: T): T[] {
  return [...current, next];
}

export function appendRevision(current: unknown, snapshot: Record<string, unknown>) {
  const list = Array.isArray(current) ? current : [];
  return [...list, snapshot];
}

export function nextAssignmentStatus(current: string, action: 'start' | 'complete' | 'reopen') {
  if (action === 'start' && (current === 'pending' || current === 'reopened')) return 'in_progress';
  if (action === 'complete' && current !== 'completed') return 'completed';
  if (action === 'reopen' && current === 'completed') return 'reopened';
  throw new Error('Transição inválida.');
}

export function assertCanEvaluate(input: { actorId: string; assignedIds: string[]; coordinator: boolean }) {
  if (input.coordinator || input.assignedIds.includes(input.actorId)) return;
  throw new Error('Sem designação para este jogo.');
}

export function syntheticTestRoster(side: 'home' | 'away') {
  return {
    synthetic: true as const,
    source: 'teste-interno',
    players: [
      { sourceAthleteId: `teste-${side}-9`, name: `Atleta teste ${side}`, shirtNumber: 9, role: 'starter' as const },
      { sourceAthleteId: `teste-${side}-14`, name: `Reserva teste ${side}`, shirtNumber: 14, role: 'substitute' as const },
    ],
  };
}

export function assignmentNotice(input: { matchLabel: string; deadline: string | null }) {
  return {
    channel: 'in_app' as const,
    dispatch: false,
    title: 'Jogo designado para avaliação',
    body: `${input.matchLabel}${input.deadline ? ` · prazo ${input.deadline}` : ''}`,
  };
}
