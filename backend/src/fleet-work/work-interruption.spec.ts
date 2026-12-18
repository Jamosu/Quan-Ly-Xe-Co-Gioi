import { assertReceivable, driverReceived, interruptVehicleWork } from './work-interruption';

const startAt = new Date('2026-12-16T01:00:00Z');
const endAt = new Date('2026-12-16T09:00:00Z');
const at = new Date('2026-12-16T03:00:00Z');
function fixture(received: boolean, completed = false) {
  const assignment = { id: 7, driverEmployeeId: 9, vehicleId: 1, version: 2,
    snapshotJson: { supplementalAssetKey: 'VEHICLE:2', assetCode: 'XE-1' },
    dailyReports: completed ? [{ reportDate: startAt, status: 'ACCEPTED', confirmedById: 1 }] : [] };
  const slot = { id: 8, active: true, reportable: true, reason: null, startAt, endAt, assignment };
  const tx: any = {
    fleetWorkSchedule: { findMany: jest.fn().mockResolvedValue([slot]), update: jest.fn() },
    fleetWorkAssignment: { update: jest.fn() },
    operationalAuditLog: { findFirst: jest.fn().mockResolvedValue(received ? { id: 11 } : null), create: jest.fn() },
    vehicle: { findFirst: jest.fn().mockResolvedValue({ id: 2 }) },
  };
  return { tx, assignment };
}
it.each([true, false])('releases the slot and preserves history, received=%s', async received => {
  const { tx } = fixture(received);
  await interruptVehicleWork(tx, 2, 'XE-2', at, 3);
  expect(tx.operationalAuditLog.findFirst.mock.calls[0][0].where).toMatchObject({
    entityId: 7, action: driverReceived, newValue: { path: '$.driverEmployeeId', equals: 9 },
  });
  expect(tx.fleetWorkSchedule.update.mock.calls[0][0].data.endAt).toEqual(received ? at : undefined);
  expect(tx.fleetWorkSchedule.update.mock.calls[0][0].data.active).toBe(false);
  if (!received) expect(tx.fleetWorkSchedule.update.mock.calls[0][0].data.reportable).toBe(false);
  expect(tx.fleetWorkAssignment.update.mock.calls[0][0].data.snapshotJson).toMatchObject({
    assetCode: 'XE-1', workStop: { beforeStart: !received, code: 'XE-2', at: at.toISOString() },
  });
  expect(tx.operationalAuditLog.create.mock.calls[0][0].data.oldValue.endAt).toBe(endAt.toISOString());
});
it('leaves completed assignments untouched', async () => {
  const { tx } = fixture(true, true);
  await interruptVehicleWork(tx, 2, 'XE-2', at, 3);
  expect(tx.fleetWorkSchedule.update).not.toHaveBeenCalled();
});
it('marks an early receipt stopped before the shift', async () => {
  const { tx } = fixture(true);
  await interruptVehicleWork(tx, 2, 'XE-2', new Date(+startAt - 1), 3);
  expect(tx.fleetWorkAssignment.update.mock.calls[0][0].data.snapshotJson.workStop.beforeStart).toBe(true);
});
it('checks both vehicles and keeps a stopped assignment blocked after technical release', async () => {
  const { tx, assignment } = fixture(false);
  await expect(assertReceivable(tx, assignment)).rejects.toThrow('Không thể nhận');
  expect(tx.vehicle.findFirst.mock.calls[0][0].where.id.in).toEqual([1, 2]);
  tx.vehicle.findFirst.mockResolvedValue(null);
  await expect(assertReceivable(tx, { ...assignment, snapshotJson: { workStop: { beforeStart: true } } })).rejects.toThrow('Không thể nhận');
  await expect(assertReceivable(tx, assignment)).resolves.toBeUndefined();
});
