import {
  coachingRoleSlug,
  isActiveTechnicalStaff,
  isEligibleTryoutCoach,
} from './tryout-coach-eligibility.util';

describe('elegibilidade do treinador de tryout', () => {
  it('aceita slug e nome cadastrado da comissão', () => {
    expect(coachingRoleSlug('tecnico')).toBe('tecnico');
    expect(coachingRoleSlug('Técnico')).toBe('tecnico');
    expect(coachingRoleSlug('TREINADOR')).toBe('tecnico');
    expect(coachingRoleSlug('Auxiliar técnico')).toBe('auxiliar_tecnico');
    expect(coachingRoleSlug('Treinador de goleiros')).toBe('treinador_goleiros');
    expect(isEligibleTryoutCoach({ role: 'Médico' })).toBe(false);
    expect(isEligibleTryoutCoach({ role: 'Fisioterapeuta' })).toBe(false);
    expect(isEligibleTryoutCoach({ jobRoleName: 'Técnico' })).toBe(true);
  });

  it('considera inativo quem já encerrou o contrato', () => {
    expect(isActiveTechnicalStaff(null)).toBe(true);
    expect(isActiveTechnicalStaff(new Date('2020-01-01'), new Date('2026-11-30'))).toBe(false);
    expect(isActiveTechnicalStaff(new Date('2027-01-01'), new Date('2026-11-30'))).toBe(true);
  });
});
