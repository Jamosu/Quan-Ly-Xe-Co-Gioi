const localDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' });

export function fleetLocalDay(value: Date | string = new Date()) {
  const parts = Object.fromEntries(localDate.formatToParts(new Date(value)).map(({ type, value }) => [type, value]));
  return parts.year + '-' + parts.month + '-' + parts.day;
}

type CodedRow = { id: number; createdAt: Date | string };

export function withFleetCode<T extends CodedRow>(row: T, type: '' | '0' | '1' | '2' | '3' = '') {
  return { ...row, displayCode: fleetLocalDay(row.createdAt).slice(2).replace(/-/g, '') + type + String(row.id).padStart(3, '0') };
}

export const withPlanCode = <T extends CodedRow>(row: T) => withFleetCode(row, '0');
export const withWorkCode = <T extends CodedRow>(row: T) => withFleetCode(row, '1');
export const withDiaryCode = <T extends CodedRow>(row: T) => withFleetCode(row, '2');
export const withActivityCode = <T extends CodedRow>(row: T) => withFleetCode(row, '3');

export const workBackdateDays = 7;

export function oldestFleetDay(now = new Date(), daysBack = 3) {
  return fleetLocalDay(new Date(+now - daysBack * 86400000));
}

