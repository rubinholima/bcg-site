import { buildFmfExternalId } from '../fmf-scraper/fmf-fixture.util';
import { classifyRating, starsFromScore } from './competition-monitor.logic';
import {
  aggregateAthletes,
  assertCanReadRanking,
  assertRankingSeason,
  buildRanking,
  classifyAverage,
  divergence,
  exportRows,
  formatAverage,
  isEligibleMark,
  publicVideoNote,
  sameExport,
  type RankingMark,
  type RankingQuery,
} from './competition-ranking.logic';

function mark(partial: Partial<RankingMark> & Pick<RankingMark, 'fixtureId' | 'evaluatorUserId' | 'score'>): RankingMark {
  return {
    athleteId: 'teste',
    athleteName: 'Atleta teste',
    clubName: 'Clube teste',
    position: 'Meia',
    birthDate: '2008-05-02',
    phase: 'group',
    groupName: 'Grupo 1',
    matchLabel: partial.fixtureId,
    opponent: 'Adversário teste',
    kickoffMs: 1_700_000_000_000,
    dateLabel: '10/01/2027',
    homeScore: null,
    awayScore: null,
    evaluatorName: partial.evaluatorUserId,
    participation: null,
    evaluationStatus: 'draft',
    assignmentStatus: 'completed',
    updatedAtMs: 1_700_000_000_000,
    observation: 'Observação teste',
    technicalNotes: null,
    observations: [{ minute: 15, text: 'Posicionamento' }],
    videoNote: null,
    synthetic: true,
    ...partial,
  };
}

const query = (partial: Partial<RankingQuery> = {}): RankingQuery => ({
  mode: 'finalized',
  competitionSeason: '2027',
  ...partial,
});

describe('ranking de talentos', () => {
  const sample = [
    mark({ fixtureId: 'm1', evaluatorUserId: 'a', score: 8 }),
    mark({ fixtureId: 'm1', evaluatorUserId: 'b', score: 9 }),
    mark({ fixtureId: 'm1', evaluatorUserId: 'c', score: 8.5 }),
    mark({ fixtureId: 'm2', evaluatorUserId: 'a', score: 7.5 }),
    mark({ fixtureId: 'm3', evaluatorUserId: 'a', score: 9 }),
    mark({ fixtureId: 'm3', evaluatorUserId: 'b', score: 8 }),
  ];

  it('dá o mesmo peso a cada jogo e preserva a nota de cada treinador', () => {
    const [athlete] = aggregateAthletes([], sample, query());
    expect(athlete.matchRatings.map((match) => match.average)).toEqual([8.5, 7.5, 8.5]);
    expect(athlete.average).toBeCloseTo(8.166666, 5);
    expect(formatAverage(athlete.average)).toBe('8.17');
    expect(athlete.evaluations).toBe(6);
    expect(athlete.evaluators).toBe(3);
    expect(athlete.matches).toBe(3);
    expect(classifyAverage(athlete.average)).toBe('above_7');
    expect(athlete.matchRatings[0].scores.map((score) => score.score)).toEqual([8, 9, 8.5]);
  });

  it('classifica 5 e 7 na faixa intermediária e ignora ausência sem tratar como zero', () => {
    expect(classifyAverage(7)).toBe('from_5_to_7');
    expect(classifyAverage(5)).toBe('from_5_to_7');
    expect(classifyAverage(7.0000001)).toBe('above_7');
    expect(classifyAverage(4.999999)).toBe('below_5');
    expect(classifyAverage(null)).toBe('unevaluated');
    const rows = aggregateAthletes([], [
      mark({ athleteId: 'zero', fixtureId: 'm1', evaluatorUserId: 'a', score: 0 }),
      mark({ athleteId: 'zero', fixtureId: 'm1', evaluatorUserId: 'b', score: null }),
      mark({ athleteId: 'zero', fixtureId: 'm1', evaluatorUserId: 'c', score: 8, participation: 'did_not_play' }),
      mark({ athleteId: 'zero', fixtureId: 'm1', evaluatorUserId: 'd', score: 8, participation: 'insufficient' }),
      mark({ athleteId: 'zero', fixtureId: 'm1', evaluatorUserId: 'e', score: 8, evaluationStatus: 'cancelled' }),
      mark({ athleteId: 'zero', fixtureId: 'm1', evaluatorUserId: 'f', score: 2, evaluationStatus: 'superseded', updatedAtMs: 1 }),
      mark({ athleteId: 'zero', fixtureId: 'm1', evaluatorUserId: 'f', score: 0, updatedAtMs: 2 }),
    ], query());
    expect(rows[0].average).toBe(0);
    expect(rows[0].evaluations).toBe(2);
    expect(rows[0].band).toBe('below_5');
  });

  it('separa rascunho, finalização e reabertura sem contar revisão antiga', () => {
    const marks = [
      mark({ fixtureId: 'm1', evaluatorUserId: 'a', score: 9, assignmentStatus: 'in_progress' }),
      mark({ fixtureId: 'm1', evaluatorUserId: 'b', score: 8, assignmentStatus: 'completed', revisions: [{ score: 2 }] }),
      mark({ fixtureId: 'm1', evaluatorUserId: 'c', score: 6, assignmentStatus: 'reopened' }),
    ];
    expect(isEligibleMark(marks[0], 'finalized')).toBe(false);
    expect(isEligibleMark(marks[0], 'preliminary')).toBe(true);
    expect(isEligibleMark(marks[2], 'finalized')).toBe(false);
    const finalOnly = aggregateAthletes([], marks, query());
    const live = aggregateAthletes([], marks, query({ mode: 'preliminary' }));
    expect(finalOnly[0].average).toBe(8);
    expect(finalOnly[0].review).toBe(false);
    expect(live[0].average).toBeCloseTo((9 + 8 + 6) / 3, 5);
    expect(live[0].review).toBe(true);
    expect(live[0].matchRatings[0].scores).toHaveLength(3);
  });

  it('filtra por jogos mínimos, posição e treinador no mesmo conjunto', () => {
    const second = mark({ athleteId: 'outro', athleteName: 'Reserva teste', position: 'Zagueiro', fixtureId: 'm9', evaluatorUserId: 'a', score: 6 });
    const ranked = buildRanking([], [...sample, second], [], query({ minMatches: 2, position: 'Meia' }));
    expect(ranked.dataset.map((row) => row.athleteId)).toEqual(['teste']);
    expect(ranked.total).toBe(1);
    const coach = buildRanking([], sample, [], query({ evaluatorId: 'a' }));
    expect(coach.dataset[0].average).toBeCloseTo((8 + 7.5 + 9) / 3, 5);
    expect(coach.dataset[0].evaluators).toBe(1);
    const exported = exportRows(coach.dataset);
    expect(sameExport(coach.dataset, coach.dataset)).toBe(true);
    expect(exported[0].media).toBe(formatAverage(coach.dataset[0].average));
    expect(exported[0]).not.toHaveProperty('video');
  });

  it('isola temporada, perfil, divergência e autorização', () => {
    expect(() => assertRankingSeason('2027', '2026')).toThrow(/2026/);
    expect(() => assertCanReadRanking(false)).toThrow(/coordenação/);
    assertCanReadRanking(true);
    const [athlete] = aggregateAthletes([], sample, query());
    expect(athlete.matchRatings).toHaveLength(3);
    expect(athlete.highest).toBe(8.5);
    expect(athlete.lowest).toBe(7.5);
    expect(athlete.latest).toBe(8.5);
    expect(divergence([9, 6], 2).flagged).toBe(true);
    expect(divergence([8, 9], 2).flagged).toBe(false);
    expect(publicVideoNote('https://bucket.amazonaws.com/file?X-Amz-Signature=abc')).toBeNull();
    expect(starsFromScore(8)).toBe(4);
    expect(classifyRating(null)).toBe('unevaluated');
    expect(buildFmfExternalId(3, { fmfJogoNumber: 9, homeName: 'A', awayName: 'B' } as never)).toBe('fmf-d3-j9');
  });
});
