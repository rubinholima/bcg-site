import { canEditCompetitionMatch, isFootballSupervisorJobRole } from './competition-match-edit-access.util';

describe('isFootballSupervisorJobRole', () => {
  it('aceita cargo de supervisor de futebol', () => {
    expect(isFootballSupervisorJobRole({ name: 'Supervisor de Futebol', code: 'SUPERVISOR', forFootball: true, department: null })).toBe(true);
  });
  it('rejeita supervisor de psicologia', () => {
    expect(isFootballSupervisorJobRole({ name: 'Supervisor Psicologia', code: 'SUPERVISOR', forFootball: false, department: null })).toBe(false);
  });
});

describe('canEditCompetitionMatch', () => {
  it('permite supervisor por vínculo sem módulo coordenador', () => {
    expect(
      canEditCompetitionMatch({
        actorId: 'u1',
        role: 'captador',
        coordinatorModule: false,
        competitionCoordinatorUserId: null,
        footballSupervisor: true,
      }),
    ).toBe(true);
  });
  it('nega avaliador comum', () => {
    expect(
      canEditCompetitionMatch({
        actorId: 'u1',
        role: 'captador',
        coordinatorModule: false,
        competitionCoordinatorUserId: null,
        footballSupervisor: false,
      }),
    ).toBe(false);
  });
});