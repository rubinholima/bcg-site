import { buildFmfExternalId } from '../fmf-scraper/fmf-fixture.util';
import { aggregateAthletes, type RankingMark } from './competition-ranking.logic';
import { classifyRating } from './competition-monitor.logic';
import {
  TRYOUT_STAGES,
  appendHistory,
  assertCanManageOpportunity,
  assertTransition,
  countInterests,
  filterMonitors,
  handoffPlan,
  participationState,
  planMonitor,
  secondObservation,
} from './talent-monitor.logic';

const mark = (score: number): RankingMark => ({
  athleteId: 'ext-1',
  athleteName: 'Atleta teste',
  clubName: 'Clube teste',
  position: 'Meia',
  birthDate: '2010-01-01',
  fixtureId: 'jogo-1',
  phase: 'group',
  groupName: 'Grupo 1',
  matchLabel: 'Teste',
  opponent: 'Adversário teste',
  kickoffMs: 1,
  dateLabel: null,
  homeScore: null,
  awayScore: null,
  evaluatorUserId: 'coach',
  evaluatorName: 'Treinador teste',
  score,
  participation: null,
  evaluationStatus: 'draft',
  assignmentStatus: 'completed',
  updatedAtMs: 1,
  observation: 'Observação teste',
  technicalNotes: null,
  observations: null,
  videoNote: null,
  synthetic: true,
});

describe('monitoramento de talentos', () => {
  it('impede monitoramento duplicado e reabre um registro arquivado', () => {
    expect(planMonitor(null)).toBe('create');
    expect(planMonitor({ status: 'archived' })).toBe('reactivate');
    expect(() => planMonitor({ status: 'active' })).toThrow(/monitoramento/);
  });

  it('autoriza transições, exige motivo e bloqueia contato sem salvaguarda', () => {
    assertTransition({ current: 'identificado', next: 'monitoramento', guardianAuthorization: 'desconhecido' });
    expect(() => assertTransition({ current: 'identificado', next: 'negociacao', guardianAuthorization: 'nao_se_aplica' })).toThrow(/não autorizada/);
    expect(() => assertTransition({ current: 'interesse', next: 'encerrado', guardianAuthorization: 'nao_se_aplica' })).toThrow(/motivo/);
    expect(() => assertTransition({ current: 'interesse', next: 'contato', guardianAuthorization: 'desconhecido' })).toThrow(/autorização/);
    assertTransition({ current: 'interesse', next: 'contato', guardianAuthorization: 'registrada', reason: null });
    const history = appendHistory([{ stage: 'identificado' }], { stage: 'monitoramento', actorId: 'coord' });
    expect(history).toHaveLength(2);
  });

  it('mantém interesses independentes da etapa e não soma atletas repetidos', () => {
    const counts = countInterests([
      { athleteId: 'ext-1', kinds: ['captacao_bcg', 'agenciamento'] },
      { athleteId: 'ext-2', kinds: ['monitoramento_futuro'] },
    ]);
    expect(counts.athletes).toBe(2);
    expect(counts.captacao + counts.agenciamento + counts.futuro).toBe(3);
    const filtered = filterMonitors([
      { stage: 'analise', priority: 'alta', kinds: ['captacao_bcg'], coordinatorUserId: 'c1', overdue: true, name: 'Atleta teste' },
      { stage: 'monitoramento', priority: 'baixa', kinds: ['agenciamento'], coordinatorUserId: 'c2', overdue: false, name: 'Outro teste' },
    ], { stage: 'analise', overdue: true });
    expect(filtered).toHaveLength(1);
  });

  it('preserva nota, prospecto, participação e o fluxo de tryout', () => {
    const [athlete] = aggregateAthletes([], [mark(8), { ...mark(9), evaluatorUserId: 'outro' }], { mode: 'finalized', competitionSeason: '2027' });
    expect(athlete.average).toBe(8.5);
    expect(secondObservation({ athleteId: 'ext-1', objectives: 'Saída de bola', previousScore: 8 }).preservedScore).toBe(8);
    expect(participationState(false)).toBe('nao_confirmado');
    expect(participationState(true)).toBe('confirmado');
    expect(handoffPlan('prospect-1')).toEqual({ prospectId: 'prospect-1', createProspect: false, playerId: null, approveAdmission: false });
    expect(handoffPlan(null).createProspect).toBe(true);
    expect(TRYOUT_STAGES).toContain('tryout');
    expect(() => assertCanManageOpportunity(false)).toThrow(/coordenação/);
    expect(classifyRating(null)).toBe('unevaluated');
    expect(buildFmfExternalId(2, { fmfJogoNumber: 5, homeName: 'A', awayName: 'B' } as never)).toBe('fmf-d2-j5');
  });
});
