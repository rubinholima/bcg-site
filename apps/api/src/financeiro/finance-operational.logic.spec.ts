import { Prisma } from '@prisma/client';
import { hasFinanceCapability } from './finance-access.util';
import { splitInstallmentAmounts } from './finance-money.util';
import {
  amountsFromPercents,
  assertAllocationScope,
  assertAmountAllocation,
  assertCostCenterParent,
  assertRefundWithin,
  assertUniqueCostCenterCode,
  cardOperationalView,
  classifyQueues,
  costCenterTotals,
  installmentTotalsReconcile,
  isoDateOnly,
  occurrenceKey,
  operatingEffect,
  previewOccurrences,
  queueReadiness,
  settlementPosition,
  shiftOccurrence,
  FINANCE_RECURRENCE_AUTO_ENABLED,
} from './finance-operational.logic';

const d = (value: number | string) => new Prisma.Decimal(value);

describe('centros de custo', () => {
  const nodes = [
    { id: 'a', tenantId: 't1', parentId: null, code: 'FUT' },
    { id: 'b', tenantId: 't1', parentId: 'a', code: 'SUB15' },
  ];

  it('rejeita código duplicado na empresa', () => {
    expect(() => assertUniqueCostCenterCode(['FUT'], 'fut')).toThrow(/código/i);
  });

  it('rejeita hierarquia circular e outra empresa', () => {
    expect(() => assertCostCenterParent(nodes, 'a', 'b', 't1')).toThrow(/circular/i);
    expect(() => assertCostCenterParent([{ id: 'x', tenantId: 't2', parentId: null, code: 'X' }], null, 'x', 't1')).toThrow(/empresa/i);
  });
});

describe('rateio', () => {
  it('fecha valor fixo e percentual com resto no último centavo', () => {
    assertAmountAllocation(d('1000.00'), [d('400.00'), d('300.00'), d('300.00')]);
    const parts = amountsFromPercents(d('1000.00'), [d('33.33'), d('33.33'), d('33.34')]);
    expect(parts.map((p) => p.toFixed(2))).toEqual(['333.30', '333.30', '333.40']);
    expect(parts.reduce((acc, p) => acc.add(p), d(0)).toFixed(2)).toBe('1000.00');
  });

  it('rejeita percentual inválido e rateio de outra empresa', () => {
    expect(() => amountsFromPercents(d(100), [d(40), d(50)])).toThrow(/100/);
    expect(() =>
      assertAllocationScope('t1', [
        { tenantId: 't1', costCenterId: 'a' },
        { tenantId: 't2', costCenterId: 'b' },
      ]),
    ).toThrow(/empresa/i);
  });

  it('não conta o mesmo título três vezes e separa moeda', () => {
    const report = costCenterTotals([
      {
        currency: 'BRL',
        transactionKind: 'operating_expense',
        amount: d(1000),
        lines: [
          { costCenterId: 's15', amount: d(400) },
          { costCenterId: 's17', amount: d(300) },
          { costCenterId: 's20', amount: d(300) },
        ],
      },
      {
        currency: 'USD',
        transactionKind: 'operating_expense',
        amount: d(10),
        lines: [],
      },
      {
        currency: 'BRL',
        transactionKind: 'internal_transfer',
        amount: d(999),
        lines: [],
      },
    ]);
    const brl = report.totals.filter((row) => row.currency === 'BRL').reduce((acc, row) => acc.add(row.amount), d(0));
    expect(brl.toFixed(2)).toBe('1000.00');
    expect(report.unallocated.find((row) => row.currency === 'USD')?.amount.toFixed(2)).toBe('10.00');
    expect(report.totals.some((row) => row.amount.eq(999))).toBe(false);
  });
});

describe('recorrência', () => {
  it('mensal no dia 31 usa o fim do mês e volta ao dia âncora', () => {
    expect(shiftOccurrence('2026-01-31', 'monthly', 31)).toBe('2026-02-28');
    expect(shiftOccurrence('2026-02-28', 'monthly', 31)).toBe('2026-03-31');
    expect(shiftOccurrence('2024-01-31', 'monthly', 31)).toBe('2024-02-29');
  });

  it('respeita fim, semana e não gera baixa automática', () => {
    expect(previewOccurrences({ start: '2026-08-01', frequency: 'weekly', anchorDay: 1, end: '2026-08-20', count: 10 })).toEqual([
      '2026-08-01',
      '2026-08-08',
      '2026-08-15',
    ]);
    expect(occurrenceKey('tpl', '2026-08-01T00:00:00.000Z')).toBe('tpl:2026-08-01');
    expect(FINANCE_RECURRENCE_AUTO_ENABLED).toBe(false);
  });
});

describe('liquidação não caixa', () => {
  it('separa caixa e permuta e restaura saldo no estorno', () => {
    const mixed = settlementPosition(d(1000), [
      { kind: 'monetary', amount: d(600) },
      { kind: 'non_cash', amount: d(400) },
    ]);
    expect(mixed.outstanding.toFixed(2)).toBe('0.00');
    expect(mixed.cashMovement.toFixed(2)).toBe('600.00');
    expect(mixed.nonCash.toFixed(2)).toBe('400.00');
    const reversed = settlementPosition(d(1000), [
      { kind: 'monetary', amount: d(600) },
      { kind: 'non_cash', amount: d(400), reversed: true },
    ]);
    expect(reversed.outstanding.toFixed(2)).toBe('400.00');
    expect(reversed.cashMovement.toFixed(2)).toBe('600.00');
  });

  it('rejeita baixa acima do saldo', () => {
    expect(() => settlementPosition(d(100), [{ kind: 'monetary', amount: d(40) }, { kind: 'monetary', amount: d(70) }])).toThrow(/excede/i);
  });
});

describe('cartão', () => {
  it('compra e pagamento da fatura não dobram a despesa', () => {
    const view = cardOperationalView({
      purchases: [1000],
      installments: [],
      refunds: [],
      fees: [],
      interest: [],
      adjustments: [],
      statementPayments: [1000],
    });
    expect(view.operationalExpense).toBe(1000);
    expect(view.bankCashOutflow).toBe(1000);
  });

  it('parcelas fecham o total e estorno excessivo é rejeitado', () => {
    const parts = splitInstallmentAmounts(d('100.00'), 3);
    expect(installmentTotalsReconcile(d('100.00'), parts)).toBe(true);
    expect(() => assertRefundWithin(100, 80, 30)).toThrow(/excede/i);
    expect(operatingEffect({ tipo: 'pagar', transactionKind: 'operating_expense', cardEventKind: 'refund', amount: 40 }).expense).toBe(-40);
  });
});

describe('filas e acesso', () => {
  it('classifica vencimento por data civil e isola empresa', () => {
    expect(isoDateOnly('2026-08-04T00:00:00.000Z')).toBe('2026-08-04');
    const kinds = classifyQueues(
      { tipo: 'pagar', status: 'pendente', dueDate: '2026-08-03', documentCount: 0, approvedAt: null },
      '2026-08-04',
    );
    expect(kinds).toContain('payments_overdue');
    expect(kinds).toContain('missing_document');
    expect(queueReadiness({ tenantId: 't1', accountCount: 0, categoryCount: 2, canView: true, omieConfigured: true })?.state).toBe('accounts');
  });

  it('cargo genérico não entra no financeiro e super_admin entra', () => {
    expect(hasFinanceCapability([], 'finance_cost_centers_manage', 'company_admin')).toBe(false);
    expect(hasFinanceCapability([], 'finance_view', 'ceo')).toBe(false);
    expect(hasFinanceCapability([], 'finance_reports_view', 'diretoria')).toBe(false);
    expect(hasFinanceCapability([], 'finance_pay', 'super_admin')).toBe(true);
    expect(hasFinanceCapability(['adm_financeiro'], 'finance_recurrence_manage', 'ceo')).toBe(true);
  });
});
