/** Departamento de futebol — comparação sem acento e sem nome de pessoa. */
export function normalizePurchaseDepartment(value?: string | null): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

export function isFootballPurchaseDepartment(departmentName?: string | null): boolean {
  const normalized = normalizePurchaseDepartment(departmentName);
  if (!normalized) return false;
  return normalized.includes('FUTEBOL');
}

export function hasFootballManagerApproval(
  approvals?: Array<{ role?: string | null; decision?: string | null }> | null,
): boolean {
  return (approvals ?? []).some(
    (approval) => approval.role === 'gerente' && approval.decision === 'approved',
  );
}

export const FOOTBALL_MANAGER_MISSING =
  'Nenhum gerente de futebol está vinculado a este clube. A requisição permanece aguardando aprovação e não segue para o Compras.';

export const PURCHASE_EXECUTOR_MISSING =
  'Nenhum responsável pela efetivação da compra está configurado neste clube. A requisição permanece aguardando efetivação.';

/** Status que o Compras não pode gravar à mão numa requisição de futebol. */
export const FOOTBALL_MANUAL_STATUS_BLOCKED = new Set([
  'aprovada',
  'em_compra',
  'aguardando_efetivacao',
  'recebida_compras',
  'recebimento_parcial',
  'concluida',
  'aguardando_financeiro',
  'aguardando_diretoria',
]);

const REQUESTER_STATUS_LABELS: Record<string, string> = {
  rascunho: 'Rascunho',
  enviada: 'Em análise pelo Compras',
  aguardando_gerente: 'Aguardando aprovação do gerente',
  aguardando_informacao: 'Aguardando informações',
  em_cotacao: 'Em cotação',
  aguardando_efetivacao: 'Aguardando efetivação da compra',
  em_compra: 'Compra realizada',
  recebida_compras: 'Recebido',
  recebimento_parcial: 'Recebimento parcial',
  aguardando_assinatura: 'Aguardando entrega',
  concluida: 'Concluído',
  reprovada: 'Não aprovada pelo gerente',
  cancelada: 'Cancelado',
};

export function requesterPurchaseStatusLabel(
  status: string,
  departmentName?: string | null,
): string {
  if (!isFootballPurchaseDepartment(departmentName)) return status;
  return REQUESTER_STATUS_LABELS[status] ?? status;
}
