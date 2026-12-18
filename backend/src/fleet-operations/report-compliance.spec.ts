import { Role, Unit } from '@prisma/client';
import { OperationalInsightsService } from './operational-insights.service';
import { addCompliance, complianceDeadline, dayCompliance, emptyCompliance } from './report-compliance';
import { PERMISSION_SCREENS, requestPermission, TCG_UNIT_ACTIONS } from '../permissions/permission-catalog';
import { DiaryComplianceService } from './diary-compliance.service';

const date = '2026-11-10', deadline = new Date('2026-11-13T17:00:00Z');
const accepted = { status: 'ACCEPTED', confirmedById: 1, submittedAt: new Date('2026-11-11T01:00:00Z'), confirmedAt: new Date('2026-11-13T16:59:59.999Z') };
it('uses the end of D+3 in Vietnam, including the final millisecond', () => {
  expect(complianceDeadline(date)).toEqual(deadline);
  expect(dayCompliance(date, [accepted], deadline)).toMatchObject({ status: 'ON_TIME', due: true });
  expect(dayCompliance(date, [{ ...accepted, confirmedAt: deadline }], deadline)).toMatchObject({ status: 'LATE' });
});
it('does not count drafts as accepted and separates pending from overdue', () => {
  const pending = { ...accepted, status: 'SUBMITTED_ON_TIME', confirmedById: null, confirmedAt: null };
  expect(dayCompliance(date, [pending], new Date(+deadline - 1)).status).toBe('PENDING');
  expect(dayCompliance(date, [pending], deadline).status).toBe('MISSING');
  expect(dayCompliance(date, [{ ...pending, status: 'DRAFT' }], new Date(+deadline - 1)).status).toBe('WITHIN_DEADLINE');
  expect(dayCompliance(date, [{ ...pending, status: 'DRAFT' }], deadline).status).toBe('MISSING');
});
it('does not mark a partly approved multi-work day complete', () => {
  expect(dayCompliance(date, [accepted, { ...accepted, status: 'REVISION_REQUESTED' }], deadline).status).toBe('MISSING');
  expect(dayCompliance(date, [accepted], deadline, 1).status).toBe('MISSING');
  expect(dayCompliance(date, [accepted, { ...accepted, status: 'DRAFT', confirmedById: null }], deadline).status).toBe('ON_TIME');
});
it('requires both submission and confirmation timestamps for an on-time claim', () => {
  expect(dayCompliance(date, [{ ...accepted, submittedAt: null }], deadline).status).toBe('UNVERIFIED');
  const total = emptyCompliance(); addCompliance(total, dayCompliance(date, [{ ...accepted, submittedAt: null }], deadline)); expect(total.onTimeRate).toBeNull(); expect(total.dueUnverified).toBe(1);
  expect(dayCompliance(date, [{ ...accepted, confirmedById: null }], deadline).status).toBe('MISSING');
});
it('uses only due vehicle-days as the rate denominator; empty is null', () => {
  const totals = emptyCompliance();
  addCompliance(totals, dayCompliance(date, [accepted], new Date(+deadline - 1)));
  expect(totals.onTimeRate).toBeNull();
  addCompliance(totals, dayCompliance(date, [accepted], deadline));
  addCompliance(totals, dayCompliance(date, [], deadline));
  expect(totals).toMatchObject({ expectedDays: 3, dueDays: 2, dueOnTime: 1, onTime: 2, missing: 1, onTimeRate: 50 });
});
it('maps new routes/actions without granting A04 contact administration or writes to dashboard data', () => {
  expect(requestPermission('/fleet-insights/contacts', 'POST')).toEqual({ screens: ['diaryCompliance'], action: 'edit' });
  expect(requestPermission('/fleet-insights/remind', 'POST')).toEqual({ screens: ['diaryCompliance'], action: 'create' });
  expect(requestPermission('/fleet-insights/vehicle-day', 'GET').screens).toEqual(['vehicleActivityReport', 'operationalReports']);
  expect(requestPermission('/fleet-insights/vehicle-month', 'GET')).toEqual({ screens: ['vehicleActivityReport'], action: 'view' });
  expect(requestPermission('/fleet-insights/vehicle-fuel-month/export', 'GET')).toEqual({ screens: ['vehicleFuelReport'], action: 'export' });
  expect(TCG_UNIT_ACTIONS.diaryCompliance).not.toContain('edit');
  expect(TCG_UNIT_ACTIONS.dashboard).toEqual(['view']);
});
it('never substitutes A04 for the specialist assigning contacts', async () => {
  const service = new DiaryComplianceService({ driverManagementUnit: { findUnique: jest.fn().mockResolvedValue({ id: 1, status: 'ACTIVE', complexCode: 'KOUN_MOM' }) } } as never, {} as never);
  await expect(service.assign({ managementUnitId: 1 } as never, { role: 'FARM_MANAGER', permissionGroup: { code: 'A04', isActive: true, permissions: { diaryCompliance: ['view'] } } } as never)).rejects.toThrow('Chưa được cấp quyền');
});

it.each(['BROKEN_WAITING', 'IN_WORKSHOP'])('counts an approved %s diary for a vehicle with a scheduled task', async activity => {
  const empty = () => ({ findMany: jest.fn().mockResolvedValue([]) });
  const db = {
    driverManagementUnit: { findMany: jest.fn().mockResolvedValue([{ id: 8, name: 'XN A', code: 'A', complexCode: 'KOUN_MOM', level: 'OWNER' }]) },
    vehicle: { findMany: jest.fn().mockResolvedValue([1, 2].map(id => ({ id, code: `XE-${id}`, name: `Xe ${id}`, managementUnitId: 8 }))) },
    fleetTransfer: empty(), fleetBorrowing: empty(), fleetDailyReport: empty(),
    fleetVehicleRequest: empty(), fleetDataContact: empty(),
    fleetVehicleDayReport: { findMany: jest.fn().mockResolvedValue([{
      ...accepted, managementUnitId: 8, assetKey: 'VEHICLE:1', reportDate: new Date(date),
      activity, snapshotJson: { receivedFuel: 0 },
    }]) },
    fleetWorkSchedule: { findMany: jest.fn().mockResolvedValue([1, 2].map(id => ({
      assignmentId: id, reportable: true, startAt: new Date(date + 'T06:00:00+07:00'),
      endAt: new Date(date + 'T12:00:00+07:00'),
      assignment: { managementUnitId: 8, vehicleId: id, implementId: null },
    }))) },
  };

  const report = await new OperationalInsightsService(db as never).summary({ date }, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM } as const);
  expect(report.states).toMatchObject({ [activity]: 1, UNREPORTED: 1, WORKING: 0 });
  expect(report.daily).toEqual(expect.arrayContaining([
    expect.objectContaining({ assetKey: 'VEHICLE:1', activity, compliance: 'ON_TIME', hours: 0 }),
    expect.objectContaining({ assetKey: 'VEHICLE:2', activity: 'UNREPORTED', compliance: 'MISSING' }),
  ]));
});

it('grants the Workplace read screen independently of fleet dashboards and workflow actions', () => {
  expect(PERMISSION_SCREENS.find(screen => screen.key === 'workplace')).toMatchObject({ name: 'Xem Workplace', paths: ['^/workplace/?$'], actions: ['view'] });
  expect(requestPermission('/fleet-insights/reports', 'GET', {}, { reportContext: 'WORKPLACE' })).toEqual({ screens: ['workplace'], action: 'view' });
  expect(requestPermission('/fleet-work/resources', 'GET')).toEqual({ screens: ['workAssignments'], action: 'view' });
  expect(requestPermission('/fleet-work/day', 'POST')).toEqual({ screens: ['workAssignments'], action: 'create' });
});

it('requires Workplace access and limits the scoped response to authorized work', async () => {
  const service = new OperationalInsightsService({} as never);
  const report = jest.spyOn(service, 'report').mockResolvedValue({
    states: { WORKING: 1, UNREPORTED: 2 }, pendingCount: 1, receivedFuel: 10, standardFuel: 8,
    daily: [{ assetKey: 'VEHICLE:1', activity: 'WORKING', reports: [{ values: { notes: 'Nội dung nhật ký' } }] }],
    exceptions: [{ id: 7, title: 'Cần đối chiếu', status: 'OPEN', evidence: { state: 'REVIEW', reason: 'Chi tiết ngoại lệ' } }],
    inspections: [], productivity: [], batches: [], unitSummary: [],
  } as never);
  const query = { reportContext: 'WORKPLACE', date, managementUnitId: 8 } as const;
  const admin = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
  const workplaceOnly = { id: 2, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroupId: 4,
    permissionGroup: { code: 'A05', isActive: true, permissions: { workplace: ['view'], dailyReports: ['view'] } } };
  const reportViewer = { ...workplaceOnly, permissionGroup: { code: 'A04', isActive: true, permissions: { operationalReports: ['view'] } } };
  for (const actor of [admin, workplaceOnly]) {
    const result = await service.reportByCode(query, actor);
    expect(result).toMatchObject({ states: { WORKING: 1, UNREPORTED: 2 }, pendingCount: 1,
      daily: [{ assetKey: 'VEHICLE:1', activity: 'WORKING' }],
      receivedFuel: actor === admin ? 10 : 0,
      exceptions: actor === admin ? [{ id: 7, title: 'Cần đối chiếu', evidence: { state: 'REVIEW' } }] : [] });
    expect(result.daily[0]).not.toHaveProperty('reports');
    if (actor === admin) expect(result.exceptions[0].evidence).not.toHaveProperty('reason');
    expect(report).toHaveBeenLastCalledWith({ date, managementUnitId: 8, reportContext: 'WORKPLACE' }, actor);
  }
  await expect(service.reportByCode(query, reportViewer)).rejects.toThrow(/quyền xem/);
  await expect(service.reportByCode(query, { ...workplaceOnly, permissionGroup: { ...workplaceOnly.permissionGroup, permissions: {} } })).rejects.toThrow(/quyền xem/);
  await expect(service.reportByCode(query, admin, 'export')).rejects.toThrow(/loại báo cáo Excel/);
});

it('requires the report export action and keeps the per-role report matrix', async () => {
  const service = new OperationalInsightsService({} as never);
  const actor = { id: 3, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroupId: 4,
    permissionGroup: { code: 'A04', isActive: true, permissions: { operationalReports: ['view'] } } };
  await expect(service.reportByCode({ reportCode: 'BC02' }, actor, 'export')).rejects.toThrow(/quyền xuất/);
  actor.permissionGroup.permissions.operationalReports.push('export');
  await expect(service.reportByCode({ reportCode: 'BC04' }, actor, 'export')).rejects.toThrow(/quyền xuất/);
  expect(requestPermission('/fleet-insights/reports/export', 'GET', {}, { reportCode: 'BC07' }))
    .toEqual({ screens: ['operationalReports', 'diaryCompliance'], action: 'export' });
});

it('uses historical documents and approved reports for BC01 and applies scope at the cutoff', async () => {
  const empty = () => ({ findMany: jest.fn().mockResolvedValue([]) });
  const units = [8, 9].map(id => ({ id, name: 'XN ' + id, code: String(id), complexCode: 'KOUN_MOM', level: 'TEAM', status: 'ACTIVE' }));
  const from = new Date(date + 'T00:00:00+07:00');
  const at = new Date(date + 'T12:00:00+07:00');
  const transfer = (id: number, vehicleId: number, toUnitId: number, extra = {}) => ({
    id, vehicleId, toUnitId, workflowVersion: 1, stage: 'COMPLETED', kind: 'TRANSFER', requestedDate: from,
    effectiveTo: null, assetCode: 'Snapshot ' + id, assetName: 'Tên khi bàn giao', ...extra,
  });
  const db = {
    driverManagementUnit: { findMany: jest.fn().mockResolvedValue(units), findUnique: jest.fn().mockResolvedValue(units[0]) },
    vehicle: { findMany: jest.fn().mockResolvedValue([1, 2, 3, 4, 5, 6].map(id => ({
      id, code: 'XE-' + id, name: 'Tên hiện tại', managementUnitId: 8, complexCode: 'KOUN_MOM', gpsImei: 'gps-hiện-tại',
    }))) },
    fleetTransfer: { findMany: jest.fn().mockResolvedValue([
      transfer(1, 1, 8, { effectiveTo: at }), transfer(2, 1, 9, { requestedDate: at }),
      transfer(3, 2, 8), transfer(4, 5, 8, { kind: 'ADMIN_BASELINE' }), transfer(5, 6, 8),
    ]) },
    fleetBorrowing: { findMany: jest.fn().mockResolvedValue([{
      id: 1, vehicleId: 2, stage: 'BORROWED', fromUnitId: 8, toUnitId: 9,
      receivedAt: at, returnedAt: null, startAt: at, assetCode: 'XE-mượn', assetName: 'Tên khi mượn', code: 'PM-1',
    }]) },
    fleetVehicleDayReport: { findMany: jest.fn().mockResolvedValue([{
      ...accepted, assetKey: 'VEHICLE:3', managementUnitId: 8, reportDate: new Date(date), activity: 'READY_IDLE', snapshotJson: { equipmentCode: 'Mã khi lập nhật ký' },
    }]) },
    fleetDailyReport: empty(), fleetVehicleRequest: empty(), fleetDataContact: empty(), fleetWorkSchedule: empty(),
  };
  const service = new OperationalInsightsService(db as never);
  const admin = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
  const report = await service.summary({ date, reportCode: 'BC01' }, admin);
  expect(report.registryAsOf).toBe(date);
  expect(report.registry).toEqual([
    expect.objectContaining({ assetKey: 'VEHICLE:1', unitId: 9, allocationId: 2, code: 'Snapshot 2', gpsImei: null }),
    expect.objectContaining({ assetKey: 'VEHICLE:2', unitId: 9, allocationId: null, allocationBasis: 'Phiếu mượn PM-1' }),
    expect.objectContaining({ assetKey: 'VEHICLE:3', code: 'Mã khi lập nhật ký', unitId: null, allocationBasis: 'Nhật ký đã duyệt · Chưa đủ căn cứ phân bổ' }),
    expect.objectContaining({ assetKey: 'VEHICLE:6', unitId: 8, allocationId: 5 }),
  ]);
  const narrow = await service.summary({ date, reportCode: 'BC01', managementUnitId: 8 }, admin);
  expect(narrow.registry.map(row => row.assetKey)).toEqual(['VEHICLE:3', 'VEHICLE:6']);
});
