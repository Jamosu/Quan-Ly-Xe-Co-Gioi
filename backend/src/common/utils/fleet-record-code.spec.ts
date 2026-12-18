import { fleetCodeFilter, fleetLocalDay, oldestFleetDay, withFleetCode, withPlanCode, withDiaryCode, withWorkCode, workBackdateDays } from './fleet-record-code';

it('keeps separate numeric identifiers for plans, work and diaries even at the same sequence', () => {
  const record = { id: 100, createdAt: '2026-05-11T17:00:00Z' };
  expect(withPlanCode(record).displayCode).toBe('2605120100');
  expect(withPlanCode({ ...record, id: 1001 }).displayCode).toBe('26051201001');
  expect(withWorkCode(record).displayCode).toBe('2605121100');
  expect(withDiaryCode(record).displayCode).toBe('2605122100');
  expect(withDiaryCode({ ...record, id: 1000 }).displayCode).toBe('26051221000');
});

it.each([[1, '001'], [99, '099'], [100, '100'], [999, '999'], [1000, '1000']])('formats ID %s without truncation', (id, tail) => {
  expect(withFleetCode({ id, createdAt: '2026-05-12T12:00:00Z' }).displayCode).toBe('260512' + tail);
});

it('uses the first local save date across midnight and year boundaries', () => {
  const createdAt = '2026-12-31T17:00:00Z';
  expect(withFleetCode({ id: 42, createdAt, updatedAt: new Date('2027-03-01') }).displayCode).toBe('270101042');
  expect(fleetLocalDay('2026-12-31T16:59:59Z')).toBe('2026-12-31');
  expect(oldestFleetDay(new Date(createdAt))).toBe('2026-12-29');
  expect(oldestFleetDay(new Date(createdAt), workBackdateDays)).toBe('2026-12-25');
});

it('looks up the full displayed ID in the correct record type and Vietnam calendar day', () => {
  expect(fleetCodeFilter('26120711000', '1')).toEqual({ id: 1000, createdAt: {
    gte: new Date('2026-12-06T17:00:00.000Z'), lt: new Date('2026-12-07T17:00:00.000Z'),
  } });
  for (const code of ['26120721000', '2602311001', '26120710001', '2612071']) expect(fleetCodeFilter(code, '1')).toEqual({ id: 0 });
});
