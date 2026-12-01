import {
  compareSources,
  controlTotals,
  excelSerialToIso,
  explainAmounts,
  maskTaxId,
  moneyToCents,
  normalizeDocument,
  parseBrazilianDate,
  parseSpreadsheetMatrix,
  preserveExternalId,
  taxDigits,
  type OmieRecord,
  type SheetRecord,
} from './spreadsheet-omie-compare';

const coverage = { from: '2026-01-08', to: '2026-09-01', mirrorFrom: '2026-01-01', mirrorTo: '2026-11-13' };

function sheet(partial: Partial<SheetRecord> & Pick<SheetRecord, 'rowNumber'>): SheetRecord {
  return {
    supplierName: 'FORNECEDOR',
    taxDigits: '12345678000199',
    documentNumber: 'NF-100',
    invoiceNumber: null,
    boleto: null,
    installment: '001/001',
    installmentCurrent: '1',
    issueDate: '2026-08-01',
    dueDate: '2026-08-04',
    paymentDate: '2026-08-04',
    account: 'Omie.CASH',
    category: 'Internet',
    categoryGroup: 'Uso',
    origin: 'Pagamento de Conta a Pagar',
    kind: 'payable',
    currency: 'BRL',
    originalCents: -100000,
    interestCents: 0,
    penaltyCents: 0,
    discountCents: 0,
    paidCents: -100000,
    outstandingCents: 0,
    reconciledFlag: 'Sim',
    ...partial,
  };
}

function omie(partial: Partial<OmieRecord> & Pick<OmieRecord, 'externalId'>): OmieRecord {
  return {
    mirrorId: partial.externalId,
    tipo: 'pagar',
    supplierOmieId: '9007199254740993',
    taxDigits: '12345678000199',
    supplierName: 'FORNECEDOR',
    documentNumber: 'NF-100',
    reference: null,
    installmentCurrent: '1',
    issueDate: '2026-08-01',
    dueDate: '2026-08-04',
    settlementDate: null,
    originalCents: 100000,
    interestCents: 0,
    penaltyCents: 0,
    discountCents: 0,
    paidCents: 100000,
    paidIsFallback: true,
    accountOmieId: '10',
    accountLabel: null,
    categoryLabel: 'Internet',
    statusOmie: 'PAGO',
    canonicalLancamentoId: null,
    ...partial,
  };
}

describe('conciliação planilha x Omie', () => {
  it('normaliza moeda, data brasileira, identificador longo e documento', () => {
    expect(moneyToCents(-4.3)).toBe(-430);
    expect(moneyToCents('1.030,00')).toBe(103000);
    expect(moneyToCents(null)).toBeNull();
    expect(moneyToCents('')).toBeNull();
    expect(parseBrazilianDate('04/08/2026')).toBe('2026-08-04');
    expect(excelSerialToIso(46238)).toBe('2026-08-04');
    expect(validDateGuard('2502-05-06')).toBeNull();
    expect(preserveExternalId('9007199254740993')).toBe('9007199254740993');
    expect(() => preserveExternalId(9007199254740993)).toThrow(/inseguro/);
    expect(normalizeDocument('00123')).toBe('00123');
    expect(normalizeDocument('00123')).not.toBe('123');
    expect(taxDigits('12.345.678/0001-99')).toBe('12345678000199');
    expect(maskTaxId('12345678901')).toBe('***.***.***-01');
  });

  it('não confirma fornecedor só pelo nome e separa a pagar de a receber', () => {
    const result = compareSources(
      [sheet({ rowNumber: 4, taxDigits: null, documentNumber: null, installmentCurrent: null })],
      [omie({ externalId: 'AR-1', tipo: 'receber', documentNumber: null }), omie({ externalId: 'AP-1', supplierName: 'FORNECEDOR PARECIDO', taxDigits: '99999999000191', documentNumber: 'OUTRO' })],
      coverage,
    );
    expect(result.sheets[0].classification).toBe('SPREADSHEET_ONLY');
    expect(result.omie.find((row) => row.externalId === 'AR-1')?.classification).toBe('AR_EXCLUDED');
    expect(result.omie.find((row) => row.externalId === 'AP-1')?.classification).toBe('OMIE_ONLY');
  });

  it('confirma correspondência determinística e explica juros e multa', () => {
    const payable = sheet({ rowNumber: 4, originalCents: -100000, interestCents: -1000, penaltyCents: -2000, paidCents: -103000 });
    expect(explainAmounts(payable, 100000)).toMatchObject({ compatible: true, explainedCents: 3000, unexplainedCents: 0 });
    const result = compareSources([payable], [omie({ externalId: 'OMIE-1', originalCents: 100000 })], coverage);
    expect(result.sheets[0].classification).toBe('MATCH');
    expect(result.sheets[0].explainedCents).toBe(3000);
    expect(result.sheets[0].unexplainedCents).toBe(0);
    expect(result.totals.classificationReconciled).toBe(true);
  });

  it('classifica possível, conflito, parcela parcial e grupo sem alocar duas vezes', () => {
    const result = compareSources(
      [
        sheet({ rowNumber: 4, documentNumber: null, installmentCurrent: null, installment: null }),
        sheet({ rowNumber: 5, documentNumber: 'NF-200', originalCents: -50000, paidCents: -80000 }),
        sheet({ rowNumber: 6, documentNumber: 'NF-300', originalCents: -40000, paidCents: -20000, outstandingCents: -20000 }),
        sheet({ rowNumber: 7, documentNumber: 'NF-400', installment: null, installmentCurrent: null, originalCents: -30000, paidCents: -30000 }),
        sheet({ rowNumber: 8, documentNumber: 'NF-400', installment: null, installmentCurrent: null, originalCents: -30000, paidCents: -30000, paymentDate: '2026-08-05' }),
      ],
      [
        omie({ externalId: 'P1', documentNumber: null, installmentCurrent: null, originalCents: 100000 }),
        omie({ externalId: 'C1', documentNumber: 'NF-200', originalCents: 50000, statusOmie: 'ATRASADO' }),
        omie({ externalId: 'PAR1', documentNumber: 'NF-300', originalCents: 40000 }),
        omie({ externalId: 'G1', documentNumber: 'NF-400', installmentCurrent: null, originalCents: 60000 }),
        omie({ externalId: 'D1', documentNumber: 'DUP', installmentCurrent: '1', originalCents: 1000 }),
        omie({ externalId: 'D2', documentNumber: 'DUP', installmentCurrent: '1', originalCents: 1000 }),
      ],
      coverage,
    );
    expect(result.sheets.find((row) => row.rowNumber === 4)?.classification).toBe('POSSIBLE');
    expect(result.sheets.find((row) => row.rowNumber === 5)?.classification).toBe('CONFLICT');
    expect(result.sheets.find((row) => row.rowNumber === 5)?.conflictFields).toContain('payment_status');
    expect(result.sheets.find((row) => row.rowNumber === 6)?.partial).toBe(true);
    expect(result.groups).toEqual(expect.arrayContaining([expect.objectContaining({ direction: 'many_to_one', amountCents: 60000 })]));
    expect(result.omie.find((row) => row.externalId === 'G1')?.classification).not.toBe('MATCH');
    expect(result.duplicateRisks.some((risk) => risk.source === 'omie')).toBe(true);
    const reference = compareSources(
      [sheet({ rowNumber: 9, boleto: '123456789012', documentNumber: null, taxDigits: null, installmentCurrent: null, installment: null })],
      [omie({ externalId: 'OMIE-REF', reference: '123456789012', documentNumber: null, taxDigits: null, installmentCurrent: null })],
      coverage,
    );
    expect(reference.sheets[0].classification).toBe('MATCH');
  });

  it('exclui transferência, cobertura e duplicidade canônica do confronto operacional', () => {
    const result = compareSources(
      [
        sheet({ rowNumber: 4, kind: 'internal_transfer', origin: 'Débito de Transferência entre Contas Correntes', account: 'Sicoob', originalCents: -40000, paidCents: -40000 }),
        sheet({ rowNumber: 5, paymentDate: '2025-01-01', dueDate: '2025-01-01' }),
      ],
      [
        omie({ externalId: 'OLD', dueDate: '2025-12-01', issueDate: '2025-12-01' }),
        omie({ externalId: 'BAD', dueDate: '2502-05-06', issueDate: null }),
        omie({ externalId: 'CAN-1', canonicalLancamentoId: 'lanc-1', documentNumber: 'OUTRO-1' }),
        omie({ externalId: 'CAN-2', canonicalLancamentoId: 'lanc-1', documentNumber: 'OUTRO-2' }),
      ],
      coverage,
    );
    expect(result.sheets.find((row) => row.rowNumber === 4)?.classification).toBe('INTERNAL_TRANSFER');
    expect(result.sheets.find((row) => row.rowNumber === 5)?.classification).toBe('SOURCE_COVERAGE_GAP');
    expect(result.omie.find((row) => row.externalId === 'OLD')?.classification).toBe('OUT_OF_SCOPE');
    expect(result.omie.find((row) => row.externalId === 'BAD')?.classification).toBe('INSUFFICIENT_DATA');
    expect(result.duplicateRisks).toEqual(expect.arrayContaining([expect.objectContaining({ source: 'canonical', key: 'lanc-1', count: 2 })]));
    expect(result.totals.byClass.INTERNAL_TRANSFER.originalCents).toBe(40000);
    expect(result.totals.classificationReconciled).toBe(true);
    expect(controlTotals([], [], []).sheetCount).toBe(0);
  });

  it('lê a matriz da planilha sem transformar ausência em zero', () => {
    const matrix = [
      ['Pagamentos'],
      ['Origem', 'Fornecedor', 'CNPJ/CPF', 'Número', 'Parcela', 'Valor da Conta', 'Juros', 'A Pagar', 'Conta Corrente', 'Data de Crédito ou Pagto.Ano', 'Data de Crédito ou Pagto.Mês', 'Data de Crédito ou Pagto.Dia'],
      [],
      ['Lançamento de Débito', 'N/D', 'N/D', 'tar.001', 'N/D', -50, null, 0, 'Caixinha', 2026, 8, 4],
    ];
    const [record] = parseSpreadsheetMatrix(matrix);
    expect(record.kind).toBe('direct_debit');
    expect(record.interestCents).toBeNull();
    expect(record.originalCents).toBe(-5000);
    expect(record.paymentDate).toBe('2026-08-04');
    expect(record.taxDigits).toBeNull();
  });
});

function validDateGuard(value: string) {
  return parseBrazilianDate(value);
}
