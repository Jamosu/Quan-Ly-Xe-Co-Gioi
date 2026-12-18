import { WorkExceptionsService } from './work-exceptions.service';
jest.mock('../common/utils/backend-application', () => ({ backendApplication: () => 'FLEET' }));
it('runs automatic detection periodically and stops its timer on shutdown', async () => {
  jest.useFakeTimers();
  const service = new WorkExceptionsService({} as never);
  const periodic = jest.spyOn(service as unknown as { periodic: () => Promise<void> }, 'periodic').mockResolvedValue(undefined);
  jest.spyOn(service as unknown as { drainDiaryJobs: () => Promise<void> }, 'drainDiaryJobs').mockResolvedValue(undefined);
  service.onModuleInit();
  await jest.advanceTimersByTimeAsync(5 * 60000);
  expect(periodic).toHaveBeenCalledTimes(1);
  service.onModuleDestroy();
  await jest.advanceTimersByTimeAsync(5 * 60000);
  expect(periodic).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
});

it('finishes a past diary job using UC19 rules even when a GPS provider is available', async () => {
  const job = { managementUnitId: 7, reportDate: new Date('2026-11-15'), revision: 2, attempts: 0 };
  const unit = { id: 7, complexCode: 'KOUN_MOM' };
  const db = {
    driverManagementUnit: { findUnique: jest.fn().mockResolvedValue(unit) },
    fleetDiaryReconcileJob: {
      findMany: jest.fn().mockResolvedValue([job]),
      findUnique: jest.fn().mockResolvedValue(job),
      deleteMany: jest.fn(),
    },
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => work(db),
  };
  const lease = { unitId: 7, token: 'test-lease' };
  const service = new WorkExceptionsService(db as never, {} as never);
  const internals = service as unknown as {
    drainDiaryJobs: () => Promise<void>;
    withUnitLock: (id: number, work: (held: typeof lease) => Promise<void>) => Promise<void>;
    renewLease: () => Promise<void>;
    evaluate: (...args: unknown[]) => Promise<void>;
  };
  jest.spyOn(internals, 'withUnitLock').mockImplementation((_, work) => work(lease));
  jest.spyOn(internals, 'renewLease').mockResolvedValue(undefined);
  const evaluate = jest.spyOn(internals, 'evaluate').mockResolvedValue(undefined);

  await internals.drainDiaryJobs();

  expect(evaluate).toHaveBeenCalledTimes(1);
  expect(evaluate).toHaveBeenCalledWith([unit], { from: '2026-11-15', to: '2026-11-15' }, undefined, lease);
  expect(db.fleetDiaryReconcileJob.deleteMany).toHaveBeenCalledWith({ where: { managementUnitId: 7, reportDate: job.reportDate, revision: 2 } });
});

it('returns a saved configuration without waiting for any unit reconciliation', async () => {
  const db = {
    alertRule: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn().mockResolvedValue({ id: 5, configJson: {} }) },
    operationalAuditLog: { create: jest.fn() },
    $transaction: async (work: (tx: unknown) => Promise<unknown>) => work(db),
  };
  const service = new WorkExceptionsService(db as never);
  jest.spyOn(service, 'context').mockResolvedValue({ units: [], driversNeedingReview: [], settings: [{
    complexCode: 'KOUN_MOM', complexName: 'Koun Mom', version: 0, effectiveFrom: null, config: { fuelPeriod: 'MONTH', fuelTolerancePercent: null, gpsHoursTolerance: undefined, gpsMaxGapMinutes: undefined },
    history: [], updatedBy: null, canConfigureScope: true,
  }] });
  const enqueue = jest.spyOn(service as unknown as { enqueue: () => Promise<void> }, 'enqueue');
  await expect(service.saveConfig({
    complexCode: 'KOUN_MOM', expectedVersion: 0, effectiveFrom: '2026-12-02', reason: 'Kiểm thử',
    config: { fuelPeriod: 'MONTH', fuelTolerancePercent: 10 },
  }, { id: 1, role: 'SUPER_ADMIN', unit: 'KOUN_MOM' })).resolves.toMatchObject({ version: 1 });
  expect(db.operationalAuditLog.create).toHaveBeenCalledTimes(1);
  expect(enqueue).not.toHaveBeenCalled();
});
