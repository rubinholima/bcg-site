/** Datas de vigência são dias de calendário, não instantes com fuso. */

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseCalendarDate(value: unknown): Date | null {
  if (value == null || value === '') return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
  }
  const raw = String(value).trim();
  const match = raw.match(DATE_ONLY) ?? raw.match(/^(\d{4})-(\d{2})-(\d{2})T/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return new Date(Date.UTC(year, month - 1, day));
}

export function formatCalendarDate(value: Date | string | null | undefined): string | null {
  if (value == null || value === '') return null;
  if (typeof value === 'string') {
    const match = value.trim().match(DATE_ONLY) ?? value.trim().match(/^(\d{4})-(\d{2})-(\d{2})T/);
    if (!match) return null;
    return `${match[1]}-${match[2]}-${match[3]}`;
  }
  if (Number.isNaN(value.getTime())) return null;
  const year = value.getUTCFullYear();
  const month = String(value.getUTCMonth() + 1).padStart(2, '0');
  const day = String(value.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Percentual de vigência entre 0 e 100. Rascunho ou data ausente não gera progresso. */
export function contractExecutionPercent(
  start: string | null,
  end: string | null,
  status: string | null | undefined,
  todayUtc: Date = new Date(),
): number | null {
  if (!start || !end) return null;
  if (status === 'DRAFT') return null;
  const startDate = parseCalendarDate(start);
  const endDate = parseCalendarDate(end);
  if (!startDate || !endDate || endDate.getTime() <= startDate.getTime()) return null;
  const today = new Date(Date.UTC(todayUtc.getUTCFullYear(), todayUtc.getUTCMonth(), todayUtc.getUTCDate()));
  const total = endDate.getTime() - startDate.getTime();
  const elapsed = Math.min(Math.max(today.getTime() - startDate.getTime(), 0), total);
  return Math.round((elapsed / total) * 100);
}

export function isSuspectEmptyDraft(row: {
  status?: string | null;
  contractTypeId?: string | null;
  startDate?: Date | string | null;
  endDate?: Date | string | null;
  createdSource?: string | null;
}): boolean {
  return (
    row.status === 'DRAFT' &&
    !row.contractTypeId &&
    !row.startDate &&
    !row.endDate &&
    (row.createdSource === 'native' || !row.createdSource)
  );
}
