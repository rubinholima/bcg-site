import { buildFmfExternalId } from '../fmf-scraper/fmf-fixture.util';
import { TRYOUT_STAGES } from './talent-monitor.logic';
import { classifyAverage } from './competition-ranking.logic';
import {
  FEDERATION_ADAPTERS,
  claimSync,
  competitionSourceKey,
  crossCompetitionAverage,
  eligibleStaff,
  linkIdentity,
  notificationPlan,
  planBulkAssignment,
  reuseOperationalRating,
  sameCanonicalMatch,
  syncPlan,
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
});
