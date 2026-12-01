import {
  classifyCoachTryoutTask,
  coachEvaluationPath,
  destinationFromTryoutNotice,
  pendingAthleteCount,
  staffIdsForCoachEmail,
} from './tryout-coach-inbox.util';

describe('inbox do treinador de tryout', () => {
  it('resolve o cadastro da comissão pelo e-mail do usuário', () => {
    const ids = staffIdsForCoachEmail(
      [
        { id: 'coach-a', email: 'Treinador@Clube.com' },
        { id: 'coach-b', email: 'outro@clube.com' },
      ],
      'treinador@clube.com',
    );
    expect(ids).toEqual(['coach-a']);
    expect(staffIdsForCoachEmail([{ id: 'x', email: null }], 'treinador@clube.com')).toEqual([]);
  });

  it('separa pendente, em andamento, concluída e nova semana', () => {
    expect(
      classifyCoachTryoutTask({ stage: 'aguardando_treinador', cycleNumber: 1, evaluations: [] }),
    ).toBe('awaiting');
    expect(
      classifyCoachTryoutTask({ stage: 'em_avaliacao_campo', cycleNumber: 1, evaluations: [] }),
    ).toBe('in_progress');
    expect(
      classifyCoachTryoutTask({
        stage: 'aguardando_gerencia',
        cycleNumber: 1,
        evaluations: [{ cycleNumber: 1, outcome: 'aprovado' }],
      }),
    ).toBe('submitted');
    expect(
      classifyCoachTryoutTask({
        stage: 'em_avaliacao_campo',
        cycleNumber: 2,
        evaluations: [{ cycleNumber: 1, outcome: 'mais_uma_semana' }],
      }),
    ).toBe('additional');
  });

  it('não conta avaliação concluída nem o mesmo atleta duas vezes', () => {
    const count = pendingAthleteCount([
      { prospectId: 'p1', status: 'awaiting' },
      { prospectId: 'p1', status: 'in_progress' },
      { prospectId: 'p2', status: 'submitted' },
      { prospectId: 'p3', status: 'additional' },
    ]);
    expect(count).toBe(2);
  });

  it('aviso antigo abre a avaliação e aviso sem id cai na lista', () => {
    expect(
      destinationFromTryoutNotice({
        title: 'Nova avaliação de Tryout',
        message: 'Você possui uma avaliação de atleta pendente.\nTryout prospect-1',
      }),
    ).toBe(coachEvaluationPath('prospect-1'));
    expect(
      destinationFromTryoutNotice({
        title: 'Nova avaliação de Tryout',
        message: 'Você possui uma avaliação de atleta pendente.',
      }),
    ).toBe('/dashboard/futebol/treinadores/tryouts');
  });

  it('leitura do aviso não muda o status da avaliação', () => {
    const before = classifyCoachTryoutTask({
      stage: 'aguardando_treinador',
      cycleNumber: 1,
      evaluations: [],
    });
    destinationFromTryoutNotice({
      title: 'Nova avaliação de Tryout',
      message: 'Tryout prospect-1',
    });
    expect(before).toBe('awaiting');
  });

  it('outro aviso não vira destino de tryout', () => {
    expect(destinationFromTryoutNotice({ title: 'Aviso geral', message: 'Reunião amanhã' })).toBeNull();
  });
});
