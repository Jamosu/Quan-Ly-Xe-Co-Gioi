import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Role, Unit } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { FleetTransfersService } from './fleet-transfers.service';
import { resolveTransferRegion, storedTransferRegion } from './fleet-transfer-route';
import { VehiclesService } from './vehicles.service';
import { MaintenanceService } from '../maintenance/maintenance.service';

const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
const dto = { handoverDate: '2026-10-08', note: 'Đối chiếu biên bản' };
const setup = () => {
  const record = { id: 5, vehicleId: 1, stage: 'COMPLETED', toUnitId: 2, requestedDate: new Date('2026-10-10'), receivedAt: new Date('2026-10-11'), events: [{ action: 'receive', at: '2026-10-11' }] };
  const tx: any = {
    fleetBorrowing:{findFirst:jest.fn().mockResolvedValue(null)},
    $queryRaw: jest.fn(), user: { findUnique: jest.fn().mockResolvedValue({ fullName: 'Admin' }) },
    vehicle: { findUnique: jest.fn().mockResolvedValue({ id: 1, managementUnitId: 2, allocationDate: new Date('2020-01-04') }), update: jest.fn().mockResolvedValue({ id: 1, allocationDate: new Date('2026-10-07T17:00:00Z') }) },
    fleetTransfer: { findUnique: jest.fn().mockResolvedValue(record), findFirst: jest.fn().mockImplementation(async ({ where }) => where.workflowVersion === 1 ? null : record), update: jest.fn().mockImplementation(async ({ data }) => ({ ...record, ...data })) },
    operationalAuditLog: { create: jest.fn() },
  };
  const transaction = jest.fn(async fn => fn(tx));
  return { service: new FleetTransfersService({ $transaction: transaction } as unknown as PrismaService), tx, record, transaction };
};
it('corrects the latest effective date atomically, preserves receipt time and appends a correction event', async () => {
  const { service, tx, record } = setup();
  const result = await service.correctHandoverDate(5, dto, actor);
  expect(result.receivedAt).toEqual(record.receivedAt);
  expect(tx.vehicle.update).toHaveBeenCalledWith({ where: { id: 1 }, data: { allocationDate: new Date('2026-10-07T17:00:00Z') } });
  expect(tx.fleetTransfer.update.mock.calls[0][0].data).not.toHaveProperty('receivedAt');
  expect(result.events).toHaveLength(2);
  expect(result.events[0]).toEqual(record.events[0]);
  expect(result.events[1]).toMatchObject({ action: 'correct_handover_date', actorId: 1, oldDate: record.requestedDate.toISOString(), newDate: '2026-10-07T17:00:00.000Z' });
  expect(tx.operationalAuditLog.create.mock.calls[0][0].data).toMatchObject({ entityType: 'FLEET_TRANSFER', action: 'CORRECT_HANDOVER_DATE', reason: dto.note });
});
it('editing an older handover does not rewrite the current allocation date', async () => {
  const { service, tx } = setup(); tx.fleetTransfer.findFirst.mockImplementation(async ({ where }) => where.workflowVersion === 1 ? null : { id: 6 });
  await service.correctHandoverDate(5, dto, actor);
  expect(tx.vehicle.update).not.toHaveBeenCalled();
});
it('preserves allocation date when the current unit no longer matches the completed record', async () => {
  const { service, tx } = setup(); tx.vehicle.findUnique.mockResolvedValue({ id: 1, managementUnitId: 9 });
  await service.correctHandoverDate(5, dto, actor);
  expect(tx.vehicle.update).not.toHaveBeenCalled();
});
it('corrects a workbook allocation date without creating a transfer or changing unit/status', async () => {
  const { service, tx } = setup(); tx.fleetTransfer.findFirst.mockResolvedValue(null);
  await service.correctAllocationDate(1, dto, actor);
  expect(tx.vehicle.update.mock.calls[0][0].data).toEqual({ allocationDate: new Date('2026-10-07T17:00:00Z') });
  expect(tx.fleetTransfer.update).not.toHaveBeenCalled();
  expect(tx.operationalAuditLog.create.mock.calls[0][0].data).toMatchObject({ entityType: 'VEHICLE', entityId: 1, action: 'CORRECT_ALLOCATION_DATE', oldValue: { allocationDate: '2020-01-04T00:00:00.000Z' } });
});
it('rejects imported-date correction when there is an existing transfer record', async () => {
  const { service, tx } = setup();
  await expect(service.correctAllocationDate(1, dto, actor)).rejects.toBeInstanceOf(ConflictException);
  expect(tx.vehicle.update).not.toHaveBeenCalled();
});
it('rejects unauthorized edits, invalid dates and blank reasons before writing', async () => {
  const { service, transaction } = setup();
  await expect(service.correctAllocationDate(1, dto, { ...actor, role: Role.DISPATCHER })).rejects.toBeInstanceOf(ForbiddenException);
  await expect(service.correctAllocationDate(1, { ...dto, handoverDate: '2026-02-30' }, actor)).rejects.toBeInstanceOf(BadRequestException);
  await expect(service.correctAllocationDate(1, { ...dto, note: ' ' }, actor)).rejects.toBeInstanceOf(BadRequestException);
  expect(transaction).not.toHaveBeenCalled();
});
it('propagates audit failures from the transaction instead of reporting a saved change', async () => {
  const { service, tx, transaction } = setup(); tx.operationalAuditLog.create.mockRejectedValue(new Error('Audit unavailable'));
  await expect(service.correctHandoverDate(5, dto, actor)).rejects.toThrow('Audit unavailable');
  expect(transaction).toHaveBeenCalledTimes(1);
});
it('resolves explicit region links in the correct complex and preserves frozen regions', () => {
  const regions = [{ code: 'LP', name: 'Khu vực Lumphat', parentCode: 'KOUN_MOM', metadataJson: null }, { code: 'NL_LP', name: 'Khu vực A', parentCode: 'NAM_LAO', metadataJson: { vehicleRegionCode: 'LP' } }];
  const source = resolveTransferRegion(regions, null, 'LP', 'KOUN_MOM');
  expect(source?.name).toBe('Khu vực Lumphat');
  expect(resolveTransferRegion(regions, null, 'LP', 'NAM_LAO')?.code).toBe('NL_LP');
  expect(resolveTransferRegion(regions, { complexCode: 'KOUN_MOM', code: 'UNIT', name: 'Xe LP' })).toBeNull();
  expect(resolveTransferRegion(regions, { complexCode: 'KOUN_MOM', code: 'TEAM', name: 'XN 1', parent: { code: 'XN-KM-LP', name: 'Tên khu vực cũ' } })?.code).toBe('LP');
  const snapshot = JSON.parse(JSON.stringify({ fromRegion: source }));
  regions[0].name = 'Tên mới';
  expect(storedTransferRegion(snapshot, 'fromRegion')?.name).toBe('Khu vực Lumphat');
});

it('keeps historical allocation untouched when a cross-unit transfer bypasses its documented workflow', async () => {
  const { tx } = setup();
  const workflow = { propose: jest.fn() };
  const service = new FleetTransfersService({ vehicle: tx.vehicle } as unknown as PrismaService, workflow as never);
  tx.vehicle.findUnique.mockResolvedValue({ id: 1, code: 'XE1', name: 'Xe 1', unit: 'KOUN_MOM', complexCode: 'KOUN_MOM', regionCode: 'LP', managementUnitId: 1, assignedUnitCode: 'OLD', allocationDate: new Date('2020-01-04'), status: 'SUA_CHUA' });
  tx.driverManagementUnit = { findUnique: jest.fn(async ({ where }) => ({ id: where.id, code: where.id === 1 ? 'OLD' : 'NEW', name: `XN ${where.id}`, complexCode: 'KOUN_MOM', status: 'ACTIVE', level: 'TEAM', parent: { code: where.id === 1 ? 'LP' : 'DP', name: where.id === 1 ? 'Khu vực LP' : 'Khu vực DP' } })) };
  tx.catalogItem = { findMany: jest.fn().mockResolvedValue([{ code: 'LP', name: 'Khu vực LP', parentCode: 'KOUN_MOM' }, { code: 'DP', name: 'Khu vực DP', parentCode: 'KOUN_MOM' }]) };
  tx.fleetTransfer.findFirst.mockResolvedValue(null);
  tx.fleetTransfer.create = jest.fn(async ({ data }) => ({ id: 99, ...data }));
  await expect(service.create({ assetType: 'VEHICLE', assetId: 1, toUnitId: 2, requestedDate: '2026-10-08', reason: 'Điều chuyển', handoverPerson: 'Người giao', receiverPerson: 'Người nhận' }, actor)).rejects.toThrow('Điều chuyển cần hồ sơ kèm biên bản.');
  expect(workflow.propose).not.toHaveBeenCalled();
  expect(tx.fleetTransfer.create).not.toHaveBeenCalled();
  expect(tx.vehicle.update).not.toHaveBeenCalled();
});
it('does not replace missing frozen destinations with the current unit region', async () => {
  const { record } = setup();
  const sourceSnapshot = { fromRegion: { code: 'LP', name: 'LP cũ', complexCode: 'KOUN_MOM', vehicleRegionCode: 'LP' }, toRegion: null };
  const db: any = { fleetTransfer: { count: jest.fn().mockResolvedValue(1), findMany: jest.fn().mockResolvedValue([{ ...record, sourceSnapshot, fromUnit: null, toUnit: { code: 'DP', name: 'Khu vực DP', complexCode: 'KOUN_MOM' } }]) }, catalogItem: { findMany: jest.fn().mockResolvedValue([{ code: 'DP', name: 'Khu vực DP', parentCode: 'KOUN_MOM' }]) } };
  const result = await new FleetTransfersService(db).list({ page: 1, limit: 20 });
  expect(result.items[0]).toMatchObject({ fromRegion: { name: 'LP cũ' }, toRegion: null, regionSource: 'SNAPSHOT' });
});
it('rejects date changes through the general vehicle update endpoint so audit cannot be bypassed', async () => {
  const service = new VehiclesService({} as PrismaService, {} as MaintenanceService);
  jest.spyOn(service, 'findOne').mockResolvedValue({ id: 1, allocationDate: new Date('2020-01-04') } as any);
  await expect(service.update(1, { allocationDate: new Date('2020-01-05') }, actor)).rejects.toThrow('Sửa ngày bàn giao tại chi tiết');
});
