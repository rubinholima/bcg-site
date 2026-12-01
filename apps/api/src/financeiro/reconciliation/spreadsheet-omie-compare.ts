export const RULE_VERSION = '094.1';

export type SheetKind = 'payable' | 'direct_debit' | 'internal_transfer' | 'other';
export type PrimaryClass =
  | 'MATCH'
  | 'POSSIBLE'
  | 'CONFLICT'
  | 'SPREADSHEET_ONLY'
  | 'OMIE_ONLY'
  | 'INTERNAL_TRANSFER'
  | 'OUT_OF_SCOPE'
  | 'SOURCE_COVERAGE_GAP'
  | 'INSUFFICIENT_DATA'
  | 'AR_EXCLUDED';

export type SheetRecord = {
  rowNumber: number;
  supplierName: string | null;
  taxDigits: string | null;
  documentNumber: string | null;
  invoiceNumber: string | null;
  boleto: string | null;
  installment: string | null;
  installmentCurrent: string | null;
  issueDate: string | null;
  dueDate: string | null;
  paymentDate: string | null;
  account: string | null;
  category: string | null;
  categoryGroup: string | null;
  origin: string | null;
  kind: SheetKind;
  currency: 'BRL';
  originalCents: number | null;
  interestCents: number | null;
  penaltyCents: number | null;
  discountCents: number | null;
  paidCents: number | null;
  outstandingCents: number | null;
  reconciledFlag: string | null;
  omieStatus?: never;
};

export type OmieRecord = {
  mirrorId: string;
  externalId: string;
  tipo: 'pagar' | 'receber';
  supplierOmieId: string | null;
  taxDigits: string | null;
  supplierName: string | null;
  documentNumber: string | null;
  reference: string | null;
  installmentCurrent: string | null;
  issueDate: string | null;
  dueDate: string | null;
  settlementDate: string | null;
  originalCents: number | null;
  interestCents: number | null;
  penaltyCents: number | null;
  discountCents: number | null;
  paidCents: number | null;
  paidIsFallback: boolean;
  accountOmieId: string | null;
  accountLabel: string | null;
  categoryLabel: string | null;
  statusOmie: string | null;
  canonicalLancamentoId: string | null;
};

export type Coverage = { from: string; to: string; mirrorFrom: string | null; mirrorTo: string | null };

export type ClassifiedSheet = {
  rowNumber: number;
  classification: PrimaryClass;
  omieExternalId: string | null;
  canonicalId: string | null;
  evidence: string;
  conflictFields: string[];
  alternativeIds: string[];
  explainedCents: number;
  unexplainedCents: number;
  reviewRequired: boolean;
  nextAction: string;
  nonCash: boolean;
  partial: boolean;
};

export type ClassifiedOmie = {
  externalId: string;
  classification: PrimaryClass;
  spreadsheetRow: number | null;
  canonicalId: string | null;
  evidence: string;
  originalCents: number | null;
  paidCents: number | null;
};

export type GroupCandidate = {
  direction: 'one_to_many' | 'many_to_one';
  spreadsheetRows: number[];
  omieExternalIds: string[];
  evidence: string;
  amountCents: number;
};

export type CompareResult = {
  ruleVersion: string;
  sheets: ClassifiedSheet[];
  omie: ClassifiedOmie[];
  groups: GroupCandidate[];
  duplicateRisks: Array<{ source: string; key: string; count: number; detail: string }>;
  totals: ReturnType<typeof controlTotals>;
};

const EMPTY = new Set(['', 'N/D', 'S/N', 'ND']);

export function moneyToCents(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    const text = value.toFixed(2);
    const negative = text.startsWith('-');
    const [whole, frac] = text.replace('-', '').split('.');
    const cents = Number(whole) * 100 + Number(frac);
    return negative ? -cents : cents;
  }
  const raw = String(value).trim();
  if (!raw || EMPTY.has(raw.toUpperCase())) return null;
  const negative = raw.startsWith('-') || /^\(.*\)$/.test(raw);
  let body = raw.replace(/[()]/g, '').replace(/^-/, '').trim();
  if (body.includes(',') && body.includes('.')) body = body.replace(/\./g, '').replace(',', '.');
  else if (body.includes(',')) body = body.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(body)) return null;
  const [whole, frac = '00'] = body.split('.');
  const cents = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  return negative ? -cents : cents;
}

export function excelSerialToIso(serial: number): string | null {
  if (!Number.isFinite(serial)) return null;
  const utc = Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000;
  return new Date(utc).toISOString().slice(0, 10);
}

export function parseBrazilianDate(value: unknown): string | null {
  if (typeof value === 'number') return validIso(excelSerialToIso(value));
  if (value == null) return null;
  const text = String(value).trim();
  const match = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return validIso(/^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null);
  return validIso(`${match[3]}-${match[2]}-${match[1]}`);
}

export function validIso(value: string | null): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const year = Number(value.slice(0, 4));
  if (year < 2000 || year > 2100) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return null;
  return value;
}

export function preserveExternalId(value: unknown): string {
  if (typeof value === 'number') throw new Error('Identificador Omie numérico é inseguro.');
  if (typeof value !== 'string' || !value.trim()) throw new Error('Identificador Omie ausente.');
  return value.trim();
}

export function normalizeDocument(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text || EMPTY.has(text.toUpperCase())) return null;
  return text;
}

export function taxDigits(value: unknown): string | null {
  if (value == null) return null;
  const digits = String(value).replace(/\D/g, '');
  if (digits.length !== 11 && digits.length !== 14) return null;
  return digits;
}

export function maskTaxId(digits: string | null): string | null {
  if (!digits) return null;
  if (digits.length === 11) return `***.***.***-${digits.slice(-2)}`;
  return digits.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
}

export function normalizeName(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!text || text === 'N D') return null;
  return text;
}

export function parseInstallment(value: unknown): string | null {
  const text = normalizeDocument(value);
  if (!text) return null;
  const match = text.match(/^0*(\d+)(?:\s*\/\s*0*(\d+))?$/);
  if (!match) return text;
  return match[1];
}

function abs(value: number | null): number | null {
  return value == null ? null : Math.abs(value);
}

export function explainAmounts(sheet: Pick<SheetRecord, 'originalCents' | 'paidCents' | 'interestCents' | 'penaltyCents' | 'discountCents'>, omieOriginal: number | null) {
  const original = abs(sheet.originalCents);
  const paid = abs(sheet.paidCents);
  const interest = abs(sheet.interestCents) ?? 0;
  const penalty = abs(sheet.penaltyCents) ?? 0;
  const discount = abs(sheet.discountCents) ?? 0;
  const target = abs(omieOriginal);
  const explained = interest + penalty - discount;
  if (original != null && target != null && original === target) {
    const expectedPaid = original + explained;
    return { compatible: true, explainedCents: explained, unexplainedCents: paid == null ? 0 : paid - expectedPaid, basis: 'principal' };
  }
  if (paid != null && target != null && explained !== 0 && paid === target) {
    return { compatible: true, explainedCents: explained, unexplainedCents: original == null ? 0 : paid - (original + explained), basis: 'paid_versus_principal_explained' };
  }
  if (original != null && target != null) {
    return { compatible: false, explainedCents: 0, unexplainedCents: original - target, basis: 'principal_difference' };
  }
  return { compatible: false, explainedCents: 0, unexplainedCents: 0, basis: 'missing_amount' };
}

function headerIndex(headers: unknown[]) {
  const index = new Map<string, number>();
  headers.forEach((header, position) => {
    if (header != null && String(header).trim()) index.set(String(header).trim(), position);
  });
  return index;
}

function read(row: unknown[], index: Map<string, number>, name: string) {
  const position = index.get(name);
  return position == null ? null : row[position];
}

function dateFromParts(row: unknown[], index: Map<string, number>, year: string, month: string, day: string, serial: string) {
  const y = Number(read(row, index, year));
  const m = Number(read(row, index, month));
  const d = Number(read(row, index, day));
  if (y && m && d) return validIso(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  return parseBrazilianDate(read(row, index, serial));
}

export function sheetKind(origin: string | null): SheetKind {
  const text = origin ?? '';
  if (text.includes('Transferência')) return 'internal_transfer';
  if (text.includes('Débito')) return 'direct_debit';
  if (text.includes('Conta a Pagar')) return 'payable';
  return 'other';
}

export function parseSpreadsheetMatrix(matrix: unknown[][]): SheetRecord[] {
  const index = headerIndex(matrix[1] ?? []);
  const records: SheetRecord[] = [];
  for (let rowIndex = 3; rowIndex < matrix.length; rowIndex += 1) {
    const row = matrix[rowIndex] ?? [];
    const origin = normalizeDocument(read(row, index, 'Origem'));
    if (!origin && read(row, index, 'Valor da Conta') == null) continue;
    records.push({
      rowNumber: rowIndex + 1,
      supplierName: normalizeDocument(read(row, index, 'Fornecedor')),
      taxDigits: taxDigits(read(row, index, 'CNPJ/CPF')),
      documentNumber: normalizeDocument(read(row, index, 'Número')),
      invoiceNumber: normalizeDocument(read(row, index, 'Nota Fiscal')),
      boleto: normalizeDocument(read(row, index, 'Boleto')),
      installment: normalizeDocument(read(row, index, 'Parcela')),
      installmentCurrent: parseInstallment(read(row, index, 'Parcela')),
      issueDate: dateFromParts(row, index, 'Data de Emissão.Ano', 'Data de Emissão.Mês', 'Data de Emissão.Dia', 'Emissão'),
      dueDate: dateFromParts(row, index, 'Data de Vencimento.Ano', 'Data de Vencimento.Mês', 'Data de Vencimento.Dia', 'Vencimento'),
      paymentDate: dateFromParts(row, index, 'Data de Crédito ou Pagto.Ano', 'Data de Crédito ou Pagto.Mês', 'Data de Crédito ou Pagto.Dia', 'Data de Crédito ou Débito (No Extrato)'),
      account: normalizeDocument(read(row, index, 'Conta Corrente')),
      category: normalizeDocument(read(row, index, 'Categoria')),
      categoryGroup: normalizeDocument(read(row, index, 'Grupo')),
      origin,
      kind: sheetKind(origin),
      currency: 'BRL',
      originalCents: moneyToCents(read(row, index, 'Valor da Conta')),
      interestCents: moneyToCents(read(row, index, 'Juros')),
      penaltyCents: moneyToCents(read(row, index, 'Multa')),
      discountCents: moneyToCents(read(row, index, 'Desconto')),
      paidCents: moneyToCents(read(row, index, 'Valor Pago')),
      outstandingCents: moneyToCents(read(row, index, 'A Pagar')),
      reconciledFlag: normalizeDocument(read(row, index, 'Conciliado')),
    });
  }
  return records;
}

function inWindow(date: string | null, coverage: Coverage) {
  return Boolean(date && date >= coverage.from && date <= coverage.to);
}

function omieScope(record: OmieRecord, coverage: Coverage): PrimaryClass {
  if (record.tipo === 'receber') return 'AR_EXCLUDED';
  const due = validIso(record.dueDate);
  const issue = validIso(record.issueDate);
  const settlement = validIso(record.settlementDate);
  if (!due && !issue && !settlement) return 'INSUFFICIENT_DATA';
  if (inWindow(due, coverage) || inWindow(issue, coverage) || inWindow(settlement, coverage)) return 'MATCH';
  return 'OUT_OF_SCOPE';
}

function sheetScope(record: SheetRecord, coverage: Coverage): PrimaryClass | null {
  if (record.kind === 'internal_transfer') return 'INTERNAL_TRANSFER';
  const anchor = record.paymentDate ?? record.dueDate;
  if (!anchor) return 'INSUFFICIENT_DATA';
  if (coverage.mirrorFrom && coverage.mirrorTo && (anchor < coverage.mirrorFrom || anchor > coverage.mirrorTo)) return 'SOURCE_COVERAGE_GAP';
  return null;
}

function documentsOf(record: SheetRecord) {
  return [record.documentNumber, record.invoiceNumber, record.boleto].filter((value): value is string => Boolean(value));
}

function statusConflict(sheet: SheetRecord, omie: OmieRecord) {
  const openSheet = (sheet.outstandingCents ?? 0) !== 0;
  const omieOpen = omie.statusOmie === 'A VENCER' || omie.statusOmie === 'ATRASADO';
  const omiePaid = omie.statusOmie === 'PAGO' || omie.statusOmie === 'RECEBIDO';
  if (!openSheet && omieOpen) return 'payment_status';
  if (openSheet && omiePaid) return 'payment_status';
  return null;
}

function nextAction(classification: PrimaryClass) {
  if (classification === 'MATCH') return 'Revisar correspondência de origem. Não importar como novo título.';
  if (classification === 'POSSIBLE') return 'Revisão manual obrigatória.';
  if (classification === 'CONFLICT') return 'Revisar os campos divergentes antes de qualquer vínculo.';
  if (classification === 'SPREADSHEET_ONLY') return 'Não criar passivo em aberto só por ausência neste recorte.';
  if (classification === 'OMIE_ONLY') return 'Não tratar como pagamento ausente da planilha.';
  if (classification === 'INTERNAL_TRANSFER') return 'Manter fora da despesa operacional.';
  return 'Fora da população comparável.';
}

export function compareSources(sheets: SheetRecord[], omieRecords: OmieRecord[], coverage: Coverage): CompareResult {
  const sheetClass = new Map<number, ClassifiedSheet>();
  const omieClass = new Map<string, ClassifiedOmie>();
  const inScopeOmie = omieRecords.filter((record) => omieScope(record, coverage) === 'MATCH');
  for (const record of omieRecords) {
    const scope = omieScope(record, coverage);
    if (scope !== 'MATCH') {
      omieClass.set(record.externalId, {
        externalId: record.externalId,
        classification: scope,
        spreadsheetRow: null,
        canonicalId: record.canonicalLancamentoId,
        evidence: scope,
        originalCents: record.originalCents,
        paidCents: record.paidIsFallback ? null : record.paidCents,
      });
    }
  }

  const byExternal = new Map(inScopeOmie.map((record) => [record.externalId, record]));
  const byTaxDoc = new Map<string, OmieRecord[]>();
  const byTaxAmount = new Map<string, OmieRecord[]>();
  const referenceCounts = new Map<string, number>();
  for (const record of inScopeOmie) {
    if (record.taxDigits && record.documentNumber) push(`${record.taxDigits}|${record.documentNumber}`, record);
    if (record.taxDigits && record.reference && record.reference.length >= 8) push(`${record.taxDigits}|${record.reference}`, record);
    if (record.reference && record.reference.length >= 8) referenceCounts.set(record.reference, (referenceCounts.get(record.reference) ?? 0) + 1);
    if (record.taxDigits && record.originalCents != null) {
      const key = `${record.taxDigits}|${Math.abs(record.originalCents)}`;
      byTaxAmount.set(key, [...(byTaxAmount.get(key) ?? []), record]);
    }
  }
  for (const [reference, count] of referenceCounts) {
    if (count === 1 && !byExternal.has(reference)) {
      const record = inScopeOmie.find((item) => item.reference === reference);
      if (record) byExternal.set(reference, record);
    }
  }
  function push(key: string, record: OmieRecord) {
    byTaxDoc.set(key, [...(byTaxDoc.get(key) ?? []), record]);
  }

  const claims = new Map<string, number[]>();
  const strong = new Map<number, OmieRecord[]>();
  for (const sheet of sheets) {
    const scope = sheetScope(sheet, coverage);
    if (scope) {
      sheetClass.set(sheet.rowNumber, blank(sheet, scope, scope === 'INTERNAL_TRANSFER' ? 'Transferência interna excluída do confronto com contas a pagar.' : scope));
      continue;
    }
    const found = new Map<string, { record: OmieRecord; external: boolean }>();
    for (const document of documentsOf(sheet)) {
      if (document.length >= 8 && byExternal.has(document)) found.set(byExternal.get(document)!.externalId, { record: byExternal.get(document)!, external: true });
      if (!sheet.taxDigits) continue;
      for (const candidate of byTaxDoc.get(`${sheet.taxDigits}|${document}`) ?? []) {
        const installmentOk = Boolean(sheet.installmentCurrent && candidate.installmentCurrent && sheet.installmentCurrent === candidate.installmentCurrent);
        if (installmentOk) found.set(candidate.externalId, { record: candidate, external: found.get(candidate.externalId)?.external ?? false });
      }
    }
    const compatible = [...found.values()].filter(({ record }) => {
      const amount = explainAmounts(sheet, record.originalCents);
      return amount.compatible && amount.unexplainedCents === 0 && !statusConflict(sheet, record);
    }).map(({ record }) => record);
    strong.set(sheet.rowNumber, compatible);
    for (const candidate of compatible) claims.set(candidate.externalId, [...(claims.get(candidate.externalId) ?? []), sheet.rowNumber]);
  }

  for (const sheet of sheets) {
    if (sheetClass.has(sheet.rowNumber)) continue;
    const compatible = strong.get(sheet.rowNumber) ?? [];
    const unique = compatible.filter((candidate) => (claims.get(candidate.externalId) ?? []).length === 1);
    if (compatible.length === 1 && unique.length === 1) {
      const candidate = unique[0];
      const amount = explainAmounts(sheet, candidate.originalCents);
      sheetClass.set(sheet.rowNumber, {
        ...blank(sheet, 'MATCH', 'Fornecedor verificado, documento, parcela e valor principal compatíveis.'),
        omieExternalId: candidate.externalId,
        canonicalId: candidate.canonicalLancamentoId,
        explainedCents: amount.explainedCents,
        unexplainedCents: 0,
      });
      continue;
    }
    if (compatible.length > 0) {
      sheetClass.set(sheet.rowNumber, {
        ...blank(sheet, 'POSSIBLE', 'Candidato compatível compartilhado ou múltiplo. Revisão obrigatória.'),
        omieExternalId: compatible[0].externalId,
        canonicalId: compatible[0].canonicalLancamentoId,
        alternativeIds: compatible.slice(1, 6).map((item) => item.externalId),
      });
      continue;
    }
    const identity = identityCandidates(sheet, byExternal, byTaxDoc);
    const conflicted = identity.filter((candidate) => {
      const amount = explainAmounts(sheet, candidate.originalCents);
      return amount.unexplainedCents !== 0 || !amount.compatible || statusConflict(sheet, candidate);
    });
    if (identity.length && conflicted.length && compatible.length === 0) {
      const fields = conflictFields(sheet, conflicted[0]);
      sheetClass.set(sheet.rowNumber, {
        ...blank(sheet, 'CONFLICT', 'Identidade documental com divergência material.'),
        omieExternalId: conflicted[0].externalId,
        canonicalId: conflicted[0].canonicalLancamentoId,
        conflictFields: fields,
        alternativeIds: conflicted.slice(1, 6).map((item) => item.externalId),
        explainedCents: 0,
        unexplainedCents: explainAmounts(sheet, conflicted[0].originalCents).unexplainedCents,
      });
      continue;
    }
    const weakKey = sheet.taxDigits && sheet.originalCents != null ? `${sheet.taxDigits}|${Math.abs(sheet.originalCents)}` : '';
    const weak = documentsOf(sheet).length === 0 ? (byTaxAmount.get(weakKey) ?? []) : [];
    const possible = weak;
    if (possible.length) {
      sheetClass.set(sheet.rowNumber, {
        ...blank(sheet, 'POSSIBLE', compatible.length > 1 ? 'Mais de um candidato com a mesma evidência.' : 'Fornecedor e valor coincidem, sem documento e parcela suficientes.'),
        omieExternalId: possible[0].externalId,
        canonicalId: possible[0].canonicalLancamentoId,
        alternativeIds: possible.slice(1, 6).map((item) => item.externalId),
        partial: (sheet.outstandingCents ?? 0) !== 0,
      });
      continue;
    }
    sheetClass.set(sheet.rowNumber, blank(sheet, 'SPREADSHEET_ONLY', 'Nenhum candidato Omie elegível neste recorte.'));
  }

  const groups = groupedCandidates(sheets, inScopeOmie);
  for (const group of groups) {
    for (const rowNumber of group.spreadsheetRows) {
      const current = sheetClass.get(rowNumber);
      if (!current || current.classification !== 'SPREADSHEET_ONLY') continue;
      sheetClass.set(rowNumber, {
        ...current,
        classification: 'POSSIBLE',
        evidence: group.evidence,
        omieExternalId: group.omieExternalIds[0] ?? null,
        alternativeIds: group.omieExternalIds.slice(1, 6),
        nextAction: nextAction('POSSIBLE'),
      });
    }
  }
  const referenced = new Map<string, ClassifiedSheet>();
  for (const row of sheetClass.values()) {
    if (row.omieExternalId) referenced.set(row.omieExternalId, row);
    for (const alternativeId of row.alternativeIds) if (!referenced.has(alternativeId)) referenced.set(alternativeId, row);
  }
  for (const record of inScopeOmie) {
    const owner = referenced.get(record.externalId);
    omieClass.set(record.externalId, {
      externalId: record.externalId,
      classification: owner?.classification ?? 'OMIE_ONLY',
      spreadsheetRow: owner?.omieExternalId === record.externalId ? owner.rowNumber : null,
      canonicalId: record.canonicalLancamentoId,
      evidence: owner ? owner.evidence : 'Sem contrapartida na planilha dentro da cobertura.',
      originalCents: record.originalCents,
      paidCents: record.paidIsFallback ? null : record.paidCents,
    });
  }

  const duplicateRisks = duplicates(sheets, omieRecords);
  const orderedSheets = sheets.map((sheet) => sheetClass.get(sheet.rowNumber)!);
  const orderedOmie = omieRecords.map((record) => omieClass.get(record.externalId)!);
  return { ruleVersion: RULE_VERSION, sheets: orderedSheets, omie: orderedOmie, groups, duplicateRisks, totals: controlTotals(sheets, orderedSheets, orderedOmie) };
}

function identityCandidates(sheet: SheetRecord, byExternal: Map<string, OmieRecord>, byTaxDoc: Map<string, OmieRecord[]>) {
  const found = new Map<string, OmieRecord>();
  for (const document of documentsOf(sheet)) {
    if (document.length >= 8 && byExternal.has(document)) found.set(document, byExternal.get(document)!);
    if (!sheet.taxDigits) continue;
    for (const candidate of byTaxDoc.get(`${sheet.taxDigits}|${document}`) ?? []) {
      if (sheet.installmentCurrent && candidate.installmentCurrent && sheet.installmentCurrent === candidate.installmentCurrent) found.set(candidate.externalId, candidate);
    }
  }
  return [...found.values()];
}

function conflictFields(sheet: SheetRecord, omie: OmieRecord) {
  const fields: string[] = [];
  const amount = explainAmounts(sheet, omie.originalCents);
  if (!amount.compatible || amount.unexplainedCents !== 0) fields.push('amount');
  const status = statusConflict(sheet, omie);
  if (status) fields.push(status);
  if (sheet.taxDigits && omie.taxDigits && sheet.taxDigits !== omie.taxDigits) fields.push('supplier');
  return fields.length ? fields : ['amount'];
}

function blank(sheet: SheetRecord, classification: PrimaryClass, evidence: string): ClassifiedSheet {
  return {
    rowNumber: sheet.rowNumber,
    classification,
    omieExternalId: null,
    canonicalId: null,
    evidence,
    conflictFields: [],
    alternativeIds: [],
    explainedCents: 0,
    unexplainedCents: 0,
    reviewRequired: classification !== 'INTERNAL_TRANSFER',
    nextAction: nextAction(classification),
    nonCash: sheet.account === 'PERMUTA',
    partial: (sheet.outstandingCents ?? 0) !== 0,
  };
}

function groupedCandidates(sheets: SheetRecord[], omieRecords: OmieRecord[]): GroupCandidate[] {
  const groups: GroupCandidate[] = [];
  const sheetGroups = new Map<string, SheetRecord[]>();
  const omieGroups = new Map<string, OmieRecord[]>();
  for (const sheet of sheets) {
    if (!sheet.taxDigits || !sheet.documentNumber || sheet.documentNumber.length < 3 || sheet.kind === 'internal_transfer') continue;
    const key = `${sheet.taxDigits}|${sheet.documentNumber}`;
    sheetGroups.set(key, [...(sheetGroups.get(key) ?? []), sheet]);
  }
  for (const record of omieRecords) {
    if (!record.taxDigits || !record.documentNumber || record.documentNumber.length < 3) continue;
    const key = `${record.taxDigits}|${record.documentNumber}`;
    omieGroups.set(key, [...(omieGroups.get(key) ?? []), record]);
  }
  for (const [key, rows] of sheetGroups) {
    const mirrors = omieGroups.get(key) ?? [];
    if (rows.length === 1 && mirrors.length > 1) {
      const sum = mirrors.reduce((total, record) => total + Math.abs(record.originalCents ?? 0), 0);
      const target = Math.abs(rows[0].paidCents ?? rows[0].originalCents ?? -1);
      if (sum === target) groups.push({ direction: 'one_to_many', spreadsheetRows: [rows[0].rowNumber], omieExternalIds: mirrors.map((record) => record.externalId), evidence: 'Mesmo fornecedor e documento; soma das parcelas confere. Não confirmado.', amountCents: sum });
    }
    if (rows.length > 1 && mirrors.length === 1) {
      const sum = rows.reduce((total, record) => total + Math.abs(record.originalCents ?? 0), 0);
      const target = Math.abs(mirrors[0].originalCents ?? -1);
      if (sum === target) groups.push({ direction: 'many_to_one', spreadsheetRows: rows.map((record) => record.rowNumber), omieExternalIds: [mirrors[0].externalId], evidence: 'Mesmo fornecedor e documento; soma dos pagamentos confere. Não confirmado.', amountCents: sum });
    }
  }
  return groups;
}

function duplicates(sheets: SheetRecord[], omieRecords: OmieRecord[]) {
  const risks: CompareResult['duplicateRisks'] = [];
  const sheetCounts = new Map<string, number>();
  for (const sheet of sheets) {
    if (!sheet.documentNumber) continue;
    const key = [sheet.taxDigits ?? '', sheet.documentNumber, sheet.installmentCurrent ?? '', sheet.paidCents ?? '', sheet.paymentDate ?? ''].join('|');
    sheetCounts.set(key, (sheetCounts.get(key) ?? 0) + 1);
  }
  for (const [key, count] of sheetCounts) if (count > 1) risks.push({ source: 'spreadsheet', key, count, detail: 'Mesmo documento, parcela, valor e data.' });
  const omieCounts = new Map<string, number>();
  const canonical = new Map<string, string[]>();
  const external = new Set<string>();
  for (const record of omieRecords) {
    if (external.has(record.externalId)) risks.push({ source: 'omie', key: record.externalId, count: 2, detail: 'Identificador externo repetido.' });
    external.add(record.externalId);
    if (record.taxDigits && record.documentNumber && record.installmentCurrent && record.originalCents != null) {
      const key = [record.taxDigits, record.documentNumber, record.installmentCurrent, record.originalCents].join('|');
      omieCounts.set(key, (omieCounts.get(key) ?? 0) + 1);
    }
    if (record.canonicalLancamentoId) canonical.set(record.canonicalLancamentoId, [...(canonical.get(record.canonicalLancamentoId) ?? []), record.externalId]);
  }
  for (const [key, count] of omieCounts) if (count > 1) risks.push({ source: 'omie', key, count, detail: 'Mesmo fornecedor, documento, parcela e valor.' });
  for (const [key, ids] of canonical) if (ids.length > 1) risks.push({ source: 'canonical', key, count: ids.length, detail: 'Mais de uma origem apontando para o mesmo lançamento.' });
  return risks;
}

export function controlTotals(sheets: SheetRecord[], classified: ClassifiedSheet[], omie: ClassifiedOmie[]) {
  const byClass = new Map<string, { sheets: number; omie: number; originalCents: number; paidCents: number; explainedCents: number; unexplainedCents: number }>();
  const ensure = (name: string) => byClass.get(name) ?? byClass.set(name, { sheets: 0, omie: 0, originalCents: 0, paidCents: 0, explainedCents: 0, unexplainedCents: 0 }).get(name)!;
  const sheetByRow = new Map(sheets.map((sheet) => [sheet.rowNumber, sheet]));
  for (const row of classified) {
    const bucket = ensure(row.classification);
    bucket.sheets += 1;
    const source = sheetByRow.get(row.rowNumber);
    bucket.originalCents += Math.abs(source?.originalCents ?? 0);
    bucket.paidCents += Math.abs(source?.paidCents ?? 0);
    bucket.explainedCents += row.explainedCents;
    bucket.unexplainedCents += row.unexplainedCents;
  }
  for (const row of omie) {
    const bucket = ensure(row.classification);
    bucket.omie += 1;
    if (['OMIE_ONLY', 'OUT_OF_SCOPE', 'AR_EXCLUDED', 'INSUFFICIENT_DATA'].includes(row.classification)) {
      bucket.originalCents += Math.abs(row.originalCents ?? 0);
      bucket.paidCents += Math.abs(row.paidCents ?? 0);
    }
  }
  const comparableNames = ['MATCH', 'POSSIBLE', 'CONFLICT', 'SPREADSHEET_ONLY'];
  const comparable = classified.filter((row) => comparableNames.includes(row.classification));
  const comparableSum = comparableNames.reduce((total, name) => total + (byClass.get(name)?.sheets ?? 0), 0);
  return {
    byClass: Object.fromEntries(byClass),
    comparableSheets: comparable.length,
    classificationReconciled: classified.length === sheets.length && comparableSum === comparable.length,
    sheetCount: sheets.length,
  };
}
