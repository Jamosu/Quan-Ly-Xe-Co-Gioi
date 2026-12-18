import { Application, Role, Unit } from '@prisma/client';
import { FleetWorkCatalogController } from './fleet-work-catalog.controller';

describe('Fleet production work catalog', () => {
  const service = { dispatchCatalogs: jest.fn(), saveDispatchCatalog: jest.fn(), removeDispatchCatalog: jest.fn(), changeWorkUnit: jest.fn(), createWorkUnit: jest.fn(), workUnitCatalogs: jest.fn().mockResolvedValue([]) };
  const db = { catalogItem: { findUnique: jest.fn() } };
  const controller = new FleetWorkCatalogController(service as never, db as never);
  const admin = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM, application: Application.FLEET };
  const dto = { type: 'DISPATCH_JOB_ITEM' as const, code: 'CV01', name: 'Cày', parentCode: 'NN' };
  beforeEach(() => { jest.resetAllMocks(); service.workUnitCatalogs.mockResolvedValue([]); });
  it('keeps unit edits under catalog edit and deletion limited to Admin', () => {
    const entry = { ...admin, role: Role.FARM_MANAGER, permissionGroupId: 2, permissionGroup: { isActive: true, permissions: { catalogs: ['view', 'edit'] } } };
    controller.renameUnit({ unit: 'Ha', targetUnit: 'ha' }, entry);
    expect(service.changeWorkUnit).toHaveBeenCalledWith('Ha', 'ha', entry);
    expect(() => controller.removeUnit({ unit: 'ha' }, entry)).toThrow();
    controller.removeUnit({ unit: 'ha' }, admin);
    expect(service.changeWorkUnit).toHaveBeenCalledWith('ha', null, admin);
    expect(() => controller.renameUnit({ unit: 'ha', targetUnit: 'km' }, { ...entry, permissionGroup: { isActive: true, permissions: { catalogs: ['view'] } } })).toThrow();
  });
  it('requires create permission for standalone units independently of edit', () => {
    const entry = { ...admin, role: Role.FARM_MANAGER, permissionGroupId: 2, permissionGroup: { isActive: true, permissions: { catalogs: ['view', 'create'] } } };
    controller.createUnit({ unit: 'Bao' }, entry);
    expect(service.createWorkUnit).toHaveBeenCalledWith('Bao', entry);
    expect(() => controller.createUnit({ unit: 'Bao' }, { ...entry, permissionGroup: { isActive: true, permissions: { catalogs: ['view'] } } })).toThrow();
  });

  it('returns production jobs without downtime or reporting items', async () => {
    service.dispatchCatalogs.mockResolvedValue({ groups: [{ id: 'NN' }], jobs: [
      { id: 'work', metadataJson: { usage: 'WORK' } },
      { id: 'rest', metadataJson: { usage: 'DOWNTIME' } },
      { id: 'report', metadataJson: { usage: 'REPORT' } },
    ] });
    expect((await controller.list()).jobs.map(row => row.id)).toEqual(['work']);
  });

  it('reuses the validated save operation, preserving the supplied identity', async () => {
    db.catalogItem.findUnique.mockResolvedValue({ type: 'DISPATCH_JOB_ITEM', metadataJson: { usage: 'WORK' } });
    await controller.update('existing-id', dto, admin);
    expect(service.saveDispatchCatalog).toHaveBeenCalledWith({ ...dto, usage: 'WORK' }, admin, 'existing-id');
  });

  it('requires explicit catalog rights for an entry account', () => {
    const entry = { ...admin, role: Role.FARM_MANAGER, permissionGroupId: 2, permissionGroup: { isActive: true, permissions: { catalogs: ['view', 'create'] } } };
    controller.create(dto, entry);
    expect(service.saveDispatchCatalog).toHaveBeenCalledTimes(1);
    expect(() => controller.create(dto, { ...entry, permissionGroup: { isActive: false, permissions: {} } })).toThrow();
    expect(() => controller.create(dto, { ...entry, permissionGroupId: null })).toThrow();
    expect(() => controller.create(dto, { ...admin, application: Application.UNIT_DISPATCH })).toThrow();
  });

  it('rejects non-production input and updates targeting downtime records', async () => {
    expect(() => controller.create({ ...dto, usage: 'REPORT' }, admin)).toThrow();
    db.catalogItem.findUnique.mockResolvedValue({ type: 'DISPATCH_JOB_ITEM', metadataJson: { usage: 'DOWNTIME' } });
    await expect(controller.update('rest', dto, admin)).rejects.toThrow();
    expect(service.saveDispatchCatalog).not.toHaveBeenCalled();
  });

  it('uses existing deletion reference checks and denies entry-account deletion', async () => {
    db.catalogItem.findUnique.mockResolvedValue({ type: 'DISPATCH_JOB_GROUP' });
    service.removeDispatchCatalog.mockRejectedValue(new Error('Referenced by orders'));
    await expect(controller.remove('group', admin)).rejects.toThrow('Referenced by orders');
    await expect(controller.remove('group', { ...admin, role: Role.FARM_MANAGER })).rejects.toThrow();
  });
});
