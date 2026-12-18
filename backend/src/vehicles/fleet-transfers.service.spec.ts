import { ConflictException } from '@nestjs/common';
import { Role, Unit } from '@prisma/client';
import { FleetTransfersService } from './fleet-transfers.service';
import { PrismaService } from '../prisma/prisma.service';

it('lets a profile viewer download a document for their vehicle and excludes documents shared with other assets', async () => {
  const actor = { id: 4, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroupId: 1, permissionGroup: { isActive: true, permissions: { fleet: ['view'] } } };
  const findDocument = jest.fn().mockResolvedValue({ filename: 'ban-giao.txt', content: Buffer.from('Biên bản'), chunks: [] });
  const db = {
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([{ managementUnitId: 3, complexCode: 'KOUN_MOM' }]) },
    driverManagementUnit: { findMany: jest.fn().mockResolvedValue([{ id: 3 }]) },
    fleetTransfer: { findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn().mockResolvedValue({ vehicleId: 9, implementId: null }) },
    vehicle: { findFirst: jest.fn().mockResolvedValue({ catalogAttributes: { ownership: 'KLH' } }) },
    fleetDocument: { findFirst: findDocument },
  };
  const service = new FleetTransfersService(db as unknown as PrismaService);
  await expect(service.document(2, 7, actor)).resolves.toMatchObject({ filename: 'ban-giao.txt' });
  expect(findDocument).toHaveBeenCalledWith(expect.objectContaining({ where: {
    id: 7, transfers: { some: { id: 2 }, every: { vehicleId: 9, implementId: null } }, borrowings: { none: {} }, requests: { none: {} },
  } }));
  findDocument.mockResolvedValue(null);
  await expect(service.document(2, 7, actor)).rejects.toThrow('Không tìm thấy tệp');
  db.vehicle.findFirst.mockResolvedValue(null);
  findDocument.mockClear();
  await expect(service.document(2, 7, actor)).rejects.toThrow('Không tìm thấy tệp');
  expect(findDocument).not.toHaveBeenCalled();
});

it('keeps the old unit until reception, preserves technical status, and rejects skipping or repeating steps', async () => {
  const source = { id: 11, code: 'QA-XE', name: 'Xe kiểm tra', assignedUnitCode: 'OLD', managementUnitId: 1, unit: Unit.KOUN_MOM, complexCode: 'KOUN_MOM', currentLocationName: 'Bãi cũ', managerName: 'Người cũ', managerPhone: null, status: 'SUA_CHUA' };
  const record: any = { id: 9, kind: 'TRANSFER', stage: 'PENDING_CHECK', vehicleId: 11, implementId: null, toUnitId: 2, toUnitCode: 'NEW', toUnitName: 'Đơn vị mới', requestedDate: new Date('2026-10-06'), events: [], sourceSnapshot: { assignedUnitCode: 'OLD', managementUnitId: 1 }, managerName: 'Người mới', managerPhone: '', destination: 'Bãi mới' };
  const tx: any = { fleetBorrowing: { findFirst: jest.fn().mockResolvedValue(null) },
    $queryRaw: jest.fn(), user: { findUnique: jest.fn().mockResolvedValue({ fullName: 'Operator' }) },
    vehicle: { findUnique: jest.fn().mockResolvedValue(source), update: jest.fn() },
    agriculturalImplement: { count: jest.fn().mockResolvedValue(0) },
    driverManagementUnit: { findUnique: jest.fn().mockResolvedValue({ id: 2, code: 'NEW', name: 'Đơn vị mới', complexCode: 'KOUN_MOM', status: 'ACTIVE', mainDepotId: null, mainDepot: null }) },
    fleetTransfer: { findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn().mockImplementation(async () => ({ ...record })), update: jest.fn().mockImplementation(async ({ data }) => Object.assign(record, data)) },
    operationalAuditLog: { create: jest.fn() },
  };
  const service = new FleetTransfersService({ $transaction: async (fn: any) => fn(tx) } as unknown as PrismaService);
  const actor = { id: 4, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
  await expect(service.advance(9, { action: 'receive', note: 'Sai bước' }, actor)).rejects.toBeInstanceOf(ConflictException);
  await service.advance(9, { action: 'validate', note: 'Thông tin hợp lệ' }, actor);
  await service.advance(9, { action: 'handover', note: 'Đã bàn giao' }, actor);
  expect(tx.vehicle.update).not.toHaveBeenCalled();
  await service.advance(9, { action: 'receive', note: 'Đã tiếp nhận', documentRef: 'BB-09' }, actor);
  expect(tx.vehicle.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ assignedUnitCode: 'NEW', managementUnitId: 2 }) }));
  expect(tx.vehicle.update.mock.calls[0][0].data.status).toBeUndefined();
  expect(record.sourceSnapshot).toEqual({ assignedUnitCode: 'OLD', managementUnitId: 1 });
  expect(record.events.map((event: any) => event.action)).toEqual(['validate', 'handover', 'receive']);
  expect(tx.operationalAuditLog.create).toHaveBeenCalledTimes(3);
  await expect(service.advance(9, { action: 'receive', note: 'Lặp lại' }, actor)).rejects.toBeInstanceOf(ConflictException);
  expect(tx.vehicle.update).toHaveBeenCalledTimes(1);
});

it('rejects completion when the asset was reassigned after the request', async () => {
  const tx: any = { fleetBorrowing: { findFirst: jest.fn().mockResolvedValue(null) }, $queryRaw: jest.fn(), fleetTransfer: { findFirst: jest.fn().mockResolvedValue(null), findUnique: jest.fn().mockResolvedValue({ id: 1, stage: 'HANDED_OVER', vehicleId: 2, sourceSnapshot: { managementUnitId: 1, assignedUnitCode: 'OLD' } }), update: jest.fn() }, vehicle: { findUnique: jest.fn().mockResolvedValue({ id: 2, managementUnitId: 9, assignedUnitCode: 'OTHER' }), update: jest.fn() } };
  const service = new FleetTransfersService({ $transaction: async (fn: any) => fn(tx) } as unknown as PrismaService);
  await expect(service.advance(1, { action: 'receive', note: 'Tiếp nhận' }, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM })).rejects.toBeInstanceOf(ConflictException);
  expect(tx.vehicle.update).not.toHaveBeenCalled();
  expect(tx.fleetTransfer.update).not.toHaveBeenCalled();
});
