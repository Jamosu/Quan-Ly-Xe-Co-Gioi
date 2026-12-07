import { Role, Unit } from '@prisma/client';
import { WorkPlansService } from './work-plans.service';
import { scopedManagementUnitIds } from '../common/utils/management-scope';

jest.mock('../common/utils/management-scope', () => ({ scopedManagementUnitIds: jest.fn(), assertManagementUnitAccess: jest.fn() }));

const admin = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
const plan = { id: 1, extractionStatus: 'DRAFT', version: 1, managementUnitId: 8, requestingUnitId: 8, requestingEnterpriseId: null, title: 'Kế hoạch CGLĐ' };
const headEmployee = { id: 41, status: 'Đang làm việc' };
const planner = { id: 2, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroup: { code: 'A05', isActive: true, permissions: { workPlans: ['view', 'create', 'edit'] } } };
const head = { ...planner, id: 3, employeeRecordId: headEmployee.id, permissionGroup: { ...planner.permissionGroup, code: 'A04' } };
const body = { clientRequestId: '25fef37b-7c03-401d-bae2-a1d05eed9b8f', title: plan.title, managementUnitId: '8', mode: 'manual' };
const item = { key: body.clientRequestId, title: 'Ủi đường', workLocation: '17.5', outputUnit: 'Km', targetQuantity: 13.75, startDate: '2026-11-01', expectedEndDate: '2026-12-01', jobId: 'UI-DUONG', notes: 'Ưu tiên đoạn đầu' };
const unit = { id: 8, name: 'CGLĐ DP', level: 'TEAM', status: 'ACTIVE', complexCode: 'KOUN_MOM', responsibleEmployee: headEmployee, personnelHistory: [] };

function setup() {
  const db = {
    catalogItem: { findMany: jest.fn().mockImplementation(({ where }) => Promise.resolve(where.type === 'DISPATCH_JOB_ITEM' ? [{ id: item.jobId }] : [
      { id: 'KM', code: 'KOUN_MOM', name: 'Koun Mom', type: 'COMPLEX', metadataJson: {} },
      { id: 'DP1', code: 'DP1', name: 'Xí nghiệp DP1', type: 'ENTERPRISE', metadataJson: { organizationParentId: 'KM' } },
    ])) },
    driverManagementUnit: { findMany: jest.fn().mockResolvedValue([unit]), findUnique: jest.fn().mockResolvedValue(unit), findUniqueOrThrow: jest.fn().mockResolvedValue(unit) },
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ managementUnitId: 8 }]) },
    user: { findFirst: jest.fn().mockResolvedValue(head) },
    fleetWorkPlan: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockImplementation(({ data }) => ({ id: 1, ...data })), update: jest.fn().mockImplementation(({ data }) => ({ ...plan, ...data })) },
    fleetWorkBatch: { findMany: jest.fn(), create: jest.fn().mockResolvedValue({ id: 9 }) },
    alertEvent: { create: jest.fn(), updateMany: jest.fn() },
    operationalAuditLog: { create: jest.fn() },
    $queryRaw: jest.fn(), $transaction: jest.fn(),
  };
  db.$transaction.mockImplementation(fn => fn(db));
  jest.mocked(scopedManagementUnitIds).mockImplementation(async (_, actor) => actor.role === Role.SUPER_ADMIN ? null : [8]);
  return { db, service: new WorkPlansService(db as never) };
}

it('allows A05 to create a plan in the assigned CGLĐ unit without an enterprise, and saves its typed rows', async () => {
  const { db, service } = setup();
  expect((await service.context(planner)).planningUnits.map(row => row.name)).toEqual(['CGLĐ DP']);
  await expect(service.upload({ ...body, itemsJson: JSON.stringify([item]) }, undefined, planner)).resolves.toMatchObject({ requestingUnitId: 8, managementUnitId: 8, extractionStatus: 'DRAFT', itemsJson: [item] });
  await expect(service.upload({ ...body, managementUnitId: '9' }, undefined, planner)).rejects.toThrow('ngoài phạm vi');
  expect(db.fleetWorkPlan.create).toHaveBeenCalledTimes(1);
});

it('requires the assignment to be granted, the correct file mode and permission', async () => {
  const { db, service } = setup();
  await expect(service.upload({ ...body, mode: 'file' }, undefined, admin)).rejects.toThrow('Excel .xlsx');
  await expect(service.upload({ ...body, sourceUrl: 'https://drive.google.com/' }, undefined, admin)).rejects.toThrow('Excel .xlsx');
  await expect(service.upload(body, undefined, { ...planner, permissionGroup: { ...planner.permissionGroup, permissions: { workPlans: ['view'] } } })).rejects.toThrow('Chưa được cấp quyền');
  db.driverManagementAccessScope.findMany.mockResolvedValue([]);
  await expect(service.upload(body, undefined, planner)).rejects.toThrow('ngoài phạm vi');
});

it('sends once to the current mechanical head and saves lines awaiting catalog selection', async () => {
  const { db, service } = setup();
  db.fleetWorkPlan.findUnique.mockResolvedValue(plan);
  const draft = { expectedVersion: 1, items: [{ ...item, jobId: '' }] };
  await expect(service.saveItems(1, draft, planner, true)).resolves.toMatchObject({ extractionStatus: 'SUBMITTED' });
  expect(db.alertEvent.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ managementUnitId: 8, metadataJson: { planId: 1, recipientId: head.id } }) }));
  db.fleetWorkPlan.findUnique.mockResolvedValue({ ...plan, extractionStatus: 'SUBMITTED', version: 2 });
  await expect(service.saveItems(1, { ...draft, expectedVersion: 2 }, planner, true)).rejects.toThrow('đã gửi');
  expect(db.alertEvent.create).toHaveBeenCalledTimes(1);
});

it('lets the designated head review a submitted plan and permits direct handoff only with assignment rights', async () => {
  const { db, service } = setup();
  db.fleetWorkPlan.findUnique.mockResolvedValue({ ...plan, extractionStatus: 'SUBMITTED' });
  const dto = { expectedVersion: 1, items: [item] };
  await expect(service.review(1, dto, planner)).rejects.toThrow('Chưa được cấp quyền');
  await expect(service.review(1, dto, head)).resolves.toMatchObject({ extractionStatus: 'READY' });
  expect(db.fleetWorkBatch.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ notes: item.notes, managementUnitId: 8 }) }));
  db.fleetWorkPlan.findUnique.mockResolvedValue(plan);
  await expect(service.review(1, dto, { ...planner, permissionGroup: { ...planner.permissionGroup, permissions: { ...planner.permissionGroup.permissions, workAssignments: ['view', 'create'] } } })).resolves.toMatchObject({ extractionStatus: 'READY' });
  db.fleetWorkPlan.findUnique.mockResolvedValue({ ...plan, extractionStatus: 'READY' });
  await expect(service.review(1, dto, admin)).rejects.toThrow('đã tạo đợt');
});

it('preserves access to legacy enterprise sources without exposing their storage path in detail', async () => {
  const { db, service } = setup();
  db.fleetWorkPlan.findUnique.mockResolvedValue({ ...plan, requestingEnterpriseId: 'DP1', managementUnitId: 9, sourceFilePath: 'internal-file' });
  const detail = await service.detail(1, { ...planner, enterpriseId: 'DP1' });
  expect(detail).not.toHaveProperty('sourceFilePath');
  await expect(service.detail(1, planner)).rejects.toThrow('không thuộc');
});

it('completes a plan only when every closed batch reaches its own target and its work is approved', async () => {
  const { db, service } = setup();
  db.fleetWorkPlan.findUnique.mockResolvedValue({ ...plan, extractionStatus: 'READY' });
  const reportDate = new Date('2026-11-16');
  const closedAt = new Date('2026-11-17');
  const schedules = [{ startAt: new Date('2026-11-16T06:00:00+07:00'), endAt: new Date('2026-11-16T10:00:00+07:00'), reportable: true }];
  const first = { planId: plan.id, closedAt, targetQuantity: 4, assignments: [{ schedules,
    dailyReports: [{ status: 'ACCEPTED', confirmedById: 1, reportDate, valuesJson: { actualOutput: 8 } }] }] };
  const second = { planId: plan.id, closedAt, targetQuantity: 10, assignments: [{ schedules,
    dailyReports: [{ status: 'ACCEPTED', confirmedById: 1, reportDate, valuesJson: { actualOutput: 6 } }] }] };
  db.fleetWorkBatch.findMany.mockResolvedValue([first, second]);
  expect((await service.detail(plan.id, admin)).displayStatus).toBe('WORK_CREATED');
  second.assignments[0].dailyReports[0].valuesJson.actualOutput = 10;
  db.fleetWorkBatch.findMany.mockResolvedValue([first, { ...second, closedAt: null }]);
  expect((await service.detail(plan.id, admin)).displayStatus).toBe('WORK_CREATED');
  db.fleetWorkBatch.findMany.mockResolvedValue([first, second]);
  expect((await service.detail(plan.id, admin)).displayStatus).toBe('COMPLETED');
  second.assignments[0].dailyReports[0].status = 'SUBMITTED_ON_TIME';
  expect((await service.detail(plan.id, admin)).displayStatus).toBe('WORK_CREATED');
});
