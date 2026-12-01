import { Prisma } from '@prisma/client';
import * as XLSX from 'xlsx';
import {
  agingBucket,
  applyScenario,
  assertAuthorizedCompanies,
  assertReconciliationAmounts,
  assertRhHandoffSource,
  attributeSettlement,
  cashFlowSeries,
  classifyReconciliationCandidate,
  consolidateCompanies,
  countQueues,
  dedupeForecast,
  eliminateIntercompany,
  guardExportCell,
  outstandingAmount,
  parseBankDate,
  previewStatement,
  rhStatusFeedback,
  rollupCostCenters,
  separateCurrencies,
  validateStatementBalance,
} from './finance-management.logic';

const D = (value: number | string) => new Prisma.Decimal(value);

describe('gestão financeira', () => {
  it('rejeita empresa fora do escopo e aceita super_admin', () => {
    expect(() => assertAuthorizedCompanies(['b'], ['a'])).toThrow(/fora do escopo/);
    expect(assertAuthorizedCompanies(['a', 'b'], null)).toEqual(['a', 'b']);
  });

  it('separa moedas e não soma BRL com USD', () => {
    const totals = separateCurrencies([
      { currency: 'BRL', amount: D(10) },
      { currency: 'USD', amount: D(4) },
      { currency: 'BRL', amount: D(2) },
    ]);
    expect(totals.BRL.toFixed(2)).toBe('12.00');
    expect(totals.USD.toFixed(2)).toBe('4.00');
  });

  it('calcula saldo em aberto sem usar o valor original como restante', () => {
    expect(outstandingAmount(1000, 600).toFixed(2)).toBe('400.00');
    expect(outstandingAmount(100, 100).toFixed(2)).toBe('0.00');
    expect(agingBucket('2026-08-10', '2026-08-01')).toBe('not_due');
    expect(agingBucket('2026-08-01', '2026-08-01')).toBe('due_today');
    expect(agingBucket('2026-07-20', '2026-08-01')).toBe('overdue_8_15');
    expect(agingBucket('2026-04-01', '2026-08-01')).toBe('overdue_90_plus');
  });

  it('não transforma saldo de abertura ausente em zero', () => {
    const [series] = cashFlowSeries({
      events: [{ date: '2026-08-04', currency: 'BRL', direction: 'out', amount: 100, kind: 'actual', source: 'settlement' }],
      openingBalance: null,
      openingSource: null,
      openingDate: null,
      verifiedClosing: null,
      verifiedClosingDate: null,
    });
    expect(series.openingAvailable).toBe(false);
    expect(series.projectedClosing).toBeNull();
    expect(series.actualNet).toBe(-100);
  });

  it('separa realizado, previsto e previsão de recorrência sem duplicar ocorrência gerada', () => {
    const forecasts = dedupeForecast(
      [{ key: 'tpl:2026-09-01', amount: 50 }, { key: 'tpl:2026-10-01', amount: 50 }],
      ['tpl:2026-09-01'],
    );
    expect(forecasts).toHaveLength(1);
    const [series] = cashFlowSeries({
      events: [
        { date: '2026-08-01', currency: 'BRL', direction: 'in', amount: 600, kind: 'actual', source: 'settlement' },
        { date: '2026-08-02', currency: 'BRL', direction: 'out', amount: 1000, kind: 'projected', source: 'card_statement', overdue: true },
        { date: '2026-10-01', currency: 'BRL', direction: 'out', amount: forecasts[0].amount, kind: 'forecast', source: 'recurrence_forecast' },
      ],
      openingBalance: 1000,
      openingSource: 'manual',
      openingDate: '2026-08-01',
      verifiedClosing: 1600,
      verifiedClosingDate: '2026-08-01',
    });
    expect(series.openingBalance).toBe(1000);
    expect(series.verifiedClosing).toBe(1600);
    expect(series.projectedClosing).toBe(550);
    expect(series.points.find((point) => point.overdue)?.date).toBe('2026-08-02');
  });

  it('cenário não altera a data original da obrigação', () => {
    const rows = [{ id: 'p1', date: '2026-08-10' }];
    const simulated = applyScenario(rows, { p1: '2026-08-20' }, false, []);
    expect(rows[0].date).toBe('2026-08-10');
    expect(simulated[0].date).toBe('2026-08-20');
  });

  it('atribui baixa parcial em centavos exatos e não conta o rateio duas vezes', () => {
    const parts = attributeSettlement(1000, [
      { id: 'sub15', amount: 400 },
      { id: 'sub17', amount: 300 },
      { id: 'sub20', amount: 300 },
    ], 100);
    expect(parts.map((part) => part.amount.toFixed(2))).toEqual(['40.00', '30.00', '30.00']);
    const rolled = rollupCostCenters([
      { id: 'futebol', parentId: null, amount: 0 },
      { id: 'sub15', parentId: 'futebol', amount: 400 },
      { id: 'sub17', parentId: 'futebol', amount: 300 },
      { id: 'sub20', parentId: 'futebol', amount: 300 },
    ]);
    expect(rolled.companyTotal).toBe(1000);
    expect(rolled.rollup.futebol).toBe(1000);
    expect(rolled.direct.sub15).toBe(400);
  });

  it('consolida só empresas autorizadas e não elimina intercompany sem vínculo', () => {
    const consolidated = consolidateCompanies(
      [
        { tenantId: 'a', currency: 'BRL', amount: 10 },
        { tenantId: 'b', currency: 'USD', amount: 5 },
        { tenantId: 'c', currency: 'BRL', amount: 99 },
      ],
      ['a', 'b'],
    );
    expect(consolidated.excluded).toBe(1);
    expect(consolidated.companies.c).toBeUndefined();
    const effect = eliminateIntercompany(
      [
        { id: 'l1', tenantId: 'a', currency: 'BRL', amount: 10 },
        { id: 'l2', tenantId: 'b', currency: 'BRL', amount: 10 },
      ],
      [],
    );
    expect(effect.eliminatedIds).toEqual([]);
    expect(effect.limitation).toMatch(/não são eliminados/);
    const verified = eliminateIntercompany(
      [
        { id: 'l1', tenantId: 'a', currency: 'BRL', amount: 10 },
        { id: 'l2', tenantId: 'b', currency: 'BRL', amount: 10 },
      ],
      [{ sourceLancamentoId: 'l1', counterpartyLancamentoId: 'l2', active: true }],
    );
    expect(verified.eliminatedIds).toEqual(['l1', 'l2']);
  });

  it('classifica candidato sem confirmar valor e data próximos', () => {
    expect(classifyReconciliationCandidate({
      sameAccount: true, sameCurrency: true, sameDirection: true, exactAmount: true, exactDate: false, verifiedReference: true, settlementKind: 'monetary', cardPurchase: false,
    })).toBe('strong');
    expect(classifyReconciliationCandidate({
      sameAccount: true, sameCurrency: true, sameDirection: true, exactAmount: true, exactDate: true, verifiedReference: false, settlementKind: 'monetary', cardPurchase: false,
    })).toBe('possible');
    expect(classifyReconciliationCandidate({
      sameAccount: true, sameCurrency: true, sameDirection: true, exactAmount: true, exactDate: false, verifiedReference: false, settlementKind: 'monetary', cardPurchase: false,
    })).toBe('ambiguous');
    expect(classifyReconciliationCandidate({
      sameAccount: true, sameCurrency: true, sameDirection: true, exactAmount: true, exactDate: true, verifiedReference: true, settlementKind: 'non_cash', cardPurchase: false,
    })).toBe('excluded');
    expect(classifyReconciliationCandidate({
      sameAccount: true, sameCurrency: true, sameDirection: true, exactAmount: true, exactDate: true, verifiedReference: true, settlementKind: 'monetary', cardPurchase: true,
    })).toBe('excluded');
    expect(classifyReconciliationCandidate({
      sameAccount: false, sameCurrency: true, sameDirection: true, exactAmount: true, exactDate: true, verifiedReference: true, settlementKind: 'monetary', cardPurchase: false,
    })).toBe('none');
  });

  it('rejeita alocação acima do saldo do movimento ou da baixa', () => {
    expect(assertReconciliationAmounts({ movementRemaining: 100, settlementRemaining: 80, allocations: [{ amount: 40 }, { amount: 40 }] }).toFixed(2)).toBe('80.00');
    expect(() => assertReconciliationAmounts({ movementRemaining: 50, settlementRemaining: 80, allocations: [{ amount: 60 }] })).toThrow(/Movimento/);
    expect(() => assertReconciliationAmounts({ movementRemaining: 100, settlementRemaining: 30, allocations: [{ amount: 40 }] })).toThrow(/Baixa/);
  });

  it('conta filas acima de 2000 registros sem cortar a classificação', () => {
    const rows = Array.from({ length: 2001 }, (_, index) => ({
      tipo: 'pagar' as const,
      status: 'pendente',
      dueDate: '2026-07-01',
    }));
    expect(countQueues(rows, '2026-08-01').payments_overdue).toBe(2001);
  });

  it('protege exportação e o handoff de RH', () => {
    expect(guardExportCell('=CMD()')).toBe("'=CMD()");
    expect(() => assertRhHandoffSource({ status: 'rascunho', amount: 10, approvedAmount: 10 })).toThrow(/não está aprovada/);
    expect(() => assertRhHandoffSource({ status: 'aprovado_rh', amount: 9, approvedAmount: 10 })).toThrow(/difere/);
    expect(assertRhHandoffSource({ status: 'aprovado_rh', amount: 10, approvedAmount: 10 }).toFixed(2)).toBe('10.00');
    expect(rhStatusFeedback({ status: 'accepted', amount: 10, currency: 'BRL', dueDate: '2026-12-05', lancamentoStatus: 'pendente' })).toEqual({
      handoffStatus: 'accepted',
      amount: 10,
      currency: 'BRL',
      dueDate: '2026-12-05',
      obligationStatus: 'pendente',
    });
  });
});

describe('extrato bancário', () => {
  const ofx = `
<OFX>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260804<TRNAMT>-100.50<FITID>fit-1<MEMO>PIX</STMTTRN>
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260805<TRNAMT>20.00<FITID>fit-2<NAME>TED</STMTTRN>
</OFX>`;

  it('lê OFX, rejeita moeda diferente e não duplica FITID', () => {
    const preview = previewStatement({
      filename: 'extrato.ofx',
      buffer: Buffer.from(ofx),
      accountCurrency: 'BRL',
      existingSourceKeys: ['fit:fit-1'],
      existingFingerprints: [],
      openingBalance: '1000.00',
      closingBalance: '919.50',
    });
    expect(preview.format).toBe('ofx');
    expect(preview.valid).toHaveLength(2);
    expect(preview.existingDuplicates).toEqual(['fit:fit-1']);
    expect(preview.credits.toFixed(2)).toBe('20.00');
    expect(preview.debits.toFixed(2)).toBe('100.50');
    expect(preview.balanceStatus).toBe('ok');
    expect(() => previewStatement({
      filename: 'extrato.ofx',
      buffer: Buffer.from(ofx),
      accountCurrency: 'BRL',
      fileCurrency: 'USD',
    })).toThrow(/Moeda/);
  });

  it('lê CSV brasileiro, rejeita data ambígua e aponta divergência de saldo', () => {
    const csv = Buffer.from('data;historico;valor\n31/08/2026;PIX;-1.234,56\n02/03/2026;AMB;-10,00\n', 'utf8');
    const preview = previewStatement({
      filename: 'extrato.csv',
      buffer: csv,
      accountCurrency: 'BRL',
      mapping: { date: 'data', description: 'historico', amount: 'valor' },
      openingBalance: '0',
      closingBalance: '0',
    });
    expect(preview.valid).toHaveLength(1);
    expect(preview.valid[0].amount.toFixed(2)).toBe('1234.56');
    expect(preview.invalid[0].reason).toMatch(/ambígua|inválida/);
    expect(validateStatementBalance({
      opening: D(0),
      closing: D(0),
      credits: preview.credits,
      debits: preview.debits,
    })).toBe('discrepancy');
    expect(parseBankDate('02/03/2026', null)).toBeNull();
  });

  it('lê XLSX de extrato e bloqueia a planilha operacional histórica', () => {
    const book = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([['data', 'historico', 'valor'], ['31/01/2026', 'Tarifa', '-10,00']]);
    XLSX.utils.book_append_sheet(book, sheet, 'Extrato');
    const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
    const preview = previewStatement({
      filename: 'banco.xlsx',
      buffer,
      accountCurrency: 'BRL',
      dateOrder: 'dmy',
      mapping: { date: 'data', description: 'historico', amount: 'valor' },
    });
    expect(preview.format).toBe('xlsx');
    expect(preview.valid[0].direction).toBe('debit');
    expect(preview.balanceStatus).toBe('unavailable');
    expect(() => previewStatement({
      filename: 'pivot.xlsx',
      buffer,
      accountCurrency: 'BRL',
    })).toThrow(/não é extrato/);
  });

  it('reimportar o mesmo arquivo repete a chave estável da linha', () => {
    const csv = Buffer.from('data;historico;valor\n15/08/2026;DOC;10,00\n', 'utf8');
    const first = previewStatement({
      filename: 'a.csv',
      buffer: csv,
      accountCurrency: 'BRL',
      dateOrder: 'dmy',
      mapping: { date: 'data', description: 'historico', amount: 'valor' },
    });
    const second = previewStatement({
      filename: 'a.csv',
      buffer: csv,
      accountCurrency: 'BRL',
      dateOrder: 'dmy',
      mapping: { date: 'data', description: 'historico', amount: 'valor' },
      existingSourceKeys: [first.valid[0].sourceKey],
    });
    expect(second.existingDuplicates).toEqual([first.valid[0].sourceKey]);
  });
});
