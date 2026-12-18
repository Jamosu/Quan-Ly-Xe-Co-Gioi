import { headerViewScope } from '../common/utils/header-view-scope';
import { Role, Unit } from '@prisma/client';
import { FleetReportService, fleetReportRange } from './fleet-report.service';
import { PrismaService } from '../prisma/prisma.service';

describe('Fleet report', () => {
  it('uses Monday weeks across years and exclusive ends at Vietnam midnight', () => {
    const range = fleetReportRange('week', '2027-01-01');
    expect(range.startDate).toBe('2026-12-28');
    expect(range.endDate).toBe('2027-01-03');
    expect(range.start.toISOString()).toBe('2026-12-27T17:00:00.000Z');
    expect(range.end.toISOString()).toBe('2027-01-03T17:00:00.000Z');
    expect(fleetReportRange('month', '2028-02-29').endDate).toBe('2028-02-29');
    expect(fleetReportRange('year', '2026-10-09').startDate).toBe('2026-01-01');
    expect(fleetReportRange('day', '2026-10-09')).toMatchObject({ startDate: '2026-10-09', endDate: '2026-10-09', start: new Date('2026-10-08T17:00:00Z'), end: new Date('2026-10-09T17:00:00Z') });
    expect(() => fleetReportRange('month', '2026-02-30')).toThrow();
    expect(() => fleetReportRange('week', '2026-10-09T00:00:00Z')).toThrow();
  });
  const vehicle = { id: 1, code: 'XE1', name: 'Xe 1', plate: '1', complexCode: 'KOUN_MOM', assignedUnitCode: 'DP1', regionCode: 'DP', status: 'SUA_CHUA', conditionStatus: 'Hỏng', category: 'XE_TAI', assetGroup: null, vehicleType: null, managementUnit: { name: 'XN DP1' }, inspectionDate: new Date('2026-10-08T00:00:00Z'), inspectionExpiryDate: null, nextInspectionDate: null };
  const setup = () => {
    const db = {
      vehicle: { findMany: jest.fn().mockResolvedValue([vehicle]) },
      workshopRequest: { findMany: jest.fn().mockResolvedValue([{ id: 1, code: 'WS1', vehicleId: 1, type: 'REPAIR', status: 'COMPLETED', createdAt: new Date('2026-10-08T00:00:00Z'), completedAt: null, issueDescription: 'Hỏng', actualCostVnd: 0 }]) },
      repairTicket: { findMany: jest.fn().mockResolvedValue([]) }, maintenanceRecord: { findMany: jest.fn().mockResolvedValue([]) },
      fleetTransfer: { findMany: jest.fn().mockResolvedValue([]) }, catalogItem: { findMany: jest.fn().mockResolvedValue([]) },
      driverManagementUnit: { findMany: jest.fn().mockResolvedValue([{ id: 10 }]) },
      driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn((queries: Promise<unknown>[]) => Promise.all(queries)),
    };
    return { db, service: new FleetReportService(db as unknown as PrismaService) };
  };
  const filter = { period: 'month' as const, anchorDate: '2026-10-09', complexCode: 'ALL' };
  it('shares only concurrent identical report reads, with fresh data on the next request', async () => {
    const { service, db } = setup();
    const admin = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
    await Promise.all([service.getReport(filter, admin), service.getReport(filter, admin),
      service.getReport({ ...filter, complexCode: 'KOUN_MOM' }, admin),
      service.getReport({ ...filter, anchorDate: '2026-11-09' }, admin),
      service.getReport(filter, { ...admin, role: Role.WORKSHOP_MANAGER, unit: Unit.KOUN_MOM }),
    ]);
    expect(db.$transaction).toHaveBeenCalledTimes(4);
    await service.getReport(filter, admin);
    expect(db.$transaction).toHaveBeenCalledTimes(5);
    expect(db.fleetTransfer.findMany.mock.calls[0][0].select.events).toBeUndefined();
  });

  it('never merges different header filters', async () => {
    const { service, db } = setup();
    const admin = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
    await Promise.all([1, 2].map(unitId => headerViewScope.run({ unitId }, () => service.getReport(filter, admin))));
    expect(db.$transaction).toHaveBeenCalledTimes(2);
  });

  it('uses the same due-today and inclusive 30-day inspection window as the tracking page', async () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-10-09T01:00:00Z'));
    try {
      const { service, db } = setup();
      db.vehicle.findMany.mockResolvedValue([
        { ...vehicle, inspectionExpiryDate: new Date('2026-10-09T12:00:00Z') },
        { ...vehicle, id: 2, inspectionExpiryDate: new Date('2026-11-08T12:00:00Z') },
        { ...vehicle, id: 3, inspectionExpiryDate: new Date('2026-11-08T17:00:00Z') },
      ]);
      const report = await service.getReport(filter, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
      expect(report.inspections.map(row => row.status)).toEqual(['EXPIRED', 'DUE_SOON', 'VALID']);
    } finally { jest.useRealTimers(); }
  });
  it('does not count inspection workflow requests as maintenance', async () => {
    const { db, service } = setup();
    db.workshopRequest.findMany.mockResolvedValue([{ id: 8, code: 'KD-8', vehicleId: 1, type: 'INSPECTION', status: 'RECEIVED', createdAt: new Date('2026-10-08'), completedAt: null, issueDescription: 'Kiểm định', actualCostVnd: 0 }]);
    const report = await service.getReport(filter, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
    expect(report.maintenance).toHaveLength(0);
    expect(report.trend.reduce((count, row) => count + row.maintenance, 0)).toBe(0);
  });
  it('reconciles current states and period events without calling them historic states', async () => {
    const { service, db } = setup();
    const report = await service.getReport(filter, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
    expect(report.summary[0]).toMatchObject({ total: 1, repair: 1, active: 0 });
    expect(report.trend.reduce((n, b) => n + b.repair, 0)).toBe(report.repairs.length);
    expect(report.inspections[0]).toMatchObject({ status: 'UNKNOWN', inPeriod: true });
    expect(report.transfers).toEqual([]);
    expect(db.fleetTransfer.findMany.mock.calls[0][0].where).toMatchObject({ kind: { in: ['INITIAL_ALLOCATION', 'TRANSFER', 'RECALL'] }, stage: 'COMPLETED', receivedAt: { gte: new Date('2026-09-30T17:00:00Z'), lt: new Date('2026-10-31T17:00:00Z') } });
  });
  it('scopes every vehicle event and both endpoints of transfers; denies drivers', async () => {
    const { service, db } = setup();
    await service.getReport({ ...filter, complexCode: 'KOUN_MOM' }, { id: 2, role: Role.WORKSHOP_MANAGER, unit: Unit.KOUN_MOM });
    expect(db.vehicle.findMany.mock.calls[0][0].where).toMatchObject({ managementUnitId: { in: [10] }, complexCode: 'KOUN_MOM' });
    for (const source of [db.workshopRequest, db.repairTicket, db.maintenanceRecord]) expect(source.findMany.mock.calls[0][0].where.vehicle).toMatchObject({ managementUnitId: { in: [10] } });
    expect(db.fleetTransfer.findMany.mock.calls[0][0].where.AND).toContainEqual({ OR: [{ fromUnitId: { in: [10] } }, { toUnitId: { in: [10] } }] });
    await expect(service.getReport(filter, { id: 3, role: Role.DRIVER, unit: Unit.KOUN_MOM })).rejects.toThrow('Tài xế');
  });
  it('preserves both region endpoints and separates transfer occurrences from vehicles', async () => {
    const { service, db } = setup();
    db.catalogItem.findMany.mockResolvedValue([
      { type: 'REGION', code: 'DP', name: 'Khu vực DP', parentCode: 'KOUN_MOM' },
      { type: 'REGION', code: 'LP', name: 'Khu vực LP', parentCode: 'KOUN_MOM' },
    ]);
    const transfer = { id: 1, vehicleId: 1, assetCode: 'XE1', assetName: 'Xe 1', vehicle: { plate: '1' }, stage: 'COMPLETED', fromUnitName: 'XN DP1', toUnitName: 'XN LP1', toUnit: { code: 'TEAM-LP1', name: 'XN LP1', complexCode: 'KOUN_MOM', parent: { code: 'REGION-LP', name: 'Khu vực LP' } }, fromUnit: { code: 'TEAM-DP1', name: 'XN DP1', complexCode: 'KOUN_MOM', parent: { code: 'REGION-DP', name: 'Khu vực DP' } }, requestedDate: new Date('2026-09-01'), receivedAt: new Date('2026-10-09') };
    db.fleetTransfer.findMany.mockResolvedValue([transfer, { ...transfer, id: 2 }]);
    const result = await service.getReport(filter, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
    expect(result.transfers).toHaveLength(2);
    expect(new Set(result.transfers.map(r => r.vehicleId)).size).toBe(1);
    expect(result.transfers[0]).toMatchObject({ fromUnit: 'XN DP1', toUnit: 'XN LP1', fromRegion: 'Khu vực DP', toRegion: 'Khu vực LP' });
    expect(result.trend.reduce((n, r) => n + r.transfer, 0)).toBe(2);
    db.fleetTransfer.findMany.mockResolvedValue([{ ...transfer, sourceSnapshot: { fromRegion: { code: 'DP', name: 'DP lúc bàn giao', complexCode: 'KOUN_MOM', vehicleRegionCode: 'DP' }, toRegion: { code: 'LP', name: 'LP lúc bàn giao', complexCode: 'KOUN_MOM', vehicleRegionCode: 'LP' } } }]);
    const frozen = await service.getReport(filter, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
    expect(frozen.transfers[0]).toMatchObject({ fromRegion: 'DP lúc bàn giao', toRegion: 'LP lúc bàn giao' });
  });
  it.each([
    ['day', 14, '2026-09-29', '2026-10-12'],
    ['month', 2, '2026-09', '2026-10'],
    ['year', 1, '2026', '2026'],
  ] as const)('groups the same custom date range by %s', async (bucket, length, first, last) => {
    const { service } = setup();
    const result = await service.getReport({ period: 'custom', startDate: '2026-09-29', endDate: '2026-10-12', bucket }, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
    expect(result.bucket).toBe(bucket);
    expect(result.trend).toHaveLength(length);
    expect(result.trend[0]?.label).toBe(first);
    expect(result.trend[length - 1]?.label).toBe(last);
    expect(result.trend.reduce((count, row) => count + row.repair, 0)).toBe(1);
  });

  it('includes the full custom end date and rejects missing, invalid or reversed dates', async () => {
    const range = fleetReportRange('custom', '', '2026-10-08', '2026-10-09');
    expect(range.start.toISOString()).toBe('2026-10-07T17:00:00.000Z');
    expect(range.end.toISOString()).toBe('2026-10-09T17:00:00.000Z');
    expect(() => fleetReportRange('custom', '', '2026-10-10', '2026-10-09')).toThrow('Đến ngày');
    expect(() => fleetReportRange('custom', '', '2026-02-30', '2026-03-01')).toThrow();
    expect(() => fleetReportRange('custom', '')).toThrow();
    const { service, db } = setup();
    const result = await service.getReport({ period: 'custom', startDate: '2026-08-31', endDate: '2026-12-02' }, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
    expect(result.bucket).toBe('month');
    expect(result.trend.map(b => b.label)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(db.workshopRequest.findMany.mock.calls[0][0].where.createdAt).toEqual({ gte: new Date('2026-08-30T17:00:00Z'), lt: new Date('2026-12-02T17:00:00Z') });
  });
});
