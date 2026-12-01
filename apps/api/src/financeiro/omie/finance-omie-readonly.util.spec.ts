import { assertOmieFinanceReadOnly, classifyMirrorForCanonical, maskAccountNumber, matchParticipantIdentity, normalizeOmieAccount, normalizeOmieCategory, normalizeOmieMovements, omieRetryDecision, planCatalogUpsert, redactOmieText, syncCoverage } from './finance-omie-readonly.util';
import { normalizeOmieTitulo } from './finance-omie-normalize.util';

describe('omie read-only integration', () => {
  it('recusa método de escrita e aceita a lista oficial', () => {
    expect(() => assertOmieFinanceReadOnly('/financas/contapagar/', 'LancarPagamento')).toThrow(/escrita/);
    expect(() => assertOmieFinanceReadOnly('/financas/mf/', 'ListarMovimentos')).not.toThrow();
    expect(() => assertOmieFinanceReadOnly('/geral/contacorrente/', 'IncluirContaCorrente')).toThrow();
  });

  it('não trata 40 páginas como o fim quando a Omie informa mais páginas', () => {
    const first = syncCoverage({ startPage: 1, pagesProcessed: 40, totalPages: 57, lastPageFull: true, failed: false });
    expect(first).toEqual({ status: 'partial', nextPage: 41, complete: false });
    const second = syncCoverage({ startPage: 41, pagesProcessed: 17, totalPages: 57, lastPageFull: true, failed: false });
    expect(second.complete).toBe(true);
    expect(second.nextPage).toBeNull();
  });

  it('retoma a página interrompida e não repete retry de autenticação', () => {
    expect(syncCoverage({ startPage: 10, pagesProcessed: 3, totalPages: 20, lastPageFull: true, failed: true }).nextPage).toBe(13);
    expect(omieRetryDecision('Consumo indevido 8020', 1).retry).toBe(true);
    expect(omieRetryDecision('app_key inválida', 0).retry).toBe(false);
  });

  it('normaliza conta, categoria e liquidação sem inventar saldo ou valor pago', () => {
    expect(normalizeOmieAccount({ nCodCC: '9007199254740993', descricao: 'Banco', numero_conta_corrente: '123456-7' })).toMatchObject({
      externalId: '9007199254740993',
      currency: null,
      balance: null,
      maskedAccount: '****4567',
    });
    expect(maskAccountNumber('123456-7')).toBe('****4567');
    expect(normalizeOmieCategory({ codigo: '1.01.01', descricao: 'Receita', categoria_superior: '1.01', conta_receita: 'S', conta_inativa: 'N' })).toMatchObject({
      classification: 'income',
      parentExternalId: '1.01',
    });
    expect(normalizeOmieMovements([{ detalhes: { nCodBaixa: '55', nCodTitulo: '9', cStatus: 'RECEBIDO' }, resumo: {} }])[0]).toMatchObject({
      paidAmount: null,
      incomplete: true,
      externalSettlementId: '55',
    });
    const many = normalizeOmieMovements([
      { detalhes: { nCodBaixa: '1', nCodTitulo: '9' }, resumo: { nValPago: 10 } },
      { detalhes: { nCodBaixa: '2', nCodTitulo: '9' }, resumo: { nValPago: 5 } },
    ]);
    expect(many).toHaveLength(2);
  });

  it('mantém valor pago desconhecido como nulo e marca título histórico incompleto', () => {
    const normalized = normalizeOmieTitulo({ codigo_lancamento_omie: '10', status_titulo: 'PAGO', valor_documento: 100 }, 'pagar');
    expect(normalized?.paidAmount).toBeNull();
    expect(classifyMirrorForCanonical({
      linked: false,
      conflict: false,
      ambiguous: false,
      accountMapped: true,
      categoryMapped: true,
      participantMapped: true,
      sourceStatus: 'PAGO',
      settlementCompleteness: 'incomplete',
    })).toBe('historical_unverified');
  });

  it('não duplica catálogo, não casa participante só pelo nome e reda credencial', () => {
    expect(planCatalogUpsert(['1'], ['1', '1', '2'])).toEqual({ created: 1, unchanged: 1, duplicatePageIgnored: 1 });
    expect(matchParticipantIdentity({ externalId: '9', documentNumber: '123', knownExternalIds: [], documents: { '123': ['a', 'b'] } })).toBe('ambiguous');
    expect(redactOmieText('{"app_key":"abc","app_secret":"xyz"}')).not.toContain('xyz');
  });
});
