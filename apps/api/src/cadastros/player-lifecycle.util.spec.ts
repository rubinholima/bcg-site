import { BadRequestException } from '@nestjs/common';
import {
  profileWithSituation,
  readSportsSituation,
  requireInactivationDate,
  requireLifecycleReason,
  situationBeforeInactivation,
  withOperationalPlayerVisibility,
} from './player-lifecycle.util';

describe('proteção do cadastro do atleta', () => {
  it('exige motivo e data', () => {
    expect(() => requireLifecycleReason('  ')).toThrow(BadRequestException);
    expect(requireLifecycleReason(' Saída do elenco ')).toBe('Saída do elenco');
    expect(() => requireInactivationDate('')).toThrow(BadRequestException);
    expect(requireInactivationDate('2026-12-01').toISOString()).toBe('2026-12-01T12:00:00.000Z');
  });

  it('guarda a situação anterior e marca desligado sem apagar o perfil', () => {
    const profile = { personal: { nickname: 'Dudu' }, sports: { situation: 'emprestado', cbf: '1' } };
    expect(situationBeforeInactivation('emprestado', null)).toBe('emprestado');
    expect(situationBeforeInactivation('desligado', null)).toBe('ativo');
    const next = profileWithSituation(profile, 'desligado') as {
      personal: { nickname: string };
      sports: { situation: string; cbf: string };
    };
    expect(next.personal.nickname).toBe('Dudu');
    expect(next.sports.cbf).toBe('1');
    expect(readSportsSituation(next)).toBe('desligado');
  });

  it('esconde a lixeira nas listas e preserva consulta por id', () => {
    expect(withOperationalPlayerVisibility({ tenantId: 't1' })).toEqual({
      AND: [{ tenantId: 't1' }, { deletedAt: null }],
    });
    expect(withOperationalPlayerVisibility({ id: { in: ['p1'] } })).toEqual({ id: { in: ['p1'] } });
    expect(withOperationalPlayerVisibility({ deletedAt: { not: null } })).toEqual({
      deletedAt: { not: null },
    });
  });
});
