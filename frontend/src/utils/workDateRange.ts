export type WorkDateRange = { fromDate: string; toDate: string };

export function workYearRange(day: string): WorkDateRange {
  const year = day.slice(0, 4);
  return { fromDate: `${year}-01-01`, toDate: `${year}-12-31` };
}

export function validWorkDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

export function workMonthRange(month: string): WorkDateRange {
  const fromDate = month + '-01';
  const end = new Date(fromDate + 'T00:00:00Z');
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  return { fromDate, toDate: end.toISOString().slice(0, 10) };
}

export function workDateRange(params: URLSearchParams, defaults: WorkDateRange): WorkDateRange {
  const fromDate = params.get('fromDate'), toDate = params.get('toDate');
  return { fromDate: validWorkDate(fromDate) ? fromDate : defaults.fromDate,
    toDate: validWorkDate(toDate) ? toDate : defaults.toDate };
}

export function workDateQuery({ fromDate, toDate }: WorkDateRange) {
  return { startAt: new Date(fromDate + 'T00:00:00+07:00').toISOString(),
    endAt: new Date(+new Date(toDate + 'T00:00:00+07:00') + 86400000).toISOString() };
}
