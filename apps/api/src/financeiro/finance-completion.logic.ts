import { Prisma } from '@prisma/client';
import { moneyToNumber } from './finance-money.util';

export type CashGrain = 'day' | 'week' | 'month';

export type CashPoint = {
  id?: string;
  date: string;
  currency: string;
  direction: 'in' | 'out';
  amount: number;
  kind: 'actual' | 'projected' | 'forecast';
  label?: string;
};

export const FINANCE_REPORT_CATALOG = [
  { key: 'payables', group: 'Financeiro operacional', title: 'Contas a pagar' },
  { key: 'receivables', group: 'Financeiro operacional', title: 'Contas a receber' },
  { key: 'payable_aging', group: 'Financeiro operacional', title: 'Aging a pagar' },
  { key: 'receivable_aging', group: 'Financeiro operacional', title: 'Aging a receber' },
  { key: 'payments', group: 'Financeiro operacional', title: 'Histórico de pagamentos' },
  { key: 'receipts', group: 'Financeiro operacional', title: 'Histórico de recebimentos' },
  { key: 'income_expense', group: 'Financeiro operacional', title: 'Receitas e despesas operacionais' },
  { key: 'actual_cash', group: 'Fluxo de caixa', title: 'Fluxo de caixa realizado' },
  { key: 'projected_cash', group: 'Fluxo de caixa', title: 'Fluxo de caixa previsto' },
  { key: 'account_activity', group: 'Contas e bancos', title: 'Movimento por conta' },
  { key: 'bank_movements', group: 'Contas e bancos', title: 'Movimentos de extrato' },
  { key: 'reconciliation', group: 'Conciliação', title: 'Conciliação bancária' },
  { key: 'reconciliation_exceptions', group: 'Conciliação', title: 'Exceções de conciliação' },
  { key: 'cost_centers', group: 'Centros de custo', title: 'Atividade por centro de custo' },
  { key: 'departments', group: 'Centros de custo', title: 'Atividade por departamento' },
  { key: 'categories', group: 'Centros de custo', title: 'Categoria e subcategoria' },
  { key: 'company_comparison', group: 'Gestão consolidada', title: 'Comparação por empresa' },
  { key: 'consolidation', group: 'Gestão consolidada', title: 'Consolidação autorizada' },
  { key: 'cards', group: 'Cartões', title: 'Atividade de cartão' },
  { key: 'transfers', group: 'Financeiro operacional', title: 'Transferências internas' },
  { key: 'non_cash', group: 'Financeiro operacional', title: 'Baixas não caixa' },
  { key: 'recurrence', group: 'Financeiro operacional', title: 'Obrigações recorrentes' },
  { key: 'rh', group: 'Recursos humanos', title: 'Obrigações de RH' },
  { key: 'documents', group: 'Auditoria e pendências', title: 'Pendências de documento' },
  { key: 'source_conflicts', group: 'Auditoria e pendências', title: 'Conflitos de origem' },
] as const;

export type FinanceReportKey = (typeof FINANCE_REPORT_CATALOG)[number]['key'];

export function periodKey(date: string, grain: CashGrain): string {
  if (grain === 'month') return date.slice(0, 7);
  if (grain === 'day') return date;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  const mondayOffset = (parsed.getUTCDay() + 6) % 7;
  parsed.setUTCDate(parsed.getUTCDate() - mondayOffset);
  return parsed.toISOString().slice(0, 10);
}

export function groupCash(points: CashPoint[], grain: CashGrain) {
  const buckets = new Map<string, { period: string; currency: string; actualIn: Prisma.Decimal; actualOut: Prisma.Decimal; projectedIn: Prisma.Decimal; projectedOut: Prisma.Decimal; forecastIn: Prisma.Decimal; forecastOut: Prisma.Decimal }>();
  for (const point of points) {
    const period = periodKey(point.date, grain);
    const key = `${point.currency}:${period}`;
    const row = buckets.get(key) ?? {
      period,
      currency: point.currency,
      actualIn: new Prisma.Decimal(0),
      actualOut: new Prisma.Decimal(0),
      projectedIn: new Prisma.Decimal(0),
      projectedOut: new Prisma.Decimal(0),
      forecastIn: new Prisma.Decimal(0),
      forecastOut: new Prisma.Decimal(0),
    };
    const field = `${point.kind === 'actual' ? 'actual' : point.kind === 'forecast' ? 'forecast' : 'projected'}${point.direction === 'in' ? 'In' : 'Out'}` as 'actualIn' | 'actualOut' | 'projectedIn' | 'projectedOut' | 'forecastIn' | 'forecastOut';
    row[field] = row[field].plus(point.amount);
    buckets.set(key, row);
  }
  return [...buckets.values()]
    .sort((a, b) => a.currency.localeCompare(b.currency) || a.period.localeCompare(b.period))
    .map((row) => ({
      period: row.period,
      currency: row.currency,
      actualIn: moneyToNumber(row.actualIn),
      actualOut: moneyToNumber(row.actualOut),
      projectedIn: moneyToNumber(row.projectedIn),
      projectedOut: moneyToNumber(row.projectedOut),
      forecastIn: moneyToNumber(row.forecastIn),
      forecastOut: moneyToNumber(row.forecastOut),
    }));
}

export function simulateDates<T extends { id: string; date: string }>(rows: T[], shifts: Record<string, string>) {
  return {
    original: rows.map((row) => ({ ...row })),
    simulated: rows.map((row) => ({ ...row, date: shifts[row.id] ?? row.date, simulated: Boolean(shifts[row.id]) })),
  };
}

export function reportByKey(key: string) {
  return FINANCE_REPORT_CATALOG.find((report) => report.key === key) ?? null;
}

export function exportLimitMessage(matched: number, limit: number) {
  return `Existem ${matched} registros. O limite desta exportação é ${limit}. Refine empresa, período ou moeda. Nenhum registro foi omitido em silêncio.`;
}
