export type FinanceCapability =
  | 'finance_inventory_reconcile'
  | 'finance_view'
  | 'finance_create'
  | 'finance_edit'
  | 'finance_approve'
  | 'finance_pay'
  | 'finance_manual_settlement'
  | 'finance_payment_account_override'
  | 'finance_accounts_manage'
  | 'finance_categories_manage'
  | 'finance_payment_methods_manage'
  | 'finance_bank_data_view'
  | 'finance_bank_data_manage'
  | 'finance_reports_view'
  | 'finance_reports_export'
  | 'finance_import_view'
  | 'finance_import_create'
  | 'finance_import_approve'
  | 'finance_import_execute'
  | 'finance_omie_view'
  | 'finance_omie_sync'
  | 'finance_omie_reconcile'
  | 'finance_cost_centers_manage'
  | 'finance_allocations_manage'
  | 'finance_recurrence_manage'
  | 'finance_cards_manage'
  | 'finance_queues_view'
  | 'finance_dashboard_view'
  | 'finance_cashflow_view'
  | 'finance_consolidation_view'
  | 'finance_bank_import'
  | 'finance_bank_reconcile'
  | 'finance_bank_reconcile_reverse'
  | 'finance_rh_handoff_submit'
  | 'finance_rh_handoff_review';

const CAPABILITY_MODULES: Record<FinanceCapability, string[]> = {
  finance_inventory_reconcile: ['finance_inventory_reconcile'],
  finance_view: ['adm_financeiro', 'finance_view', 'finance_create', 'finance_edit'],
  finance_create: ['adm_financeiro', 'finance_create', 'finance_edit'],
  finance_edit: ['adm_financeiro', 'finance_edit'],
  finance_approve: ['adm_financeiro', 'finance_approve', 'finance_edit'],
  finance_pay: ['adm_financeiro', 'finance_pay'],
  finance_manual_settlement: ['adm_financeiro', 'finance_manual_settlement', 'finance_pay'],
  finance_payment_account_override: ['adm_financeiro', 'finance_payment_account_override', 'finance_pay'],
  finance_accounts_manage: ['adm_financeiro', 'finance_accounts_manage'],
  finance_categories_manage: ['adm_financeiro', 'finance_categories_manage'],
  finance_payment_methods_manage: ['adm_financeiro', 'finance_payment_methods_manage'],
  finance_bank_data_view: ['adm_financeiro', 'finance_bank_data_view', 'finance_bank_data_manage'],
  finance_bank_data_manage: ['adm_financeiro', 'finance_bank_data_manage'],
  finance_reports_view: ['adm_financeiro', 'finance_reports_view', 'finance_reports_export'],
  finance_reports_export: ['adm_financeiro', 'finance_reports_export'],
  finance_import_view: ['adm_financeiro', 'finance_import_view', 'finance_import_create'],
  finance_import_create: ['adm_financeiro', 'finance_import_create', 'finance_import_approve'],
  finance_import_approve: ['adm_financeiro', 'finance_import_approve', 'finance_import_execute'],
  finance_import_execute: ['adm_financeiro', 'finance_import_execute'],
  finance_omie_view: ['adm_financeiro', 'finance_omie_view', 'finance_omie_sync', 'finance_omie_reconcile'],
  finance_omie_sync: ['adm_financeiro', 'finance_omie_sync'],
  finance_omie_reconcile: ['adm_financeiro', 'finance_omie_reconcile'],
  finance_cost_centers_manage: ['adm_financeiro', 'finance_cost_centers_manage', 'finance_categories_manage', 'finance_edit'],
  finance_allocations_manage: ['adm_financeiro', 'finance_allocations_manage', 'finance_edit'],
  finance_recurrence_manage: ['adm_financeiro', 'finance_recurrence_manage', 'finance_edit'],
  finance_cards_manage: ['adm_financeiro', 'finance_cards_manage', 'finance_accounts_manage', 'finance_edit'],
  finance_queues_view: ['adm_financeiro', 'finance_queues_view', 'finance_view', 'finance_edit'],
  finance_dashboard_view: ['adm_financeiro', 'finance_dashboard_view', 'finance_reports_view', 'finance_view'],
  finance_cashflow_view: ['adm_financeiro', 'finance_cashflow_view', 'finance_reports_view'],
  finance_consolidation_view: ['adm_financeiro', 'finance_consolidation_view', 'finance_reports_view'],
  finance_bank_import: ['adm_financeiro', 'finance_bank_import', 'finance_import_create', 'finance_bank_data_manage'],
  finance_bank_reconcile: ['adm_financeiro', 'finance_bank_reconcile', 'finance_bank_data_manage'],
  finance_bank_reconcile_reverse: ['adm_financeiro', 'finance_bank_reconcile_reverse', 'finance_bank_data_manage'],
  finance_rh_handoff_submit: ['adm_financeiro', 'finance_rh_handoff_submit', 'rh_payroll_manage'],
  finance_rh_handoff_review: ['adm_financeiro', 'finance_rh_handoff_review', 'finance_edit'],
};

const ADM_FINANCE_IMPLIES: FinanceCapability[] = [
  'finance_view',
  'finance_create',
  'finance_edit',
  'finance_approve',
  'finance_pay',
  'finance_manual_settlement',
  'finance_payment_account_override',
  'finance_accounts_manage',
  'finance_categories_manage',
  'finance_payment_methods_manage',
  'finance_bank_data_view',
  'finance_bank_data_manage',
  'finance_reports_view',
  'finance_reports_export',
  'finance_import_view',
  'finance_import_create',
  'finance_import_approve',
  'finance_import_execute',
  'finance_omie_view',
  'finance_omie_sync',
  'finance_omie_reconcile',
  'finance_cost_centers_manage',
  'finance_allocations_manage',
  'finance_recurrence_manage',
  'finance_cards_manage',
  'finance_queues_view',
  'finance_dashboard_view',
  'finance_cashflow_view',
  'finance_consolidation_view',
  'finance_bank_import',
  'finance_bank_reconcile',
  'finance_bank_reconcile_reverse',
  'finance_rh_handoff_review',
];

export function hasFinanceCapability(
  moduleSlugs: string[],
  capability: FinanceCapability,
  platformRole?: string,
): boolean {
  if (platformRole === 'super_admin') return true;
  if (moduleSlugs.includes('adm_financeiro') && ADM_FINANCE_IMPLIES.includes(capability)) {
    return true;
  }
  const needed = CAPABILITY_MODULES[capability];
  return needed.some((s) => moduleSlugs.includes(s));
}

export const ALL_FINANCE_CAPABILITIES: FinanceCapability[] = [...ADM_FINANCE_IMPLIES, 'finance_inventory_reconcile'];
