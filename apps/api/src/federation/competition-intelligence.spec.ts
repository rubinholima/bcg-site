import { buildRanking } from './competition-ranking.logic';
import { TRYOUT_STAGES } from './talent-monitor.logic';
import { buildFmfExternalId } from '../fmf-scraper/fmf-fixture.util';
import {
  assertGroupScope,
  collapseMarks,
  competitionContext,
  deliverScoutingNotice,
  groupIndicators,
  selectDueNotices,
  scheduledSyncDecision,
  type ScoredMark,
} from './competition-intelligence.logic';

const mark = (patch: Partial<ScoredMark>): ScoredMark => ({
  athleteId: 'a',
  athleteName: 'Ana',
  clubName: 'Villa',
  position: 'Meia',
  birthDate: null,
  fixtureId: 'f1',
  phase: 'group',
  groupName: null,
  matchLabel: 'A x B',
  opponent: 'B',
  kickoffMs: 10,
  dateLabel: '2026-01-01',
  homeScore: 1,
  awayScore: 0,
  evaluatorUserId: 'coach',
  evaluatorName: 'Treinador',
  score: 8,
  participation: null,
  evaluationStatus: null,
  assignmentStatus: 'completed',
  updatedAtMs: 10,
  observation: null,
  technicalNotes: null,
  observations: null,
  videoNote: null,
  ...patch,
});

describe('inteligência entre competições', () => {
  it('não conta o mesmo jogo nem a mesma avaliação operacional duas vezes', () => {
    const collapsed = collapseMarks([
      mark({ source: 'operational', canonicalMatchKey: 'fmf-1', competitionId: 'interna', competitionName: 'Copa', season: '2026' }),
      mark({ source: 'scouting', fixtureId: 'ext', canonicalMatchKey: 'fmf-1', competitionId: 'interna', competitionName: 'Copa', season: '2026' }),
      mark({ source: 'scouting', fixtureId: 'outro', canonicalMatchKey: 'jogo-2', score: 6, competitionId: 'externa', competitionName: 'Copa externa', season: '2027', category: 'sub17' }),
    ]);
    expect(collapsed).toHaveLength(2);
    const ranked = buildRanking([], collapsed, [], { mode: 'finalized', competitionSeason: 'all' });
    const context = competitionContext(ranked.dataset, collapsed, 'finalized', 2);
    expect(context).toHaveLength(1);
    expect(context[0].competitions).toBe(2);
    expect(context[0].matches).toBe(2);
    expect(context[0].average).toBeCloseTo(7, 5);
  });

  it('separa empresas e não soma interesses como atletas', () => {
    expect(() => assertGroupScope(['clube-a'], ['clube-a', 'clube-b'])).toThrow(/outra empresa/);
    expect(() => assertGroupScope(['clube-a'], ['clube-a'])).not.toThrow();
    expect(assertGroupScope(null, ['clube-a', 'clube-b'])).toHaveLength(2);
    const indicators = groupIndicators([
      { tenantId: 'a', competitionId: 'c1', origin: 'internal', fixtureKey: 'jogo', assigned: true, evaluated: true, athleteId: 'ana', internal: false, average: 8, monitored: true, interests: ['captacao_bcg', 'agenciamento'], secondPending: true, taskOverdue: false },
      { tenantId: 'a', competitionId: 'c2', origin: 'external', fixtureKey: 'jogo', assigned: true, evaluated: true, athleteId: 'ana', internal: false, average: 8, monitored: true, interests: ['captacao_bcg'], secondPending: false, taskOverdue: true },
    ]);
    expect(indicators.matches).toBe(1);
    expect(indicators.uniqueAthletes).toBe(1);
    expect(indicators.recruitmentInterests).toBe(1);
    expect(indicators.representationInterests).toBe(1);
    expect(indicators.overdueTasks).toBe(1);
  });

  it('entrega aviso simulado sem repetir e só roda agenda autorizada', () => {
    const first = deliverScoutingNotice({ recipientUserId: 'u', kind: 'assignment', subjectId: 'jogo', alreadySent: [], inApp: true, email: false, transport: 'mock' });
    expect(first.delivered).toBe(true);
    expect(first.dispatch).toBe(false);
    expect(deliverScoutingNotice({ recipientUserId: 'u', kind: 'assignment', subjectId: 'jogo', alreadySent: [first.key], inApp: true, email: false, transport: 'mock' }).delivered).toBe(false);
    expect(deliverScoutingNotice({ recipientUserId: 'u', kind: 'assignment', subjectId: 'jogo', alreadySent: [], inApp: true, email: true, transport: 'mock' }).emailBlocked).toBe(true);
    expect(scheduledSyncDecision({ environmentEnabled: false, syncEnabled: true, nextSyncAtMs: null, lockUntilMs: null, nowMs: 1, failed: false, intervalHours: 24 }).run).toBe(false);
    expect(scheduledSyncDecision({ environmentEnabled: true, syncEnabled: true, nextSyncAtMs: null, lockUntilMs: null, nowMs: 1, failed: true, intervalHours: 24 }).nextSyncAtMs).toBe(1 + 48 * 60 * 60 * 1000);
    expect(scheduledSyncDecision({ environmentEnabled: true, syncEnabled: true, nextSyncAtMs: null, lockUntilMs: 50, nowMs: 10, failed: false, intervalHours: 24 }).reason).toMatch(/andamento/);
    const due = selectDueNotices([
      { recipientUserId: 'u', kind: 'upcoming-assignment', subjectId: 'jogo', dueMs: 20, open: true },
      { recipientUserId: 'u', kind: 'task-deadline', subjectId: 'tarefa', dueMs: 1, open: true },
    ], 10, []);
    expect(due.map((item) => item.kind)).toEqual(['upcoming-assignment', 'task-deadline-overdue']);
    expect(due.every((item) => item.dispatch === false && item.delivered)).toBe(true);
    expect(buildFmfExternalId(1, { fmfJogoNumber: 3, homeName: 'A', awayName: 'B' } as never)).toBe('fmf-d1-j3');
    expect(TRYOUT_STAGES).toContain('tryout');
  });
});
