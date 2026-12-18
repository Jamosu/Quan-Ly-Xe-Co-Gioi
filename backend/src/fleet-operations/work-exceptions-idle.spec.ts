import { WorkExceptionsService } from './work-exceptions.service';
import { ExceptionEvidence, openScheduleGap, reportFollowUp } from './work-exceptions.rules';

it('starts on day two and anchors an uninterrupted gap even across months', () => {
  expect(openScheduleGap(undefined, '2026-11-12')).toBeNull();
  expect(openScheduleGap('2026-11-10', '2026-11-11')).toBeNull();
  expect(openScheduleGap('2026-11-10', '2026-11-12')).toEqual({ firstDay: '2026-11-11', warningDay: '2026-11-12', alertDay: '2026-11-14' });
  expect(openScheduleGap('2026-10-30', '2026-11-12')).toEqual({ firstDay: '2026-10-31', warningDay: '2026-11-01', alertDay: '2026-11-03' });
  expect(openScheduleGap('2026-11-12', '2026-11-12')).toBeNull();
});

it('checks confirmation separately from the scheduling gap at the exact D+3 boundary', () => {
  const gap = { firstDay: '2026-11-11', active: true };
  const endOfDeadline = new Date('2026-11-15T16:59:59Z');
  const firstLateMoment = new Date('2026-11-15T17:00:00Z');
  expect(reportFollowUp('2026-11-12', false, gap, endOfDeadline)).toMatchObject({ state: 'REVIEW', reportOverdue: false });
  expect(reportFollowUp('2026-11-12', true, gap, firstLateMoment)).toMatchObject({ state: 'REVIEW', reportOverdue: false });
  expect(reportFollowUp('2026-11-12', false, undefined, firstLateMoment)).toMatchObject({ state: 'VIOLATION', reportOverdue: true });
  expect(reportFollowUp('2026-11-12', true, { ...gap, active: false }, firstLateMoment)).toMatchObject({ state: 'NORMAL', reportOverdue: false });
});

function fixture() {
  type Row = { id: number; dedupeKey: string; alertType: string; status: string; title: string; explanationClosedAt?: Date; explanationRearmedAt?: Date; metadataJson: { evidence: ExceptionEvidence; history: unknown[] } };
  const rows: Row[] = [];
  const unit = { id: 7, complexCode: 'KOUN_MOM', name: 'Đơn vị 7' };
  const assignment = (date: string, activeUnitId = unit.id) => ({
    managementUnitId: activeUnitId, vehicleId: 1, implementId: null, snapshotJson: {},
    schedules: [{ startAt: new Date(date + 'T07:00:00+07:00'), endAt: new Date(date + 'T08:00:00+07:00') }],
  });
  const db = {
    alertRule: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue({ id: 1 }) },
    fleetTransfer: { findMany: jest.fn().mockResolvedValue([]) },
    fleetBorrowing: { findMany: jest.fn().mockResolvedValue([]) },
    vehicle: { findMany: jest.fn().mockResolvedValue([{ id: 1, code: 'XE-001', name: 'Máy đào', complexCode: 'KOUN_MOM', managementUnitId: unit.id, allocationDate: new Date('2026-10-01'), assignedUnitCode: '' }]) },
    agriculturalImplement: { findMany: jest.fn().mockResolvedValue([]) },
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ complexCode: 'KOUN_MOM', managementUnitId: 7, isManagerProjection: false }]) },
    fleetDailyReport: { findMany: jest.fn().mockResolvedValue([]) },
    fleetVehicleDayReport: { findMany: jest.fn().mockResolvedValue([]) },
    fleetWorkAssignment: { findMany: jest.fn().mockResolvedValue([assignment('2026-11-10')]) },
    driverManagementUnit: { findMany: jest.fn().mockResolvedValue([unit]), findUnique: jest.fn().mockResolvedValue({ ...unit, status: 'ACTIVE' }) },
    alertEvent: {
      findMany: jest.fn(async (query) => query.where?.exceptionScheduleActive === true
        ? rows.filter(row => row.alertType === 'MISSING' && (query.where.explanationClosedAt ? !!row.explanationClosedAt : row.status === 'OPEN') && (row.metadataJson.evidence.details.scheduleGap as { active: boolean } | undefined)?.active)
        : rows.filter(row => row.alertType !== 'IDLE')),
      findFirst: jest.fn(async (_query) => rows.find(row => row.alertType === 'IDLE')),
      findUnique: jest.fn(async ({ where }: { where: { id: number } }) => rows.find(row => row.id === where.id)),
      count: jest.fn().mockResolvedValue(0),
      createMany: jest.fn(async ({ data }: { data: Omit<Row, 'id'>[] }) => data.forEach(row => {
        expect(rows.some(old => old.dedupeKey === row.dedupeKey)).toBe(false);
        rows.push({ ...row, id: rows.length + 1 });
      })),
      update: jest.fn(async ({ where, data }: { where: { id: number }; data: Partial<Row> }) => Object.assign(rows.find(row => row.id === where.id)!, data)),
    },
    $queryRaw: jest.fn(),
    $transaction: async <T,>(fn: (tx: unknown) => Promise<T>) => fn(db),
  };
  const service = new WorkExceptionsService(db as never);
  const evaluate = (from: string, to: string = from) => service['evaluate']([unit], { from, to });
  return { rows, db, unit, assignment, evaluate, service };
}
afterEach(() => jest.useRealTimers());

it('persists and updates one vehicle-day when both conditions apply, then closes only the part that recovered', async () => {
  jest.useFakeTimers();
  const { rows, db, assignment, evaluate } = fixture();
  jest.setSystemTime(new Date('2026-11-11T00:00:00+07:00'));
  await evaluate('2026-11-11');
  expect(rows).toHaveLength(0);

  jest.setSystemTime(new Date('2026-11-12T00:00:00+07:00'));
  await evaluate('2026-11-12');
  expect(rows).toHaveLength(1);
  const alert = rows[0];
  expect(alert).toMatchObject({
    alertType: 'MISSING', status: 'OPEN', title: 'Chưa giao việc từ ngày thứ 2',
    metadataJson: { evidence: { from: '2026-11-12', state: 'REVIEW', details: { reportOverdue: false, scheduleGap: { active: true } } } },
  });
  await evaluate('2026-11-12');
  expect(alert.metadataJson.history).toHaveLength(1);

  jest.setSystemTime(new Date('2026-11-16T00:00:00+07:00'));
  await evaluate('2026-11-12');
  expect(rows).toEqual([alert]);
  expect(alert.metadataJson.evidence).toMatchObject({ state: 'VIOLATION', details: { reportOverdue: true, scheduleGap: { active: true } } });

  db.fleetWorkAssignment.findMany.mockResolvedValue([assignment('2026-11-10'), assignment('2026-11-16', 99)]);
  await evaluate('2026-11-16');
  expect(alert.metadataJson.evidence).toMatchObject({ state: 'VIOLATION', details: { reportOverdue: true, scheduleGap: { active: false } } });

  db.fleetVehicleDayReport.findMany.mockResolvedValue([{ id: 71, reportDate: new Date('2026-11-12'), managementUnitId: 7, assetKey: 'VEHICLE:1', vehicleId: 1, status: 'ACCEPTED', confirmedById: 8, snapshotJson: {} }]);
  await evaluate('2026-11-12');
  expect(alert).toMatchObject({ id: 1, status: 'RESOLVED', metadataJson: { evidence: { state: 'NORMAL', dayReportIds: [71] } } });
  expect(alert.metadataJson.history).toHaveLength(4);
});

it('keeps a confirmed old gap visible in the current period until the vehicle has a schedule, and preserves legacy IDs', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-11-02T08:00:00+07:00'));
  const { rows, db, assignment, evaluate, service } = fixture();
  db.fleetWorkAssignment.findMany.mockResolvedValue([assignment('2026-10-28')]);
  db.fleetVehicleDayReport.findMany.mockResolvedValue([{ id: 71, reportDate: new Date('2026-10-30'), managementUnitId: 7, assetKey: 'VEHICLE:1', vehicleId: 1, status: 'ACCEPTED', confirmedById: 8, snapshotJson: {} }]);
  await evaluate('2026-11-01', '2026-11-02');
  const active = rows[0];
  expect(active.metadataJson.evidence).toMatchObject({ from: '2026-10-30', state: 'REVIEW', details: { reportOverdue: false, scheduleGap: { active: true } } });
  rows.push({ ...active, id: 9, dedupeKey: 'retired', alertType: 'IDLE' });
  const actor = { id: 1, role: 'SUPER_ADMIN', unit: 'TOAN_KLH' } as const;
  await service.list({ month: '2026-11', kind: 'MISSING', state: 'ACTIVE' }, actor);
  expect(db.alertEvent.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { AND: expect.arrayContaining([
    { alertType: 'MISSING' }, { OR: expect.arrayContaining([expect.objectContaining({ alertType: 'MISSING', exceptionScheduleActive: true })]) },
  ]) } }));
  db.fleetWorkAssignment.findMany.mockResolvedValue([assignment('2026-10-28'), assignment('2026-11-02')]);
  await evaluate('2026-11-02');
  expect(active).toMatchObject({ status: 'RESOLVED', title: 'Chưa giao việc từ ngày thứ 4', metadataJson: { evidence: { details: { scheduleGap: { active: false } } } } });
  expect(rows.find(row => row.id === 9)).toMatchObject({ alertType: 'IDLE', status: 'OPEN' });
  // Retired sources remain addressable for previously linked records.
  const legacy = rows.find(row => row.id === 9)!;
  db.alertEvent.findFirst.mockResolvedValueOnce({ ...legacy, managementUnitId: 7, managementUnit: { name: 'Đơn vị 7' } } as typeof legacy);

  await expect(service.detail(9, actor)).resolves.toMatchObject({ id: 9, kind: 'IDLE' });
  db.fleetWorkAssignment.findMany.mockClear();
  await service.reconcile({ month: '2026-11', kind: 'IDLE' }, actor);
  expect(db.fleetWorkAssignment.findMany).not.toHaveBeenCalled();
});

it('skips productivity during reconciliation and keeps previous alerts readable by ID', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-11-12T08:00:00+07:00'));
  const { rows, db, evaluate, service } = fixture();
  db.alertRule.findMany.mockResolvedValue([{
    code: 'UC19_SETTINGS_KOUN_MOM',
    configJson: { revisions: [{ version: 1, effectiveFrom: '2026-11-01', config: { productivityTolerancePercent: 10 } }] },
  }]);
  db.fleetDailyReport.findMany.mockResolvedValue([{
    id: 71, vehicleId: 1, managementUnitId: 7, reportDate: new Date('2026-11-12'),
    status: 'ACCEPTED', confirmedById: 8, jobId: 'J1', meterType: 'HOURS',
    valuesJson: {
      actualOutput: 1, actualHours: 5, productivityNorm: 10, outputUnit: 'm', productivityUnit: 'm',
      capabilityJobIds: '["J2"]', purposeJobIds: '["J1"]',
    },
  }]);
  await evaluate('2026-11-12');
  expect(rows.map(row => row.alertType)).toEqual(['PURPOSE', 'MISSING', 'FUEL']);

  const legacy = { ...rows[0], id: 9, alertType: 'PRODUCTIVITY', managementUnitId: 7, managementUnit: { name: 'Đơn vị 7' } };
  db.alertEvent.findFirst.mockResolvedValueOnce(legacy);
  const actor = { id: 5, role: 'FARM_MANAGER', unit: 'KOUN_MOM', permissionGroupId: 1, permissionGroup: { code: 'A04', isActive: true, permissions: { workExceptions: ['view'] } } } as const;
  await expect(service.detail(9, actor)).resolves.toMatchObject({ id: 9, kind: 'PRODUCTIVITY' });

  await service.list({ month: '2026-11' }, actor);
  expect(db.alertEvent.findMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { AND: expect.arrayContaining([
    { alertType: { notIn: ['IDLE', 'CAPABILITY', 'PRODUCTIVITY', 'GPS'] } },
  ]) } }));
  db.fleetDailyReport.findMany.mockClear();
  await service.reconcile({ month: '2026-11', kind: 'PRODUCTIVITY' }, actor);
  expect(db.fleetDailyReport.findMany).not.toHaveBeenCalled();
});

it('turns driver and vehicle reminders red in place, and closes only the driver when assigned to another vehicle', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-11-12T08:00:00+07:00'));
  const { rows, db, unit, assignment, evaluate } = fixture();
  const driverEmployee = { id: 5, empCode: 'LX-005', fullName: 'Tài xế A', status: 'Hoạt động', position: 'Tài xế', complex: unit.complexCode, enterprise: unit.name };
  const first = { ...assignment('2026-11-10'), driverEmployee };
  db.fleetWorkAssignment.findMany.mockResolvedValue([first]);
  await evaluate('2026-11-12');
  const driverRow = rows.find(r => r.metadataJson.evidence.assetKey === 'DRIVER:5')!;
  const vehicleRow = rows.find(r => r.metadataJson.evidence.assetKey === 'VEHICLE:1')!;
  for (const row of [driverRow, vehicleRow]) expect(row).toMatchObject({ title: 'Chưa giao việc từ ngày thứ 2', severity: 'INFO', metadataJson: { evidence: { details: { scheduleGap: { level: 'REMINDER', lastScheduledDay: '2026-11-10' } } } } });

  jest.setSystemTime(new Date('2026-11-14T00:00:00+07:00'));
  await evaluate('2026-11-14');
  await evaluate('2026-11-14');
  expect(rows).toHaveLength(2);
  for (const row of [driverRow, vehicleRow]) {
    expect(row).toMatchObject({ title: 'Chưa giao việc từ ngày thứ 4', severity: 'WARNING', metadataJson: { evidence: { state: 'REVIEW', details: { reportOverdue: false, scheduleGap: { level: 'ALERT' } } } } });
    expect(row.metadataJson.history).toHaveLength(2);
  }

  db.fleetWorkAssignment.findMany.mockResolvedValue([first, { ...assignment('2026-11-14'), vehicleId: 2, driverEmployee }]);
  await evaluate('2026-11-14');
  expect(driverRow.status).toBe('RESOLVED');
  expect(vehicleRow.status).toBe('OPEN');
});

it('flags an accepted job only against the handover in effect for its unit and day', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-11-14T08:00:00+07:00'));
  const { rows, db, evaluate } = fixture();
  db.fleetTransfer.findMany.mockResolvedValue([
    { id: 9, vehicleId: 1, toUnitId: 8, kind: 'INITIAL_ALLOCATION', requestedDate: new Date('2026-10-01T00:00:00+07:00'), effectiveTo: new Date('2026-11-10T00:00:00+07:00') },
    { id: 10, vehicleId: 1, toUnitId: 7, kind: 'TRANSFER', requestedDate: new Date('2026-11-10T00:00:00+07:00'), effectiveTo: null },
  ]);
  const report = (id: number, reference: number, jobId: string, status = 'ACCEPTED') => ({
    id, jobId, status, vehicleId: 1, managementUnitId: 7, reportDate: new Date('2026-11-13'), confirmedById: 8,
    valuesJson: { allocationEvidenceId: reference, purposeJobIds: '["J1"]', jobCode: jobId, standardFuel: 10, receivedFuel: 10 },
  });
  db.fleetDailyReport.findMany.mockResolvedValue([report(71, 10, 'J2'), report(72, 9, 'J2'), report(73, 10, 'J1'), report(74, 10, 'J2', 'SUBMITTED')]);
  await evaluate('2026-11-13');
  const purpose = rows.filter(row => row.alertType === 'PURPOSE');
  expect(purpose.map(row => [row.metadataJson.evidence.reportIds[0], row.metadataJson.evidence.state])).toEqual([[71, 'VIOLATION'], [72, 'INSUFFICIENT']]);
  expect(purpose[0].metadataJson.evidence.details).toMatchObject({ allocationEvidenceId: 10, jobCode: 'J2' });
});

it('compares fuel and exposes verified report sources per unit without mixing the same vehicle across units', async () => {
  jest.useFakeTimers().setSystemTime(new Date('2026-11-27T08:00:00+07:00'));
  const { db, unit, service } = fixture();
  const second = { ...unit, id: 8, name: 'Đơn vị 8' };
  db.driverManagementUnit.findMany.mockResolvedValue([unit, second]);
  db.driverManagementAccessScope.findMany.mockResolvedValue([{ complexCode: 'KOUN_MOM', managementUnitId: null, isManagerProjection: false }]);
  Object.assign(db, { catalogItem: { findMany: jest.fn().mockResolvedValue([{ code: 'KOUN_MOM', name: 'Koun Mom' }]) } });
  db.alertRule.findMany.mockResolvedValue([{ code: 'UC19_SETTINGS_KOUN_MOM', configJson: { revisions: [{ version: 1, effectiveFrom: '2026-11-01', config: { fuelTolerancePercent: 10 } }] } }]);
  db.fleetDailyReport.findMany.mockResolvedValue([
    { id: 71, vehicleId: 1, managementUnitId: 7, reportDate: new Date('2026-11-13'), valuesJson: { standardFuel: 350, receivedFuel: 400 } },
    { id: 72, vehicleId: 1, managementUnitId: 8, reportDate: new Date('2026-11-14'), valuesJson: { standardFuel: 100, receivedFuel: 100 } },
  ]);
  const actor = { id: 5, role: 'FARM_MANAGER', unit: 'KOUN_MOM', permissionGroupId: 1, permissionGroup: { code: 'A03', isActive: true, permissions: { workExceptions: ['view'] } } } as const;
  const result = await service.fuelMonth({ month: '2026-11', state: 'VIOLATION', limit: 1 }, actor);
  expect(result).toMatchObject({ total: 1, asOf: '2026-11-27', summary: { exceptionCount: 1, normalCount: 1 } });
  expect(result.items[0]).toMatchObject({ assetKey: 'VEHICLE:1', managementUnitId: 7, actual: 400, standard: 350, difference: -50, sources: [{ id: 71, kind: 'WORK', day: '2026-11-13', standard: 350, received: 400 }] });
  expect(result.items[0].ratioPercent).toBeCloseTo(114.29, 2);
});
