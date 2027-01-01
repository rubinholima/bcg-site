export type RankingMode = 'preliminary' | 'finalized';

export type RankingMark = {
  highlight?: string;
  assessmentKind?: 'official' | 'complementary';
  strengths?: string | null;
  improvements?: string | null;
  recommendation?: string | null;
  competitionId?: string | null;
  athleteId: string;
  athleteName: string;
  clubName: string | null;
  position: string | null;
  birthDate: string | null;
  fixtureId: string;
  phase: string | null;
  groupName: string | null;
  matchLabel: string;
  opponent: string | null;
  kickoffMs: number | null;
  dateLabel: string | null;
  homeScore: number | null;
  awayScore: number | null;
  evaluatorUserId: string;
  evaluatorName: string | null;
  score: number | null;
  participation: string | null;
  evaluationStatus: string | null;
  assignmentStatus: string | null;
  updatedAtMs: number;
  observation: string | null;
  technicalNotes: string | null;
  observations: Array<{ minute: number; text: string }> | null;
  videoNote: string | null;
  synthetic?: boolean;
  revisions?: unknown;
};

export type RosterAthlete = {
  crestUrl?: string | null;
  athleteId: string;
  name: string;
  clubName: string | null;
  position: string | null;
  birthDate: string | null;
  fixtureId?: string | null;
  phase?: string | null;
  groupName?: string | null;
  kickoffMs?: number | null;
};

export type CoverageFixture = {
  fixtureId: string;
  official: boolean;
  phase: string | null;
  groupName: string | null;
  kickoffMs: number | null;
  label: string;
  assignments: Array<{ userId: string; name: string | null; status: string }>;
};

export type RankingQuery = {
  execBand?: string | null;
  minCompetitions?: number | null;
  athleteKind?: string;
  mode: RankingMode;
  season?: string | null;
  competitionSeason: string;
  club?: string | null;
  group?: string | null;
  phase?: string | null;
  fixtureId?: string | null;
  name?: string | null;
  position?: string | null;
  ageMin?: number | null;
  ageMax?: number | null;
  ageUnknown?: boolean;
  evaluatorId?: string | null;
  fromMs?: number | null;
  toMs?: number | null;
  minMatches?: number | null;
  minEvaluations?: number | null;
  band?: 'above_7' | 'from_5_to_7' | 'below_5' | 'unevaluated' | 'custom' | null;
  customMin?: number | null;
  customMax?: number | null;
  sort?: 'average' | 'highest' | 'matches' | 'evaluations' | 'latest' | 'name';
  page?: number;
  pageSize?: number;
  nowMs?: number;
};

export const RANKING_METHODOLOGY =
  'A nota do jogo é a média aritmética das avaliações elegíveis daquele jogo. A nota da competição é a média dessas notas de jogo, com o mesmo peso para cada jogo. A exibição usa duas casas. A faixa usa o valor sem arredondar.';

export function assertCanReadRanking(coordinator: boolean) {
  if (!coordinator) throw new Error('Avaliação consolidada restrita à coordenação.');
}

export function assertRankingSeason(competitionSeason: string, requested?: string | null) {
  if (requested && requested !== competitionSeason) {
    throw new Error(`Temporada ${requested} não entra na competição ${competitionSeason}.`);
  }
}

export function formatAverage(value: number | null): string | null {
  if (value == null || !Number.isFinite(value)) return null;
  return (Math.round((value + Number.EPSILON) * 100) / 100).toFixed(2);
}

export function classifyAverage(value: number | null): 'above_7' | 'from_5_to_7' | 'below_5' | 'unevaluated' {
  if (value == null || !Number.isFinite(value)) return 'unevaluated';
  if (value > 7) return 'above_7';
  if (value >= 5) return 'from_5_to_7';
  return 'below_5';
}

export function verifiedAge(birthDate: string | null, nowMs: number): number | null {
  if (!birthDate?.trim()) return null;
  const match = /^(\d{4})(?:-(\d{2})-(\d{2}))?$/.exec(birthDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const now = new Date(nowMs);
  if (!match[2]) {
    const age = now.getUTCFullYear() - year;
    return age >= 0 && age <= 25 ? age : null;
  }
  const born = Date.UTC(year, Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(born)) return null;
  let age = now.getUTCFullYear() - year;
  const month = now.getUTCMonth() - (Number(match[2]) - 1);
  if (month < 0 || (month === 0 && now.getUTCDate() < Number(match[3]))) age -= 1;
  return age >= 0 && age <= 25 ? age : null;
}

export function isEligibleMark(mark: RankingMark, mode: RankingMode): boolean {
  const status = (mark.evaluationStatus ?? '').toLowerCase();
  if (status === 'cancelled' || status === 'invalid' || status === 'superseded') return false;
  if (mark.participation === 'did_not_play' || mark.participation === 'insufficient') return false;
  if (mark.score == null || !Number.isFinite(mark.score)) return false;
  if (mode === 'finalized') {
    if (mark.assessmentKind === 'complementary') return status === 'completed';
    if (mark.assignmentStatus !== 'completed') return false;
  }
  return true;
}

function sameEvaluator(left: RankingMark, right: RankingMark) {
  return left.fixtureId === right.fixtureId && left.athleteId === right.athleteId && left.evaluatorUserId === right.evaluatorUserId;
}

export function currentMarks(marks: RankingMark[]): RankingMark[] {
  const kept = new Map<string, RankingMark>();
  for (const mark of marks) {
    const key = `${mark.fixtureId}:${mark.athleteId}:${mark.evaluatorUserId}`;
    const previous = kept.get(key);
    if (!previous || mark.updatedAtMs >= previous.updatedAtMs) kept.set(key, mark);
  }
  return [...kept.values()];
}

export type MatchRating = {
  fixtureId: string;
  matchLabel: string;
  opponent: string | null;
  dateLabel: string | null;
  kickoffMs: number | null;
  homeScore: number | null;
  awayScore: number | null;
  phase: string | null;
  groupName: string | null;
  average: number;
  scores: Array<{ highlight?: string; assessmentKind?: RankingMark['assessmentKind']; strengths?: string | null; improvements?: string | null; recommendation?: string | null; evaluatorUserId: string; evaluatorName: string | null; score: number; observation: string | null; technicalNotes: string | null; observations: RankingMark['observations']; videoNote: string | null; assignmentStatus: string | null; updatedAtMs: number }>;
  spread: number | null;
  review: boolean;
};

export type AthleteRanking = {
  crestUrl?: string | null;
  athleteId: string;
  name: string;
  clubName: string | null;
  position: string | null;
  positionKnown: boolean;
  age: number | null;
  ageKnown: boolean;
  matches: number;
  evaluations: number;
  evaluators: number;
  average: number | null;
  displayAverage: string | null;
  stars: number | null;
  highest: number | null;
  lowest: number | null;
  latest: number | null;
  lastEvaluationMs: number | null;
  band: ReturnType<typeof classifyAverage>;
  review: boolean;
  matchRatings: MatchRating[];
};

function filterMarks(marks: RankingMark[], query: RankingQuery) {
  return currentMarks(marks).filter((mark) => {
    if (query.evaluatorId && mark.evaluatorUserId !== query.evaluatorId) return false;
    if (query.phase && mark.phase !== query.phase) return false;
    if (query.group && mark.groupName !== query.group) return false;
    if (query.fixtureId && mark.fixtureId !== query.fixtureId) return false;
    if (query.club && (mark.clubName ?? '') !== query.club) return false;
    const when = mark.kickoffMs ?? mark.updatedAtMs;
    if (query.fromMs != null && when < query.fromMs) return false;
    if (query.toMs != null && when > query.toMs) return false;
    return true;
  });
}

export function aggregateAthletes(roster: RosterAthlete[], marks: RankingMark[], query: RankingQuery): AthleteRanking[] {
  assertRankingSeason(query.competitionSeason, query.season);
  const now = query.nowMs ?? Date.now();
  const eligible = filterMarks(marks, query).filter((mark) => isEligibleMark(mark, query.mode));
  const byAthlete = new Map<string, RankingMark[]>();
  for (const mark of eligible) {
    const list = byAthlete.get(mark.athleteId) ?? [];
    list.push(mark);
    byAthlete.set(mark.athleteId, list);
  }
  const identities = new Map<string, RosterAthlete>();
  for (const athlete of roster) {
    if (!slotVisible(athlete, query)) continue;
    identities.set(athlete.athleteId, athlete);
  }
  for (const mark of eligible) {
    if (!identities.has(mark.athleteId)) {
      identities.set(mark.athleteId, {
        athleteId: mark.athleteId,
        name: mark.athleteName,
        clubName: mark.clubName,
        position: mark.position,
        birthDate: mark.birthDate,
      });
    }
  }
  const rows: AthleteRanking[] = [];
  for (const identity of identities.values()) {
    const own = byAthlete.get(identity.athleteId) ?? [];
    if (query.minCompetitions && new Set(own.map(mark => mark.competitionId)).size < query.minCompetitions) continue;
    const byFixture = new Map<string, RankingMark[]>();
    for (const mark of own) {
      const list = byFixture.get(mark.fixtureId) ?? [];
      list.push(mark);
      byFixture.set(mark.fixtureId, list);
    }
    const matchRatings: MatchRating[] = [...byFixture.values()].map((group) => {
      const scores = group.map((mark) => mark.score as number);
      const average = scores.reduce((sum, score) => sum + score, 0) / scores.length;
      return {
        fixtureId: group[0].fixtureId,
        matchLabel: group[0].matchLabel,
        opponent: group[0].opponent,
        dateLabel: group[0].dateLabel,
        kickoffMs: group[0].kickoffMs,
        homeScore: group[0].homeScore,
        awayScore: group[0].awayScore,
        phase: group[0].phase,
        groupName: group[0].groupName,
        average,
        scores: group.map((mark) => ({
          assessmentKind: mark.assessmentKind,
          highlight: mark.highlight,
          evaluatorUserId: mark.evaluatorUserId,
          evaluatorName: mark.evaluatorName,
          score: mark.score as number,
          observation: mark.observation,
          technicalNotes: mark.technicalNotes,
          strengths: mark.strengths,
          improvements: mark.improvements,
          recommendation: mark.recommendation,
          observations: mark.observations,
          videoNote: mark.videoNote,
          assignmentStatus: mark.assignmentStatus,
          updatedAtMs: mark.updatedAtMs,
        })),
        spread: scores.length > 1 ? Math.max(...scores) - Math.min(...scores) : null,
        review: group.some((mark) => mark.assignmentStatus === 'reopened'),
      };
    }).sort((left, right) => (left.kickoffMs ?? left.scores[0]?.updatedAtMs ?? 0) - (right.kickoffMs ?? right.scores[0]?.updatedAtMs ?? 0));
    const average = matchRatings.length
      ? matchRatings.reduce((sum, match) => sum + match.average, 0) / matchRatings.length
      : null;
    const evaluators = new Set(own.map((mark) => mark.evaluatorUserId));
    const latestMatch = [...matchRatings].sort((left, right) => (right.kickoffMs ?? 0) - (left.kickoffMs ?? 0))[0];
    const age = verifiedAge(identity.birthDate, now);
    const position = identity.position?.trim() || null;
    rows.push({
      athleteId: identity.athleteId,
      name: identity.name,
      clubName: identity.clubName,
      crestUrl: identity.crestUrl ?? null,
      position,
      positionKnown: Boolean(position),
      age,
      ageKnown: age != null,
      matches: matchRatings.length,
      evaluations: own.length,
      evaluators: evaluators.size,
      average,
      displayAverage: formatAverage(average),
      stars: average == null ? null : average / 2,
      highest: matchRatings.length ? Math.max(...matchRatings.map((match) => match.average)) : null,
      lowest: matchRatings.length ? Math.min(...matchRatings.map((match) => match.average)) : null,
      latest: latestMatch?.average ?? null,
      lastEvaluationMs: own.reduce<number | null>((max, mark) => max == null || mark.updatedAtMs > max ? mark.updatedAtMs : max, null),
      band: classifyAverage(average),
      review: matchRatings.some((match) => match.review),
      matchRatings,
    });
  }
  return rows.filter((row) => matchesAthlete(row, query));
}

function matchesAthlete(row: AthleteRanking, query: RankingQuery) {
  if (query.name && !row.name.toLowerCase().includes(query.name.trim().toLowerCase())) return false;
  if (query.position === 'unknown' && row.positionKnown) return false;
  if (query.position && query.position !== 'unknown' && row.position !== query.position) return false;
  if (query.ageUnknown && row.ageKnown) return false;
  if (!query.ageUnknown && query.ageMin != null && (row.age == null || row.age < query.ageMin)) return false;
  if (!query.ageUnknown && query.ageMax != null && (row.age == null || row.age > query.ageMax)) return false;
  if (query.minMatches != null && row.matches < query.minMatches) return false;
  if (query.minEvaluations != null && row.evaluations < query.minEvaluations) return false;
  if (query.club && (row.clubName ?? '') !== query.club) return false;
  if (query.execBand) {
    const n = row.average;
    const band = n == null ? 'unevaluated' : n >= 9 ? 'exceptional' : n >= 8 ? 'high_priority'
      : n > 7 ? 'highlight' : n >= 5 ? 'watch' : 'low';
    if (band !== query.execBand) return false;
  }
  if (query.band === 'custom') {
    if (row.average == null) return false;
    if (query.customMin != null && row.average < query.customMin) return false;
    if (query.customMax != null && row.average > query.customMax) return false;
  } else if (query.band && row.band !== query.band) return false;
  return true;
}

function slotVisible(slot: RosterAthlete, query: RankingQuery) {
  if (query.club && slot.clubName !== query.club) return false;
  if (query.phase && slot.phase !== query.phase) return false;
  if (query.group && slot.groupName !== query.group) return false;
  if (query.fixtureId && slot.fixtureId && slot.fixtureId !== query.fixtureId) return false;
  if (query.fromMs != null && slot.kickoffMs != null && slot.kickoffMs < query.fromMs) return false;
  if (query.toMs != null && slot.kickoffMs != null && slot.kickoffMs > query.toMs) return false;
  return true;
}

export function sortAthletes(rows: AthleteRanking[], sort: RankingQuery['sort'] = 'average'): AthleteRanking[] {
  const copy = [...rows];
  copy.sort((left, right) => {
    if (sort === 'name') return left.name.localeCompare(right.name, 'pt-BR') || left.athleteId.localeCompare(right.athleteId);
    if (sort === 'matches') return right.matches - left.matches || left.athleteId.localeCompare(right.athleteId);
    if (sort === 'evaluations') return right.evaluations - left.evaluations || left.athleteId.localeCompare(right.athleteId);
    if (sort === 'latest') return (right.lastEvaluationMs ?? 0) - (left.lastEvaluationMs ?? 0) || left.athleteId.localeCompare(right.athleteId);
    if (sort === 'highest') return (right.highest ?? -1) - (left.highest ?? -1) || right.matches - left.matches || left.athleteId.localeCompare(right.athleteId);
    return (right.average ?? -1) - (left.average ?? -1) || right.matches - left.matches || left.athleteId.localeCompare(right.athleteId);
  });
  return copy;
}

export function paginateRanking(rows: AthleteRanking[], page = 1, pageSize = 25) {
  const size = Math.min(Math.max(pageSize || 25, 1), 100);
  const index = Math.max(page || 1, 1);
  const start = (index - 1) * size;
  return { page: index, pageSize: size, total: rows.length, rows: rows.slice(start, start + size) };
}

export function divergence(scores: number[], threshold = 2) {
  if (scores.length < 2) return { spread: null as number | null, flagged: false };
  const spread = Math.max(...scores) - Math.min(...scores);
  return { spread, flagged: spread >= threshold };
}

export function buildRanking(roster: RosterAthlete[], marks: RankingMark[], fixtures: CoverageFixture[], query: RankingQuery) {
  const aggregated = aggregateAthletes(roster, marks, query);
  const unevaluatedRows = aggregated.filter((row) => row.average == null);
  const visible = query.band === 'unevaluated' || query.execBand === 'unevaluated'
    ? unevaluatedRows
    : query.band
      ? aggregated
      : aggregated.filter((row) => row.average != null);
  const athletes = sortAthletes(visible, query.sort);
  const page = paginateRanking(athletes, query.page, query.pageSize);
  // A paginação afeta somente as linhas enviadas ao cliente.
  const selected = new Set(athletes.map(a => a.athleteId));
  const eligible = filterMarks(marks, query).filter(m => selected.has(m.athleteId) && isEligibleMark(m, query.mode));
  const restrict = Boolean(query.execBand || query.band || query.name || query.club || query.position ||
    query.ageMin != null || query.ageMax != null || query.ageUnknown || query.minCompetitions ||
    query.minEvaluations || query.minMatches || query.athleteKind);
  const relevant = new Set(eligible.map(m => m.fixtureId));
  for (const slot of roster) {
    if (slot.fixtureId && selected.has(slot.athleteId) && slotVisible(slot, query)) relevant.add(slot.fixtureId);
  }
  const scopedFixtures = fixtures.filter((fixture) => {
    if (restrict && !relevant.has(fixture.fixtureId)) return false;
    if (query.evaluatorId && !fixture.assignments.some(a => a.userId === query.evaluatorId)) return false;
    if (!fixture.official) return false;
    if (query.phase && fixture.phase !== query.phase) return false;
    if (query.group && fixture.groupName !== query.group) return false;
    if (query.fixtureId && fixture.fixtureId !== query.fixtureId) return false;
    if (query.fromMs != null && fixture.kickoffMs != null && fixture.kickoffMs < query.fromMs) return false;
    if (query.toMs != null && fixture.kickoffMs != null && fixture.kickoffMs > query.toMs) return false;
    return true;
  }).map(f => query.evaluatorId ? { ...f, assignments: f.assignments.filter(a => a.userId === query.evaluatorId) } : f);
  const assigned = scopedFixtures.filter((fixture) => fixture.assignments.length > 0);
  const complete = assigned.filter((fixture) => fixture.assignments.every((item) => item.status === 'completed'));
  const partial = assigned.filter((fixture) => fixture.assignments.some((item) => item.status === 'completed') && !fixture.assignments.every((item) => item.status === 'completed'));
  const inEvaluation = assigned.filter((fixture) => fixture.assignments.some((item) => item.status === 'in_progress' || item.status === 'reopened'));
  const bands = { above_7: 0, from_5_to_7: 0, below_5: 0, unevaluated: 0 };
  for (const athlete of athletes) bands[athlete.band] += 1;
  const positions = new Map<string, number>();
  const clubs = new Map<string, number>();
  const timeline = new Map<string, number>();
  for (const mark of eligible) {
    positions.set(mark.position?.trim() || 'Posição não informada', (positions.get(mark.position?.trim() || 'Posição não informada') ?? 0) + 1);
    clubs.set(mark.clubName || 'Clube não informado', (clubs.get(mark.clubName || 'Clube não informado') ?? 0) + 1);
    const day = new Date(mark.kickoffMs ?? mark.updatedAtMs).toISOString().slice(0, 10);
    timeline.set(day, (timeline.get(day) ?? 0) + 1);
  }
  return {
    methodology: RANKING_METHODOLOGY,
    mode: query.mode,
    preliminary: query.mode === 'preliminary',
    total: athletes.length,
    page: page.page,
    pageSize: page.pageSize,
    rows: page.rows.map((row, index) => ({ ...row, positionRank: (page.page - 1) * page.pageSize + index + 1 })),
    dataset: athletes,
    metrics: {
      officialMatches: scopedFixtures.length,
      assignedMatches: assigned.length,
      unassignedMatches: scopedFixtures.length - assigned.length,
      inEvaluation: inEvaluation.length,
      completedMatches: complete.length,
      partialMatches: partial.length,
      athletesEvaluated: athletes.filter((row) => row.average != null).length,
      individualEvaluations: eligible.length,
      above7: bands.above_7,
      from5to7: bands.from_5_to_7,
      below5: bands.below_5,
      unevaluated: query.band && query.band !== 'unevaluated' ? 0 : unevaluatedRows.length,
      activeEvaluators: new Set(eligible.map((mark) => mark.evaluatorUserId)).size,
    },
    charts: {
      distribution: [
        { key: 'above_7', label: 'Acima de 7', value: bands.above_7 },
        { key: 'from_5_to_7', label: 'De 5 a 7', value: bands.from_5_to_7 },
        { key: 'below_5', label: 'Abaixo de 5', value: bands.below_5 },
      ],
      positions: [...positions.entries()].map(([label, value]) => ({ label, value })),
      clubs: [...clubs.entries()].map(([label, value]) => ({ label, value })),
      timeline: [...timeline.entries()].sort(([left], [right]) => left.localeCompare(right)).map(([label, value]) => ({ label, value })),
      coverage: [
        { key: 'complete', label: 'Designações concluídas', value: complete.length },
        { key: 'partial', label: 'Conclusão parcial', value: partial.length },
        { key: 'open', label: 'Sem conclusão', value: assigned.length - complete.length - partial.length },
        { key: 'unassigned', label: 'Sem designação', value: scopedFixtures.length - assigned.length },
      ],
    },
    coverage: scopedFixtures.map((fixture) => ({
      fixtureId: fixture.fixtureId,
      label: fixture.label,
      assigned: fixture.assignments.length,
      completed: fixture.assignments.filter((item) => item.status === 'completed').length,
      state: fixture.assignments.length === 0
        ? 'unassigned'
        : fixture.assignments.every((item) => item.status === 'completed')
          ? 'complete'
          : fixture.assignments.some((item) => item.status === 'completed')
            ? 'partial'
            : 'open',
    })),
    evaluators: [...new Map([
      ...scopedFixtures.flatMap(f => f.assignments.map(a => [a.userId, a.name] as const)),
      ...eligible.filter(m => m.assessmentKind === 'complementary').map(m => [m.evaluatorUserId, m.evaluatorName] as const),
    ])].map(([id, name]) => {
      const tasks = scopedFixtures.flatMap(f => f.assignments.filter(a => a.userId === id));
      const completed = tasks.filter(a => a.status === 'completed').length;
      return {
        id, name, assigned: tasks.length, completed, pending: tasks.length - completed,
        athletes: new Set(eligible.filter(m => m.evaluatorUserId === id).map(m => m.athleteId)).size,
        complementary: new Set(eligible.filter(m => m.evaluatorUserId === id && m.assessmentKind === 'complementary').map(m => m.fixtureId)).size,
        percentage: tasks.length ? Math.round(completed * 100 / tasks.length) : 0,
      };
    }),
  };
}

export function exportRows(rows: AthleteRanking[]) {
  return rows.map((row, index) => ({
    posicao: index + 1,
    atleta: row.name,
    clube: row.clubName ?? 'Clube não informado',
    idade: row.ageKnown ? row.age : 'Idade não verificada',
    posicaoCampo: row.positionKnown ? row.position : 'Posição não informada',
    jogos: row.matches,
    avaliacoes: row.evaluations,
    avaliadores: row.evaluators,
    media: row.displayAverage ?? '',
    maior: row.highest == null ? '' : formatAverage(row.highest),
    menor: row.lowest == null ? '' : formatAverage(row.lowest),
    ultima: row.latest == null ? '' : formatAverage(row.latest),
    faixa: row.band,
    revisao: row.review ? 'em revisão' : '',
  }));
}

export function sameExport(left: AthleteRanking[], right: AthleteRanking[]) {
  return exportRows(left).map((row) => row.atleta).join('|') === exportRows(right).map((row) => row.atleta).join('|')
    && exportRows(left).map((row) => row.media).join('|') === exportRows(right).map((row) => row.media).join('|');
}

export function publicVideoNote(value: string | null | undefined) {
  if (!value?.trim()) return null;
  if (/x-amz|signature|token=|expires=|amazonaws|cloudfront/i.test(value)) return null;
  return value.trim();
}

export function ignoredDuplicate(left: RankingMark, right: RankingMark) {
  return sameEvaluator(left, right);
}
