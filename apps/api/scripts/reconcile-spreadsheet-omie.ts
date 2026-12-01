/**
 * Comparação local e somente leitura entre a planilha histórica e o espelho Omie já exportado.
 * Não conecta na Omie, não grava no banco e não cria lançamentos.
 *
 * pnpm exec ts-node -r tsconfig-paths/register scripts/reconcile-spreadsheet-omie.ts --sheet <xlsx> --omie <json> --out <dir>
 */
import { createHash } from 'crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { resolve } from 'path';
import * as XLSX from 'xlsx';
import {
  RULE_VERSION,
  compareSources,
  maskTaxId,
  moneyToCents,
  parseSpreadsheetMatrix,
  parseInstallment,
  preserveExternalId,
  taxDigits,
  validIso,
  type OmieRecord,
  type SheetRecord,
} from '../src/financeiro/reconciliation/spreadsheet-omie-compare';

function arg(name: string) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : '';
}

function cents(value: number) {
  return (value / 100).toFixed(2);
}

function sha256(buffer: Buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function writeTable(path: string, rows: Array<Record<string, unknown>>) {
  const sheet = XLSX.utils.json_to_sheet(rows.length ? rows : [{ aviso: 'Nenhum registro' }]);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'dados');
  XLSX.writeFile(book, path);
}

function main() {
  const sheetPath = resolve(arg('--sheet'));
  const omiePath = resolve(arg('--omie'));
  const outDir = resolve(arg('--out'));
  if (!sheetPath || !omiePath || !outDir) throw new Error('Informe --sheet, --omie e --out.');
  mkdirSync(outDir, { recursive: true });
  const executedAt = new Date().toISOString();
  const sheetBuffer = readFileSync(sheetPath);
  const sheetStat = statSync(sheetPath);
  const workbook = XLSX.read(sheetBuffer, { cellDates: false });
  const worksheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[worksheetName];
  const matrix = XLSX.utils.sheet_to_json(worksheet, { header: 1, raw: true, defval: null }) as unknown[][];
  const sheets = parseSpreadsheetMatrix(matrix);
  const snapshot = JSON.parse(readFileSync(omiePath, 'utf8')) as { rows: Array<Record<string, unknown>> };
  const omie = snapshot.rows.map(toOmie);
  const anchors = sheets.flatMap((row) => [row.paymentDate, row.dueDate, row.issueDate]).filter((value): value is string => Boolean(value)).sort();
  const paymentDates = sheets.map((row) => row.paymentDate).filter((value): value is string => Boolean(value)).sort();
  const mirrorDates = omie.map((row) => validIso(row.dueDate)).filter((value): value is string => Boolean(value)).sort();
  const coverage = {
    from: anchors[0],
    to: anchors[anchors.length - 1],
    mirrorFrom: mirrorDates[0] ?? null,
    mirrorTo: mirrorDates[mirrorDates.length - 1] ?? null,
    paymentFrom: paymentDates[0],
    paymentTo: paymentDates[paymentDates.length - 1],
  };
  const result = compareSources(sheets, omie, coverage);
  const byRow = new Map(sheets.map((row) => [row.rowNumber, row]));
  const byOmie = new Map(omie.map((row) => [row.externalId, row]));
  const detail = (row: (typeof result.sheets)[number]) => {
    const source = byRow.get(row.rowNumber)!;
    const mirror = row.omieExternalId ? byOmie.get(row.omieExternalId) : undefined;
    return {
      linha: source.rowNumber,
      classificacao: row.classification,
      fornecedorPlanilha: source.supplierName,
      documentoFiscalMascarado: maskTaxId(source.taxDigits),
      documento: source.documentNumber,
      notaFiscal: source.invoiceNumber,
      boleto: source.boleto,
      parcela: source.installment,
      emissao: source.issueDate,
      vencimento: source.dueDate,
      pagamento: source.paymentDate,
      valorOriginal: source.originalCents == null ? null : cents(source.originalCents),
      juros: source.interestCents == null ? null : cents(source.interestCents),
      multa: source.penaltyCents == null ? null : cents(source.penaltyCents),
      desconto: source.discountCents == null ? null : cents(source.discountCents),
      valorPago: source.paidCents == null ? null : cents(source.paidCents),
      emAberto: source.outstandingCents == null ? null : cents(source.outstandingCents),
      conta: source.account,
      categoria: source.category,
      grupo: source.categoryGroup,
      origem: source.origin,
      omieId: row.omieExternalId,
      omieFornecedor: mirror?.supplierName ?? null,
      omieDocumento: mirror?.documentNumber ?? null,
      omieVencimento: mirror?.dueDate ?? null,
      omieValorOriginal: mirror?.originalCents == null ? null : cents(mirror.originalCents),
      omieStatus: mirror?.statusOmie ?? null,
      canonicoId: row.canonicalId,
      evidencia: row.evidence,
      camposDivergentes: row.conflictFields.join(', '),
      alternativas: row.alternativeIds.join(', '),
      diferencaExplicada: cents(row.explainedCents),
      diferencaNaoExplicada: cents(row.unexplainedCents),
      revisaoObrigatoria: row.reviewRequired ? 'sim' : 'nao',
      proximaAcao: row.nextAction,
    };
  };
  const rowsOf = (name: string) => result.sheets.filter((row) => row.classification === name).map(detail);
  const files: Array<{ name: string; rows: Array<Record<string, unknown>> }> = [
    { name: '02_spreadsheet_reconciliation.xlsx', rows: result.sheets.map(detail) },
    { name: '03_omie_comparable_scope.xlsx', rows: result.omie.filter((row) => row.classification !== 'AR_EXCLUDED' && row.classification !== 'OUT_OF_SCOPE').map(omieDetail) },
    { name: '04_possible_matches.xlsx', rows: rowsOf('POSSIBLE') },
    { name: '05_conflicts.xlsx', rows: rowsOf('CONFLICT') },
    { name: '06_spreadsheet_only.xlsx', rows: rowsOf('SPREADSHEET_ONLY') },
    { name: '07_omie_only.xlsx', rows: result.omie.filter((row) => row.classification === 'OMIE_ONLY').map(omieDetail) },
    { name: '08_account_mapping.xlsx', rows: accountRows(sheets, omie) },
    { name: '09_category_mapping.xlsx', rows: categoryRows(sheets, omie) },
    { name: '10_supplier_mapping.xlsx', rows: supplierRows(sheets, omie) },
    { name: '11_duplicate_risks.xlsx', rows: result.duplicateRisks },
    { name: '12_internal_transfers.xlsx', rows: rowsOf('INTERNAL_TRANSFER') },
    { name: '13_canonical_ledger_crosscheck.xlsx', rows: canonicalRows(result) },
    { name: '14_source_coverage.xlsx', rows: coverageRows(result) },
  ];
  const written = files.map((file) => {
    const path = resolve(outDir, file.name);
    writeTable(path, file.rows);
    const buffer = readFileSync(path);
    return { name: file.name, path, records: file.rows.length, bytes: buffer.length, sha256: sha256(buffer) };
  });
  const summary = summaryText({ sheetPath, sheetStat, sheetBuffer, worksheetName, range: worksheet['!ref'], sheets, omie, coverage, result, executedAt });
  const summaryPath = resolve(outDir, '01_reconciliation_summary.md');
  writeFileSync(summaryPath, summary);
  const summaryBuffer = readFileSync(summaryPath);
  const manifest = {
    ruleVersion: RULE_VERSION,
    executedAt,
    spreadsheet: { path: sheetPath, bytes: sheetStat.size, modifiedAt: sheetStat.mtime.toISOString(), sha256: sha256(sheetBuffer), worksheet: worksheetName, range: worksheet['!ref'] },
    omieSnapshot: { path: omiePath, records: omie.length, sha256: sha256(readFileSync(omiePath)) },
    coverage,
    totals: result.totals,
    files: [{ name: '01_reconciliation_summary.md', path: summaryPath, records: 1, bytes: summaryBuffer.length, sha256: sha256(summaryBuffer) }, ...written],
  };
  const manifestPath = resolve(outDir, '15_reconciliation_manifest.json');
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  const manifestBuffer = readFileSync(manifestPath);
  manifest.files.push({ name: '15_reconciliation_manifest.json', path: manifestPath, records: 1, bytes: manifestBuffer.length, sha256: sha256(manifestBuffer) });
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log(JSON.stringify({ outDir, coverage, totals: result.totals.byClass, comparable: result.totals.comparableSheets, reconciled: result.totals.classificationReconciled, groups: result.groups.length, duplicates: result.duplicateRisks.length }, null, 2));

  function omieDetail(row: (typeof result.omie)[number]) {
    const source = byOmie.get(row.externalId);
    return {
      omieId: row.externalId,
      classificacao: row.classification,
      tipo: source?.tipo,
      fornecedor: source?.supplierName,
      documentoFiscalMascarado: maskTaxId(source?.taxDigits ?? null),
      fornecedorOmieId: source?.supplierOmieId,
      documento: source?.documentNumber,
      parcela: source?.installmentCurrent,
      emissao: source?.issueDate,
      vencimento: source?.dueDate,
      valorOriginal: source?.originalCents == null ? null : cents(source.originalCents),
      status: source?.statusOmie,
      contaOmieId: source?.accountOmieId,
      categoria: source?.categoryLabel,
      linhaPlanilha: row.spreadsheetRow,
      canonicoId: row.canonicalId,
      evidencia: row.evidence,
    };
  }
}

function toOmie(row: Record<string, unknown>): OmieRecord {
  const data = (row.normalizedData ?? {}) as Record<string, unknown>;
  const original = moneyToCents(data.originalAmount);
  const paid = moneyToCents(data.paidAmount);
  const settlement = validIso(typeof data.settlementDate === 'string' ? data.settlementDate : null);
  return {
    mirrorId: String(row.id),
    externalId: preserveExternalId(row.omieExternalId),
    tipo: row.tituloTipo === 'receber' ? 'receber' : 'pagar',
    supplierOmieId: typeof data.supplierOmieId === 'string' ? data.supplierOmieId : null,
    taxDigits: taxDigits(data.counterpartyTaxId),
    supplierName: typeof data.counterpartyName === 'string' ? data.counterpartyName : null,
    documentNumber: typeof data.documentNumber === 'string' && data.documentNumber.trim() ? data.documentNumber.trim() : null,
    reference: typeof data.reference === 'string' ? data.reference : null,
    installmentCurrent: parseInstallment(data.installment),
    issueDate: validIso(typeof data.issueDate === 'string' ? data.issueDate : null),
    dueDate: validIso(typeof data.dueDate === 'string' ? data.dueDate : null),
    settlementDate: settlement,
    originalCents: original,
    interestCents: moneyToCents(data.interestAmount),
    penaltyCents: moneyToCents(data.penaltyAmount),
    discountCents: moneyToCents(data.discountAmount),
    paidCents: paid,
    paidIsFallback: !settlement && original != null && original === paid,
    accountOmieId: typeof data.accountOmieId === 'string' ? data.accountOmieId : null,
    accountLabel: typeof data.accountLabel === 'string' ? data.accountLabel : null,
    categoryLabel: typeof data.categoryLabel === 'string' ? data.categoryLabel : null,
    statusOmie: typeof data.statusOmie === 'string' ? data.statusOmie : null,
    canonicalLancamentoId: typeof row.financeiroLancamentoId === 'string' ? row.financeiroLancamentoId : null,
  };
}

function accountRows(sheets: SheetRecord[], omie: OmieRecord[]) {
  const proposed: Record<string, string> = { 'Omie.CASH': 'conta operacional', 'CARTÃO EUA': 'cartão', Sicoob: 'banco', Caixinha: 'caixa', PERMUTA: 'liquidação não financeira' };
  const counts = new Map<string, number>();
  for (const row of sheets) counts.set(row.account ?? '(vazio)', (counts.get(row.account ?? '(vazio)') ?? 0) + 1);
  const omieCounts = new Map<string, number>();
  for (const row of omie.filter((item) => item.tipo === 'pagar')) omieCounts.set(row.accountOmieId ?? '(vazio)', (omieCounts.get(row.accountOmieId ?? '(vazio)') ?? 0) + 1);
  return [...counts.entries()].map(([account, count]) => ({
    contaPlanilha: account,
    registros: count,
    tipoProposto: proposed[account] ?? 'desconhecido',
    moeda: 'BRL',
    contaOmie: 'rótulo ausente no espelho; identificadores distintos de conta a pagar: ' + omieCounts.size,
    contaCanonica: 'nenhuma conta canônica encontrada',
    confianca: 'pendente',
    evidencia: account === 'PERMUTA' ? 'Nome indica permuta, não caixa nem banco.' : 'Mesma coluna monetária das demais contas, sem campo de moeda estrangeira.',
  }));
}

function categoryRows(sheets: SheetRecord[], omie: OmieRecord[]) {
  const omieNames = new Set(omie.map((row) => (row.categoryLabel ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()).filter(Boolean));
  const names = new Map<string, { count: number; group: string | null }>();
  for (const row of sheets) {
    const key = row.category ?? '(vazio)';
    const current = names.get(key) ?? { count: 0, group: row.categoryGroup };
    current.count += 1;
    names.set(key, current);
  }
  return [...names.entries()].map(([category, info]) => {
    const normalized = category.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    return { categoriaPlanilha: category, grupo: info.group, registros: info.count, correspondenciaOmie: omieNames.has(normalized) ? 'nome exato possível' : 'sem nome exato', categoriaCanonica: 'ausente', confianca: 'pendente' };
  });
}

function supplierRows(sheets: SheetRecord[], omie: OmieRecord[]) {
  const omieByTax = new Map<string, OmieRecord[]>();
  for (const row of omie) if (row.taxDigits) omieByTax.set(row.taxDigits, [...(omieByTax.get(row.taxDigits) ?? []), row]);
  const grouped = new Map<string, { name: string | null; count: number }>();
  for (const row of sheets) {
    const key = row.taxDigits ?? `nome:${row.supplierName ?? ''}`;
    const current = grouped.get(key) ?? { name: row.supplierName, count: 0 };
    current.count += 1;
    grouped.set(key, current);
  }
  return [...grouped.entries()].map(([key, info]) => {
    const tax = key.startsWith('nome:') ? null : key;
    const mirrors = tax ? omieByTax.get(tax) ?? [] : [];
    const names = new Set(mirrors.map((row) => row.supplierName).filter(Boolean));
    return {
      fornecedorPlanilha: info.name,
      documentoMascarado: maskTaxId(tax),
      registrosPlanilha: info.count,
      registrosOmie: mirrors.length,
      nomesOmieDistintos: names.size,
      evidencia: tax && mirrors.length ? 'documento fiscal exato' : 'sem documento fiscal confirmado',
      situacao: tax && mirrors.length ? 'identidade proponível' : 'ambígua ou sem contrapartida',
    };
  });
}

function canonicalRows(result: ReturnType<typeof compareSources>) {
  const linked = result.omie.filter((row) => row.canonicalId);
  return [{
    lancamentosCanonicosNoRecorte: linked.length,
    identidadesExternasSemLancamento: result.omie.filter((row) => !row.canonicalId).length,
    riscoDeImportacaoDuplicada: 'As identidades externas já existem sem lançamento canônico. Uma importação futura deve reutilizar o vínculo, não criar outro título.',
  }];
}

function coverageRows(result: ReturnType<typeof compareSources>) {
  return Object.entries(result.totals.byClass).map(([classification, totals]) => ({
    classificacao: classification,
    linhasPlanilha: totals.sheets,
    registrosOmie: totals.omie,
    valorOriginal: cents(totals.originalCents),
    valorPago: cents(totals.paidCents),
    diferencaExplicada: cents(totals.explainedCents),
    diferencaNaoExplicada: cents(totals.unexplainedCents),
  }));
}

function summaryText(input: {
  sheetPath: string;
  sheetStat: { size: number; mtime: Date };
  sheetBuffer: Buffer;
  worksheetName: string;
  range: string | undefined;
  sheets: SheetRecord[];
  omie: OmieRecord[];
  coverage: { from: string; to: string; mirrorFrom: string | null; mirrorTo: string | null; paymentFrom: string; paymentTo: string };
  result: ReturnType<typeof compareSources>;
  executedAt: string;
}) {
  const sum = (pick: (row: SheetRecord) => number | null) => input.sheets.reduce((total, row) => total + Math.abs(pick(row) ?? 0), 0);
  const countKind = (kind: SheetRecord['kind']) => input.sheets.filter((row) => row.kind === kind).length;
  return [
    '# Conciliação financeira 094',
    '',
    `Execução: ${input.executedAt}`,
    `Regra: ${RULE_VERSION}`,
    `Planilha: ${input.sheetPath}`,
    `Tamanho: ${input.sheetStat.size} bytes`,
    `Modificação: ${input.sheetStat.mtime.toISOString()}`,
    `SHA-256: ${sha256(input.sheetBuffer)}`,
    `Aba: ${input.worksheetName}`,
    `Intervalo: ${input.range}`,
    `Moeda: BRL. A planilha não tem coluna de moeda. CARTÃO EUA usa a mesma coluna monetária e não foi tratado como USD.`,
    `Datas: partes ano/mês/dia da própria planilha, sem deslocar fuso. Seriais Excel usam a época 1899-12-30.`,
    `Valores ausentes permanecem ausentes. Zero explícito continua zero. Saídas estão negativas na origem e os totais abaixo usam valor absoluto.`,
    `O valor pago do espelho Omie repete o valor original e não há data de liquidação. Ele não foi usado como pagamento confirmado. O status Omie foi usado só como situação.`,
    `Correspondência confirmada exige identificador externo integral ou fornecedor com documento fiscal exato, parcela e valor principal compatível. Nome parecido, valor isolado ou data próxima não confirmam.`,
    `Tolerância: um centavo, sem arredondamento adicional.`,
    '',
    `Registros: ${input.sheets.length}`,
    `Contas a pagar pela origem: ${countKind('payable')}`,
    `Débitos diretos: ${countKind('direct_debit')}`,
    `Transferências: ${countKind('internal_transfer')}`,
    `Original: ${cents(sum((row) => row.originalCents))}`,
    `Juros: ${cents(sum((row) => row.interestCents))}`,
    `Multa: ${cents(sum((row) => row.penaltyCents))}`,
    `Desconto: ${cents(sum((row) => row.discountCents))}`,
    `Pago: ${cents(sum((row) => row.paidCents))}`,
    `Em aberto: ${cents(sum((row) => row.outstandingCents))}`,
    `Cobertura comparável (emissão, vencimento ou pagamento da planilha): ${input.coverage.from} a ${input.coverage.to}`,
    `Pagamentos no extrato: ${input.coverage.paymentFrom} a ${input.coverage.paymentTo}`,
    `Cobertura de vencimento válido do Omie: ${input.coverage.mirrorFrom} a ${input.coverage.mirrorTo}`,
    `Espelho: ${input.omie.length} registros`,
    `Classificações conferem com a população: ${input.result.totals.classificationReconciled}`,
    '',
    'Nenhum lançamento, baixa, conta, categoria ou fornecedor foi criado.',
  ].join('\n');
}

main();
