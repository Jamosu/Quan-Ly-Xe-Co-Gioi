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

export function fleetCodeFilter(code: string, type: '0' | '1' | '2' | '3') {
  const parts = /^(\d{2})(\d{2})(\d{2})([0-3])(\d{3,10})$/.exec(code.trim());
  if (!parts || parts[4] !== type) return { id: 0 };
  const [, year, month, day, , number] = parts;
  const id = Number(number);
  const date = `20${year}-${month}-${day}`;
  const start = new Date(`${date}T00:00:00+07:00`);
  if (id < 1 || id > 2147483647 || number !== String(id).padStart(3, '0') || !Number.isFinite(+start) || fleetLocalDay(start) !== date) return { id: 0 };
  return { id, createdAt: { gte: start, lt: new Date(+start + 86400000) } };
}

export const workBackdateDays = 7;
export const workDayAssignmentRowLimit = 20;

export function oldestFleetDay(now = new Date(), daysBack = 3) {
  return fleetLocalDay(new Date(+now - daysBack * 86400000));
}


