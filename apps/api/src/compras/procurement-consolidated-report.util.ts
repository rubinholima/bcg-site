import { BadRequestException } from '@nestjs/common';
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
};

export type ConsolidatedProductRow = {
  productId: string | null;
  productName: string;
  unit: string;
  categoryLabel: string | null;
  quantity: number;
  averageUnitPrice: number | null;
  totalAmount: number | null;
};

export type ConsolidatedDepartmentBlock = {
  departmentName: string;
  products: ConsolidatedProductRow[];
  subtotal: number | null;
};

export type ConsolidatedCurrencyBlock = {
  currency: string;
  departments: ConsolidatedDepartmentBlock[];
  grandTotal: number | null;
};

type RawPurchaseItem = {
  productId?: string;
  lineId?: string;
  description?: string;
  quantity?: number;
  unit?: string;
  unitPrice?: number;
  estimatedUnitPrice?: number;
};

export type InventoryReceiptMovement = {
  productId: string;
  quantity: number;
};

export type InventoryReceiptDecision = {
  include: boolean[];
  unresolved: boolean;
};

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function roundQty(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function asNumber(value: unknown): number | null {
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) {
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

export function resolvePurchaseReportPeriod(input: {
  periodMode?: string;
  year?: string;
  quarter?: string;
  month?: string;
  from?: string;
  to?: string;
}): PurchaseReportPeriod {
  const mode = (input.periodMode?.trim() || 'custom') as PurchaseReportPeriodMode;
  if (!PURCHASE_REPORT_PERIOD_MODES.includes(mode)) {
    throw new BadRequestException('Tipo de período inválido.');
  }
  if (mode === 'year') {
    const year = parseYear(input.year);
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
    const year = parseYear(input.year);
    const quarter = Number(input.quarter);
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
    const year = parseYear(input.year);
    const month = Number(input.month);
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
  const from = isoDate(input.from);
  const to = isoDate(input.to);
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
  const start = new Date(`${from}T00:00:00.000Z`).getTime();
  const end = new Date(`${to}T23:59:59.999Z`).getTime();
  const time = date.getTime();
  return time >= start && time <= end;
}

export function orderIsCompletedPurchase(order: {
  status: string;
  requisition?: { status?: string | null; purchaseExecuted?: boolean } | null;
}): boolean {
  if (order.status === 'cancelled' || order.status === 'draft') return false;
  const status = order.requisition?.status;
  if (status && EXCLUDED_REQUISITION_STATUSES.has(status)) return false;
  if (order.status === 'received') return true;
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
  const match = notes.match(/Valor real:\s*([0-9]+(?:[.,][0-9]+)?)/);
  if (!match) return null;
  const value = Number(match[1].replace(',', '.'));
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function latestPurchaseExecution(
  approvals: Array<{
    role?: string | null;
    decision?: string | null;
    notes?: string | null;
    decidedAt?: Date | string | null;
  }> | null | undefined,
): { decidedAt: Date | null; actualAmount: number | null } | null {
  const rows = (approvals ?? []).filter((row) => row.role === 'efetivacao' && row.decision === 'purchased');
  if (!rows.length) return null;
  const chosen = [...rows].sort((a, b) => {
    const at = a.decidedAt ? new Date(a.decidedAt).getTime() : 0;
    const bt = b.decidedAt ? new Date(b.decidedAt).getTime() : 0;
    return bt - at;
  })[0];
  const decidedAt = chosen.decidedAt ? new Date(chosen.decidedAt) : null;
  return {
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

function receivedQuantityMap(metadata: unknown): Map<string, number> | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const partial = (metadata as { partial?: boolean }).partial === true;
  const rows = (metadata as { receivedQuantities?: unknown }).receivedQuantities;
  if (!partial || !Array.isArray(rows)) return null;
  const map = new Map<string, number>();
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const description = String((row as { description?: string }).description ?? '')
      .trim()
      .toLocaleLowerCase('pt-BR');
    const quantity = asNumber((row as { quantity?: number }).quantity);
    if (!description || quantity == null) continue;
    map.set(description, quantity);
  }
  return map;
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

type RequestLineRef = {
  index: number;
  productId: string | null;
  quantity: number;
};

function readRequestLines(raw: unknown): RequestLineRef[] {
  return parseItems(raw).map((item, index) => ({
    index,
    productId: item.productId?.trim() || null,
    quantity: asNumber(item.quantity) ?? 0,
  }));
}

function canonicalRequestLineIndex(lineId: string | undefined, requestCount: number): number | null {
  const text = lineId?.trim() ?? '';
  if (!/^\d+$/.test(text)) return null;
  const index = Number(text);
  if (!Number.isSafeInteger(index) || String(index) !== text) return null;
  if (index < 0 || index >= requestCount) return null;
  return index;
}

export function linesFromPurchaseDocument(input: {
  sourceId: string;
  departmentName: string | null;
  currency: string | null;
  items: unknown;
  orderTotal: number | null;
  pricingBreakdown: unknown;
  receiptMetadata: unknown;
  purchasedAt: Date;
  /** Compra já recebida por completo: não reaplica quantidades parciais antigas. */
  applyPartialReceipt?: boolean;
  /** Sem total registrado, o valor fica em branco. Não completa com a cotação. */
  recordedTotalOnly?: boolean;
  requestItems?: unknown;
  /** O documento é a própria lista da requisição, na mesma ordem. */
  documentIsRequest?: boolean;
}): { lines: ConsolidatedSourceLine[]; coveredRequestIndexes: number[]; unresolvedDocument: boolean } {
  const received = input.applyPartialReceipt === false ? null : receivedQuantityMap(input.receiptMetadata);
  const parsed = parseItems(input.items);
  const prepared: Array<{ item: RawPurchaseItem; index: number; quantity: number; unitPrice: number | null }> = [];
  let orderedSubtotal = 0;
  parsed.forEach((item, index) => {
    const orderedQty = asNumber(item.quantity);
    if (orderedQty == null || orderedQty === 0) return;
    const unitPrice = asNumber(item.unitPrice) ?? asNumber(item.estimatedUnitPrice);
    if (unitPrice != null) orderedSubtotal = roundMoney(orderedSubtotal + orderedQty * unitPrice);
    let quantity = orderedQty;
    if (received) {
      const key = (item.description ?? '').trim().toLocaleLowerCase('pt-BR');
      const got = key ? received.get(key) : undefined;
      if (got == null || got === 0) return;
      quantity = got;
    }
    prepared.push({ item, index, quantity, unitPrice });
  });
  const recorded = asNumber(input.orderTotal);
  const net =
    recorded != null
      ? recorded
      : input.recordedTotalOnly
        ? null
        : computeQuoteGrandTotal(orderedSubtotal, asBreakdown(input.pricingBreakdown));
  const rate = net != null && orderedSubtotal > 0 ? net / orderedSubtotal : null;
  const grosses = prepared.map((row) =>
    row.unitPrice == null ? null : roundMoney(row.quantity * row.unitPrice),
  );
  const departmentName = normalizeDepartmentName(input.departmentName);
  const currency = normalizePurchaseCurrency(input.currency);
  const requestLines = input.requestItems == null ? [] : readRequestLines(input.requestItems);
  const usedRequestIndexes = new Set<number>();
  let unresolvedDocument = false;
  const lines = prepared.map((row, index) => {
    const gross = grosses[index];
    const amount = gross == null || rate == null ? null : roundMoney(gross * rate);
    const ownProductId = row.item.productId?.trim() || null;
    let productId = ownProductId;
    const statedLineId = row.item.lineId?.trim() || '';
    if (input.documentIsRequest) {
      const request = requestLines[row.index];
      if (request) usedRequestIndexes.add(row.index);
      productId = ownProductId ?? request?.productId ?? null;
    } else if (statedLineId && requestLines.length > 0) {
      const requestIndex = canonicalRequestLineIndex(statedLineId, requestLines.length);
      const request = requestIndex == null ? null : requestLines[requestIndex];
      if (
        !request ||
        usedRequestIndexes.has(request.index) ||
        (ownProductId != null && request.productId != null && ownProductId !== request.productId)
      ) {
        unresolvedDocument = true;
        productId = null;
      } else {
        usedRequestIndexes.add(request.index);
        productId = ownProductId ?? request.productId;
      }
    } else if (ownProductId) {
      const matches = requestLines.filter((line) => line.productId === ownProductId);
      const open = matches.filter((line) => !usedRequestIndexes.has(line.index));
      if (open.length === 1) usedRequestIndexes.add(open[0].index);
      else if (matches.length > 1 || (matches.length === 1 && open.length === 0)) unresolvedDocument = true;
    } else if (requestLines.length > 0) {
      unresolvedDocument = true;
    }
    return {
      productId,
      sourceKey: productId ? productId : `${input.sourceId}:${row.index}`,
      description: row.item.description?.trim() || 'Item sem descrição',
      unit: row.item.unit?.trim() || '',
      quantity: roundQty(row.quantity),
      amount,
      currency,
      departmentName,
      categoryLabel: null,
      purchasedAt: input.purchasedAt,
    };
  });
  return {
    lines,
    coveredRequestIndexes: [...usedRequestIndexes].sort((a, b) => a - b),
    unresolvedDocument,
  };
}

export function reconcileInventoryReceipts(input: {
  requestItems: unknown;
  coveredRequestIndexes: number[];
  unresolvedDocument: boolean;
  documentedProductIds: string[];
  movements: InventoryReceiptMovement[];
}): InventoryReceiptDecision {
  const covered = new Set(input.coveredRequestIndexes);
  const slots = readRequestLines(input.requestItems)
    .filter((line) => line.productId && line.quantity > 0)
    .map((line) => ({
      index: line.index,
      productId: line.productId as string,
      quantity: line.quantity,
      covered: covered.has(line.index),
    }));
  const remaining = [...slots];
  const include = input.movements.map(() => false);
  let unresolved = false;
  input.movements.forEach((movement, movementIndex) => {
    const candidates = remaining.filter((slot) => slot.productId === movement.productId);
    if (candidates.length === 0) {
      if (input.documentedProductIds.includes(movement.productId)) return;
      const productOnRequest = slots.some((slot) => slot.productId === movement.productId);
      if (!productOnRequest && !input.unresolvedDocument) include[movementIndex] = true;
      else unresolved = true;
      return;
    }
    const quantityMatches = candidates.filter((slot) => slot.quantity === movement.quantity);
    const sameCoverage = candidates.every((slot) => slot.covered === candidates[0].covered);
    const chosen = quantityMatches.length === 1 ? quantityMatches[0] : sameCoverage ? candidates[0] : null;
    if (!chosen) {
      unresolved = true;
      return;
    }
    remaining.splice(remaining.indexOf(chosen), 1);
    if (chosen.covered) return;
    if (input.unresolvedDocument) {
      unresolved = true;
      return;
    }
    include[movementIndex] = true;
  });
  return { include, unresolved };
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
        amountKnown: line.amount != null,
        departmentName: line.departmentName,
        currency: line.currency,
      });
      continue;
    }
    current.quantity = roundQty(current.quantity + line.quantity);
    if (line.amount == null) current.amountKnown = false;
    else current.amount = roundMoney(current.amount + line.amount);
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
      const departmentBlocks = [...departments.entries()]
        .sort(([a], [b]) => a.localeCompare(b, 'pt-BR'))
        .map(([departmentName, rows]) => {
          const products = rows
            .sort((a, b) => a.productName.localeCompare(b.productName, 'pt-BR'))
            .map((row) => {
              const totalAmount = row.amountKnown ? roundMoney(row.amount) : null;
              const averageUnitPrice =
                totalAmount != null && row.quantity !== 0
                  ? Math.round((totalAmount / row.quantity) * 10000) / 10000
                  : null;
              return {
                productId: row.productId,
                productName: row.productName,
                unit: row.unit || '—',
                categoryLabel: row.categoryLabel,
                quantity: row.quantity,
                averageUnitPrice,
                totalAmount,
              };
            });
          const complete = products.every((row) => row.totalAmount != null);
          if (!complete) currencyComplete = false;
          const subtotal = complete
            ? roundMoney(products.reduce((sum, row) => sum + (row.totalAmount ?? 0), 0))
            : null;
          return { departmentName, products, subtotal };
        });
      const grandTotal = currencyComplete
        ? roundMoney(departmentBlocks.reduce((sum, row) => sum + (row.subtotal ?? 0), 0))
        : null;
      return { currency, departments: departmentBlocks, grandTotal };
    });
}
