import { BadRequestException } from '@nestjs/common';
import { dateKeyInBrazil } from '../common/brazil-time.util';
import { purchaseItemId } from './procurement-item-identity.util';
import {
  computeQuoteGrandTotal,
  type QuotePricingBreakdown,
} from './procurement-quote-totals.util';

export const PURCHASE_REPORT_PERIOD_MODES = ['year', 'quarter', 'month', 'custom'] as const;
export type PurchaseReportPeriodMode = (typeof PURCHASE_REPORT_PERIOD_MODES)[number];

const MONTH_LABELS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

const EXCLUDED_REQUISITION_STATUSES = new Set(['cancelada', 'reprovada']);

export type PurchaseReportPeriod = {
  periodMode: PurchaseReportPeriodMode;
  year: number | null;
  quarter: number | null;
  month: number | null;
  from: string;
  to: string;
  periodLabel: string;
};

export type ConsolidatedSourceLine = {
  productId: string | null;
  sourceKey: string;
  description: string;
  unit: string;
  quantity: number;
  amount: number | null;
  currency: string;
  departmentName: string;
  categoryLabel: string | null;
  purchasedAt: Date;
  provisional?: boolean;
  reconciliationOnly?: boolean;
  manualEntry?: boolean;
  pendingDirect?: boolean;
  supplierId?: string | null;
  origin?: string;
};

export type ConsolidatedProductRow = {
  productId: string | null;
  productName: string;
  unit: string;
  categoryLabel: string | null;
  quantity: number | null;
  averageUnitPrice: number | null;
  totalAmount: number | null;
  provisional: boolean;
};

export type ConsolidatedDepartmentBlock = {
  departmentName: string;
  products: ConsolidatedProductRow[];
  subtotal: number | null;
  provisional: boolean;
};

export type ConsolidatedCurrencyBlock = {
  currency: string;
  departments: ConsolidatedDepartmentBlock[];
  grandTotal: number | null;
  provisional: boolean;
};

type RawPurchaseItem = {
  productId?: string;
  lineId?: string;
  requestItemId?: string;
  description?: string;
  quantity?: number;
  unit?: string;
  unitPrice?: number;
  estimatedUnitPrice?: number;
};

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundQty(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function asNumber(value: unknown): number | null {
  if (typeof value === 'string' && !value.trim()) return null;
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : null;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function lastDay(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parseYear(raw: string | undefined): number {
  const year = Number(raw);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new BadRequestException('Informe um ano válido.');
  }
  return year;
}

function isoDate(value: string | undefined): string {
  const v = value?.trim() ?? '';
  const date = new Date(v + 'T00:00:00Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== v) {
    throw new BadRequestException('Informe o período com datas válidas.');
  }
  return v;
}

export function normalizePurchaseCurrency(raw: string | null | undefined): string {
  const c = raw?.trim().toUpperCase() ?? '';
  if (!c || c === 'R$' || c === 'BRL' || c === 'REAL' || c === 'REAIS') return 'BRL';
  return c;
}

export function normalizeDepartmentName(raw: string | null | undefined): string {
  const name = raw?.trim();
  return name ? name : 'Sem departamento';
}

export function reportParameter(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (typeof value !== 'string') throw new BadRequestException('Parâmetro repetido ou inválido.');
  const text = value.trim();
  return !text || text === 'null' || text === 'undefined' ? undefined : text;
}

export function resolvePurchaseReportPeriod(input: {
  periodMode?: string;
  year?: string;
  quarter?: string;
  month?: string;
  from?: string;
  to?: string;
}): PurchaseReportPeriod {
  // Explicit mode wins over stale controls. Infer only an unambiguous legacy request.
  let selected = reportParameter(input.periodMode);
  if (!selected) {
    const range = reportParameter(input.from) || reportParameter(input.to);
    const quarter = reportParameter(input.quarter);
    const month = reportParameter(input.month);
    if ((range && (quarter || month || reportParameter(input.year))) || (quarter && month)) {
      throw new BadRequestException('Selecione apenas um período.');
    }
    selected = range ? 'custom' : quarter ? 'quarter' : month ? 'month' : 'year';
  }
  const mode = selected as PurchaseReportPeriodMode;
  if (!PURCHASE_REPORT_PERIOD_MODES.includes(mode)) {
    throw new BadRequestException('Tipo de período inválido.');
  }
  if (mode === 'year') {
    const year = parseYear(reportParameter(input.year));
    return {
      periodMode: mode,
      year,
      quarter: null,
      month: null,
      from: `${year}-01-01`,
      to: `${year}-12-31`,
      periodLabel: `Ano ${year}`,
    };
  }
  if (mode === 'quarter') {
    const year = parseYear(reportParameter(input.year));
    const quarter = Number(reportParameter(input.quarter));
    if (!Number.isInteger(quarter) || quarter < 1 || quarter > 4) {
      throw new BadRequestException('Informe o trimestre (1 a 4).');
    }
    const startMonth = (quarter - 1) * 3 + 1;
    const endMonth = startMonth + 2;
    return {
      periodMode: mode,
      year,
      quarter,
      month: null,
      from: `${year}-${pad(startMonth)}-01`,
      to: `${year}-${pad(endMonth)}-${pad(lastDay(year, endMonth))}`,
      periodLabel: `${quarter}º trimestre de ${year}`,
    };
  }
  if (mode === 'month') {
    const year = parseYear(reportParameter(input.year));
    const month = Number(reportParameter(input.month));
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new BadRequestException('Informe o mês.');
    }
    return {
      periodMode: mode,
      year,
      quarter: null,
      month,
      from: `${year}-${pad(month)}-01`,
      to: `${year}-${pad(month)}-${pad(lastDay(year, month))}`,
      periodLabel: `${MONTH_LABELS[month - 1]} de ${year}`,
    };
  }
  const from = isoDate(reportParameter(input.from));
  const to = isoDate(reportParameter(input.to));
  if (from > to) {
    throw new BadRequestException('A data inicial não pode ser posterior à data final.');
  }
  return {
    periodMode: 'custom',
    year: null,
    quarter: null,
    month: null,
    from,
    to,
    periodLabel: `${from} a ${to}`,
  };
}

export function isWithinInclusiveDate(date: Date, from: string, to: string): boolean {
  if (Number.isNaN(date.getTime())) return false;
  const day = dateKeyInBrazil(date);
  return day >= from && day <= to;
}

// The inventory form records manual inflows as adjustments. Even a priced
// inflow is not proof of purchase. Keep this series out of purchase totals.
export function isHistoricalStockEntry(notes: string | null): boolean {
  const text = (notes ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return !/\b(ajuste|inventario|correcao|acerto|saldo|cadastro|devolucao|doacao|estorno|bonificacao|transferencia|entrada inicial|erro)\b/i.test(text);
}

export function orderIsCompletedPurchase(order: {
  status: string;
  requisition?: { status?: string | null; purchaseExecuted?: boolean; hasReceipt?: boolean } | null;
}): boolean {
  if (order.status === 'cancelled' || order.status === 'draft') return false;
  const status = order.requisition?.status;
  if (status && EXCLUDED_REQUISITION_STATUSES.has(status)) return false;
  if (order.status === 'received' || (order.requisition?.hasReceipt &&
      (status === 'recebimento_parcial' || purchaseFullyReceived({ requisitionStatus: status })))) return true;
  return order.requisition?.purchaseExecuted === true;
}

export function requisitionPurchaseWasExecuted(approvals: Array<{ role?: string | null; decision?: string | null }> | null | undefined): boolean {
  return (approvals ?? []).some((row) => row.role === 'efetivacao' && row.decision === 'purchased');
}

const FULLY_RECEIVED_REQUISITION_STATUSES = new Set([
  'recebida_compras',
  'aguardando_assinatura',
  'concluida',
]);

export function purchaseFullyReceived(input: {
  orderStatus?: string | null;
  requisitionStatus?: string | null;
}): boolean {
  if (input.orderStatus === 'received') return true;
  return !!input.requisitionStatus && FULLY_RECEIVED_REQUISITION_STATUSES.has(input.requisitionStatus);
}

export function executionActualAmount(notes: string | null | undefined): number | null {
  if (!notes) return null;
  const match = [...notes.matchAll(/^Valor real:[ \t]*([0-9]+(?:[.,][0-9]+)?)[ \t]*\r?$/gm)].at(-1);
  if (!match) return null;
  const value = Number(match[1].replace(',', '.'));
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function latestPurchaseExecution(
  approvals: Array<{
    id?: string;
    role?: string | null;
    decision?: string | null;
    notes?: string | null;
    decidedAt?: Date | string | null;
  }> | null | undefined,
): { id?: string; decidedAt: Date | null; actualAmount: number | null } | null {
  const rows = (approvals ?? []).filter((row) => row.role === 'efetivacao' && row.decision === 'purchased');
  if (!rows.length) return null;
  const chosen = [...rows].sort((a, b) => {
    const at = a.decidedAt ? new Date(a.decidedAt).getTime() : 0;
    const bt = b.decidedAt ? new Date(b.decidedAt).getTime() : 0;
    return bt - at;
  })[0];
  const decidedAt = chosen.decidedAt ? new Date(chosen.decidedAt) : null;
  return {
    ...(chosen.id ? { id: chosen.id } : {}),
    decidedAt: decidedAt && !Number.isNaN(decidedAt.getTime()) ? decidedAt : null,
    actualAmount: executionActualAmount(chosen.notes),
  };
}

export function dedupePurchaseOrders<
  T extends { id: string; requisitionId: string | null; status: string; orderedAt: Date },
>(orders: T[]): T[] {
  const standalone: T[] = [];
  const byRequisition = new Map<string, T>();
  for (const order of orders) {
    if (!order.requisitionId) {
      standalone.push(order);
      continue;
    }
    const current = byRequisition.get(order.requisitionId);
    if (!current) {
      byRequisition.set(order.requisitionId, order);
      continue;
    }
    const currentReceived = current.status === 'received';
    const nextReceived = order.status === 'received';
    if (currentReceived !== nextReceived) {
      byRequisition.set(order.requisitionId, nextReceived ? order : current);
      continue;
    }
    byRequisition.set(
      order.requisitionId,
      order.orderedAt >= current.orderedAt ? order : current,
    );
  }
  return [...standalone, ...byRequisition.values()];
}

function parseItems(raw: unknown): RawPurchaseItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((row): row is RawPurchaseItem => !!row && typeof row === 'object');
}

type ReceiptMetadata = {
  partial?: boolean;
  receivedQuantities?: Array<{ requestItemId?: string; quantity?: number }>;
  stockReceiptItems?: Array<{ requestItemId?: string; movementId?: string; productId?: string; quantity?: number; unit?: string }>;
};

function receiptUnit(unit: unknown): string {
  return typeof unit === 'string' ? unit.trim().toLowerCase() || 'un' : 'un';
}

function readReceiptMetadata(raw: unknown): ReceiptMetadata {
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as ReceiptMetadata : {};
}

export function stockReceiptItems(metadata: unknown) {
  const entries = readReceiptMetadata(metadata).stockReceiptItems;
  const ids = new Map<string, { requestItemId: string; productId: string; quantity: number; unit: string }>();
  const duplicates = new Set<string>();
  for (const entry of Array.isArray(entries) ? entries : []) {
    const id = purchaseItemId(entry?.requestItemId);
    if (!id || typeof entry?.movementId !== 'string' || typeof entry.productId !== 'string' ||
        typeof entry.quantity !== 'number' || duplicates.has(entry.movementId)) continue;
    if (ids.has(entry.movementId)) {
      ids.delete(entry.movementId);
      duplicates.add(entry.movementId);
    } else {
      ids.set(entry.movementId, { requestItemId: id, productId: entry.productId, quantity: entry.quantity, unit: receiptUnit(entry.unit) });
    }
  }
  return ids;
}

function asBreakdown(raw: unknown): QuotePricingBreakdown | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as QuotePricingBreakdown;
  return {
    tax: asNumber(row.tax) ?? undefined,
    shipping: asNumber(row.shipping) ?? undefined,
    discount: asNumber(row.discount) ?? undefined,
    otherCosts: asNumber(row.otherCosts) ?? undefined,
  };
}

export function linesFromPurchaseDocument(input: {
  sourceId: string;
  departmentName: string | null;
  currency: string | null;
  items: unknown;
  requestItems?: unknown;
  orderTotal: number | null;
  pricingBreakdown: unknown;
  receiptMetadata: unknown;
  purchasedAt: Date;
  applyPartialReceipt?: boolean;
  partialStatus?: boolean;
  postedQuantities?: number[];
  supplierId?: string | null;
  origin?: string;
  recordedTotalOnly?: boolean;
  hasRequisition?: boolean;
  mutableDocument?: boolean;
  unresolvedRelationship?: boolean;
}) {
  // Never infer identity from a label or a position in a mutable request.
  const sources = [...parseItems(input.requestItems), ...stockReceiptItems(input.receiptMetadata).values()];
  const parsed = parseItems(input.items).map((item) => {
    const id = purchaseItemId(item.requestItemId);
    if (!id) return item;
    const matches = sources.filter((source) => source.requestItemId === id);
    const products = new Set([item.productId, ...matches.map((row) => row.productId)]
      .filter((value): value is string => typeof value === 'string' && !!value.trim()).map((value) => value.trim()));
    if (products.size > 1) return { ...item, productId: undefined, requestItemId: undefined };
    return { ...item, productId: [...products][0] };
  });
  const receipt = readReceiptMetadata(input.receiptMetadata);
  const partial = input.applyPartialReceipt !== false && (receipt.partial === true || input.partialStatus === true);
  const received = new Map<string, number>();
  const seenReceiptItems = new Set<string>();
  let validPartial = partial && (!!input.postedQuantities || (Array.isArray(receipt.receivedQuantities) && receipt.receivedQuantities.length > 0));
  for (const row of partial && !input.postedQuantities && Array.isArray(receipt.receivedQuantities) ? receipt.receivedQuantities : []) {
    const id = purchaseItemId(row?.requestItemId);
    const quantity = asNumber(row?.quantity);
    const matches = id ? parsed.filter((item) => item.requestItemId === id) : [];
    const documentItem = matches.length === 1 ? matches[0] : undefined;
    const duplicate = id && seenReceiptItems.has(id);
    if (id) seenReceiptItems.add(id);
    if (!id || quantity == null || quantity < 0 || duplicate || !documentItem ||
        quantity > (asNumber(documentItem.quantity) ?? 0)) {
      if (id) received.delete(id);
      validPartial = false;
      continue;
    }
    received.set(id, quantity);
  }

  const ordered = (input.mutableDocument ? [] : parsed).flatMap((item, index) => {
    const quantity = asNumber(item.quantity);
    if (quantity == null || quantity <= 0) return [];
    return [{ item, index, quantity, price: asNumber(item.unitPrice) ?? asNumber(item.estimatedUnitPrice) }];
  });
  const orderedSubtotal = ordered.reduce((sum, row) => roundMoney(sum + row.quantity * (row.price ?? 0)), 0);
  const recorded = asNumber(input.orderTotal);
  const net = recorded ?? (input.recordedTotalOnly ? null : computeQuoteGrandTotal(orderedSubtotal, asBreakdown(input.pricingBreakdown)));
  const rate = net != null && orderedSubtotal > 0 && ordered.every((row) => row.price != null)
    ? net / orderedSubtotal
    : null;
  const departmentName = normalizeDepartmentName(input.departmentName);
  const currency = normalizePurchaseCurrency(input.currency);
  const itemCounts = new Map<string, number>();
  for (const { item } of ordered) {
    const id = purchaseItemId(item.requestItemId);
    if (id) itemCounts.set(id, (itemCounts.get(id) ?? 0) + 1);
  }
  const representedItems = new Map<string, { productId: string; quantity: number; unit: string }>();
  let unresolvedDocument = Boolean(input.mutableDocument || input.unresolvedRelationship || (partial && !validPartial) || !ordered.length);
  const lines = ordered.flatMap(({ item, index, quantity: orderedQuantity, price }): ConsolidatedSourceLine[] => {
    const suppliedId = purchaseItemId(item.requestItemId);
    const duplicatedId = suppliedId && (itemCounts.get(suppliedId) ?? 0) > 1;
    const id = duplicatedId || input.mutableDocument ? undefined : suppliedId;
    const productId = duplicatedId || typeof item.productId !== 'string' ? null : item.productId.trim() || null;
    const provisional = Boolean(input.mutableDocument || input.unresolvedRelationship || duplicatedId || (partial && !validPartial) ||
      (input.hasRequisition && !id));
    unresolvedDocument ||= provisional;
    // An ambiguous partial receipt cannot justify the entire order.
    const quantity = partial ? input.postedQuantities?.[index] ?? (id ? received.get(id) ?? 0 : 0) : orderedQuantity;
    if (quantity === 0) return [];
    if (id && productId && !provisional) representedItems.set(id, { productId, quantity, unit: receiptUnit(item.unit) });
    const amount = ordered.length === 1 && net != null
      ? roundMoney(net * quantity / orderedQuantity)
      : price != null && rate != null ? roundMoney(roundMoney(quantity * price) * rate) : null;
    return [{
      productId,
      sourceKey: `${input.sourceId}:${index}`,
      description: (typeof item.description === 'string' && item.description.trim()) || 'Item sem descrição',
      unit: typeof item.unit === 'string' ? item.unit.trim() : '',
      quantity: roundQty(quantity),
      amount,
      currency,
      departmentName,
      categoryLabel: null,
      purchasedAt: input.purchasedAt,
      provisional,
    }];
  });
  if (unresolvedDocument && lines.length && !lines.some((line) => line.provisional)) {
    lines.push({ productId: null, sourceKey: input.sourceId, description: 'Itens do documento pendentes de conciliação',
      unit: '', quantity: 0, amount: null, currency, departmentName, categoryLabel: null,
      purchasedAt: input.purchasedAt, provisional: true, reconciliationOnly: true });
  }
  if (!lines.length) {
    unresolvedDocument = true;
    lines.push({
      productId: null, sourceKey: input.sourceId,
      description: partial ? 'Recebimento parcial sem quantidades conciliadas' : 'Documento sem itens contabilizáveis',
      unit: '', quantity: 0, amount: partial ? null : net, currency, departmentName, categoryLabel: null,
      purchasedAt: input.purchasedAt, provisional: true, reconciliationOnly: partial || net == null,
    });
  }
  // Complete allocations must reproduce the recorded cents.
  if (!partial && net != null && lines.length > 1 && lines.every((line) => line.amount != null)) {
    const residual = roundMoney(net - lines.reduce((sum, line) => sum + line.amount!, 0));
    const largest = lines.reduce((a, b) => (b.amount ?? 0) > (a.amount ?? 0) ? b : a);
    largest.amount = roundMoney(largest.amount! + residual);
  }
  if (ordered.length && !partial && net != null && lines.length > 1 && lines.every((line) => line.amount == null)) {
    lines.push({ productId: null, sourceKey: input.sourceId, description: 'Valor registrado sem rateio por item',
      unit: '', quantity: 0, amount: net, currency, departmentName, categoryLabel: null,
      purchasedAt: input.purchasedAt, provisional: true });
    unresolvedDocument = true;
  }
  return { lines, representedItems, unresolvedDocument };
}

export type InventoryReceiptOutcome = 'represented' | 'independent' | 'unresolved';

export function reconcileInventoryReceipt(input: {
  linkedPurchase: boolean;
  requestItemId?: string;
  productId: string;
  quantity: number;
  representedItems?: ReadonlyMap<string, { productId: string; quantity: number; unit: string }>;
  authoritativeReceiptItem?: { productId: string; quantity: number; unit: string };
  unresolvedDocument?: boolean;
}): InventoryReceiptOutcome {
  if (!input.linkedPurchase || input.quantity <= 0) return 'independent';
  const receipt = input.authoritativeReceiptItem;
  if (!input.requestItemId || !receipt || receipt.productId !== input.productId || receipt.quantity !== input.quantity) {
    return 'unresolved';
  }
  const represented = input.representedItems?.get(input.requestItemId);
  if (represented) {
    return represented.productId === input.productId && represented.quantity === input.quantity &&
      represented.unit === receipt.unit
      ? 'represented'
      : 'unresolved';
  }
  return input.unresolvedDocument ? 'unresolved' : 'independent';
}

export function consolidatePurchaseLines(lines: ConsolidatedSourceLine[]): ConsolidatedCurrencyBlock[] {
  type Bucket = {
    productId: string | null;
    productName: string;
    unit: string;
    categoryLabel: string | null;
    quantity: number;
    amount: number;
    amountKnown: boolean;
    accounted: boolean;
    provisional: boolean;
    departmentName: string;
    currency: string;
  };
  const buckets = new Map<string, Bucket>();
  for (const line of lines) {
    const unitKey = line.unit.trim().toLocaleLowerCase('pt-BR');
    const identity = line.productId ? `id:${line.productId}` : `line:${line.sourceKey}`;
    const key = `${line.currency}|${line.departmentName.toLocaleUpperCase('pt-BR')}|${identity}|${unitKey}`;
    const current = buckets.get(key);
    if (!current) {
      buckets.set(key, {
        productId: line.productId,
        productName: line.description,
        unit: line.unit.trim(),
        categoryLabel: line.categoryLabel,
        quantity: line.quantity,
        amount: line.amount ?? 0,
        amountKnown: Boolean(line.reconciliationOnly || line.amount != null),
        accounted: !line.reconciliationOnly,
        provisional: Boolean(line.provisional),
        departmentName: line.departmentName,
        currency: line.currency,
      });
      continue;
    }
    current.quantity = roundQty(current.quantity + line.quantity);
    current.provisional ||= Boolean(line.provisional);
    if (!line.reconciliationOnly) {
      current.accounted = true;
      if (line.amount == null) current.amountKnown = false;
      else current.amount = roundMoney(current.amount + line.amount);
    }
    if (!current.categoryLabel && line.categoryLabel) current.categoryLabel = line.categoryLabel;
  }

  const byCurrency = new Map<string, Map<string, Bucket[]>>();
  for (const bucket of buckets.values()) {
    const departments = byCurrency.get(bucket.currency) ?? new Map<string, Bucket[]>();
    const rows = departments.get(bucket.departmentName) ?? [];
    rows.push(bucket);
    departments.set(bucket.departmentName, rows);
    byCurrency.set(bucket.currency, departments);
  }

  return [...byCurrency.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'pt-BR'))
    .map(([currency, departments]) => {
      let currencyComplete = true;
      let currencyAccounted = false;
      const departmentBlocks = [...departments.entries()]
        .sort(([a], [b]) => a.localeCompare(b, 'pt-BR'))
        .map(([departmentName, rows]) => {
          const accounted = rows.filter((row) => row.accounted);
          const provisional = rows.some((row) => row.provisional);
          const products = rows
            .sort((a, b) => a.productName.localeCompare(b.productName, 'pt-BR'))
            .map((row) => {
              const totalAmount = row.accounted && row.amountKnown ? roundMoney(row.amount) : null;
              const averageUnitPrice =
                totalAmount != null && row.quantity !== 0
                  ? Math.round((totalAmount / row.quantity) * 10000) / 10000
                  : null;
              return {
                productId: row.productId,
                productName: row.productName,
                unit: row.unit || '—',
                categoryLabel: row.categoryLabel,
                quantity: row.accounted && (row.productId != null || row.quantity !== 0) ? row.quantity : null,
                provisional: row.provisional,
                averageUnitPrice,
                totalAmount,
              };
            });
          const complete = accounted.every((row) => row.amountKnown);
          currencyAccounted ||= accounted.length > 0;
          if (!complete) currencyComplete = false;
          const subtotal = complete && accounted.length
            ? roundMoney(accounted.reduce((sum, row) => sum + row.amount, 0))
            : null;
          return { departmentName, products, subtotal, provisional };
        });
      const grandTotal = currencyComplete && currencyAccounted
        ? roundMoney(departmentBlocks.reduce((sum, row) => sum + (row.subtotal ?? 0), 0))
        : null;
      return { currency, departments: departmentBlocks, grandTotal, provisional: departmentBlocks.some((row) => row.provisional) };
    });
}
