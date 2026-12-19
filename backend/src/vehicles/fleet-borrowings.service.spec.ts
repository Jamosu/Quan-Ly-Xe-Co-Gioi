import { OperationalActor } from '../common/utils/operational-access';
import { Application, Role, Unit } from '@prisma/client';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { FleetBorrowingsService, isConsecutiveLoan } from './fleet-borrowings.service';
import { isLongBorrowing } from '../common/utils/borrowing-term';
import { requireFleetFiles } from './fleet-documents';
import { assertBorrowingResourceUse, borrowingResourceScope } from '../common/utils/fleet-borrowing';

const cg = { id: 1, application: Application.FLEET, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
const dispatchAdmin = { ...cg, id: 2, application: Application.UNIT_DISPATCH };
const lender = { ...dispatchAdmin, id: 3, role: Role.FARM_MANAGER };
const borrower = { ...lender, id: 4 };
const driveLink = 'https://drive.google.com/file/d/borrow-test/view';
const startAt = new Date(Date.now() - 3600000), endAt = new Date(Date.now() + 4 * 86400000);
const condition = { description: 'Bình thường', meterType: 'HOURS' as const, meter: 100, fuel: 20, accessories: 'Không có' };
function fixture() {
  let row: any;
  const events: any[] = [];
  const asset = { id: 11, code: 'XE-11', name: 'Xe thử', managementUnitId: 10, assignedUnitCode: 'XN-A', unit: Unit.KOUN_MOM, complexCode: 'KOUN_MOM', assetGroup: 'CONSTRUCTION' };
  const units: any[] = [{ id: 10, code: 'XN-A', name: 'XN A', complexCode: 'KOUN_MOM', level: 'TEAM', status: 'ACTIVE' }, { id: 20, code: 'XN-B', name: 'XN B', complexCode: 'KOUN_MOM', level: 'TEAM', status: 'ACTIVE' }];
  const tx: any = {
    $queryRaw: jest.fn(),
    driverManagementUnit: { findUnique: jest.fn(async ({ where }) => units.find(u => u.id === where.id)), findMany: jest.fn(async ({ where }) => units.filter(u => where?.id?.in ? where.id.in.includes(u.id) : where?.OR ? where.OR.some(rule => rule.id?.in?.includes(u.id) || rule.parentId?.in?.includes(u.parentId)) : true)) },
    driverManagementAccessScope: { findMany: jest.fn(async ({ where }) => [{ managementUnitId: where.userId === 3 ? 10 : 20, complexCode: 'KOUN_MOM', isManagerProjection: false }]) },
    user: { findUniqueOrThrow: jest.fn(async ({ where }) => ({ id: where.id, code: `NV-${where.id}`, username: `user${where.id}`, fullName: `Người ${where.id}`, role: where.id < 3 ? 'SUPER_ADMIN' : 'FARM_MANAGER', application: where.id === 1 ? 'FLEET' : 'UNIT_DISPATCH', unit: 'KOUN_MOM' })) },
    vehicle: { findUnique: jest.fn(async () => asset), findUniqueOrThrow: jest.fn(async () => asset), update: jest.fn() },
    agriculturalImplement: { findUnique: jest.fn() },
    fleetDocument: { create: jest.fn(async ({ data }) => ({ id: data.filename.endsWith('.pdf') ? 9 : 10 })) },
    fleetTransfer: { findMany: jest.fn(async () => []), findFirst: jest.fn(async () => null) },
    fleetBorrowing: {
      create: jest.fn(async ({ data }) => row = { ...data, id: 1, stage: 'PENDING_LENDER', version: 1, createdAt: new Date(), updatedAt: new Date() }),
      findUnique: jest.fn(async () => row ? { ...row, events: [...events] } : null),
      findFirst: jest.fn(async () => null), findMany: jest.fn(async ({ where }) => row && (!where?.stage?.in || where.stage.in.includes(row.stage)) ? [row] : []), count: jest.fn(async () => row ? 1 : 0),
      groupBy: jest.fn(async () => []),
      update: jest.fn(async ({ data }) => row = { ...row, ...data, version: row.version + 1, updatedAt: new Date() }),
    },
    fleetBorrowingEvent: { create: jest.fn(async ({ data }) => { const event = { ...data, id: events.length + 1, createdAt: new Date() }; events.push(event); return event; }), findMany: jest.fn(async () => [...events]) },
    operationalAuditLog: { create: jest.fn() }, dispatchOrder: { findFirst: jest.fn(async () => null) }, transportOrder: { findFirst: jest.fn(async () => null) }, operationalWorkOrder: { findFirst: jest.fn(async () => null) }, workExecutionSegment: { findFirst: jest.fn(async () => null) }, internalFeedTrip: { findFirst: jest.fn(async () => null) },
  };
  tx.$transaction = async fn => fn(tx);
  const service = new FleetBorrowingsService(tx);
  const create = (actor: OperationalActor = borrower, assets = [{ assetType: 'VEHICLE' as const, assetId: 11 }]) => service.create({ fromUnitId: 10, toUnitId: 20, assets, startAt: startAt.toISOString(), endAt: endAt.toISOString(), purpose: 'Thi công', reason: 'Thiếu xe' }, actor, [{ originalname: 'bien-ban.pdf', buffer: Buffer.from('evidence') }, { originalname: 'hien-trang.jpg', buffer: Buffer.from('photo') }] as Express.Multer.File[]);
  const advance = (action: any, actor: OperationalActor = cg, expectedVersion = row.version, fields = {}) => service.advance(1, { action, expectedVersion, note: `Xác nhận ${action}`, ...(['handover', 'request_return'].includes(action) ? { condition } : {}), ...(['request_return', 'receive_return'].includes(action) ? { hasDiscrepancy: false } : {}), ...(action === 'request_return' ? { documentUrls: [driveLink] } : {}), ...fields }, actor);
  return { tx, service, create, advance, asset, events, row: () => row };
}

it('rejects borrowing from the same unit before repeat checking or creating any record', async () => {
  const { service, tx } = fixture();
  const dto = { fromUnitId: 20, toUnitId: 20, assets: [{ assetType: 'VEHICLE' as const, assetId: 11 }],
    startAt: startAt.toISOString(), endAt: endAt.toISOString(), purpose: 'Thi công', reason: 'Thiếu xe', documentUrls: [driveLink] };
  await expect(service.repeatCheck(dto, borrower)).rejects.toThrow('khác nhau');
  await expect(service.create(dto, borrower)).rejects.toThrow('khác nhau');
  expect(tx.fleetBorrowing.create).not.toHaveBeenCalled();
  expect(tx.fleetBorrowing.groupBy).not.toHaveBeenCalled();
});

it('allows A06 to select an assigned complex before its first unit exists', async () => {
  const { tx, service } = fixture();
  tx.driverManagementAccessScope.findMany.mockResolvedValue(['KOUN_MOM','SNOUL'].map(complexCode => ({ complexCode, managementUnitId: null, isManagerProjection: false })));
  tx.driverManagementUnit.findMany.mockResolvedValue([]);
  tx.vehicle.findMany = jest.fn().mockResolvedValue([]);
  tx.agriculturalImplement.findMany = jest.fn().mockResolvedValue([]);
  tx.catalogItem = { findMany: jest.fn().mockResolvedValue([]) };
  const user = { ...lender, application: Application.FLEET, permissionGroupId: 6,
    permissionGroup: { code: 'A06', isActive: true, permissions: { allocation: ['view'] } } };
  await expect(service.context(user, 'SNOUL')).resolves.toMatchObject({ units: [], assets: [] });
  expect(tx.vehicle.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { complexCode: { in: ['SNOUL'] } } }));
  await expect(service.context(user, 'OTHER')).rejects.toThrow(ForbiddenException);
});

it('keeps due indicators in scope during manual status management', async () => {
  const { tx, service, asset } = fixture();
  const own = { ...asset, status: 'SUA_CHUA', maintenanceHourStandardId: 1, maintenanceKmStandardId: null, alertTier: 'RED' };
  const other = { ...own, id: 12, managementUnitId: 20, assignedUnitCode: 'XN-B' };
  tx.vehicle.findMany = jest.fn().mockResolvedValue([own, other]);
  tx.agriculturalImplement.findMany = jest.fn().mockResolvedValue([]);
  tx.catalogItem = { findMany: jest.fn().mockResolvedValue([]) };
  tx.workshopRequest = { groupBy: jest.fn().mockResolvedValue([{ vehicleId: 11, type: 'MAINTENANCE' }]) };
  tx.repairTicket = { groupBy: jest.fn().mockResolvedValue([{ vehicleId: 11 }]) };
  tx.maintenanceRecord = { groupBy: jest.fn().mockResolvedValue([]) };
  const a04 = { ...lender, application: Application.FLEET, permissionGroupId: 4,
    permissionGroup: { code: 'A04', isActive: true, permissions: { allocation: ['view', 'create'] } } };

  const standard = await service.context(a04, Unit.KOUN_MOM);
  expect(standard.assets.every(row => !('workshop' in row) || row.workshop === undefined)).toBe(true);
  expect(tx.workshopRequest.groupBy).not.toHaveBeenCalled();

  const overview = await service.context(a04, Unit.KOUN_MOM, true);
  expect(tx.workshopRequest.groupBy).not.toHaveBeenCalled();
  expect(overview.assets).toEqual([
    expect.objectContaining({ id: 11, workshop: { maintenanceHourStandardId: 1, maintenanceKmStandardId: null,
      maintenanceAlertTier: 'RED', activeWorkshopTypes: [] } }),
    expect.objectContaining({ id: 12, workshop: undefined }),
  ]);
});

it.each(['A02', 'A03'])('requires the lending A04 before %s can approve a long loan', async code => {
  const f = fixture();
  await f.create(dispatchAdmin);
  f.row().endAt = new Date(+startAt + 17 * 86400000);
  f.row().documents = [{ id: 1 }];
  const account = (group: string, borrowing: string[], id = lender.id): OperationalActor => ({
    ...lender, id, application: Application.FLEET, permissionGroupId: 1,
    permissionGroup: { code: group, isActive: true, permissions: { borrowing } },
  });
  const owner = account('A04', ['view', 'confirm', 'cancel']);
  const reviewer = account(code, ['view', 'confirm', 'approve', 'cancel'], 7);
  for (const actor of [reviewer, account('A04', ['view']), account('A05', ['view', 'confirm']), account('A04', ['view', 'confirm'], borrower.id)]) {
    await expect(f.advance('lender_approve', actor)).rejects.toBeInstanceOf(ForbiddenException);
  }
  await expect(f.advance('cg_approve', reviewer)).rejects.toBeInstanceOf(ForbiddenException);
  await expect(f.advance('reject', owner, f.row().version, { note: ' ' })).rejects.toThrow('Nhập nội dung');
  expect((await f.service.reminders(reviewer)).items).toEqual([]);
  await f.advance('lender_approve', owner, f.row().version, { note: undefined });
  expect(f.events.at(-1).note).toBe('Chấp nhận cho mượn');
  expect(f.row().stage).toBe('PENDING_CG');
  expect((await f.service.reminders(reviewer)).items).toEqual([expect.objectContaining({
    alertType: 'BORROWING_REVIEW', targetUrl: '/doi-xe/tiep-nhan?borrowingId=1',
  })]);
  expect((await f.service.reminders(owner)).items).toEqual([]);
  expect((await f.service.reminders(account(code, ['view'], 7))).items).toEqual([]);
  await expect(f.advance('handover', owner)).rejects.toBeInstanceOf(ForbiddenException);
  await expect(f.advance('return_documents', reviewer, f.row().version, { note: '' })).rejects.toThrow('Nhập nội dung');
  await f.advance('cg_approve', reviewer, f.row().version, { note: '' });
  expect(f.events.at(-1).note).toBe('Xác nhận hồ sơ hợp lệ');
  expect((await f.service.reminders(reviewer)).items).toEqual([]);
  expect(f.row().stage).toBe('PENDING_HANDOVER');
  expect(f.events.map(event => event.action)).toEqual(['create', 'lender_approve', 'cg_approve']);
});

it('shows a pending borrowing notice only to the side that can perform the next action', async () => {
  const f = fixture(); await f.create(dispatchAdmin);
  expect((await f.service.reminders(lender)).items).toEqual([expect.objectContaining({
    title: 'Chờ bên cho mượn đồng ý · XE-11', sourceType: 'FLEET_BORROWING_REMINDER',
  })]);
  expect((await f.service.reminders(borrower)).items).toEqual([]);
  await f.advance('lender_approve', lender);
  expect((await f.service.reminders(lender)).items).toEqual([expect.objectContaining({ title: 'Chờ bàn giao · XE-11' })]);
});

it('lets a short loan proceed and only the lender confirm return and close atomically', async () => {
  const f = fixture(); await f.create(dispatchAdmin);
  await expect(f.advance('cg_approve', cg)).rejects.toBeInstanceOf(ForbiddenException);
  await expect(f.advance('lender_approve', borrower)).rejects.toBeInstanceOf(ForbiddenException);
  await expect(f.advance('lender_approve', cg)).rejects.toBeInstanceOf(ForbiddenException);
  await f.advance('lender_approve', lender);
  await expect(f.advance('cg_approve', dispatchAdmin)).rejects.toBeInstanceOf(ForbiddenException);
  await f.advance('cg_approve', cg);
  await f.advance('handover', lender);
  await expect(assertBorrowingResourceUse(f.tx, 'VEHICLE', f.asset, [20], startAt, endAt)).rejects.toBeInstanceOf(ConflictException);
  await f.advance('receive', borrower);
  await expect(assertBorrowingResourceUse(f.tx, 'VEHICLE', f.asset, [20], startAt, endAt)).rejects.toBeInstanceOf(ConflictException);
  await expect(assertBorrowingResourceUse(f.tx, 'VEHICLE', f.asset, [20], f.row().receivedAt, endAt)).resolves.toBeUndefined();
  await expect(assertBorrowingResourceUse(f.tx, 'VEHICLE', f.asset, [10], startAt, endAt)).rejects.toBeInstanceOf(ConflictException);
  await f.advance('request_return', borrower);
  await expect(assertBorrowingResourceUse(f.tx, 'VEHICLE', f.asset, [20], startAt, endAt)).rejects.toBeInstanceOf(ConflictException);
  await expect(f.advance('receive_return', borrower)).rejects.toBeInstanceOf(ForbiddenException);
  await expect(f.advance('receive_return', cg)).rejects.toBeInstanceOf(ForbiddenException);
  await f.advance('receive_return', lender);
  expect(f.row()).toMatchObject({ stage: 'COMPLETED', returnedAt: expect.any(Date), completedAt: expect.any(Date) });
  expect(f.row().returnedAt.getTime()).toBe(f.row().completedAt.getTime());
  await expect(assertBorrowingResourceUse(f.tx, 'VEHICLE', f.asset, [10], startAt, endAt)).resolves.toBeUndefined();
  expect(f.events.map(e => e.action)).toEqual(['create', 'lender_approve', 'cg_approve', 'handover', 'receive', 'request_return', 'receive_return']);
  expect(f.events[2].actorSnapshot).toMatchObject({ id: 1, application: 'FLEET', username: 'user1', actingUnitName: 'Ban quản lý KLH' });
  expect(f.events.at(-1).actorSnapshot).toMatchObject({ id: 3, actingSide: 'LENDER', actingUnitName: 'XN A' });
  expect(f.tx.operationalAuditLog.create).toHaveBeenCalledTimes(7);
  expect(f.tx.vehicle.update).not.toHaveBeenCalled();
  await expect(f.advance('receive_return', lender, 6)).rejects.toBeInstanceOf(ConflictException);
});

it('lets the lender close legacy pending-close records without granting closure to KLH management', async () => {
  const f = fixture(); await f.create();
  Object.assign(f.row(), { stage: 'PENDING_CLOSE', returnedAt: new Date() });
  await expect(f.advance('complete', cg)).rejects.toBeInstanceOf(ForbiddenException);
  await expect(f.advance('complete', borrower)).rejects.toBeInstanceOf(ForbiddenException);
  await f.advance('complete', lender);
  expect(f.row().stage).toBe('COMPLETED'); expect(f.row().completedAt).toBeTruthy();
  expect(f.events.at(-1).actorSnapshot).toMatchObject({ id: 3, actingSide: 'LENDER' });
});

it('keeps rejected history and denies cross-unit detail and creation', async () => {
  const f = fixture(); await f.create();
  await f.advance('reject', lender);
  expect(f.row().stage).toBe('REJECTED'); expect(f.events[1].note).toBeTruthy();
  await expect(f.create(lender)).rejects.toBeInstanceOf(ForbiddenException);
  f.tx.driverManagementAccessScope.findMany.mockResolvedValue([{ managementUnitId: 30, complexCode: 'SNOUL', isManagerProjection: false }]);
  f.tx.driverManagementUnit.findMany.mockResolvedValue([{ id: 30 }]);
  await expect(f.service.detail(1, borrower)).rejects.toBeInstanceOf(ForbiddenException);
});

it('refuses reservation for a conflicting loan and refuses physical return while issued work remains', async () => {
  const f = fixture(); await f.create();
  f.tx.fleetBorrowing.findFirst.mockResolvedValue({ id: 99 });
  await expect(f.advance('lender_approve', lender)).rejects.toBeInstanceOf(ConflictException);
  expect(f.row().stage).toBe('PENDING_LENDER');
  f.tx.fleetBorrowing.findFirst.mockResolvedValue(null);
  await f.advance('lender_approve', lender); await f.advance('handover', lender); await f.advance('receive', borrower); await f.advance('request_return', borrower);
  f.tx.workExecutionSegment.findFirst.mockResolvedValue({ id: 9 });
  await expect(f.advance('receive_return', lender)).rejects.toBeInstanceOf(ConflictException);
  expect(f.row().stage).toBe('RETURN_REQUESTED');
});

it('covers the entire order window and blocks overdue custody until actual return', async () => {
  const f = fixture(); await f.create();
  Object.assign(f.row(), { stage: 'BORROWED', startAt: new Date('2020-01-01'), receivedAt: new Date('2020-01-01T05:00:00Z'), endAt: new Date('2020-01-02') });
  await expect(assertBorrowingResourceUse(f.tx, 'VEHICLE', f.asset, [20], startAt, endAt)).rejects.toBeInstanceOf(ConflictException);
  await expect(assertBorrowingResourceUse(f.tx, 'VEHICLE', f.asset, [10], startAt, endAt)).rejects.toBeInstanceOf(ConflictException);
  const scope = await borrowingResourceScope(f.tx, 'VEHICLE', [10], startAt, endAt);
  expect(scope.OR[0]).toMatchObject({ AND: expect.arrayContaining([{ id: { notIn: [11] } }]) });
});

it('keeps legacy overdue custody available to daily journals and enforces the deadline on new loans', async () => {
  const f = fixture(); await f.create();
  Object.assign(f.row(), { stage: 'BORROWED', startAt: new Date('2020-01-01'), receivedAt: new Date('2020-01-01T05:00:00Z'), endAt: new Date('2020-01-02') });
  await expect(assertBorrowingResourceUse(f.tx, 'VEHICLE', f.asset, [20], startAt, endAt, undefined, 'DAILY_REPORT')).rejects.toThrow();
  delete f.row().workflow.termPolicy;
  await expect(assertBorrowingResourceUse(f.tx, 'VEHICLE', f.asset, [20], startAt, endAt, undefined, 'DAILY_REPORT')).resolves.toBeUndefined();
  await expect(assertBorrowingResourceUse(f.tx, 'VEHICLE', f.asset, [20], startAt, endAt)).rejects.toThrow();
  await expect(assertBorrowingResourceUse(f.tx, 'VEHICLE', f.asset, [10], startAt, endAt, undefined, 'DAILY_REPORT')).rejects.toThrow();
  Object.assign(f.row(), { stage: 'COMPLETED', returnedAt: new Date(endAt.getTime() + 1000) });
  await expect(assertBorrowingResourceUse(f.tx, 'VEHICLE', f.asset, [20], startAt, endAt, undefined, 'DAILY_REPORT')).resolves.toBeUndefined();
  const scope = await borrowingResourceScope(f.tx, 'VEHICLE', [20], startAt, endAt, 'DAILY_REPORT');
  expect(scope.OR[1]).toEqual({ id: { in: [11] } });
});

it('classifies exactly seven days as short and a repeat just before a full calendar month as long', () => {
  const received = new Date('2026-01-31T14:30:00+07:00');
  expect(isConsecutiveLoan(received, new Date('2026-02-28T14:29:59+07:00'))).toBe(true);
  expect(isConsecutiveLoan(received, new Date('2026-02-28T14:30:00+07:00'))).toBe(false);
  expect(isLongBorrowing(received, new Date(+received + 7 * 86400000))).toBe(false);
  expect(isLongBorrowing(received, new Date(+received + 8 * 86400000))).toBe(true);
});

it('keeps an eight-day loan blocked until returned documentation is resubmitted and approved', async () => {
  const f = fixture(); await f.create();
  Object.assign(f.row(), { endAt: new Date(+startAt + 8 * 86400000) });
  await f.advance('lender_approve', lender);
  await expect(f.advance('handover', lender)).rejects.toBeInstanceOf(ForbiddenException);
  await f.advance('return_documents');
  await expect(f.advance('cg_approve')).rejects.toBeInstanceOf(ForbiddenException);
  await expect(f.advance('resubmit_documents', borrower, undefined, { documentUrls: ['http://example.com/a'] })).rejects.toThrow('HTTPS');
  await f.advance('resubmit_documents', borrower, undefined, { documentUrls: [driveLink] });
  await f.advance('cg_approve');
  expect(f.row()).toMatchObject({ stage: 'PENDING_HANDOVER', approvedAt: expect.any(Date) });
});

it('requires evidence for an extension exceeding seven days and for returning the vehicle', async () => {
  const f = fixture(); await f.create();
  await f.advance('lender_approve', lender); await f.advance('handover', lender); await f.advance('receive', borrower);
  const extensionEndAt = new Date(+startAt + 8 * 86400000).toISOString();
  await expect(f.advance('request_extension', borrower, undefined, { extensionEndAt })).rejects.toThrow('HTTPS');
  await f.advance('request_extension', borrower, undefined, { extensionEndAt, documentUrls: [driveLink] });
  expect(f.row().endAt).toEqual(endAt);
  await f.advance('return_extension_documents');
  await expect(f.advance('approve_extension')).rejects.toBeInstanceOf(ForbiddenException);
  await f.advance('resubmit_extension_documents', borrower, undefined, { documentUrls: [driveLink] });
  await f.advance('approve_extension');
  expect(f.row().endAt.toISOString()).toBe(extensionEndAt);
  await expect(f.advance('request_return', borrower, undefined, { documentUrls: [] })).rejects.toThrow('HTTPS');
  await f.advance('request_return', borrower);
  expect(f.row().workflow.returnDocumentIds).toEqual([10]);
});

it('requires separate Drive evidence for a repeat borrowing', async () => {
  const f = fixture();
  f.tx.fleetBorrowing.findFirst.mockResolvedValueOnce({ receivedAt: new Date(Date.now() - 86400000) });
  await expect(f.create()).rejects.toThrow('biên bản bàn giao');
  expect(f.tx.fleetBorrowing.create).not.toHaveBeenCalled();
});

it('requires a condition at delivery and records extension request/approval without changing the allocated unit', async () => {
  const f = fixture(); await f.create(); await f.advance('lender_approve', lender); await f.advance('cg_approve');
  await expect(f.service.advance(1, { action: 'handover', expectedVersion: f.row().version, note: 'Giao xe' }, lender)).rejects.toThrow('hiện trạng');
  await f.advance('handover', lender); await f.advance('receive', borrower);
  const extensionEndAt = new Date(endAt.getTime() + 86400000).toISOString();
  await f.advance('request_extension', borrower, f.row().version, { extensionEndAt });
  expect(f.row().endAt.toISOString()).toBe(endAt.toISOString());
  await expect(f.advance('approve_extension', borrower)).rejects.toThrow();
  await f.advance('approve_extension');
  expect(f.row().endAt.toISOString()).toBe(extensionEndAt);
  expect(f.row().workflow.extension.approved).toBe(true);
  expect(f.tx.vehicle.update).not.toHaveBeenCalled();
});

it('prevents return closure until the borrower explains and CG records responsibility and resolution', async () => {
  const f = fixture(); await f.create(); await f.advance('lender_approve', lender); await f.advance('cg_approve');
  await f.advance('handover', lender); await f.advance('receive', borrower);
  await f.advance('request_return', borrower, f.row().version, { condition: { ...condition, description: 'Thiếu phụ kiện', accessories: 'Thiếu một dụng cụ' }, hasDiscrepancy: true });
  await expect(f.advance('receive_return', lender)).rejects.toThrow();
  await expect(f.advance('resolve_discrepancy')).rejects.toThrow();
  await f.advance('explain_discrepancy', borrower);
  await expect(f.advance('resolve_discrepancy')).rejects.toThrow('trách nhiệm');
  await f.advance('resolve_discrepancy', cg, f.row().version, { responsibility: 'XN mượn', resolution: 'Đã bổ sung phụ kiện' });
  await f.advance('receive_return', lender);
  expect(f.row().stage).toBe('COMPLETED');
  expect(f.row().workflow.discrepancy.resolvedAt).toBeTruthy();
  expect(f.events.map(e => e.action)).toContain('explain_discrepancy');
});

it('rejects extension conflicts, stale versions and extension requests after the deadline', async () => {
  const f = fixture(); await f.create(); await f.advance('lender_approve', lender); await f.advance('cg_approve');
  await f.advance('handover', lender); await f.advance('receive', borrower);
  const version = f.row().version;
  await f.advance('request_extension', borrower, version, { extensionEndAt: new Date(endAt.getTime()+86400000).toISOString() });
  await expect(f.advance('approve_extension',cg,version)).rejects.toBeInstanceOf(ConflictException);
  f.tx.fleetBorrowing.findFirst.mockResolvedValue({id:99});
  await expect(f.advance('approve_extension')).rejects.toThrow('trùng');
  expect(f.row().endAt.toISOString()).toBe(endAt.toISOString());
  expect(f.row().workflow.extension.decidedAt).toBeUndefined();
  f.tx.fleetBorrowing.findFirst.mockResolvedValue(null);
  await f.advance('reject_extension');
  expect(f.row().endAt.toISOString()).toBe(endAt.toISOString());
  Object.assign(f.row(),{endAt:new Date(Date.now()-1000)});
  await expect(f.advance('request_extension',borrower,f.row().version,{extensionEndAt:endAt.toISOString()})).rejects.toBeInstanceOf(ForbiddenException);
});

it('keeps immutable before/after workflow values in the extension audit', async () => {
  const f=fixture();await f.create();await f.advance('lender_approve',lender);await f.advance('cg_approve');await f.advance('handover',lender);await f.advance('receive',borrower);
  await f.advance('request_extension',borrower,f.row().version,{extensionEndAt:new Date(endAt.getTime()+86400000).toISOString()});
  await f.advance('approve_extension');
  const audit=f.tx.operationalAuditLog.create.mock.calls.at(-1)[0].data;
  expect(audit.oldValue.workflow.extension.decidedAt).toBeUndefined();
  expect(audit.newValue.workflow.extension.approved).toBe(true);
  expect(audit.oldValue.endAt).not.toEqual(audit.newValue.endAt);
});

it('validates duplicate assets, dates and required rejection notes before writing', async () => {
  const f = fixture();
  await expect(f.create(borrower, [{ assetType: 'VEHICLE', assetId: 11 }, { assetType: 'VEHICLE', assetId: 11 }])).rejects.toThrow('trùng');
  expect(f.tx.fleetBorrowing.create).not.toHaveBeenCalled();
  await f.create();
  await expect(f.service.advance(1, { action: 'reject', expectedVersion: 1, note: ' ' }, lender)).rejects.toThrow('lý do');
});

it('rejects a new borrowing without files and links every uploaded document to the borrowing', async () => {
  const f = fixture();
  const dto = { fromUnitId: 10, toUnitId: 20, assets: [{ assetType: 'VEHICLE' as const, assetId: 11 }], startAt: startAt.toISOString(), endAt: endAt.toISOString(), purpose: 'Thi công', reason: 'Thiếu xe' };
  await expect(f.service.create(dto, borrower)).rejects.toThrow('đính kèm từ 1 đến 5 tệp');
  expect(f.tx.fleetBorrowing.create).not.toHaveBeenCalled();
  await f.create();
  expect(f.tx.fleetDocument.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ uploaderId: borrower.id, uploaderName: 'Người 4' }) }));
  expect(f.row().documents).toEqual({ connect: [{ id: 9 }, { id: 10 }] });
});

it('rejects an empty file, too many files and a batch above the total size limit', () => {
  const file = (length: number) => ({ buffer: { length } }) as Express.Multer.File;
  const mib = 1024 * 1024;
  expect(() => requireFleetFiles([file(0)])).toThrow('Mỗi tệp');
  expect(() => requireFleetFiles(Array.from({ length: 6 }, () => file(1)))).toThrow('1 đến 5');
  expect(() => requireFleetFiles([file(10 * mib), file(10 * mib), file(6 * mib)])).toThrow('25 MB');
  expect(() => requireFleetFiles([file(10 * mib), file(10 * mib), file(5 * mib)])).not.toThrow();
});
