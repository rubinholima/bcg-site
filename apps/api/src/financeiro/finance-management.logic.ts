import { createHash } from 'crypto';
import { Prisma } from '@prisma/client';
import * as XLSX from 'xlsx';
import { moneyDecimal, moneyToNumber } from './finance-money.util';
import { classifyQueues, isoDateOnly, type QueueKind } from './finance-operational.logic';

const D = (value: number | string | Prisma.Decimal) => moneyDecimal(value);

export const STATEMENT_MAX_BYTES = 5_000_000;
export const STATEMENT_MAX_ROWS = 5000;
export const EXPORT_MAX_ROWS = 5000;

export const AGING_BUCKETS = [
  'not_due',
  'due_today',
  'overdue_1_7',
  'overdue_8_15',
  'overdue_16_30',
  'overdue_31_60',
  'overdue_61_90',
  'overdue_90_plus',
] as const;

export type AgingBucket = (typeof AGING_BUCKETS)[number];
export type DateOrder = 'dmy' | 'mdy' | 'iso';

export function assertAuthorizedCompanies(requested: string[], allowed: string[] | null): string[] {
  const ids = [...new Set(requested.map((id) => id.trim()).filter(Boolean))];
  if (!ids.length) throw new Error('Informe ao menos uma empresa autorizada.');
  if (allowed === null) return ids;
  const denied = ids.filter((id) => !allowed.includes(id));
  if (denied.length) throw new Error('Empresa fora do escopo autorizado.');
  return ids;
}

export function outstandingAmount(documentAmount: Prisma.Decimal | number | string, settled: Prisma.Decimal | number | string): Prisma.Decimal {
  const left = D(documentAmount).minus(D(settled));
  return left.greaterThan(0) ? left : D(0);
}

export function agingBucket(dueDate: string, referenceDate: string): AgingBucket {
  const due = isoDateOnly(dueDate);
  const ref = isoDateOnly(referenceDate);
  if (due > ref) return 'not_due';
  if (due === ref) return 'due_today';
  const days = Math.round((Date.parse(`${ref}T00:00:00.000Z`) - Date.parse(`${due}T00:00:00.000Z`)) / 86_400_000);
  if (days <= 7) return 'overdue_1_7';
  if (days <= 15) return 'overdue_8_15';
  if (days <= 30) return 'overdue_16_30';
  if (days <= 60) return 'overdue_31_60';
  if (days <= 90) return 'overdue_61_90';
  return 'overdue_90_plus';
}

export function separateCurrencies<T extends { currency: string; amount: Prisma.Decimal }>(rows: T[]): Record<string, Prisma.Decimal> {
  const out: Record<string, Prisma.Decimal> = {};
  for (const row of rows) {
    out[row.currency] = (out[row.currency] ?? D(0)).plus(row.amount);
  }
  return out;
}

export type CashEvent = {
  date: string;
  currency: string;
  direction: 'in' | 'out';
  amount: Prisma.Decimal | number | string;
  kind: 'actual' | 'projected' | 'forecast';
  source: 'settlement' | 'obligation' | 'card_statement' | 'recurrence_forecast';
  overdue?: boolean;
};

export function cashFlowSeries(input: {
  events: CashEvent[];
  openingBalance: Prisma.Decimal | number | string | null;
  openingSource: 'manual' | 'statement' | null;
  openingDate: string | null;
  verifiedClosing: Prisma.Decimal | number | string | null;
  verifiedClosingDate: string | null;
}) {
  const byCurrency = new Map<string, CashEvent[]>();
  for (const event of input.events) {
    const list = byCurrency.get(event.currency) ?? [];
    list.push(event);
    byCurrency.set(event.currency, list);
  }
  return [...byCurrency.entries()].map(([currency, events]) => {
    const ordered = [...events].sort((a, b) => a.date.localeCompare(b.date) || a.kind.localeCompare(b.kind));
    let running = input.openingBalance == null ? null : D(input.openingBalance);
    const points = ordered.map((event) => {
      const amount = D(event.amount);
      const signed = event.direction === 'in' ? amount : amount.negated();
      if (running) running = running.plus(signed);
      return {
        date: event.date,
        kind: event.kind,
        source: event.source,
        direction: event.direction,
        amount: moneyToNumber(amount),
        overdue: Boolean(event.overdue),
        projectedBalance: running == null ? null : moneyToNumber(running),
      };
    });
    const actualNet = events
      .filter((event) => event.kind === 'actual')
      .reduce((sum, event) => sum.plus(event.direction === 'in' ? D(event.amount) : D(event.amount).negated()), D(0));
    const projectedNet = events
      .filter((event) => event.kind !== 'actual')
      .reduce((sum, event) => sum.plus(event.direction === 'in' ? D(event.amount) : D(event.amount).negated()), D(0));
    return {
      currency,
      openingBalance: input.openingBalance == null ? null : moneyToNumber(D(input.openingBalance)),
      openingSource: input.openingSource,
      openingDate: input.openingDate,
      openingAvailable: input.openingBalance != null,
      verifiedClosing: input.verifiedClosing == null ? null : moneyToNumber(D(input.verifiedClosing)),
      verifiedClosingDate: input.verifiedClosingDate,
      actualNet: moneyToNumber(actualNet),
      projectedNet: moneyToNumber(projectedNet),
      projectedClosing: input.openingBalance == null ? null : moneyToNumber(D(input.openingBalance).plus(actualNet).plus(projectedNet)),
      points,
    };
  });
}

export function dedupeForecast<T extends { key: string }>(forecasts: T[], generatedKeys: string[]): T[] {
  const generated = new Set(generatedKeys);
  return forecasts.filter((row) => !generated.has(row.key));
}

export function applyScenario<T extends { id: string; date: string }>(rows: T[], shifts: Record<string, string>, includeForecast: boolean, forecastRows: T[]): T[] {
  const moved = rows.map((row) => ({ ...row, date: shifts[row.id] ?? row.date }));
  return includeForecast ? [...moved, ...forecastRows.map((row) => ({ ...row }))] : moved;
}

export function attributeSettlement(
  documentAmount: Prisma.Decimal | number | string,
  lines: Array<{ id: string; amount: Prisma.Decimal | number | string }>,
  settledAmount: Prisma.Decimal | number | string,
): Array<{ id: string; amount: Prisma.Decimal }> {
  const target = D(settledAmount);
  const total = D(documentAmount);
  if (target.lessThan(0)) throw new Error('Baixa negativa não é atribuída.');
  if (!lines.length || total.lessThanOrEqualTo(0)) return [];
  const out: Array<{ id: string; amount: Prisma.Decimal }> = [];
  let used = D(0);
  lines.forEach((line, index) => {
    if (index === lines.length - 1) {
      out.push({ id: line.id, amount: target.minus(used) });
      return;
    }
    const share = target.mul(D(line.amount)).div(total).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    used = used.plus(share);
    out.push({ id: line.id, amount: share });
  });
  const sum = out.reduce((acc, line) => acc.plus(line.amount), D(0));
  if (!sum.equals(target)) throw new Error('Atribuição da baixa não fecha com o valor liquidado.');
  return out;
}

export type CostNode = { id: string; parentId: string | null; amount: Prisma.Decimal | number | string };

export function rollupCostCenters(nodes: CostNode[]) {
  const direct = new Map(nodes.map((node) => [node.id, D(node.amount)]));
  const children = new Map<string, string[]>();
  for (const node of nodes) {
    if (!node.parentId) continue;
    const list = children.get(node.parentId) ?? [];
    list.push(node.id);
    children.set(node.parentId, list);
  }
  const roll = new Map<string, Prisma.Decimal>();
  const visit = (id: string, trail: string[]): Prisma.Decimal => {
    if (trail.includes(id)) throw new Error('Hierarquia de centro de custo circular.');
    if (roll.has(id)) return roll.get(id)!;
    const own = direct.get(id) ?? D(0);
    const childSum = (children.get(id) ?? []).reduce((sum, child) => sum.plus(visit(child, [...trail, id])), D(0));
    const total = own.plus(childSum);
    roll.set(id, total);
    return total;
  };
  for (const node of nodes) visit(node.id, []);
  const companyTotal = [...direct.values()].reduce((sum, amount) => sum.plus(amount), D(0));
  return {
    direct: Object.fromEntries([...direct.entries()].map(([id, amount]) => [id, moneyToNumber(amount)])),
    rollup: Object.fromEntries([...roll.entries()].map(([id, amount]) => [id, moneyToNumber(amount)])),
    companyTotal: moneyToNumber(companyTotal),
  };
}

export function consolidateCompanies(
  rows: Array<{ tenantId: string; currency: string; amount: Prisma.Decimal | number | string }>,
  authorized: string[],
) {
  const allowed = new Set(authorized);
  const kept = rows.filter((row) => allowed.has(row.tenantId));
  const byCompany: Record<string, Record<string, number>> = {};
  for (const row of kept) {
    byCompany[row.tenantId] ??= {};
    const current = D(byCompany[row.tenantId][row.currency] ?? 0);
    byCompany[row.tenantId][row.currency] = moneyToNumber(current.plus(D(row.amount)));
  }
  return { companies: byCompany, excluded: rows.length - kept.length };
}

export function eliminateIntercompany(
  totals: Array<{ id: string; tenantId: string; currency: string; amount: Prisma.Decimal | number | string }>,
  links: Array<{ sourceLancamentoId: string; counterpartyLancamentoId: string; active: boolean }>,
) {
  const linked = new Set<string>();
  for (const link of links) {
    if (!link.active) continue;
    linked.add(link.sourceLancamentoId);
    linked.add(link.counterpartyLancamentoId);
  }
  const eliminated = totals.filter((row) => linked.has(row.id));
  const preserved = totals.filter((row) => !linked.has(row.id));
  return {
    preserved,
    eliminatedIds: eliminated.map((row) => row.id),
    limitation: 'Sem vínculo intercompany verificado, valores iguais não são eliminados.',
  };
}

export type CandidateInput = {
  sameAccount: boolean;
  sameCurrency: boolean;
  sameDirection: boolean;
  exactAmount: boolean;
  exactDate: boolean;
  verifiedReference: boolean;
  settlementKind: 'monetary' | 'non_cash';
  cardPurchase: boolean;
};

export function classifyReconciliationCandidate(input: CandidateInput): 'excluded' | 'strong' | 'possible' | 'ambiguous' | 'none' {
  if (input.settlementKind === 'non_cash' || input.cardPurchase) return 'excluded';
  if (!input.sameAccount || !input.sameCurrency || !input.sameDirection) return 'none';
  if (input.verifiedReference && input.exactAmount) return 'strong';
  if (input.exactAmount && input.exactDate) return 'possible';
  if (input.exactAmount) return 'ambiguous';
  return 'none';
}

export function assertReconciliationAmounts(input: {
  movementRemaining: Prisma.Decimal | number | string;
  settlementRemaining: Prisma.Decimal | number | string;
  allocations: Array<{ amount: Prisma.Decimal | number | string }>;
}) {
  const requested = input.allocations.reduce((sum, line) => sum.plus(D(line.amount)), D(0));
  if (requested.lessThanOrEqualTo(0)) throw new Error('Valor de conciliação deve ser positivo.');
  if (requested.greaterThan(D(input.movementRemaining))) throw new Error('Movimento bancário já conciliado além do saldo.');
  if (requested.greaterThan(D(input.settlementRemaining))) throw new Error('Baixa já conciliada além do saldo.');
  return requested;
}

export function countQueues(
  rows: Array<{
    tipo: 'pagar' | 'receber';
    status: string;
    dueDate: string;
    reconciliationStatus?: string | null;
    documentCount?: number;
    proofCount?: number;
    approvedAt?: string | null;
    incomplete?: boolean;
  }>,
  today: string,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    for (const kind of classifyQueues(
      {
        tipo: row.tipo,
        status: row.status,
        dueDate: row.dueDate,
        reconciliationStatus: row.reconciliationStatus,
        documentCount: row.documentCount,
        proofCount: row.proofCount,
        approvedAt: row.approvedAt,
        incomplete: row.incomplete,
      },
      today,
    )) {
      counts[kind] = (counts[kind] ?? 0) + 1;
    }
  }
  return counts;
}

export function guardExportCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

const APPROVED_RH = new Set(['aprovado_rh', 'RH_APPROVED']);

export function assertRhHandoffSource(input: { status: string; amount: Prisma.Decimal | number | string; approvedAmount: Prisma.Decimal | number | string }) {
  if (!APPROVED_RH.has(input.status)) throw new Error('Origem de RH ainda não está aprovada.');
  const amount = D(input.amount);
  if (!amount.equals(D(input.approvedAmount))) throw new Error('O valor enviado difere do valor aprovado na origem.');
  if (amount.lessThanOrEqualTo(0)) throw new Error('Valor aprovado deve ser positivo.');
  return amount;
}

export function rhStatusFeedback(input: {
  status: string;
  amount: Prisma.Decimal | number | string;
  currency: string;
  dueDate: string;
  lancamentoStatus: string | null;
}) {
  return {
    handoffStatus: input.status,
    amount: moneyToNumber(D(input.amount)),
    currency: input.currency,
    dueDate: isoDateOnly(input.dueDate),
    obligationStatus: input.lancamentoStatus,
  };
}

export type StatementRow = {
  sourceKey: string;
  softFingerprint: string;
  externalId: string | null;
  fitId: string | null;
  date: string;
  description: string;
  direction: 'credit' | 'debit';
  amount: Prisma.Decimal;
  signed: Prisma.Decimal;
  balance: Prisma.Decimal | null;
  raw: Record<string, string>;
};

export type StatementPreview = {
  format: 'ofx' | 'csv' | 'xlsx';
  valid: StatementRow[];
  invalid: Array<{ row: number; reason: string }>;
  credits: Prisma.Decimal;
  debits: Prisma.Decimal;
  openingBalance: Prisma.Decimal | null;
  closingBalance: Prisma.Decimal | null;
  balanceStatus: 'ok' | 'discrepancy' | 'unavailable';
  existingDuplicates: string[];
  possibleDuplicates: string[];
};

export function fileHash(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

export function parseBankAmount(raw: string): Prisma.Decimal | null {
  const cleaned = raw.trim().replace(/\s/g, '').replace(/^\((.*)\)$/, '-$1');
  if (!cleaned || !/^-?[\d.,]+$/.test(cleaned)) return null;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    return D(cleaned.replace(/\./g, '').replace(',', '.'));
  }
  if (cleaned.includes(',')) return D(cleaned.replace(',', '.'));
  return D(cleaned);
}

export function parseBankDate(raw: string, order?: DateOrder | null): string | null {
  const value = raw.trim();
  if (/^\d{8}$/.test(value)) {
    return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
  const match = value.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
  if (!match) return null;
  const a = Number(match[1]);
  const b = Number(match[2]);
  const year = match[3];
  let resolved = order;
  if (resolved === 'iso') return null;
  if (a <= 12 && b <= 12 && resolved !== 'dmy' && resolved !== 'mdy') return null;
  if (a > 12 && b <= 12) resolved = 'dmy';
  if (b > 12 && a <= 12) resolved = 'mdy';
  if (!resolved) return null;
  const day = resolved === 'mdy' ? b : a;
  const month = resolved === 'mdy' ? a : b;
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const check = new Date(`${iso}T00:00:00.000Z`);
  if (check.getUTCFullYear() !== Number(year) || check.getUTCMonth() + 1 !== month || check.getUTCDate() !== day) return null;
  return iso;
}

function fingerprint(date: string, signed: Prisma.Decimal, description: string): string {
  return `${date}|${signed.toFixed(2)}|${description.trim().toLowerCase().replace(/\s+/g, ' ')}`;
}

function movementFromParts(input: {
  fileHash: string;
  rowNumber: number;
  date: string;
  description: string;
  signed: Prisma.Decimal;
  externalId?: string | null;
  fitId?: string | null;
  balance?: Prisma.Decimal | null;
  raw: Record<string, string>;
}): StatementRow {
  const fitId = input.fitId?.trim() || null;
  const externalId = input.externalId?.trim() || null;
  const sourceKey = fitId ? `fit:${fitId}` : externalId ? `ext:${externalId}` : `file:${input.fileHash}:${input.rowNumber}`;
  return {
    sourceKey,
    softFingerprint: fingerprint(input.date, input.signed, input.description),
    externalId,
    fitId,
    date: input.date,
    description: input.description.trim(),
    direction: input.signed.greaterThanOrEqualTo(0) ? 'credit' : 'debit',
    amount: input.signed.abs(),
    signed: input.signed,
    balance: input.balance ?? null,
    raw: input.raw,
  };
}

export function validateStatementBalance(input: {
  opening: Prisma.Decimal | null;
  closing: Prisma.Decimal | null;
  credits: Prisma.Decimal;
  debits: Prisma.Decimal;
}): 'ok' | 'discrepancy' | 'unavailable' {
  if (input.opening == null || input.closing == null) return 'unavailable';
  const expected = input.opening.plus(input.credits).minus(input.debits);
  return expected.equals(input.closing) ? 'ok' : 'discrepancy';
}

export function previewStatement(input: {
  filename: string;
  buffer: Buffer;
  accountCurrency: string;
  fileCurrency?: string | null;
  dateOrder?: DateOrder | null;
  mapping?: StatementColumnMapping;
  existingSourceKeys?: string[];
  existingFingerprints?: string[];
  openingBalance?: string | null;
  closingBalance?: string | null;
}): StatementPreview {
  if (input.filename.toLowerCase().endsWith('pivot.xlsx')) throw new Error('A planilha operacional histórica não é extrato bancário.');
  if (input.buffer.length > STATEMENT_MAX_BYTES) throw new Error('Arquivo de extrato excede o tamanho permitido.');
  const currency = (input.fileCurrency || input.accountCurrency).toUpperCase();
  if (currency !== input.accountCurrency.toUpperCase()) throw new Error('Moeda do extrato difere da conta financeira.');
  const format = detectFormat(input.filename, input.buffer);
  const hash = fileHash(input.buffer);
  const parsed = format === 'ofx'
    ? parseOfx(input.buffer.toString('utf8'), hash)
    : parseTabular(input.buffer, format, hash, input.dateOrder ?? null, input.mapping);
  if (parsed.valid.length + parsed.invalid.length > STATEMENT_MAX_ROWS) throw new Error('Extrato excede o número de linhas permitido.');
  const knownKeys = new Set(input.existingSourceKeys ?? []);
  const knownSoft = new Set(input.existingFingerprints ?? []);
  const existingDuplicates = parsed.valid.filter((row) => knownKeys.has(row.sourceKey)).map((row) => row.sourceKey);
  const possibleDuplicates = parsed.valid
    .filter((row) => !knownKeys.has(row.sourceKey) && knownSoft.has(row.softFingerprint))
    .map((row) => row.sourceKey);
  const credits = parsed.valid.filter((row) => row.direction === 'credit').reduce((sum, row) => sum.plus(row.amount), D(0));
  const debits = parsed.valid.filter((row) => row.direction === 'debit').reduce((sum, row) => sum.plus(row.amount), D(0));
  const opening = input.openingBalance ? parseBankAmount(input.openingBalance) : null;
  const closing = input.closingBalance ? parseBankAmount(input.closingBalance) : null;
  return {
    format,
    valid: parsed.valid,
    invalid: parsed.invalid,
    credits,
    debits,
    openingBalance: opening,
    closingBalance: closing,
    balanceStatus: validateStatementBalance({ opening, closing, credits, debits }),
    existingDuplicates,
    possibleDuplicates,
  };
}

function detectFormat(filename: string, buffer: Buffer): 'ofx' | 'csv' | 'xlsx' {
  const name = filename.toLowerCase();
  const head = buffer.subarray(0, 80).toString('utf8');
  if (name.endsWith('.ofx') || head.includes('<OFX') || head.includes('<STMTTRN')) return 'ofx';
  if (name.endsWith('.csv') || name.endsWith('.txt')) return 'csv';
  if (name.endsWith('.xlsx')) return 'xlsx';
  throw new Error('Formato de extrato não suportado.');
}

function parseOfx(text: string, hash: string): { valid: StatementRow[]; invalid: Array<{ row: number; reason: string }> } {
  const blocks = text.split(/<STMTTRN>/i).slice(1);
  const valid: StatementRow[] = [];
  const invalid: Array<{ row: number; reason: string }> = [];
  blocks.forEach((block, index) => {
    const pick = (tag: string) => block.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, 'i'))?.[1]?.trim() ?? '';
    const date = parseBankDate(pick('DTPOSTED').slice(0, 8), 'iso');
    const signed = parseBankAmount(pick('TRNAMT'));
    if (!date || !signed) {
      invalid.push({ row: index + 1, reason: 'Data ou valor OFX inválido.' });
      return;
    }
    valid.push(movementFromParts({
      fileHash: hash,
      rowNumber: index + 1,
      date,
      description: pick('MEMO') || pick('NAME') || 'Movimento bancário',
      signed,
      fitId: pick('FITID') || null,
      externalId: pick('REFNUM') || null,
      raw: { trntype: pick('TRNTYPE') },
    }));
  });
  return { valid, invalid };
}

export type StatementColumnMapping = {
  date: string;
  description?: string;
  amount?: string;
  debit?: string;
  credit?: string;
  postingDate?: string;
  externalId?: string;
  fitId?: string;
  balance?: string;
  currency?: string;
};

export function signedFromColumns(amount: string | null | undefined, debit: string | null | undefined, credit: string | null | undefined): Prisma.Decimal | null {
  const parsedAmount = amount?.trim() ? parseBankAmount(amount) : null;
  if (parsedAmount) return parsedAmount;
  const parsedDebit = debit?.trim() ? parseBankAmount(debit) : null;
  const parsedCredit = credit?.trim() ? parseBankAmount(credit) : null;
  if (parsedDebit && parsedCredit && !parsedDebit.isZero() && !parsedCredit.isZero()) return null;
  if (parsedDebit && !parsedDebit.isZero()) return parsedDebit.abs().negated();
  if (parsedCredit && !parsedCredit.isZero()) return parsedCredit.abs();
  return null;
}

export function statementColumnHeaders(filename: string, buffer: Buffer): string[] {
  const format = detectFormat(filename, buffer);
  if (format === 'ofx') return ['DTPOSTED', 'TRNAMT', 'MEMO', 'FITID', 'REFNUM'];
  const book = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: false });
  const sheet = book.Sheets[book.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: '' });
  return (rows[0] ?? []).map((cell) => String(cell ?? '').trim()).filter(Boolean);
}

function parseTabular(
  buffer: Buffer,
  format: 'csv' | 'xlsx',
  hash: string,
  order: DateOrder | null,
  mapping?: StatementColumnMapping,
): { valid: StatementRow[]; invalid: Array<{ row: number; reason: string }> } {
  if (!mapping?.date || !mapping.description || (!mapping.amount && !mapping.debit && !mapping.credit)) {
    return { valid: [], invalid: [{ row: 0, reason: 'Mapeamento de colunas obrigatório para CSV e XLSX.' }] };
  }
  const book = XLSX.read(buffer, { type: 'buffer', cellDates: false, cellFormula: false });
  const sheet = book.Sheets[book.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false });
  const valid: StatementRow[] = [];
  const invalid: Array<{ row: number; reason: string }> = [];
  rows.forEach((row, index) => {
    const asText = (key: string) => String(row[key] ?? '').trim();
    const date = parseBankDate(asText(mapping.date), order);
    const signed = signedFromColumns(mapping.amount ? asText(mapping.amount) : null, mapping.debit ? asText(mapping.debit) : null, mapping.credit ? asText(mapping.credit) : null);
    if (!date) {
      invalid.push({ row: index + 2, reason: 'Data ausente, inválida ou ambígua.' });
      return;
    }
    if (!signed) {
      invalid.push({ row: index + 2, reason: 'Valor inválido.' });
      return;
    }
    const raw: Record<string, string> = {};
    for (const [key, value] of Object.entries(row)) raw[key] = String(value ?? '');
    valid.push(movementFromParts({
      fileHash: hash,
      rowNumber: index + 2,
      date,
      description: (mapping.description ? asText(mapping.description) : '') || 'Movimento bancário',
      signed,
      externalId: mapping.externalId ? asText(mapping.externalId) : null,
      fitId: mapping.fitId ? asText(mapping.fitId) : null,
      balance: mapping.balance ? parseBankAmount(asText(mapping.balance)) : null,
      raw,
    }));
  });
  return { valid, invalid };
}

export function queueKindOf(kind: string): QueueKind | null {
  const known: QueueKind[] = [
    'draft', 'awaiting_review', 'awaiting_approval', 'incomplete',
    'payments_due_today', 'payments_upcoming', 'payments_overdue', 'payments_awaiting_execution', 'payments_partial', 'payments_missing_proof',
    'receipts_due_today', 'receipts_upcoming', 'receipts_overdue', 'receipts_partial',
    'missing_document', 'unreconciled', 'reconciliation_conflict', 'omie_conflict', 'omie_incomplete', 'recurrence_due', 'recurrence_overdue',
  ];
  return known.includes(kind as QueueKind) ? (kind as QueueKind) : null;
}
