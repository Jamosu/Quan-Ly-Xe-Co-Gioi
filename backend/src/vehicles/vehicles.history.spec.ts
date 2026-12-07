import { Role, Unit } from '@prisma/client';
import { VehiclesService } from './vehicles.service';

const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
function setup() {
  const db: any = {};
  for (const name of ['vehicle', 'workshopRequest', 'vehicleDriverAssignment', 'maintenanceRecord', 'fleetDailyReport', 'fleetMeterChange', 'fleetVehicleDayReport', 'operationalAuditLog', 'fleetTransfer', 'alertEvent']) {
    db[name] = { findMany: jest.fn().mockResolvedValue([]) };
  }
  db.vehicle.findMany.mockResolvedValue([{ id: 7, code: 'XE-007', name: 'Xe thật', importMetadata: null, createdAt: new Date('2026-01-01') }]);
  return { db, service: new VehiclesService(db, {} as never) };
}

it('does not invent allocation decisions from vehicle creation or current assignment', async () => {
  const { service } = setup();
  expect(await service.getFleetHistoryEvents({}, actor)).toMatchObject({ data: [], total: 0, stats: { deliveryCount: 0 } });
});

it('uses the persisted transfer id, actor, date and evidence with correct totals', async () => {
  const { db, service } = setup();
  db.fleetTransfer.findMany.mockResolvedValue([{ id: 31, vehicleId: 7, kind: 'ALLOCATION', fromUnitName: null, toUnitName: 'XN1', reason: 'Theo biên bản', stage: 'RECEIVED', documents: [{ id: 1, filename: 'bien-ban.pdf' }], createdBy: { fullName: 'Người lập' }, createdAt: new Date('2026-02-01') }]);
  const result = await service.getFleetHistoryEvents({ type: 'delivery' }, actor);
  expect(result).toMatchObject({ total: 1, stats: { deliveryCount: 1 }, data: [{ id: 'TRANSFER-31', vehicleId: 7, actorName: 'Người lập', createdAt: new Date('2026-02-01'), description: expect.stringContaining('bien-ban.pdf') }] });
  expect(db.fleetTransfer.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { vehicleId: { in: [7] } } }));
});

it('filters events by fromDate and toDate inclusively', async () => {
  const { db, service } = setup();
  db.fleetTransfer.findMany.mockResolvedValue([
    { id: 1, vehicleId: 7, kind: 'ALLOCATION', fromUnitName: null, toUnitName: 'XN1', reason: 'Sớm', stage: 'RECEIVED', documents: [], createdBy: { fullName: 'A' }, createdAt: new Date('2026-01-15T10:00:00+07:00') },
    { id: 2, vehicleId: 7, kind: 'ALLOCATION', fromUnitName: 'XN1', toUnitName: 'XN2', reason: 'Trong kỳ', stage: 'RECEIVED', documents: [], createdBy: { fullName: 'B' }, createdAt: new Date('2026-02-10T10:00:00+07:00') },
  ]);
  const res = await service.getFleetHistoryEvents({ type: 'delivery', fromDate: '2026-02-01', toDate: '2026-02-28' }, actor);
  expect(res.total).toBe(1);
  expect(res.data[0].id).toBe('TRANSFER-2');
});

it('propagates source failures instead of returning a misleading incomplete history', async () => {
  const { db, service } = setup();
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    db.workshopRequest.findMany.mockRejectedValue(new Error('Database unavailable'));
    await expect(service.getFleetHistoryEvents({}, actor)).rejects.toThrow('Database unavailable');
  } finally { log.mockRestore(); }
});
