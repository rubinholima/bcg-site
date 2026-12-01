import { hasFinanceCapability } from './finance-access.util';

describe('finance-access.util', () => {
  it('adm_financeiro implica finance_view', () => {
    expect(hasFinanceCapability(['adm_financeiro'], 'finance_view')).toBe(true);
    expect(hasFinanceCapability(['adm_financeiro'], 'finance_pay')).toBe(true);
  });

  it('finance_create não concede finance_pay', () => {
    expect(hasFinanceCapability(['finance_create'], 'finance_create')).toBe(true);
    expect(hasFinanceCapability(['finance_create'], 'finance_pay')).toBe(false);
  });

  it('finance_bank_data_view isolado', () => {
    expect(hasFinanceCapability(['finance_bank_data_view'], 'finance_bank_data_view')).toBe(true);
    expect(hasFinanceCapability(['finance_view'], 'finance_bank_data_view')).toBe(false);
  });

  it('super_admin acessa sem módulo explícito', () => {
    expect(hasFinanceCapability([], 'finance_pay', 'super_admin')).toBe(true);
  });

  it('cargo organizacional não concede financeiro', () => {
    for (const role of ['company_admin', 'ceo', 'diretoria', 'editor', 'analista']) {
      expect(hasFinanceCapability([], 'finance_view', role)).toBe(false);
      expect(hasFinanceCapability([], 'finance_pay', role)).toBe(false);
      expect(hasFinanceCapability([], 'finance_omie_sync', role)).toBe(false);
    }
  });

  it('RH envia handoff sem ver o livro financeiro', () => {
    expect(hasFinanceCapability(['rh_payroll_manage'], 'finance_rh_handoff_submit', 'user')).toBe(true);
    expect(hasFinanceCapability(['rh_payroll_manage'], 'finance_view', 'user')).toBe(false);
    expect(hasFinanceCapability(['rh_payroll_manage'], 'finance_rh_handoff_review', 'user')).toBe(false);
    expect(hasFinanceCapability(['adm_financeiro'], 'finance_bank_reconcile', 'company_admin')).toBe(true);
  });

  it('módulo explícito vale para qualquer cargo', () => {
    expect(hasFinanceCapability(['adm_financeiro'], 'finance_reports_export', 'ceo')).toBe(true);
    expect(hasFinanceCapability(['finance_pay'], 'finance_pay', 'company_admin')).toBe(true);
    expect(hasFinanceCapability(['finance_pay'], 'finance_omie_sync', 'company_admin')).toBe(false);
  });
});
