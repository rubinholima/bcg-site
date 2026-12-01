import { Prisma } from '@prisma/client';
import { moneyDecimal, moneyEquals, moneyToNumber, moneyZero } from './finance-money.util';

/** Geração automática permanece desligada. Só um env explícito, fora deste prompt, pode ligá-la. */
export const FINANCE_RECURRENCE_AUTO_ENABLED = process.env.FINANCE_RECURRENCE_AUTO_ENABLED === '1';

export type CostCenterNode = {
  id: string;
  tenantId: string;
  parentId: string | null;
  code: string;
};

export type RecurrenceFrequency =
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'bimonthly'
  | 'quarterly'
  | 'semiannual'
  | 'annual';

export const RECURRENCE_FREQUENCIES: RecurrenceFrequency[] = [
  'weekly',
  'biweekly',
  'monthly',
  'bimonthly',
  'quarterly',
  'semiannual',
  'annual',
];

export type AllocationMode = 'amount' | 'percent';

export type AllocationDraft = {
  costCenterId?: string | null;
  departmentId?: string | null;
  projectLabel?: string | null;
  footballCategory?: string | null;
  financeCategoryId?: string | null;
  description?: string | null;
  amount?: number | string | null;
  percent?: number | string | null;
  tenantId?: string | null;
};

export type QueueKind =
  | 'draft'
  | 'awaiting_review'
  | 'awaiting_approval'
  | 'incomplete'
  | 'payments_due_today'
  | 'payments_upcoming'
  | 'payments_overdue'
  | 'payments_awaiting_execution'
  | 'payments_partial'
  | 'payments_missing_proof'
  | 'receipts_due_today'
  | 'receipts_upcoming'
  | 'receipts_overdue'
  | 'receipts_partial'
  | 'missing_document'
  | 'unreconciled'
  | 'reconciliation_conflict'
  | 'omie_conflict'
  | 'omie_incomplete'
  | 'recurrence_due'
  | 'recurrence_overdue';

const MONTHS: Record<RecurrenceFrequency, number> = {
  weekly: 0,
  biweekly: 0,
  monthly: 1,
  bimonthly: 2,
  quarterly: 3,
  semiannual: 6,
  annual: 12,
};

export function isoDateOnly(value: string | Date): string {
  if (typeof value === 'string') return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}

export function assertUniqueCostCenterCode(existing: string[], code: string): void {
  const normalized = code.trim().toUpperCase();
  if (!normalized) throw new Error('Código do centro de custo é obrigatório.');
  if (existing.some((c) => c.trim().toUpperCase() === normalized)) {
    throw new Error('Já existe centro de custo com este código nesta empresa.');
  }
}

export function assertCostCenterParent(
  nodes: CostCenterNode[],
  id: string | null,
  parentId: string | null,
  tenantId: string,
): void {
  if (!parentId) return;
  if (id && parentId === id) throw new Error('Centro de custo não pode ser pai de si mesmo.');
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const parent = byId.get(parentId);
  if (!parent || parent.tenantId !== tenantId) {
    throw new Error('Centro de custo pai não pertence a esta empresa.');
  }
  const seen = new Set<string>();
  if (id) seen.add(id);
  let cursor: string | null = parentId;
  while (cursor) {
    if (seen.has(cursor)) throw new Error('Hierarquia de centro de custo circular.');
    seen.add(cursor);
    const node = byId.get(cursor);
    if (!node || node.tenantId !== tenantId) {
      throw new Error('Centro de custo pai não pertence a esta empresa.');
    }
    cursor = node.parentId;
  }
}

/**
 * Percentual: cada linha, exceto a última, arredonda meio para cima no centavo.
 * A última linha recebe o restante para o total fechar exatamente.
 * O percentual original é preservado pelo chamador.
 */
export function amountsFromPercents(
  total: Prisma.Decimal | number | string,
  percents: Array<Prisma.Decimal | number | string>,
): Prisma.Decimal[] {
  if (!percents.length) throw new Error('Informe ao menos um percentual.');
  const hundred = moneyDecimal(100);
  const sum = percents.reduce<Prisma.Decimal>((acc, p) => acc.add(moneyDecimal(p)), moneyZero());
  if (!moneyEquals(sum, hundred)) {
    throw new Error('A soma dos percentuais deve ser 100.');
  }
  for (const p of percents) {
    if (moneyDecimal(p).lte(0)) throw new Error('Percentual deve ser positivo.');
  }
  const target = moneyDecimal(total);
  if (target.lte(0)) throw new Error('Valor do rateio deve ser positivo.');
  const out: Prisma.Decimal[] = [];
  let assigned = moneyZero();
  percents.forEach((p, index) => {
    if (index === percents.length - 1) {
      const last = target.sub(assigned);
      if (last.lt(0)) throw new Error('Arredondamento do rateio ficou inconsistente.');
      out.push(last);
      return;
    }
    const raw = target.mul(moneyDecimal(p)).div(hundred);
    const cents = raw.mul(100).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).div(100);
    out.push(cents);
    assigned = assigned.add(cents);
  });
  const check = out.reduce((acc, n) => acc.add(n), moneyZero());
  if (!moneyEquals(check, target)) throw new Error('Rateio percentual não fecha o valor.');
  return out;
}

export function assertAmountAllocation(
  total: Prisma.Decimal | number | string,
  amounts: Array<Prisma.Decimal | number | string>,
): void {
  if (!amounts.length) throw new Error('Informe ao menos uma linha de rateio.');
  const target = moneyDecimal(total);
  let sum = moneyZero();
  for (const amount of amounts) {
    const value = moneyDecimal(amount);
    if (value.lt(0)) throw new Error('Rateio não pode ser negativo.');
    sum = sum.add(value);
  }
  if (sum.gt(target)) throw new Error('Rateio excede o valor do lançamento.');
  if (!moneyEquals(sum, target)) throw new Error('Rateio deve totalizar o valor do lançamento.');
}

export function assertAllocationScope(
  lancamentoTenantId: string,
  lines: AllocationDraft[],
): void {
  const seen = new Set<string>();
  for (const line of lines) {
    if (line.tenantId && line.tenantId !== lancamentoTenantId) {
      throw new Error('Rateio não pode usar recurso de outra empresa.');
    }
    const key = [
      line.costCenterId ?? '',
      line.departmentId ?? '',
      line.projectLabel ?? '',
      line.footballCategory ?? '',
      line.financeCategoryId ?? '',
      line.description ?? '',
    ].join('|');
    if (seen.has(key)) throw new Error('Destino de rateio duplicado.');
    seen.add(key);
  }
}

export type CostCenterTotal = {
  costCenterId: string | null;
  currency: string;
  amount: Prisma.Decimal;
};

export function costCenterTotals(
  rows: Array<{
    currency: string;
    transactionKind: string;
    amount: Prisma.Decimal | number | string;
    lines: Array<{ costCenterId: string | null; amount: Prisma.Decimal | number | string }>;
  }>,
): { totals: CostCenterTotal[]; unallocated: CostCenterTotal[] } {
  const totals = new Map<string, Prisma.Decimal>();
  const unallocated = new Map<string, Prisma.Decimal>();
  for (const row of rows) {
    if (row.transactionKind === 'internal_transfer') continue;
    const amount = moneyDecimal(row.amount);
    const keyOf = (id: string | null) => `${row.currency}::${id ?? ''}`;
    if (!row.lines.length) {
      unallocated.set(keyOf(null), (unallocated.get(keyOf(null)) ?? moneyZero()).add(amount));
      continue;
    }
    let allocated = moneyZero();
    for (const line of row.lines) {
      const part = moneyDecimal(line.amount);
      allocated = allocated.add(part);
      const key = keyOf(line.costCenterId);
      totals.set(key, (totals.get(key) ?? moneyZero()).add(part));
    }
    const rest = amount.sub(allocated);
    if (rest.gt(0)) {
      unallocated.set(keyOf(null), (unallocated.get(keyOf(null)) ?? moneyZero()).add(rest));
    }
  }
  const mapRows = (source: Map<string, Prisma.Decimal>): CostCenterTotal[] =>
    [...source.entries()].map(([key, amount]) => {
      const [currency, id] = key.split('::');
      return { costCenterId: id || null, currency, amount };
    });
  return { totals: mapRows(totals), unallocated: mapRows(unallocated) };
}

export function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

export function shiftOccurrence(iso: string, frequency: RecurrenceFrequency, anchorDay: number): string {
  const [year, month, day] = isoDateOnly(iso).split('-').map(Number);
  if (frequency === 'weekly' || frequency === 'biweekly') {
    const days = frequency === 'weekly' ? 7 : 14;
    const next = new Date(Date.UTC(year, month - 1, day + days));
    return isoDateOnly(next);
  }
  const months = MONTHS[frequency];
  const cursor = new Date(Date.UTC(year, month - 1 + months, 1));
  const y = cursor.getUTCFullYear();
  const m = cursor.getUTCMonth();
  const clamped = Math.min(Math.max(anchorDay, 1), daysInMonth(y, m));
  return isoDateOnly(new Date(Date.UTC(y, m, clamped)));
}

export function previewOccurrences(input: {
  start: string;
  frequency: RecurrenceFrequency;
  anchorDay: number;
  end?: string | null;
  count: number;
}): string[] {
  if (!RECURRENCE_FREQUENCIES.includes(input.frequency)) throw new Error('Frequência inválida.');
  if (input.count < 1) return [];
  const end = input.end ? isoDateOnly(input.end) : null;
  const out: string[] = [];
  let cursor = isoDateOnly(input.start);
  for (let i = 0; i < input.count; i++) {
    if (end && cursor > end) break;
    out.push(cursor);
    cursor = shiftOccurrence(cursor, input.frequency, input.anchorDay);
  }
  return out;
}

export function occurrenceKey(templateId: string, dueDate: string): string {
  return `${templateId}:${isoDateOnly(dueDate)}`;
}

export type SettlementSlice = {
  kind: 'monetary' | 'non_cash';
  amount: Prisma.Decimal | number | string;
  reversed?: boolean;
};

export function settlementPosition(
  obligation: Prisma.Decimal | number | string,
  slices: SettlementSlice[],
): {
  outstanding: Prisma.Decimal;
  monetary: Prisma.Decimal;
  nonCash: Prisma.Decimal;
  cashMovement: Prisma.Decimal;
} {
  const target = moneyDecimal(obligation);
  let monetary = moneyZero();
  let nonCash = moneyZero();
  for (const slice of slices) {
    if (slice.reversed) continue;
    const amount = moneyDecimal(slice.amount);
    if (amount.lt(0)) throw new Error('Baixa não pode ser negativa.');
    if (slice.kind === 'non_cash') nonCash = nonCash.add(amount);
    else monetary = monetary.add(amount);
  }
  const settled = monetary.add(nonCash);
  if (settled.gt(target)) throw new Error('Baixa excede o saldo em aberto.');
  return {
    outstanding: target.sub(settled),
    monetary,
    nonCash,
    cashMovement: monetary,
  };
}

export function operatingEffect(row: {
  tipo: string;
  transactionKind: string;
  cardEventKind?: string | null;
  amount: number;
}): { expense: number; income: number } {
  if (row.transactionKind === 'internal_transfer') return { expense: 0, income: 0 };
  if (row.cardEventKind === 'refund') return { expense: -Math.abs(row.amount), income: 0 };
  if (row.tipo === 'receber') return { expense: 0, income: row.amount };
  return { expense: row.amount, income: 0 };
}

export function cardOperationalView(input: {
  purchases: number[];
  installments: number[];
  refunds: number[];
  fees: number[];
  interest: number[];
  adjustments: number[];
  statementPayments: number[];
}): { operationalExpense: number; bankCashOutflow: number } {
  const sum = (values: number[]) => values.reduce((acc, n) => acc + n, 0);
  const expense =
    sum(input.purchases) +
    sum(input.installments) +
    sum(input.fees) +
    sum(input.interest) +
    sum(input.adjustments) -
    sum(input.refunds);
  return {
    operationalExpense: Math.round(expense * 100) / 100,
    bankCashOutflow: Math.round(sum(input.statementPayments) * 100) / 100,
  };
}

export function assertRefundWithin(original: number, alreadyRefunded: number, nextRefund: number): void {
  if (nextRefund <= 0) throw new Error('Estorno deve ser positivo.');
  const cents = Math.round((alreadyRefunded + nextRefund) * 100);
  const limit = Math.round(original * 100);
  if (cents > limit) throw new Error('Estorno excede o valor elegível da compra.');
}

export function installmentTotalsReconcile(total: Prisma.Decimal, parts: Prisma.Decimal[]): boolean {
  const sum = parts.reduce((acc, p) => acc.add(p), moneyZero());
  return moneyEquals(sum, total);
}

export type QueueLancamento = {
  tipo: 'pagar' | 'receber';
  status: string;
  dueDate: string;
  reconciliationStatus?: string | null;
  documentCount?: number;
  proofCount?: number;
  approvedAt?: string | null;
  submitted?: boolean;
  omieConflict?: boolean;
  omieIncomplete?: boolean;
  sourceModule?: string | null;
  incomplete?: boolean;
};

export function classifyQueues(row: QueueLancamento, today: string): QueueKind[] {
  const due = isoDateOnly(row.dueDate);
  const todayIso = isoDateOnly(today);
  const out: QueueKind[] = [];
  if (row.status === 'rascunho') out.push('draft');
  if (row.submitted && !row.approvedAt && row.status !== 'cancelado') out.push('awaiting_approval');
  if ((row.documentCount ?? 0) === 0 && row.status !== 'cancelado') out.push('missing_document');
  if (row.incomplete && row.status !== 'cancelado') out.push('incomplete');
  if (row.omieConflict) out.push('omie_conflict');
  if (row.omieIncomplete) out.push('omie_incomplete');
  if (row.reconciliationStatus === 'exception') out.push('reconciliation_conflict');
  if (row.reconciliationStatus === 'not_reconciled' && row.status === 'pago') out.push('unreconciled');
  if (row.tipo === 'pagar' && (row.status === 'pendente' || row.status === 'parcial')) {
    if (row.status === 'parcial') out.push('payments_partial');
    if (due === todayIso) out.push('payments_due_today');
    else if (due < todayIso) out.push('payments_overdue');
    else out.push('payments_upcoming');
    if ((row.proofCount ?? 0) === 0 && row.status === 'parcial') out.push('payments_missing_proof');
    if (!row.approvedAt) out.push('payments_awaiting_execution');
  }
  if (row.tipo === 'receber' && (row.status === 'pendente' || row.status === 'parcial')) {
    if (row.status === 'parcial') out.push('receipts_partial');
    if (due === todayIso) out.push('receipts_due_today');
    else if (due < todayIso) out.push('receipts_overdue');
    else out.push('receipts_upcoming');
  }
  return out;
}

export function queueReadiness(input: {
  tenantId?: string | null;
  accountCount: number;
  categoryCount: number;
  canView: boolean;
  omieConfigured: boolean;
}): { state: string; message: string } | null {
  if (!input.canView) return { state: 'permission', message: 'Sem permissão financeira.' };
  if (!input.tenantId) return { state: 'company', message: 'Nenhuma empresa autorizada.' };
  if (input.accountCount === 0) {
    return { state: 'accounts', message: 'Nenhuma conta financeira configurada.' };
  }
  if (input.categoryCount === 0) {
    return { state: 'categories', message: 'Nenhuma categoria financeira configurada.' };
  }
  if (!input.omieConfigured) {
    return { state: 'integration', message: 'Integração Omie indisponível para esta empresa.' };
  }
  return null;
}

export function moneyNumber(value: Prisma.Decimal): number {
  return moneyToNumber(value);
}
