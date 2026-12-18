import { Application, Role, Unit, WorkOrderCategory } from '@prisma/client';
import { WorkOrdersService } from './work-orders.service';
import { scopedManagementUnitIds, assertManagementUnitAccess } from '../common/utils/management-scope';
import { UnitDispatchController } from './unit-dispatch.controller';
import { validate } from 'class-validator';
import { PrepareWorkOrderDto } from './dto/prepare-work-order.dto';
const actor = { id: 4, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, application: Application.UNIT_DISPATCH };
const admin = { ...actor, role: Role.SUPER_ADMIN };
function database() {
  const db: any = {
    driverManagementUnit: { findUnique: jest.fn().mockResolvedValue({ id: 7, code: 'TEAM7', name: 'Đội 7', status: 'ACTIVE', complexCode: 'KOUN_MOM' }), findMany: jest.fn().mockResolvedValue([{ id: 7, parentId: null, complexCode: 'KOUN_MOM' }]) },
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ managementUnitId: 7, complexCode: 'KOUN_MOM', isManagerProjection: false }]) },
    catalogItem: { findFirst: jest.fn().mockResolvedValue({ code: 'KOUN_MOM' }), findUnique: jest.fn().mockResolvedValue({ id: 'group', code: 'SXNN', name: 'Sản xuất nông nghiệp', type: 'DISPATCH_JOB_GROUP', status: 'HOAT_DONG' }) },
    operationalWorkOrder: { findUnique: jest.fn(), update: jest.fn(), findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
    dispatchCatalogSuggestion: { upsert: jest.fn(), findUnique: jest.fn(), update: jest.fn() },
    operationalAuditLog: { create: jest.fn() }, $queryRaw: jest.fn(),
  };
  db.$transaction = (fn: (tx: unknown) => unknown) => fn(db);
  return db;
}
const dto = () => ({ category: WorkOrderCategory.UNIT_DISPATCH, managementUnitId: 7, jobGroupId: 'group', jobName: 'Công việc phát sinh', targetQuantity: 10, targetUnit: 'm3', unit: Unit.SNOUL, complexCode: 'SNOUL', enterpriseCode: 'untrusted', plannedStartAt: new Date('2026-11-01T00:00:00Z'), plannedEndAt: new Date('2026-11-01T08:00:00Z') });
describe('MCV preparation and scopes', () => {
  it('rejects oversized free-text cells as validation errors before database writes', async () => {
    const input = Object.assign(new PrepareWorkOrderDto(), { ...dto(), jobName: 'x'.repeat(192) });
    expect((await validate(input)).find(error => error.property === 'jobName')?.constraints).toHaveProperty('maxLength');
  });
  it('accepts free text and derives authoritative unit data rather than trusting the payload', async () => {
    const db = database(), service = new WorkOrdersService(db, {} as never), data = dto();
    await (service as any).validatePreparation(data, actor);
    expect(data).toMatchObject({ unit: 'KOUN_MOM', complexCode: 'KOUN_MOM', enterpriseCode: 'TEAM7', jobGroupName: 'Sản xuất nông nghiệp' });
    expect((data as any).jobCode).toBeUndefined();
  });
  it('requires ĐVT for a quantity and rejects non-work catalog entries', async () => {
    const db = database(), service = new WorkOrdersService(db, {} as never);
    await expect((service as any).validatePreparation({ ...dto(), targetUnit: '' }, actor)).rejects.toThrow('ĐVT');
    db.catalogItem.findUnique.mockResolvedValueOnce({ id: 'group', code: 'KHAC', name: 'Khác', type: 'DISPATCH_JOB_GROUP', status: 'HOAT_DONG' }).mockResolvedValueOnce({ id: 'rest', type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', parentCode: 'KHAC', metadataJson: { usage: 'DOWNTIME' } });
    await expect((service as any).validatePreparation({ ...dto(), catalogJobId: 'rest' }, actor)).rejects.toThrow('nghỉ/hỏng');
  });
  it('does not grant global access to a dispatch-role unit account', async () => {
    const db = database(), dispatcher = { ...actor, role: Role.DISPATCHER };
    expect(await scopedManagementUnitIds(db, dispatcher)).toEqual([7]);
    db.driverManagementUnit.findUnique.mockResolvedValue({ id: 8, status: 'ACTIVE', complexCode: 'KOUN_MOM' });
    await expect(assertManagementUnitAccess(db, dispatcher, 8)).rejects.toThrow('phạm vi');
  });
  it('checks unit scope inside the transaction for lifecycle mutations', async () => {
    const db = database(), service = new WorkOrdersService(db, {} as never);
    db.operationalWorkOrder.findUnique.mockResolvedValue({ id: 20, managementUnitId: 8 });
    db.driverManagementUnit.findUnique.mockResolvedValue({ id: 8, status: 'ACTIVE', complexCode: 'KOUN_MOM' });
    await expect((service as any).lockOrder(db, 20, actor)).rejects.toThrow('phạm vi');
  });
  it('resolving a suggestion keeps the original order snapshot untouched', async () => {
    const db = database();
    db.dispatchCatalogSuggestion.findUnique.mockResolvedValue({ id: 1, workOrderId: 20, jobGroupId: 'group', resolvedAt: null });
    db.catalogItem.findUnique.mockResolvedValueOnce({ code: 'SXNN' }).mockResolvedValueOnce({ id: 'job', type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', parentCode: 'SXNN', metadataJson: { usage: 'WORK' } });
    const controller = new UnitDispatchController(db, {} as never, {} as never, {} as never);
    await controller.resolve(1, { catalogItemId: 'job' }, admin);
    expect(db.dispatchCatalogSuggestion.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ resolvedCatalogItemId: 'job', resolvedById: 4 }) }));
    expect(db.operationalWorkOrder.update).not.toHaveBeenCalled();
  });
  it('submitting a suggestion is idempotent and preserves the captured free text', async () => {
    const db = database(), orders = { findOne: jest.fn().mockResolvedValue({ ...dto(), id: 20 }) };
    const controller = new UnitDispatchController(db, orders as never, {} as never, {} as never);
    await controller.suggest(20, actor);
    expect(db.dispatchCatalogSuggestion.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: {}, create: expect.objectContaining({ jobName: 'Công việc phát sinh', targetUnit: 'm3', workOrderId: 20, submittedById: 4 }) }));
  });
});
