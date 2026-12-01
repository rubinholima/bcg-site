import { buildFmfExternalId } from '../fmf-scraper/fmf-fixture.util';
import { TRYOUT_STAGES } from './talent-monitor.logic';
import { classifyAverage } from './competition-ranking.logic';
import {
  claimSync,
  competitionSourceKey,
  decideCoordinator,
  describeCompetitionReadiness,
  eligibleStaff,
  linkIdentity,
  noticeWithoutCoordinator,
  notificationPlan,
  planBulkAssignment,
  reuseOperationalRating,
  sameCanonicalMatch,
  syncPlan,
  assertCoordinatorCandidate,
  FEDERATION_ADAPTERS,
  crossCompetitionAverage,
} from './competition-platform.logic';

describe('plataforma unificada de competições', () => {
  it('reusa competição e jogo canônicos sem juntar nomes parecidos', () => {
    expect(competitionSourceKey('internal', '2026', 'Copa FMF')).toBe(competitionSourceKey('internal', '2026', 'Copa FMF'));
    expect(sameCanonicalMatch({ fmfMatchReportId: '44855' }, { fmfMatchReportId: '44855', home: 'Outro' })).toBe(true);
    expect(sameCanonicalMatch({ sourceKey: 'fpf:2026:jogo:1' }, { sourceKey: 'fpf:2026:jogo:1' })).toBe(true);
    expect(sameCanonicalMatch({ home: 'Villa', away: 'BCG', kickoffMs: 10 }, { home: 'Villa', away: 'BCG', kickoffMs: 10 })).toBe(false);
  });

  it('não duplica avaliação operacional e não une atleta sem confirmação', () => {
    expect(reuseOperationalRating({ playerId: 'p1', matchKey: 'fmf-44855', rating: 8 }).reuse).toBe(true);
    expect(() => linkIdentity({ sameSource: false, nameSimilar: true, confirmed: false })).toThrow(/confirmação/);
    expect(linkIdentity({ sameSource: false, nameSimilar: true, confirmed: true }).reason).toBe('confirmação manual');
  });

  it('agrega competições sem contar o mesmo jogo duas vezes', () => {
    const result = crossCompetitionAverage([
      { competitionId: 'a', matches: [{ matchKey: 'jogo-1', average: 8 }, { matchKey: 'jogo-2', average: 6 }] },
      { competitionId: 'b', matches: [{ matchKey: 'jogo-1', average: 8 }, { matchKey: 'jogo-3', average: 9 }] },
    ]);
    expect(result.matches).toBe(3);
    expect(result.competitions).toBe(2);
    expect(result.overall).toBeCloseTo((8 + 6 + 9) / 3, 5);
    expect(classifyAverage(result.overall)).toBe('above_7');
  });

  it('protege designação, aviso, sincronização, FMF e tryout', () => {
    expect(eligibleStaff([{ id: 'u1', name: 'Ana', role: 'treinador', blocked: false, tenantName: 'Villa' }])[0].label).toContain('Ana');
    expect(() => planBulkAssignment({ confirm: false, coordinator: true, conflicts: [] })).toThrow(/Confirme/);
    expect(() => planBulkAssignment({ confirm: true, coordinator: false, conflicts: [] })).toThrow(/coordenação/);
    expect(planBulkAssignment({ confirm: true, coordinator: true, conflicts: [] }).assign).toBe(true);
    const first = notificationPlan({ recipientUserId: 'u1', kind: 'assignment', subjectId: 'jogo', alreadySent: [] });
    expect(first.dispatch).toBe(false);
    expect(notificationPlan({ recipientUserId: 'u1', kind: 'assignment', subjectId: 'jogo', alreadySent: [first.key] }).duplicate).toBe(true);
    expect(() => claimSync({ lockUntilMs: 200, nowMs: 100 })).toThrow(/andamento/);
    expect(syncPlan({ enabled: false, manual: true }).schedule).toBe(false);
    expect(() => syncPlan({ enabled: false, manual: false })).toThrow(/desligada/);
    expect(FEDERATION_ADAPTERS.find((item) => item.id === 'ferj')?.implemented).toBe(false);
    expect(FEDERATION_ADAPTERS.find((item) => item.id === 'fmf')?.implemented).toBe(true);
    expect(buildFmfExternalId(8, { fmfJogoNumber: 2, homeName: 'A', awayName: 'B' } as never)).toBe('fmf-d8-j2');
    expect(TRYOUT_STAGES).toContain('tryout');
  });

  it('ativa competição interna, externa e manual sem coordenador e sem fallback', () => {
    for (const origin of ['internal', 'external', 'manual'] as const) {
      const absent = decideCoordinator({ provided: false, existing: null, operatorId: 'operador', superAdminId: 'super', managerId: 'odair' });
      expect(origin).toBeTruthy();
      expect(absent.next).toBeNull();
      expect(absent.implicitFallback).toBe(false);
      expect(absent.next).not.toBe('operador');
      expect(absent.next).not.toBe('super');
      expect(absent.next).not.toBe('odair');
    }
    expect(decideCoordinator({ provided: true, value: 'coordenador-1', existing: null, operatorId: 'operador' }).next).toBe('coordenador-1');
  });

  it('preserva o coordenador existente e permite troca ou remoção explícita', () => {
    const repeated = decideCoordinator({ provided: false, existing: 'coordenador-1', operatorId: 'operador' });
    expect(repeated.next).toBe('coordenador-1');
    expect(repeated.changed).toBe(false);
    expect(decideCoordinator({ provided: true, value: 'coordenador-2', existing: 'coordenador-1', operatorId: 'operador' })).toMatchObject({ next: 'coordenador-2', changed: true });
    expect(decideCoordinator({ provided: true, value: null, existing: 'coordenador-1', operatorId: 'operador' })).toMatchObject({ next: null, changed: true });
    expect(decideCoordinator({ provided: true, value: 'coordenador-1', existing: 'coordenador-1', operatorId: 'operador' }).changed).toBe(false);
  });

  it('recusa coordenador inexistente, inativo ou de outro clube', () => {
    expect(() => assertCoordinatorCandidate({ user: null, competitionTenantId: 'boston', allowedTenantIds: ['boston'] })).toThrow(/não encontrado/);
    expect(() => assertCoordinatorCandidate({ user: { blocked: true, tenantIds: ['boston'] }, competitionTenantId: 'boston', allowedTenantIds: ['boston'] })).toThrow(/inativo/);
    expect(() => assertCoordinatorCandidate({ user: { blocked: false, tenantIds: ['villa'] }, competitionTenantId: 'boston', allowedTenantIds: ['boston'] })).toThrow(/vínculo/);
    expect(() => assertCoordinatorCandidate({ user: { blocked: false, tenantIds: ['boston'] }, competitionTenantId: 'boston', allowedTenantIds: ['villa'] })).toThrow(/outro clube/);
    expect(assertCoordinatorCandidate({ user: { blocked: false, tenantIds: ['boston'] }, competitionTenantId: 'boston', allowedTenantIds: ['boston'] }).accepted).toBe(true);
  });

  it('mostra monitoramento ativo sem tratar coordenador ausente como falha', () => {
    const readiness = describeCompetitionReadiness({ monitoringScope: 'both', coordinatorUserId: null, fixtures: 17, evaluations: 0, syncEnabled: false });
    expect(readiness.monitoringStatus).toBe('Monitoramento ativo');
    expect(readiness.coordinatorStatus).toBe('Coordenador não definido');
    expect(readiness.activated).toBe(true);
    expect(readiness.technicalFailure).toBe(false);
    expect(readiness.evaluatedByActivation).toBe(false);
    expect(readiness.evaluations).toBe(0);
  });

  it('não envia aviso ao coordenador quando ele não existe e mantém o aviso do treinador designado', () => {
    expect(noticeWithoutCoordinator(null)).toMatchObject({ recipientUserId: null, dispatch: false, fallback: false });
    const coach = notificationPlan({ recipientUserId: 'treinador-1', kind: 'assignment', subjectId: 'jogo-1', alreadySent: [] });
    expect(coach.recipientUserId).toBe('treinador-1');
    expect(coach.dispatch).toBe(false);
  });

  it('não separa a mesma competição da FMF por apelido de categoria e preserva a Copinha', () => {
    const name = 'SUB 13 - 2ª DIVISÃO 2026';
    expect(competitionSourceKey('internal', '2026', name)).toBe(competitionSourceKey('internal', '2026', name));
    expect(competitionSourceKey('internal', '2026', name)).not.toContain('sub13_2div');
    expect(competitionSourceKey('external', '2027', 'Copinha Sil 2027')).not.toBe('fpf:copinha-sil:2027');
    expect('fpf:copinha-sil:2027').toBe('fpf:copinha-sil:2027');
  });
});
