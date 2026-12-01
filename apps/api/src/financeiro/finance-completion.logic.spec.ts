import { exportLimitMessage, FINANCE_REPORT_CATALOG, groupCash, periodKey, simulateDates } from './finance-completion.logic';
import { signedFromColumns } from './finance-management.logic';

describe('finance completion', () => {
  it('agrupa semana a partir da segunda e não mistura moeda', () => {
    expect(periodKey('2026-03-04', 'week')).toBe('2026-03-02');
    const rows = groupCash([
      { date: '2026-03-04', currency: 'BRL', direction: 'in', amount: 10, kind: 'actual' },
      { date: '2026-03-05', currency: 'USD', direction: 'in', amount: 3, kind: 'actual' },
    ], 'week');
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.currency === 'BRL')?.actualIn).toBe(10);
  });

  it('simula nova data sem alterar a obrigação original', () => {
    const source = [{ id: 'a', date: '2026-04-01' }];
    const result = simulateDates(source, { a: '2026-05-10' });
    expect(source[0].date).toBe('2026-04-01');
    expect(result.original[0].date).toBe('2026-04-01');
    expect(result.simulated[0].date).toBe('2026-05-10');
    expect(result.simulated[0].simulated).toBe(true);
  });

  it('soma débito e crédito sem coluna de valor único', () => {
    expect(signedFromColumns(null, '10,00', '')?.toFixed(2)).toBe('-10.00');
    expect(signedFromColumns(null, '', '8,50')?.toFixed(2)).toBe('8.50');
    expect(signedFromColumns(null, '1', '1')).toBeNull();
  });

  it('expõe os 25 relatórios e não corta exportação em silêncio', () => {
    expect(FINANCE_REPORT_CATALOG).toHaveLength(25);
    expect(exportLimitMessage(5001, 5000)).toContain('5001');
    expect(exportLimitMessage(5001, 5000)).toContain('Nenhum registro foi omitido');
  });
});
