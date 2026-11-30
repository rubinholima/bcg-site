import {
  FOOTBALL_MANUAL_STATUS_BLOCKED,
  hasFootballManagerApproval,
  isFootballPurchaseDepartment,
  requesterPurchaseStatusLabel,
} from './purchase-football-gate.util';

describe('purchase football gate', () => {
  it('reconhece departamento de futebol e preserva os demais', () => {
    expect(isFootballPurchaseDepartment('Futebol')).toBe(true);
    expect(isFootballPurchaseDepartment('FUTEBOL SUB-17')).toBe(true);
    expect(isFootballPurchaseDepartment('')).toBe(false);
    expect(isFootballPurchaseDepartment('TI')).toBe(false);
    expect(isFootballPurchaseDepartment('Administrativo')).toBe(false);
    expect(isFootballPurchaseDepartment('Nutrição')).toBe(false);
  });

  it('exige aprovação registrada do gerente', () => {
    expect(hasFootballManagerApproval([])).toBe(false);
    expect(hasFootballManagerApproval([{ role: 'compras', decision: 'approved' }])).toBe(false);
    expect(hasFootballManagerApproval([{ role: 'gerente', decision: 'approved' }])).toBe(true);
  });

  it('não deixa o Compras gravar compra, pagamento ou conclusão à mão', () => {
    expect(FOOTBALL_MANUAL_STATUS_BLOCKED.has('aprovada')).toBe(true);
    expect(FOOTBALL_MANUAL_STATUS_BLOCKED.has('em_compra')).toBe(true);
    expect(FOOTBALL_MANUAL_STATUS_BLOCKED.has('aguardando_financeiro')).toBe(true);
    expect(FOOTBALL_MANUAL_STATUS_BLOCKED.has('em_cotacao')).toBe(false);
  });

  it('mostra o status do solicitante em português', () => {
    expect(requesterPurchaseStatusLabel('aguardando_gerente', 'Futebol')).toBe(
      'Aguardando aprovação do gerente',
    );
    expect(requesterPurchaseStatusLabel('aguardando_efetivacao', 'Futebol')).toBe(
      'Aguardando efetivação da compra',
    );
    expect(requesterPurchaseStatusLabel('enviada', 'TI')).toBe('enviada');
  });
});
