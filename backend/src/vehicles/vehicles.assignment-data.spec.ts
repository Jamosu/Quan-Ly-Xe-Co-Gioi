import { Role, Unit } from '@prisma/client';
import { VehiclesService } from './vehicles.service';
import { PrismaService } from '../prisma/prisma.service';
import { MaintenanceService } from '../maintenance/maintenance.service';

describe('updating a workshop inspection', () => {
  const asset = {
    id: 1, assetGroup: 'MAY_CO_GIOI', assignedUnitCode: 'XN DP1',
    inspectionDate: new Date('2026-01-01'), inspectionExpiryDate: new Date('2027-01-01'), nextInspectionDate: null,
    catalogAttributes: { ownership: 'KLH', work: 'San gạt' }, updatedAt: new Date('2026-12-02'),
  };
  const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
  const db = {
    vehicle: { findFirst: jest.fn(), update: jest.fn() },
    catalogItem: { findFirst: jest.fn() },
    operationalAuditLog: { create: jest.fn() },
    $transaction: jest.fn(),
  };
  const service = new VehiclesService(db as unknown as PrismaService, {} as MaintenanceService);

  beforeEach(() => {
    jest.resetAllMocks();
    db.$transaction.mockImplementation(fn => fn(db));
    db.vehicle.findFirst.mockResolvedValue(asset);
    db.vehicle.update.mockImplementation(async ({ data }) => ({ ...asset, ...data }));
    db.catalogItem.findFirst.mockResolvedValue({ metadataJson: { assetGroups: [asset.assetGroup] } });
  });

  it('links the catalog ID without overwriting unrelated asset data and audits the update', async () => {
    const updated = await service.updateInspection(1, { inspectionTypeId: 'KD-01', nextInspectionDate: '2026-12-31' }, actor);
    expect(db.catalogItem.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'KD-01', type: 'INSPECTION_TYPE', status: 'HOAT_DONG', deletedUser: null },
    }));
    expect(db.vehicle.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { catalogAttributes: { ...asset.catalogAttributes, inspectionTypeId: 'KD-01' }, nextInspectionDate: new Date('2026-12-31') },
    }));
    expect(updated.inspectionExpiryDate).toEqual(asset.inspectionExpiryDate);
    expect(db.operationalAuditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      entityId: 1, actorId: 1, action: 'VEHICLE_INSPECTION_UPDATED',
      newValue: expect.objectContaining({ inspectionTypeId: 'KD-01' }),
    }) });
  });

  it('records a Drive link and preserves it when only the next inspection date changes', async () => {
    const link = 'https://drive.google.com/file/d/fleet-test-document/view?usp=sharing';
    const linked = await service.updateInspection(1, { inspectionDocumentUrl: `  ${link}  ` }, actor);
    expect(linked.catalogAttributes).toEqual({ ...asset.catalogAttributes, inspectionDocumentUrl: link });
    expect(db.operationalAuditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      oldValue: expect.objectContaining({ inspectionDocumentUrl: null }),
      newValue: expect.objectContaining({ inspectionDocumentUrl: link }),
    }) });

    db.vehicle.findFirst.mockResolvedValue({ ...asset, catalogAttributes: linked.catalogAttributes });
    await service.updateInspection(1, { nextInspectionDate: '2026-12-31' }, actor);
    expect(db.vehicle.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: { nextInspectionDate: new Date('2026-12-31') },
    }));

    await service.updateInspection(1, { inspectionDocumentUrl: null }, actor);
    expect(db.vehicle.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: { catalogAttributes: asset.catalogAttributes },
    }));
  });

  it('rejects invalid, lookalike, and non-HTTPS links before writing', async () => {
    for (const link of [
      'https://example.test/inspection',
      'https://drive.google.com.example.test/file/d/id/view',
      'https://drive.google.com@other.test/file/d/id/view',
      'http://drive.google.com/file/d/id/view',
      'javascript:alert(1)',
    ]) {
      await expect(service.updateInspection(1, { inspectionDocumentUrl: link }, actor)).rejects.toThrow();
    }
    expect(db.vehicle.update).not.toHaveBeenCalled();
  });

  it('rejects incompatible catalog entries and invalid date order before writing', async () => {
    db.catalogItem.findFirst.mockResolvedValue({ metadataJson: { assetGroups: ['XE_KHAC'] } });
    await expect(service.updateInspection(1, { inspectionTypeId: 'KD-01' }, actor)).rejects.toThrow('không áp dụng');
    await expect(service.updateInspection(1, { inspectionExpiryDate: '2025-12-31' }, actor)).rejects.toThrow('phải sau');
    expect(db.vehicle.update).not.toHaveBeenCalled();
  });

  it('rejects a vehicle outside the actor scope before looking up catalog data', async () => {
    db.vehicle.findFirst.mockResolvedValue(null);
    await expect(service.updateInspection(8, { inspectionTypeId: 'KD-01' }, { ...actor, role: Role.DRIVER })).rejects.toThrow('phạm vi');
    expect(db.vehicle.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 8, OR: [{ defaultDriverId: actor.id }, { secondaryDriverId: actor.id }, { assignedUsers: { some: { id: actor.id } } }] },
    }));
    expect(db.catalogItem.findFirst).not.toHaveBeenCalled();
  });
});

it('returns actual inspection and allocation fields in the existing assignment API without manufacturing dates', async () => {
  const source = { id: 1, code: 'XE-01', status: 'BAO_DUONG', conditionStatus: 'Hỏng', inspectionExpiryDate: new Date('2026-11-13'), allocationDate: null, updatedAt: new Date('2026-10-14') };
  const db = { vehicle: { count: jest.fn().mockResolvedValue(1), findMany: jest.fn().mockResolvedValue([source]) } };
  const service = new VehiclesService(db as unknown as PrismaService, {} as MaintenanceService);
  const result = await service.findAssignments({ complexCode: 'KOUN_MOM', page: 1, limit: 500 }, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
  expect(db.vehicle.findMany.mock.calls[0][0]).toMatchObject({ where: { complexCode: 'KOUN_MOM' }, select: { category: true, inspectionDate: true, inspectionExpiryDate: true, nextInspectionDate: true, allocationDate: true, gpsImei: true, managementUnit: { select: { name: true } } } });
  expect(result.items[0]).toEqual({ ...source, dailyWorkUntil: null });
  expect(result.items[0].allocationDate).toBeNull();
});
