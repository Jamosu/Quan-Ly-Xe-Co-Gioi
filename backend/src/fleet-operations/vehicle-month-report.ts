export interface VehicleDiaryRow {
  key: string;
  assetKey: string;
  date: string;
  unitId: number;
  unit: string;
  kind: 'WORK' | 'ACTIVITY' | 'EMPTY';
  status: string;
  official: boolean;
  activity: string;
  reason: string;
  meterType: 'HOURS' | 'KM' | null;
  jobId: string | null;
  values: Record<string, string | number | null>;
}

export function diaryNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function workHours(row: VehicleDiaryRow): number | null {
  return diaryNumber(row.values.actualHours) ?? (row.meterType === 'HOURS' ? diaryNumber(row.values.operatingTotal) : null);
}

export function addDiaryNumber(total: number | null, next: number | null): number | null {
  return next == null ? total : Math.round(((total ?? 0) + next) * 1e6) / 1e6;
}

export function monthlyFuel(rows: VehicleDiaryRow[]) {
  const groups = new Map<string, {
    key: string; unit: string; job: string; activity: string; basis: string | null; hours: number | null;
    rate: number | null; standard: number | null; quantity: number | null; operationUnit: string | null; activityCode: string | null;
  }>();
  let standard: number | null = null, received: number | null = null, workWithoutStandard = 0;
  for (const row of rows) {
    if (!row.official) continue;
    const values = row.values;
    const rate = diaryNumber(values.fuelRate), standardLiters = diaryNumber(values.standardFuel);
    const job = String(values.jobName || row.reason || ''), basis = rate == null ? null : row.meterType;
    const quantity = row.meterType === 'KM' ? diaryNumber(values.operatingTotal) : workHours(row) ?? diaryNumber(values.idleHours);
    const operationUnit = row.meterType === 'KM' ? 'Km' : row.meterType === 'HOURS' || quantity != null ? 'h' : null;
    const activityCode = typeof values.activityCode === 'string' ? values.activityCode : null;
    const key = JSON.stringify([row.unitId, row.jobId, job, row.activity, activityCode, operationUnit, basis, rate]);
    const group = groups.get(key) || { key, unit: row.unit, job, activity: row.activity, hours: null, basis, rate, standard: null, quantity: null, operationUnit, activityCode };
    group.hours = addDiaryNumber(group.hours, workHours(row) ?? diaryNumber(values.idleHours));
    group.quantity = addDiaryNumber(group.quantity, quantity);
    group.standard = addDiaryNumber(group.standard, standardLiters);
    groups.set(key, group);
    standard = addDiaryNumber(standard, standardLiters);
    received = addDiaryNumber(received, diaryNumber(values.receivedFuel));
    if (row.kind === 'WORK' && standardLiters == null) workWithoutStandard++;
  }
  return {
    groups: [...groups.values()],
    totals: { received, standard, workWithoutStandard, opening: null, closing: null, used: null, difference: null, averagePrice: null },
  };
}
