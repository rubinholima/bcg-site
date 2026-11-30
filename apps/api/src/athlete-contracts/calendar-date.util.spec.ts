import {
  contractExecutionPercent,
  formatCalendarDate,
  isSuspectEmptyDraft,
  parseCalendarDate,
} from './calendar-date.util';

describe('calendar dates de contrato', () => {
  it('mesmo dia de calendário em São Paulo, Nova York e UTC', () => {
    const start = parseCalendarDate('2026-10-14');
    const end = parseCalendarDate('2029-10-12');
    expect(start).not.toBeNull();
    expect(end).not.toBeNull();
    for (const timeZone of ['America/Sao_Paulo', 'America/New_York', 'UTC']) {
      const shifted = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(start!);
      expect(formatCalendarDate(start)).toBe('2026-10-14');
      expect(formatCalendarDate(end)).toBe('2029-10-12');
      if (timeZone !== 'UTC') {
        expect(shifted).not.toBe('2026-10-14');
      }
    }
  });

  it('não cria progresso para rascunho ou data ausente', () => {
    expect(contractExecutionPercent('2026-10-14', '2029-10-12', 'DRAFT')).toBeNull();
    expect(contractExecutionPercent(null, '2029-10-12', 'ACTIVE')).toBeNull();
  });

  it('limita o percentual entre 0 e 100', () => {
    const future = contractExecutionPercent('2099-01-01', '2099-12-31', 'ACTIVE', new Date('2026-01-01T12:00:00Z'));
    const past = contractExecutionPercent('2020-01-01', '2021-01-01', 'ACTIVE', new Date('2026-01-01T12:00:00Z'));
    expect(future).toBe(0);
    expect(past).toBe(100);
  });

  it('avaliação e federação não caracterizam rascunho vazio de contrato', () => {
    expect(
      isSuspectEmptyDraft({
        status: 'DRAFT',
        contractTypeId: null,
        startDate: null,
        endDate: null,
        createdSource: 'native',
      }),
    ).toBe(true);
    expect(
      isSuspectEmptyDraft({
        status: 'ACTIVE',
        contractTypeId: 'tipo',
        startDate: '2026-10-14',
        endDate: '2029-10-12',
        createdSource: 'legacy_import',
      }),
    ).toBe(false);
  });
});
