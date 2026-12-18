import { Role, Unit } from '@prisma/client';
import { DispatchSheetImportService } from './dispatch-sheet-import.service';
import { planDiaryDemoId } from '../daily-reports/daily-report-values';

const filter = { source: 'production', scope: 'page', fromDate: '2026-10-27', toDate: '2026-10-27', unit: 'ALL', page: 1, pageSize: 30 } as const;
const admin = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
const dispatch = (id: number, report: unknown = null) => ({ id, code: `LDX-${id}`, status: 'ASSIGNED', scheduledStartAt: new Date('2026-10-27T02:00:00Z'), scheduledEndAt: new Date('2026-10-27T10:00:00Z'), vehicle: { code: `XE-${id}`, name: 'Máy đào' }, driver: { id: 5, fullName: 'Tài xế' }, dailyReport: report, implement: null, acceptedBy: null, acceptedAt: null });
const order = (daily = dispatch(31)) => ({ id: 21, status: 'ASSIGNED', createdAt: new Date('2026-10-27T01:00:00Z'), createdBy: { id: 10, fullName: 'Nhân sự lập lệnh' }, categoryDetails: { dispatchForecast: { workingHours: 7, idleHours: 1, fuelRate: 3.5, fuelLiters: 24.5 } }, managementUnitId: 138, managementUnit: { name: 'XN Chuối DP1' }, plannedStartAt: daily.scheduledStartAt, plannedEndAt: daily.scheduledEndAt, targetQuantity: 20, targetUnit: 'm3', jobCode: 'CTMB01', jobName: 'Đào đất', workLocationText: 'Lô 1', dailyDispatchOrders: [daily], dispatchOrder: daily, vehicleAssignments: [], driverAssignments: [], events: [] });
const database = (orders: unknown[], imported: unknown[] = [], diaries: unknown[] = []) => ({ driverManagementUnit: { findMany: jest.fn().mockResolvedValue([]) }, operationalWorkOrder: { findMany: jest.fn().mockResolvedValueOnce(imported).mockResolvedValueOnce(orders) }, fleetDailyReport: { findMany: jest.fn().mockResolvedValue(diaries) } });
const diary = (id: number, createdAt: string) => ({ id, assignmentId: 1, operatorEmployeeId: 5, status: 'ACCEPTED', meterType: 'HOURS', reportDate: new Date('2026-10-27'), createdAt: new Date(createdAt), confirmedAt: new Date('2026-10-28T10:00:00Z'), confirmedBy: { fullName: 'A04 duyệt' }, createdBy: { fullName: 'Tài xế nhập' }, managementUnitId: 138, managementUnit: { name: 'XN Chuối DP1' }, valuesJson: { equipmentCode: `NHAT-KY-${id}`, equipmentName: 'Máy ủi đã chọn', operatorName: 'Người vận hành', operatingTotal: 2, actualOutput: 0, outputUnit: 'km', fuelRate: 0, standardFuel: 0, receivedFuel: 0, notes: 'Ghi chú gốc' } });

it('lists the current catalog for global viewers even with no reports, omitting liquidated placeholders', async () => {
  const db = database([]);
  db.driverManagementUnit.findMany.mockResolvedValue([{ name: 'Đơn vị mới' }, { name: 'Đơn vị chưa báo cáo' }, { name: 'Loại biên' }] as never);
  const result = await new DispatchSheetImportService(db as never).report(filter, admin);
  expect(result).toMatchObject({ rows: [], availableUnits: ['Đơn vị mới', 'Đơn vị chưa báo cáo'], isUnitScoped: false });
  expect(db.driverManagementUnit.findMany).toHaveBeenCalledWith({ where: { status: 'ACTIVE' }, select: { name: true }, orderBy: { name: 'asc' } });
});

it('does not offer any catalog units to an actor without a unit scope', async () => {
  const db = { ...database([]), driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([]) } };
  const result = await new DispatchSheetImportService(db as never).report(filter, { id: 10, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM });
  expect(result.availableUnits).toEqual([]);
  expect(db.driverManagementUnit.findMany).toHaveBeenCalledWith({ where: { id: { in: [] }, status: 'ACTIVE' }, select: { name: true }, orderBy: { name: 'asc' } });
});

it('exports the entire selected date range without truncating to the current page or widening to a year', async () => {
  const db = database(Array.from({ length: 45 }, (_, index) => order(dispatch(index + 1))));
  const result = await new DispatchSheetImportService(db as never).report({ ...filter, scope: 'all', fromDate: '2025-12-31', toDate: '2026-01-02', page: 2, pageSize: 15 }, admin);
  expect(result.rows).toHaveLength(45);
  expect(db.operationalWorkOrder.findMany.mock.calls[0][0].where.plannedStartAt).toEqual({ gte: new Date('2025-12-30T17:00:00Z'), lt: new Date('2026-01-02T17:00:00Z') });
});

it('shows two newly issued orders before reports, keeps forecast separate from actuals and preserves filters', async () => {
  const db = database([{ ...order(), notes: 'Ghi chú khi lập lệnh' }, order(dispatch(32))]);
  const result = await new DispatchSheetImportService(db as never).report({ ...filter, equipmentCode: 'XE-' }, admin, true);
  expect(result.total).toBe(2);
  expect(result.rows.map(row => row.orderCode)).toEqual(['LDX-31', 'LDX-32']);
  expect(result.rows[0].values.notes).toBe('Ghi chú khi lập lệnh');
  expect(result.rows[0].comparison?.planned.values.notes).toBe('Ghi chú khi lập lệnh');
  expect(result.rows[0]).toMatchObject({ status: 'ASSIGNED', enteredBy: '', values: { actualOutput: null, actualHours: null }, comparison: { planned: { values: { actualOutput: 20, actualHours: 7, standardFuel: 24.5 } }, driver: null, manager: null } });
  const query = db.operationalWorkOrder.findMany.mock.calls[1][0];
  expect(query.where.sourceType).toEqual({ not: 'IMPORT' });
  expect(query.where.status).toBeUndefined();
  expect(query.include.dailyDispatchOrders.where.OR[0]).toMatchObject({ scheduledStartAt: { lt: new Date('2026-10-27T17:00:00Z') }, scheduledEndAt: { gt: new Date('2026-10-26T17:00:00Z') } });
});

it('keeps driver zero separate from manager corrections, current status and acceptance actor', async () => {
  const report = { id: 71, submittedByType: 'MANAGER', submittedByUserId: 10, submittedBy: { id: 10, fullName: 'Quản lý' }, status: 'ACCEPTED', quantityToday: 19, unit: 'm3', meterType: 'HOURS', startMachineHours: 100, endMachineHours: 107, actualHours: 7, updatedAt: new Date('2026-10-27T10:00:00Z') };
  const daily = { ...dispatch(31, report), status: 'ACCEPTED', acceptedAt: new Date('2026-10-27T10:05:00Z'), acceptedBy: { fullName: 'Người xác nhận' } };
  const native = { ...order(daily), events: [{ action: 'DAILY_REPORT_SUBMIT', actorId: 5, actor: { fullName: 'Tài xế' }, payload: { dispatchOrderId: 31, reportSnapshot: { actorId: 5, submittedByType: 'DRIVER', status: 'SUBMITTED_ON_TIME', quantityToday: 0, actualHours: 6, unit: 'm3', enteredAt: '2026-10-27T09:00:00Z' } } }] };
  const result = await new DispatchSheetImportService(database([native]) as never).report(filter, admin, true);
  expect(result.rows[0]).toMatchObject({ status: 'ACCEPTED', values: { actualOutput: 19 }, comparison: { driver: { enteredBy: 'Tài xế', values: { actualOutput: 0, actualHours: 6 } }, manager: { enteredBy: 'Quản lý', values: { actualOutput: 19, actualHours: 7 } }, reviewedBy: 'Người xác nhận', reviewedAt: '2026-10-27T10:05:00.000Z' } });
});

it('keeps a reopened order discoverable by its previous vehicle without claiming that assignment is active', async () => {
  const daily = { ...dispatch(31), vehicle: null, driver: null, status: 'APPROVED' };
  const native = { ...order(daily), status: 'OPEN_FOR_CLAIM', vehicleAssignments: [{ startAt: daily.scheduledStartAt, vehicle: { code: 'XE-31', name: 'Xe trước' } }], driverAssignments: [{ startAt: daily.scheduledStartAt, driver: { user: { id: 5, fullName: 'Tài xế trước' } } }] };
  const result = await new DispatchSheetImportService(database([native]) as never).report({ ...filter, equipmentCode: 'XE-31' }, admin, true);
  expect(result.total).toBe(1);
  expect(result.rows[0]).toMatchObject({ status: 'APPROVED', workOrderStatus: 'OPEN_FOR_CLAIM', values: { equipmentCode: 'XE-31', operatorName: 'Tài xế trước' }, comparison: { assignmentReleased: true } });
});

it('does not fabricate overwritten historical driver values or assign missing events to another daily dispatch', async () => {
  const report = { submittedByType: 'MANAGER', submittedByUserId: 10, submittedBy: { id: 10, fullName: 'Quản lý' }, status: 'DRAFT', quantityToday: 10, updatedAt: new Date() };
  const native = { ...order(dispatch(31, report)), events: [{ action: 'DAILY_REPORT_SUBMIT', actorId: 5, actor: { fullName: 'Tài xế' }, payload: { dispatchOrderId: 31 } }, { action: 'DAILY_REPORT_SUBMIT', actorId: 5, actor: { fullName: 'Tài xế' }, payload: { dispatchOrderId: 99, reportSnapshot: { actorId: 5, submittedByType: 'DRIVER', quantityToday: 77 } } }] };
  const result = await new DispatchSheetImportService(database([native]) as never).report(filter, admin, true);
  expect(result.rows[0].comparison).toMatchObject({ driver: null, driverHistoryMissing: true, manager: { values: { actualOutput: 10 } } });
});

it('limits all three sources to the authorized unit and blocks drivers', async () => {
  const db = { ...database([]), driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ managementUnitId: 138, complexCode: 'KOUN_MOM', isManagerProjection: false }]) }, driverManagementUnit: { findMany: jest.fn().mockResolvedValue([{ id: 138, parentId: null, complexCode: 'KOUN_MOM' }]) } };
  const service = new DispatchSheetImportService(db as never);
  const result = await service.report(filter, { id: 10, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM }, true);
  expect(db.driverManagementUnit.findMany).toHaveBeenLastCalledWith({ where: { id: { in: [138] }, status: 'ACTIVE' }, select: { name: true }, orderBy: { name: 'asc' } });
  expect(result.isUnitScoped).toBe(true);
  for (const call of db.operationalWorkOrder.findMany.mock.calls) expect(call[0].where.managementUnitId).toEqual({ in: [138] });
  expect(db.fleetDailyReport.findMany.mock.calls[0][0].where).toMatchObject({ managementUnitId: { in: [138] } });
  await expect(service.report(filter, { ...admin, role: Role.DRIVER }, true)).rejects.toThrow('Tài xế');
});

it('reads approved linked and direct diaries in the same date and unit filter, preserving fuel zero and the actual asset snapshot', async () => {
  const report = diary(9, '2026-10-27T08:00:00Z');
  const direct = { ...diary(10, '2026-10-27T09:00:00Z'), assignmentId: null };
  const db = database([], [], [report, direct]);
  const result = await new DispatchSheetImportService(db as never).report({ ...filter, unit: 'DP1' }, admin, true);
  expect(db.fleetDailyReport.findMany.mock.calls[0][0]).toMatchObject({ where: {
    operatorEmployeeId: { not: null }, status: 'ACCEPTED', confirmedById: { not: null }, confirmedAt: { not: null },
    reportDate: { gte: new Date('2026-10-27T00:00:00Z'), lt: new Date('2026-10-28T00:00:00Z') },
    managementUnit: { OR: [{ name: { contains: 'DP1' } }, { code: { endsWith: 'DP1' } }] },
  } });
  expect(db.fleetDailyReport.findMany.mock.calls[0][0].where).not.toHaveProperty('assignmentId');
  expect(result.rows[0]).toMatchObject({ id: 'FLEET-DIARY-9', sequence: 1, firstEnteredAt: '2026-10-27T08:00:00.000Z', source: 'Nhật ký tài xế đã duyệt', enteredBy: 'Tài xế nhập',
    values: { equipmentCode: 'NHAT-KY-9', equipmentName: 'Máy ủi đã chọn', workDate: '2026-10-27', actualHours: 2, actualOutput: 0, fuelRate: 0, standardFuel: 0, receivedFuel: 0, notes: 'Ghi chú gốc' },
    fleetDiary: { reportId: 9, displayCode: '2610272009', approvedBy: 'A04 duyệt', approvedAt: '2026-10-28T10:00:00.000Z', onBehalf: false },
  });
  expect(result.rows[0].comparison).toBeUndefined(); expect(result.rows[0].orderCode).toBeUndefined();
  expect(result.rows[1]).toMatchObject({ id: 'FLEET-DIARY-10', source: 'Nhật ký nhập trực tiếp đã duyệt' });
});

it('filters approved rows by their own diary code even when they share a plan', async () => {
  const plan = { id: 28, createdAt: new Date('2026-10-21T17:00:00Z') };
  const planned = { ...diary(9, '2026-10-27T08:00:00Z'), assignment: { batch: { plan } } };
  const standalone = { ...diary(10, '2026-10-27T09:00:00Z'), assignment: { batch: { plan } } };
  const result = await new DispatchSheetImportService(database([], [], [planned, standalone]) as never)
    .report({ ...filter, diaryCode: '2610272009' }, admin, true);
  expect(result.rows.map(row => row.fleetDiary)).toEqual([expect.objectContaining({ reportId: 9, displayCode: '2610272009' })]);
});

it('sorts all sources by work date before first entry and assigns stable numbers before pagination', async () => {
  const legacy = order(dispatch(31, { submittedByUserId: 5, status: 'DRAFT', reportStartedAt: new Date('2026-10-27T06:00:00Z'), updatedAt: new Date('2026-10-29T10:00:00Z') }));
  const imported = { id: 7, createdAt: new Date('2026-10-27T07:00:00Z'), createdBy: { fullName: 'Người import' }, managementUnitId: 138, managementUnit: { name: 'DP1' }, categoryDetails: { importedSheet: { values: { workDate: '2026-10-01', equipmentCode: 'EXCEL-XE' } } } };
  const diaries = [diary(10, '2026-10-27T05:00:00Z'), diary(2, '2026-10-27T05:00:00Z'),
    { ...diary(4, '2026-10-23T05:00:00Z'), reportDate: new Date('2026-10-28') }];
  const period = { ...filter, fromDate: '2026-10-01', toDate: '2026-10-28' };
  const db = database([legacy], [imported], diaries);
  const result = await new DispatchSheetImportService(db as never).report(period, admin, true);
  expect(result.rows.map(row => [row.id, row.sequence])).toEqual([['EXCEL-7', 1], ['FLEET-DIARY-2', 2], ['FLEET-DIARY-10', 3], ['DISPATCH-31', 4], ['FLEET-DIARY-4', 5]]);
  const reversed = await new DispatchSheetImportService(database([legacy], [imported], diaries) as never).report({ ...period, sortDirection: 'desc', page: 1, pageSize: 2 }, admin);
  expect(reversed.rows.map(row => [row.id, row.sequence])).toEqual([['FLEET-DIARY-4', 5], ['DISPATCH-31', 4]]);
  const page = await new DispatchSheetImportService(database([legacy], [imported], diaries) as never).report({ ...period, page: 2, pageSize: 2 }, admin);
  expect(page.rows.map(row => row.sequence)).toEqual([3, 4]); expect(page.total).toBe(5);
});

it('reads the current version once after correction and reapproval, keeping its original identity and position', async () => {
  const original = diary(9, '2026-10-27T05:00:00Z'), later = diary(10, '2026-10-27T06:00:00Z');
  const corrected = { ...original, updatedAt: new Date('2026-10-29'), confirmedAt: new Date('2026-10-29'), valuesJson: { ...original.valuesJson, actualOutput: 4, notes: 'Đã sửa theo lý do A04' } };
  const result = await new DispatchSheetImportService(database([], [], [later, corrected]) as never).report(filter, admin, true);
  expect(result.rows.map(row => row.id)).toEqual(['FLEET-DIARY-9', 'FLEET-DIARY-10']);
  expect(result.rows[0]).toMatchObject({ sequence: 1, firstEnteredAt: original.createdAt.toISOString(), values: { actualOutput: 4, notes: 'Đã sửa theo lý do A04' } });
});

it('includes approved proxy entries and never interprets kilometres as working hours', async () => {
  const original = diary(1, '2026-10-27T05:00:00Z');
  const report = { ...original, meterType: 'KM', createdBy: { fullName: 'Nguyễn Văn A' }, valuesJson: { ...original.valuesJson, entryMode: 'ON_BEHALF', proxyEnteredByName: 'Nguyễn Văn A', notes: 'Nguyễn Văn A Nhập Hộ. Ghi chú của người dùng', supplementalAssetCode: 'TB01', supplementalAssetName: 'Thiết bị kéo' } };
  const result = await new DispatchSheetImportService(database([], [], [report]) as never).report({ ...filter, operatorName: 'Người vận hành' }, admin, true);
  expect(result.rows[0]).toMatchObject({ source: 'Nhật ký nhập hộ đã duyệt', enteredBy: 'Nguyễn Văn A', values: { actualHours: null, operatingTotal: 2, notes: 'Ghi chú của người dùng' }, fleetDiary: { onBehalf: true, implementName: 'TB01 · Thiết bị kéo' } });
  const empty = await new DispatchSheetImportService(database([], [], [report]) as never).report({ ...filter, operatorName: 'Tài xế khác' }, admin, true);
  expect(empty.rows).toHaveLength(0);
  const explicitHours = { ...original, valuesJson: { ...original.valuesJson, actualHours: 0 } };
  const zero = await new DispatchSheetImportService(database([], [], [explicitHours]) as never).report(filter, admin, true);
  expect(zero.rows[0].values.actualHours).toBe(0);
  const distinctHours = { ...report, valuesJson: { ...report.valuesJson, actualHours: 1.5 } };
  const results = await new DispatchSheetImportService(database([], [], [distinctHours]) as never).report(filter, admin, true);
  expect(results.rows[0].values).toMatchObject({ actualHours: 1.5, operatingTotal: 2 });
});

it('omits the old generated note only on the matching demo diary', async () => {
  const original = diary(1, '2026-10-27T05:00:00Z');
  const clientRequestId = planDiaryDemoId('diary-' + planDiaryDemoId('work-0-0'));
  const notes = 'Dữ liệu mẫu DP1. Đã đối chiếu vị trí và khối lượng theo đoạn.';
  const legacy = { ...original, clientRequestId, valuesJson: { ...original.valuesJson, entryMode: 'ON_BEHALF',
    proxyEnteredByName: 'Admin', notes: 'Admin Nhập Hộ. ' + notes } };
  const results = await new DispatchSheetImportService(database([], [], [
    legacy,
    { ...legacy, id: 2, clientRequestId: 'user-record' },
    { ...legacy, id: 3, valuesJson: { ...legacy.valuesJson, notes: 'Admin Nhập Hộ. Nội dung đã sửa' } },
    { ...legacy, id: 4, valuesJson: { ...legacy.valuesJson, notesEnteredByUser: 1 } },
  ]) as never).report(filter, admin, true);
  expect(results.rows.map(row => row.values.notes)).toEqual(['', notes, 'Nội dung đã sửa', 'Admin Nhập Hộ. ' + notes]);
});

it('keeps imported results and applies cell filters and page export without duplicates', async () => {
  const sourceValues = Array<string | number | null>(23).fill(null); sourceValues[0] = 'Bộ phận nguồn'; sourceValues[4] = '120 HP'; sourceValues[6] = 'Gầu'; sourceValues[7] = 'TB-01'; sourceValues[17] = 999; sourceValues[20] = 0;
  const imported = { id: 7, status: 'CLOSED', createdBy: { fullName: 'Người import' }, managementUnitId: 138, managementUnit: { name: 'XN Chuối DP1' }, categoryDetails: { importedSheet: { importedBy: 'Người import', sourceFormat: 'BCN23', sourceValues, fileName: 'bcn.xlsx', sheetName: '0.BCN', rowNumber: 7, values: { workDate: '2026-10-27', equipmentCode: 'EXCEL-XE', actualOutput: 0, actualHours: null, standardFuel: null } } } };
  const service = new DispatchSheetImportService(database([order()], [imported]) as never);
  const result = await service.report({ ...filter, equipmentCode: 'EXCEL', pageSize: 1 }, admin);
  expect(result.total).toBe(1);
  expect(result.rows[0]).toMatchObject({ id: 'EXCEL-7', status: 'CLOSED', enteredBy: 'Người import', values: { actualOutput: 0 } });
  expect(result.rows[0].importSource).toEqual({ format: 'BCN23', values: sourceValues, fileName: 'bcn.xlsx', sheetName: '0.BCN', rowNumber: 7 });
  expect(result.rows[0].comparison).toBeUndefined();
  expect(result.rows[0].values).toMatchObject({ actualHours: null, standardFuel: null });
});
