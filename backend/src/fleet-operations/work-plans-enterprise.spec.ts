import { Role, Unit } from '@prisma/client';
import { WorkPlansService } from './work-plans.service';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/management-scope';

jest.mock('../common/utils/management-scope', () => ({ scopedManagementUnitIds: jest.fn(), assertManagementUnitAccess: jest.fn() }));

const admin = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
const plan = { id: 1, createdById: 2, extractionStatus: 'DRAFT', version: 1, managementUnitId: 8, requestingUnitId: 8, requestingEnterpriseId: null, title: 'Kế hoạch CGLĐ' };
const headEmployee = { id: 41, status: 'Đang làm việc' };
const planner = { id: 2, employeeRecordId: 42, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroup: { code: 'A05', isActive: true, permissions: { workPlans: ['view', 'create', 'edit'] } } };
const head = { ...planner, id: 3, employeeRecordId: headEmployee.id, permissionGroup: { ...planner.permissionGroup, code: 'A04' } };
const body = { clientRequestId: '25fef37b-7c03-401d-bae2-a1d05eed9b8f', title: plan.title, managementUnitId: '8', mode: 'manual' };
const item = { key: body.clientRequestId, title: 'Ủi đường', workLocation: 'Lô 1', workLocationId: 'plot-1', outputUnit: 'Km', targetQuantity: 13.75, startDate: '2026-11-01', expectedEndDate: '2026-12-01', jobId: 'UI-DUONG', notes: 'Ưu tiên đoạn đầu' };
const unit = { id: 8, name: 'XN Chuối DP1', level: 'TEAM', status: 'ACTIVE', complexCode: 'KOUN_MOM', responsibleEmployee: headEmployee, personnelHistory: [] };

function setup() {
  const db = {
    catalogItem: { findMany: jest.fn().mockImplementation(({ where }) => Promise.resolve(where.type === 'DISPATCH_JOB_ITEM' ? [{ id: item.jobId, code: 'CV01', name: item.title, metadataJson: { targetUnit: 'Km' } }] : [
      { id: 'KM', code: 'KOUN_MOM', name: 'Koun Mom', type: 'COMPLEX', status: 'HOAT_DONG', metadataJson: {} },
      { id: 'DP1', code: 'DP1', name: 'Xí nghiệp Chuối DP1', type: 'ENTERPRISE', status: 'HOAT_DONG', metadataJson: { organizationParentId: 'KM' } },
      { id: 'DP2', code: 'DP2', name: 'Xí nghiệp Chuối DP2', type: 'ENTERPRISE', status: 'HOAT_DONG', metadataJson: { organizationParentId: 'KM' } },
      { id: 'farm-1', code: 'NT-1', name: 'Nông trường 1', type: 'FARM', status: 'HOAT_DONG', metadataJson: { organizationParentId: 'DP1' } },
      { id: 'farm-2', code: 'NT-2', name: 'Nông trường 2', type: 'FARM', status: 'HOAT_DONG', metadataJson: { organizationParentId: 'DP2' } },
      { id: 'plot-1', code: 'LO-1', name: 'Lô 1', type: 'PLOT', status: 'HOAT_DONG', metadataJson: { organizationParentId: 'farm-1' } },
      { id: 'plot-2', code: 'LO-1', name: 'Lô 1', type: 'PLOT', status: 'HOAT_DONG', metadataJson: { organizationParentId: 'farm-2' } },
      { id: 'parcel-1', code: 'TH-1', name: 'Thửa 1', type: 'LAND_PARCEL', status: 'HOAT_DONG', metadataJson: { organizationParentId: 'plot-1' } },
      { id: 'parcel-2', code: 'TH-2', name: 'Thửa cũ', type: 'LAND_PARCEL', status: 'TAM_DUNG', metadataJson: { organizationParentId: 'plot-1' } },
      { id: 'parcel-3', code: 'TH-3', name: 'Thửa không rõ xí nghiệp', type: 'LAND_PARCEL', status: 'HOAT_DONG', parentCode: 'LO-1' },
    ])) },
    operationalLocation: { findMany: jest.fn().mockResolvedValue([]) },
    workLocationProposal: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(null) },
    driverManagementUnit: { findMany: jest.fn().mockResolvedValue([unit]), findUnique: jest.fn().mockResolvedValue(unit), findUniqueOrThrow: jest.fn().mockResolvedValue(unit) },
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ managementUnitId: 9 }]) },
    employeeRecord: { findUnique: jest.fn().mockImplementation(({ where }) => Promise.resolve({
      complex: unit.complexCode, status: headEmployee.status, softwareRole: where.id === headEmployee.id ? 'A04' : 'A05',
      responsibleUnits: [unit], responsibilityHistory: [{ managementUnit: unit }],
    })) },
    user: { findFirst: jest.fn().mockResolvedValue(head) },
    fleetWorkPlan: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockImplementation(({ data }) => ({ id: 1, ...data })), update: jest.fn().mockImplementation(({ data }) => ({ ...plan, ...data })) },
    fleetWorkBatch: { findMany: jest.fn(), create: jest.fn().mockResolvedValue({ id: 9 }) },
    alertEvent: { create: jest.fn(), updateMany: jest.fn() },
    operationalAuditLog: { create: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
    $queryRaw: jest.fn(), $transaction: jest.fn(),
  };
  db.$transaction.mockImplementation(fn => fn(db));
  jest.mocked(assertManagementUnitAccess).mockResolvedValue(unit as never);
  jest.mocked(scopedManagementUnitIds).mockImplementation(async (_, actor) => actor.role === Role.SUPER_ADMIN ? null : [8]);
  return { db, service: new WorkPlansService(db as never) };
}

it('allows A05 to create a plan in the assigned CGLĐ unit without an enterprise, and saves its typed rows', async () => {
  const { db, service } = setup();
  expect((await service.context(planner)).planningUnits.map(row => row.name)).toEqual(['XN Chuối DP1']);
  await expect(service.upload({ ...body, itemsJson: JSON.stringify([item]) }, undefined, planner)).resolves.toMatchObject({ requestingUnitId: 8, managementUnitId: 8, extractionStatus: 'DRAFT', itemsJson: [item] });
  await expect(service.upload({ ...body, managementUnitId: '9' }, undefined, planner)).rejects.toThrow('ngoài phạm vi');
  expect(db.fleetWorkPlan.create).toHaveBeenCalledTimes(1);
});

it('restricts linked locations and requires consent for unknown free text', async () => {
  const { db, service } = setup();
  const save = (changes: Partial<typeof item>) => service.upload({ ...body, itemsJson: JSON.stringify([{ ...item, ...changes }]) }, undefined, planner);
  await expect(service.locations(8, planner)).resolves.toEqual([
    expect.objectContaining({ id: 'plot-1', label: 'Lô 01' }), expect.objectContaining({ id: 'parcel-1', label: 'Lô 01 Thửa 01' }),
  ]);
  await expect(save({ jobId: '' })).rejects.toThrow('chọn công việc hợp lệ');
  await expect(save({ title: 'Tên tự nhập' })).rejects.toThrow('tên trong danh mục');
  await expect(save({ workLocationId: 'plot-2' })).rejects.toThrow('không thuộc đơn vị');
  await expect(save({ workLocation: 'Vị trí tự nhập' })).rejects.toThrow('không thuộc đơn vị');
  await expect(save({ workLocation: 'Vị trí tự nhập', workLocationId: undefined })).rejects.toThrow('Đề xuất thêm mới');
  db.fleetWorkPlan.findUnique.mockResolvedValue(plan);
  await expect(service.saveItems(1, { expectedVersion: 1, items: [{ ...item, workLocationId: 'parcel-2' }] }, planner)).rejects.toThrow('không thuộc đơn vị');
  expect(db.fleetWorkPlan.update).not.toHaveBeenCalled();
});

it('withdraws draft, location and import access as soon as a planner leaves the unit', async () => {
  const { db, service } = setup();
  db.fleetWorkPlan.findUnique.mockResolvedValue(plan);
  await expect(service.detail(1, planner)).resolves.toMatchObject({ canEditDraft: true });
  db.employeeRecord.findUnique.mockResolvedValue({ complex: unit.complexCode, status: headEmployee.status, softwareRole: 'A05', responsibilityHistory: [] });
  await expect(service.locations(8, planner)).rejects.toThrow('ngoài phạm vi');
  await expect(service.template(8, planner)).rejects.toThrow('ngoài phạm vi');
  await expect(service.preview(undefined, planner)).rejects.toThrow('Chưa được phân công');
  await expect(service.saveItems(1, { expectedVersion: 1, items: [item] }, planner, true)).rejects.toThrow('không thuộc');
  expect(db.fleetWorkPlan.update).not.toHaveBeenCalled();
  expect(db.driverManagementAccessScope.findMany).not.toHaveBeenCalled();
});

it('requires the assignment to be granted, the correct file mode and permission', async () => {
  const { db, service } = setup();
  await expect(service.upload({ ...body, mode: 'file' }, undefined, admin)).rejects.toThrow('Excel .xlsx');
  await expect(service.upload({ ...body, sourceUrl: 'https://drive.google.com/' }, undefined, admin)).rejects.toThrow('Excel .xlsx');
  await expect(service.upload(body, undefined, { ...planner, permissionGroup: { ...planner.permissionGroup, permissions: { workPlans: ['view'] } } })).rejects.toThrow('Chưa được cấp quyền');
  db.employeeRecord.findUnique.mockResolvedValue(null);
  await expect(service.upload(body, undefined, planner)).rejects.toThrow('ngoài phạm vi');
});

it('requires catalog selection before submission and notifies the head once per version', async () => {
  const { db, service } = setup();
  db.fleetWorkPlan.findUnique.mockResolvedValue(plan);
  const draft = { expectedVersion: 1, items: [item] };
  await expect(service.saveItems(1, { ...draft, items: [{ ...item, jobId: '' }] }, planner, true)).rejects.toThrow();
  await expect(service.saveItems(1, draft, planner, true)).resolves.toMatchObject({ extractionStatus: 'SUBMITTED' });
  expect(db.alertEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ managementUnitId: 8, metadataJson: { planId: 1, recipientId: head.id } }) }));
  db.fleetWorkPlan.findUnique.mockResolvedValue({ ...plan, extractionStatus: 'SUBMITTED', version: 2, itemsJson: [item] });
  await expect(service.saveItems(1, draft, planner, true)).resolves.toMatchObject({ version: 2 });
  await expect(service.saveItems(1, { ...draft, expectedVersion: 2 }, planner, true)).rejects.toThrow('đã gửi');
  expect(db.alertEvent.create).toHaveBeenCalledTimes(1);
});

it('rejects running an empty plan without changing status or sending a notification', async () => {
  const { db, service } = setup();
  db.fleetWorkPlan.findUnique.mockResolvedValue({ ...plan, itemsJson: [] });
  await expect(service.saveItems(plan.id, { expectedVersion: 1, items: [] }, planner, true))
    .rejects.toThrow('Kế hoạch cần có từ 1 đến 200 hạng mục.');
  expect(db.fleetWorkPlan.update).not.toHaveBeenCalled();
  expect(db.alertEvent.create).not.toHaveBeenCalled();
  expect(db.fleetWorkBatch.create).not.toHaveBeenCalled();
  expect(db.operationalAuditLog.create).not.toHaveBeenCalled();
});

it('allows only the designated head to return or approve submitted items', async () => {
  const { db, service } = setup();
  db.fleetWorkPlan.findUnique.mockResolvedValue({ ...plan, extractionStatus: 'SUBMITTED', itemsJson: [item] });
  const dto = { expectedVersion: 1, items: [{ ...item, notes: 'Thay đổi khi duyệt' }] };
  await expect(service.review(1, dto, planner)).rejects.toThrow('Chỉ Trưởng cơ giới');
  await expect(service.review(1, dto, admin)).rejects.toThrow('Chỉ Trưởng cơ giới');
  await expect(service.returnForEdit(1, { expectedVersion: 1, reason: ' ' }, head)).rejects.toThrow('Nhập lý do');
  await expect(service.returnForEdit(1, { expectedVersion: 1, reason: 'Sai vị trí' }, head)).resolves.toMatchObject({ extractionStatus: 'DRAFT', reviewNotes: 'Sai vị trí' });
  expect(db.fleetWorkBatch.create).not.toHaveBeenCalled();
  await expect(service.review(1, dto, head)).resolves.toMatchObject({ extractionStatus: 'READY' });
  expect(db.fleetWorkBatch.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ notes: item.notes, managementUnitId: 8 }) }));
  db.fleetWorkPlan.findUnique.mockResolvedValue(plan);
  await expect(service.review(1, dto, head)).rejects.toThrow('Không tìm thấy');
  await expect(service.review(1, dto, planner)).rejects.toThrow('Chỉ Trưởng cơ giới');
  db.fleetWorkPlan.findUnique.mockResolvedValue({ ...plan, extractionStatus: 'READY' });
  await expect(service.review(1, dto, head)).rejects.toThrow('không còn chờ xác nhận');
});

it('keeps the draft and its source private even from other users in scope', async () => {
  const { db, service } = setup();
  db.fleetWorkPlan.findUnique.mockResolvedValue(plan);
  await expect(service.detail(1, planner)).resolves.toMatchObject({ canEditDraft: true });
  await expect(service.detail(1, head)).rejects.toThrow('Không tìm thấy');
  await expect(service.source(1, head)).rejects.toThrow('Không tìm thấy');
  await expect(service.saveItems(1, { expectedVersion: 1, items: [item] }, head)).rejects.toThrow('Không tìm thấy');
});

it('preserves access to legacy enterprise sources without exposing their storage path in detail', async () => {
  const { db, service } = setup();
  db.fleetWorkPlan.findUnique.mockResolvedValue({ ...plan, requestingEnterpriseId: 'DP1', extractionStatus: 'SUBMITTED', managementUnitId: 9, sourceFilePath: 'internal-file' });
  const detail = await service.detail(1, { ...planner, permissionGroup: { ...planner.permissionGroup, code: 'A03' }, enterpriseId: 'DP1' });
  await expect(service.detail(1, { ...planner, enterpriseId: 'DP1' })).rejects.toThrow('không thuộc');
  expect(detail).not.toHaveProperty('sourceFilePath');
  await expect(service.detail(1, planner)).rejects.toThrow('không thuộc');
});

it('completes a plan when each batch reaches its own target and its work is approved', async () => {
  const { db, service } = setup();
  const reportDate = new Date('2026-12-09T00:00:00Z');
  const schedules = [{ startAt: reportDate, endAt: new Date('2026-12-09T09:00:00Z'), reportable: true }];
  const report = { status: 'ACCEPTED', confirmedById: 1, reportDate, valuesJson: { actualOutput: 6 } };
  const first = { id: 8, targetQuantity: 10, assignments: [{ schedules, dailyReports: [{ ...report, valuesJson: { actualOutput: 15 } }] }] };
  const second = { id: 9, targetQuantity: 10, assignments: [{ schedules, dailyReports: [report] }] };
  db.fleetWorkPlan.findUnique.mockResolvedValue({ ...plan, extractionStatus: 'READY', batches: [{ id: first.id }, { id: second.id }] });
  db.fleetWorkBatch.findMany.mockResolvedValue([first, second]);
  expect((await service.detail(plan.id, admin)).displayStatus).toBe('WORK_CREATED');
  report.valuesJson.actualOutput = 10;
  expect(await service.detail(plan.id, admin)).toMatchObject({
    displayStatus: 'COMPLETED',
    batches: [{ acceptedQuantity: 15, displayStatus: 'COMPLETED' }, { acceptedQuantity: 10, displayStatus: 'COMPLETED' }],
  });
  report.status = 'SUBMITTED_ON_TIME';
  expect((await service.detail(plan.id, admin)).displayStatus).toBe('WORK_CREATED');
});

it('returns the latest plan editor from matching update history without using the creator', async () => {
  const { db, service } = setup();
  db.fleetWorkPlan.findUnique.mockResolvedValue({ ...plan, extractionStatus: 'SUBMITTED', batches: [] });
  const createdAt = new Date('2026-12-11T02:00:00Z');
  db.operationalAuditLog.findMany.mockResolvedValue([
    { newValue: { planId: 1 }, createdAt, actor: { fullName: 'Người sửa gần nhất' } },
    { newValue: { planId: 1 }, createdAt: new Date('2026-12-10'), actor: { fullName: 'Người sửa trước' } },
  ]);
  expect(await service.detail(1, admin)).toMatchObject({ updatedBy: { fullName: 'Người sửa gần nhất' }, lastEditedAt: createdAt });
  expect(db.operationalAuditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ entityType: 'PRODUCTION_PLAN', OR: [{ newValue: { path: '$.planId', equals: 1 } }] }),
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  }));
  db.operationalAuditLog.findMany.mockResolvedValue([]);
  expect(await service.detail(1, admin)).toMatchObject({ updatedBy: null, lastEditedAt: null });
});

it('adds unit-scoped reference sheets and excludes unknown units before loading catalogs', async () => {
  const { db, service } = setup();
  await expect(service.template(undefined, planner)).rejects.toThrow('Chọn xí nghiệp');
  expect(db.catalogItem.findMany).not.toHaveBeenCalled();
  const { Workbook } = await import('exceljs');
  const book = new Workbook(); await book.xlsx.load(await service.template(8, planner) as never);
  expect(book.worksheets.map(sheet => sheet.name)).toEqual(['Kế hoạch', 'Hạng mục công việc', 'Vị trí']);
  expect(book.getWorksheet('Vị trí')!.getColumn(1).values).toContain('Lô 01 1');
  expect(book.getWorksheet('Vị trí')!.getColumn(1).values).not.toContain('LO-1 · Lô 01 · Nông trường 1');
  expect(book.getWorksheet('Vị trí')!.getColumn(2).hidden).toBe(true);
  expect(book.getWorksheet('Vị trí')!.getColumn(2).values).toContain('LO-1');
  expect(book.getWorksheet('Vị trí')!.getColumn(2).values).not.toContain('TH-2');
  await expect(service.template(9, planner)).rejects.toThrow('ngoài phạm vi');
});

it('saves Excel rows without storing the workbook, recognizes retries and keeps legacy downloads', async () => {
  const { db, service } = setup();
  const XLSX = await import('xlsx');
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ['STT', 'Hạng mục công việc', 'Vị trí', 'ĐVT', 'Khối lượng', 'Thời gian bắt đầu', 'Thời gian hoàn thành', 'Ghi chú diễn giải'],
    [1, item.title, item.workLocation, 'Km', 13.75, '01/11/2026', '01/12/2026', item.notes],
  ]), 'Kế hoạch');
  const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
  const file = { buffer, originalname: 'Kế hoạch.xlsx', size: buffer.length } as Express.Multer.File;
  const input = { ...body, mode: 'file', itemsJson: JSON.stringify([item]) };
  const write = jest.spyOn(require('fs/promises'), 'writeFile').mockResolvedValue(undefined);
  try {
    const saved = await service.upload(input, file, planner);
    expect(saved).toMatchObject({ sourceFilePath: null, sourceFileName: file.originalname, itemsJson: [item] });
    expect(write).not.toHaveBeenCalled();
    db.fleetWorkPlan.findUnique.mockResolvedValue(saved);
    await expect(service.upload(input, file, planner)).resolves.toEqual(saved);
    expect(db.fleetWorkPlan.create).toHaveBeenCalledTimes(1);
    await expect(service.upload(body, undefined, planner)).rejects.toThrow('Mã yêu cầu');
    await expect(service.detail(1, planner)).resolves.toMatchObject({ manualEntry: false, hasSourceFile: false });
    await expect(service.source(1, planner)).rejects.toThrow('không có file nguồn');
    db.fleetWorkPlan.findUnique.mockResolvedValue({ ...saved, sourceFilePath: body.clientRequestId + '.xlsx' });
    await expect(service.detail(1, planner)).resolves.toMatchObject({ hasSourceFile: true });
    await expect(service.source(1, planner)).resolves.toMatchObject({ name: file.originalname });
  } finally { write.mockRestore(); }
});
