import { OperationalInsightsService } from './operational-insights.service';
it('keeps plan identity and separates quantities in the selected day from cumulative batch progress', async () => {
 const plan = { id: 71, title: 'Kế hoạch DP1', requestingEnterprise: { id: 'DP1', name: 'XN DP1' }, requestingUnit: null };
 const db = {
  fleetWorkBatch: { findMany: jest.fn().mockResolvedValue([{ id: 25, plan, managementUnit: { name: 'CGTC DP' }, managementUnitId: 8, title: 'Cày đất', workLocation: 'Lô A1 / Thửa 3', jobId: 'JOB', startDate: new Date('2026-11-01'), expectedEndDate: null, closedAt: null, outputUnit: 'ha', targetQuantity: 20, assignments: [{ id: 1, vehicleId: 1, implementId: null, dailyReports: [
    { reportDate: new Date('2026-11-17'), meterType: 'HOURS', valuesJson: { outputUnit: 'ha', actualOutput: 3 } },
    { reportDate: new Date('2026-11-18'), meterType: 'HOURS', valuesJson: { outputUnit: 'ha', actualOutput: 5 } },
  ] }, { id: 2, vehicleId: 2, implementId: null, dailyReports: [
    { reportDate: new Date('2026-11-18'), meterType: 'HOURS', valuesJson: { outputUnit: 'ha', actualOutput: 4 } },
  ] }] }]) }, alertEvent: { findMany: jest.fn().mockResolvedValue([]) }, fleetFieldInspection: { findMany: jest.fn().mockResolvedValue([]) }, fleetBorrowing: { findMany: jest.fn().mockResolvedValue([]) },
 };
 const service = new OperationalInsightsService(db as never);
 jest.spyOn(service, 'summary').mockResolvedValue({ from: '2026-11-18', to: '2026-11-18', unitSummary: [{ id: 8 }], registry: [{ assetKey: 'VEHICLE:1' }], daily: [{ assetKey: 'VEHICLE:1', reports: [{ values: { actualOutput: 5 } }] }] } as never);
 const report = await service.report({ date: '2026-11-18' }, {} as never);
 expect(report.batches[0]).toMatchObject({ plan, periodQuantity: 5, quantity: 8, progress: 40, workLocation: 'Lô A1 / Thửa 3' });
 expect(db.fleetWorkBatch.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ managementUnitId: { in: [8] } }), include: expect.objectContaining({ plan: expect.any(Object) }) }));
 const detail = await service.vehicleDay({ date: '2026-11-18', assetKey: 'VEHICLE:1' }, { role: 'FARM_MANAGER', permissionGroup: { isActive: true, permissions: { vehicleActivityReport: ['view'] } } } as never);
 expect(detail.daily[0].reports[0].values.actualOutput).toBe(5);
 expect(detail.batches[0]).toMatchObject({ periodQuantity: 9, quantity: 12, assets: 2 });
});

it.each([
 ['2026-11-25', '2026-11-18', 7],
 ['2026-11-18', '2026-11-18', 0],
 ['2026-11-15', '2026-11-18', -3],
 ['2027-01-01', '2026-12-31', 1],
 ['2024-02-28', '2024-03-01', -2],
 [null, '2026-11-18', null],
])('measures calendar days from the report end %s / %s, keeping an absent deadline null', async (deadline, date, expected) => {
 const db = {
  fleetWorkBatch: { findMany: jest.fn().mockResolvedValue([{ id: 1, startDate: new Date('2024-01-01'), expectedEndDate: deadline ? new Date(deadline) : null, assignments: [], targetQuantity: 20 }]) },
  alertEvent: { findMany: jest.fn().mockResolvedValue([]) }, fleetFieldInspection: { findMany: jest.fn().mockResolvedValue([]) }, fleetBorrowing: { findMany: jest.fn().mockResolvedValue([]) },
 };
 const service = new OperationalInsightsService(db as never);
 jest.spyOn(service, 'summary').mockResolvedValue({ from: date, to: date, unitSummary: [{ id: 8 }], registry: [] } as never);
 const report = await service.report({ date }, {} as never);
 expect(report.batches[0].daysToDeadline).toBe(expected);
});
