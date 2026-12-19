import { AlertStatus, DriverEmploymentStatus, Role, Unit } from '@prisma/client';
import { AlertsService } from './alerts.service';
import { AlertCategory } from '@prisma/client';
import { AlertFilterDto } from './dto/alert-filter.dto';

describe('AlertsService read receipts', () => {
  const alert = { id: 9, status: AlertStatus.OPEN, unit: Unit.KOUN_MOM, complexCode: 'KOUN_MOM', dedupeKey: 'A:9' };
  const prisma = {
    alertEvent: {
      findUnique: jest.fn().mockResolvedValue(alert),
      update: jest.fn().mockResolvedValue({ ...alert, status: AlertStatus.IN_PROGRESS }),
    },
    alertReadReceipt: {
      upsert: jest.fn(({ create }) => Promise.resolve({ ...create, readAt: new Date('2026-09-13T00:00:00Z') })),
    },
  } as any;
  const service = new AlertsService(prisma);
  const actor = (id: number) => ({ id, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH, complexCode: null });

  beforeEach(() => jest.clearAllMocks());

  it('shows Workspace account requests only to the people who can approve them', async () => {
    const hidden = { alertType: { not: 'SSO_ACCESS_REQUEST' } };
    const admin = await (service as any).scopeWhere({ id: 1, application: 'FLEET', role: Role.SUPER_ADMIN, code: 'ADMIN-001', unit: Unit.TOAN_KLH });
    const management = await (service as any).scopeWhere({ id: 2, application: 'FLEET', role: Role.SUPER_ADMIN, code: 'QLTH-01', unit: Unit.TOAN_KLH });
    expect(admin.AND).not.toContainEqual(hidden);
    expect(management.AND).toContainEqual(hidden);
  });

  it('persists independent read receipts for two users', async () => {
    await service.markRead(9, actor(1));
    await service.markRead(9, actor(2));
    expect(prisma.alertReadReceipt.upsert.mock.calls[0][0].where.alertId_userId).toEqual({ alertId: 9, userId: 1 });
    expect(prisma.alertReadReceipt.upsert.mock.calls[1][0].where.alertId_userId).toEqual({ alertId: 9, userId: 2 });
  });

  it('marks read without changing the shared processing status', async () => {
    await service.markRead(9, actor(1));
    expect(prisma.alertEvent.update).not.toHaveBeenCalled();
  });

  it('changes shared status without creating a read receipt', async () => {
    await service.updateStatus(9, { status: AlertStatus.IN_PROGRESS }, actor(1));
    expect(prisma.alertEvent.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: AlertStatus.IN_PROGRESS }) }));
    expect(prisma.alertReadReceipt.upsert).not.toHaveBeenCalled();
  });
  it('keeps rental expiry open after reading and rejects both generic terminal statuses', async () => {
    prisma.alertEvent.findUnique.mockResolvedValueOnce({ ...alert, alertType: 'RENTAL_EXPIRED' });
    await service.markRead(9, actor(1));
    for (const status of [AlertStatus.RESOLVED, AlertStatus.DISMISSED]) {
      prisma.alertEvent.findUnique.mockResolvedValueOnce({ ...alert, alertType: 'RENTAL_EXPIRED' });
      await expect(service.updateStatus(9, { status, reason: 'Đã xem' }, actor(1))).rejects.toThrow('Gia hạn hoặc Tạm dừng');
    }
    expect(prisma.alertEvent.update).not.toHaveBeenCalled();
  });
});

describe('Fleet alerts exclude fuel dispensing and driver administration', () => {
  const originalApplication = process.env.BACKEND_APPLICATION;
  beforeEach(() => { process.env.BACKEND_APPLICATION = 'FLEET'; });
  afterEach(() => { if (originalApplication === undefined) delete process.env.BACKEND_APPLICATION; else process.env.BACKEND_APPLICATION = originalApplication; });
  it('does not query or reconcile removed sources, preserving historical alerts', async () => {
    const empty = () => ({ findMany: jest.fn().mockResolvedValue([]) });
    const db = { driverSosAlert: empty(), agriculturalImplement: empty(), vehicle: empty(), dispatchOrder: empty(), fuelDispenseTicket: empty(), internalFeedTrip: empty(), transportOrder: empty(), user: empty(), employeeRecord: empty(), alertEvent: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() } };
    await (new AlertsService(db as never) as any).reconcileCurrentSources();
    expect(db.fuelDispenseTicket.findMany).not.toHaveBeenCalled();
    expect(db.user.findMany).not.toHaveBeenCalled();
    expect(db.employeeRecord.findMany).not.toHaveBeenCalled();
    expect(db.alertEvent.findMany.mock.calls.some(([query]) => query.where.dedupeKey?.startsWith === 'COMPLIANCE:')).toBe(false);
  });
  it('excludes removed categories even when an explicit category filter is requested', async () => {
    const db = { alertEvent: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) }, alertRule: { findMany: jest.fn().mockResolvedValue([]) } };
    const service = new AlertsService(db as never);
    jest.spyOn(service as any, 'reconcileCurrentSources').mockResolvedValue(undefined);
    await service.findAll(Object.assign(new AlertFilterDto(), { category: AlertCategory.FUEL }), { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
    expect(db.alertEvent.count.mock.calls[0][0].where).toMatchObject({ category: 'FUEL', AND: [{ NOT: [{ category: 'FUEL' }, { category: 'COMPLIANCE', alertType: { not: 'RENTAL_EXPIRED' } }] }] });
    await service.getRules();
    expect(db.alertRule.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { category: { notIn: ['FUEL', 'COMPLIANCE'] }, NOT: { code: { startsWith: 'UC19_SETTINGS_' } } } }));
  });
  it('returns counts for all active purposes even when the diary list is filtered and paginated', async () => {
    const db = { alertEvent: { count: jest.fn().mockResolvedValue(3), findMany: jest.fn().mockResolvedValue([]),
      groupBy: jest.fn().mockResolvedValue([
        { category: 'MAINTENANCE', sourceType: 'MaintenanceOccurrence', _count: { _all: 640 } },
        { category: 'SYSTEM', sourceType: 'FLEET_DIARY_REMINDER', _count: { _all: 6 } },
        { category: 'DISPATCH', sourceType: 'DispatchOrder', _count: { _all: 4 } },
      ]) } };
    const service = new AlertsService(db as never);
    jest.spyOn(service as any, 'reconcileCurrentSources').mockResolvedValue(undefined);
    const result = await service.findAll(Object.assign(new AlertFilterDto(), { purpose: 'DIARY', page: 2, limit: 2, overview: '1' }),
      { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH });
    expect(result.summary).toMatchObject({ byPurpose: { MAINTENANCE: 640, DIARY: 6, DISPATCH: 4 } });
    expect(db.alertEvent.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ AND: expect.arrayContaining([{ sourceType: 'FLEET_DIARY_REMINDER' }]) }),
      skip: 2, take: 1,
    }));
  });

  it('retains rental expiry in list filters, statistics and read receipts while blocking driver/fuel events', async () => {
    const rental = { id: 9, category: AlertCategory.COMPLIANCE, alertType: 'RENTAL_EXPIRED', unit: Unit.KOUN_MOM, status: AlertStatus.OPEN, readReceipts: [] };
    const db = { alertEvent: { findUnique: jest.fn().mockResolvedValue(rental), count: jest.fn().mockResolvedValue(1), findMany: jest.fn().mockResolvedValue([rental]) }, alertReadReceipt: { upsert: jest.fn().mockResolvedValue({ readAt: new Date() }) } };
    const service = new AlertsService(db as never);
    jest.spyOn(service as any, 'reconcileCurrentSources').mockResolvedValue(undefined);
    const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
    const result = await service.findAll(Object.assign(new AlertFilterDto(), { category: AlertCategory.COMPLIANCE, readState: 'UNREAD' }), actor);
    expect(result.items).toHaveLength(1);
    expect(db.alertEvent.findMany.mock.calls[0][0].where).toMatchObject({ category: 'COMPLIANCE', AND: [{ NOT: [{ category: 'FUEL' }, { category: 'COMPLIANCE', alertType: { not: 'RENTAL_EXPIRED' } }] }] });
    const stats = await service.getStatistics(new AlertFilterDto(), actor);
    expect(stats.byCategory.find(item => item.category === AlertCategory.COMPLIANCE)).toMatchObject({ total: 1, open: 1 });
    expect(stats.byCategory.some(item => item.category === AlertCategory.FUEL)).toBe(false);
    await service.markRead(9, actor);
    expect(db.alertReadReceipt.upsert).toHaveBeenCalledTimes(1);
    for (const alert of [{ category: AlertCategory.COMPLIANCE, alertType: 'DRIVER_LICENSE' }, { category: AlertCategory.FUEL, alertType: 'RENTAL_EXPIRED' }]) {
      db.alertEvent.findUnique.mockResolvedValueOnce({ ...rental, ...alert });
      await expect(service.markRead(9, actor)).rejects.toThrow('không quản lý');
    }
  });
});

describe('AlertsService driver compliance reconciliation', () => {
  const originalApplication = process.env.BACKEND_APPLICATION;
  beforeEach(() => { process.env.BACKEND_APPLICATION = 'UNIT_DISPATCH'; jest.useFakeTimers().setSystemTime(new Date('2026-09-14T02:00:00.000Z')); });
  afterEach(() => { if (originalApplication === undefined) delete process.env.BACKEND_APPLICATION; else process.env.BACKEND_APPLICATION = originalApplication; });
  afterEach(() => jest.useRealTimers());

  it('uses DriverProfile dates, stores expiry metadata and skips resigned drivers', async () => {
    const emptySource = { findMany: jest.fn().mockResolvedValue([]) };
    const prisma = {
      maintenanceStandard: { count: jest.fn().mockResolvedValue(0) },
      driverSosAlert: emptySource, agriculturalImplement: emptySource,
      vehicle: { findMany: jest.fn().mockResolvedValue([]) },
      dispatchOrder: { findMany: jest.fn().mockResolvedValue([]) },
      fuelDispenseTicket: { findMany: jest.fn().mockResolvedValue([]) },
      internalFeedTrip: { findMany: jest.fn().mockResolvedValue([]) },
      transportOrder: { findMany: jest.fn().mockResolvedValue([]) },
      user: { findMany: jest.fn().mockResolvedValue([
        {
          id: 10, code: 'TX-010', fullName: 'Tài xế đang làm', unit: Unit.KOUN_MOM,
          employmentStatus: DriverEmploymentStatus.DANG_LAM_VIEC,
          licenseClass: null, licenseNumber: 'USER', licenseExpiryDate: new Date('2030-01-01T00:00:00.000Z'),
          healthCheckExpiryDate: new Date('2030-01-01T00:00:00.000Z'),
          driverProfile: {
            employmentStatus: DriverEmploymentStatus.DANG_LAM_VIEC,
            licenseClass: null, licenseNumber: 'PROFILE', licenseExpiryDate: new Date('2026-09-20T00:00:00.000Z'),
            healthCheckExpiryDate: new Date('2030-01-01T00:00:00.000Z'),
          },
        },
        {
          id: 11, code: 'TX-011', fullName: 'Tài xế đã nghỉ', unit: Unit.KOUN_MOM,
          employmentStatus: DriverEmploymentStatus.DANG_LAM_VIEC,
          licenseClass: null, licenseNumber: 'USER', licenseExpiryDate: new Date('2026-09-10T00:00:00.000Z'),
          healthCheckExpiryDate: new Date('2026-09-10T00:00:00.000Z'),
          driverProfile: { employmentStatus: DriverEmploymentStatus.DA_NGHI_VIEC },
        },
      ]) },
      employeeRecord: { findMany: jest.fn().mockResolvedValue([{ empCode: 'TX-010', complex: 'Koun Mom' }]) },
      alertRule: { findUnique: jest.fn() },
      alertEvent: {
        upsert: jest.fn(({ create }) => Promise.resolve(create)),
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
    } as any;
    const service = new AlertsService(prisma);

    await (service as any).reconcileCurrentSources();

    expect(prisma.alertEvent.upsert).toHaveBeenCalledTimes(1);
    expect(prisma.alertEvent.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        sourceType: 'DriverProfile',
        driverId: 10,
        complexCode: 'KOUN_MOM',
        targetUrl: '/lai-xe/quan-ly-gplx?driverId=10',
        metadataJson: { expiryDate: '2026-09-20', remainingDays: 6, complianceType: 'DRIVER_LICENSE' },
      }),
    }));
  });

  it('does not recreate fallback 250-hour alerts once global maintenance is active', async () => {
    const empty = { findMany: jest.fn().mockResolvedValue([]) };
    const prisma = { maintenanceStandard: { count: jest.fn().mockResolvedValue(2) }, driverSosAlert: empty, agriculturalImplement: empty, vehicle: { findMany: jest.fn().mockResolvedValue([]) }, dispatchOrder: empty, fuelDispenseTicket: empty, internalFeedTrip: empty, transportOrder: empty, user: empty, employeeRecord: empty, alertEvent: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() } };
    await (new AlertsService(prisma as any) as any).reconcileCurrentSources();
    expect(prisma.vehicle.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.vehicle.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ rentalEndDate: expect.any(Object) }) }));
  });
});
