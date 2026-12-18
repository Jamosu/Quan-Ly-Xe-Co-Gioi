import { validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { requestPermission, PERMISSION_SCREENS, TCG_UNIT_ACTIONS } from '../permissions/permission-catalog';
import { CreateExplanationDto, ReviewExplanationDto, SaveExplanationDto } from './explanation.dto';
import { ExplanationsService } from './explanations.service';
import { Role, Unit } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { explanationRecipient, qualifiesForExplanation } from './explanation-automation';

describe('UC21 validation and permission boundaries', () => {
  it.each([
    ['GET', '/exception-explanations', 'view'],
    ['GET', '/exception-explanations/diary-preview', 'create'],
    ['GET', '/exception-explanations/2/documents/3', 'view'],
    ['POST', '/exception-explanations', 'create'],
    ['PATCH', '/exception-explanations/2/draft', 'edit'],
    ['POST', '/exception-explanations/2/submit', 'edit'],
    ['POST', '/exception-explanations/2/review', 'approve'],
    ['POST', '/exception-explanations/2/recall', 'approve'],
  ])('maps %s %s to %s', (method, path, action) => {
    expect(requestPermission(path, method, {}, {})).toMatchObject({ screens: ['exceptionExplanations'], action });
  });
  it.each([
    ['GET', '/exception-explanations/reminders'],
    ['GET', '/exception-explanations/reminders/3'],
    ['PATCH', '/exception-explanations/reminders/3/read'],
  ])('allows the diary view permission only for reading reminders (%s %s)', (method, path) => {
    expect(requestPermission(path, method, {}, {})).toMatchObject({ screens: ['exceptionExplanations', 'dailyReports'], action: 'view' });
  });
  it('permits A05 to supplement explanations but not review them', async () => {
    const service = new ExplanationsService({} as PrismaService, {} as never);
    const actor = { id: 7, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroupId: 2,
      permissionGroup: { code: 'A05', isActive: true, permissions: { exceptionExplanations: ['view', 'edit'] } } };
    expect(() => service['permit'](actor, 'edit')).not.toThrow();
    expect(() => service['permit'](actor, 'approve')).toThrow();
  });
  it('allows A04 to be explicitly granted view/edit, without approval or creation', () => {
    expect(TCG_UNIT_ACTIONS.exceptionExplanations).toEqual(['view', 'edit']);
    expect(PERMISSION_SCREENS.find(row => row.key === 'exceptionExplanations')?.actions).toEqual(['view', 'create', 'edit', 'approve']);
  });
  it('opens automatic requests for overdue diaries and confirmed UC19 violations', () => {
    expect(qualifiesForExplanation('MISSING', 'VIOLATION', { reportOverdue: true })).toBe(true);
    expect(qualifiesForExplanation('MISSING', 'REVIEW', { scheduleGap: { active: true, level: 'ALERT' } })).toBe(false);
    expect(qualifiesForExplanation('MISSING', 'REVIEW', { scheduleGap: { active: true, level: 'REMINDER' } })).toBe(false);
    expect(qualifiesForExplanation('FUEL', 'VIOLATION')).toBe(true);
    expect(qualifiesForExplanation('FUEL', 'REVIEW')).toBe(false);
    expect(qualifiesForExplanation('PURPOSE', 'VIOLATION')).toBe(true);
    expect(qualifiesForExplanation('PURPOSE', 'INSUFFICIENT')).toBe(false);
    expect(qualifiesForExplanation('GPS', 'VIOLATION')).toBe(false);
  });
  it('rejects a client-supplied status, invalid source, foreign document types and missing version', () => {
    expect(validateSync(plainToInstance(CreateExplanationDto, { source: 'ALERT', sourceId: -1, requestText: [] })).length).toBeGreaterThan(0);
    expect(validateSync(plainToInstance(SaveExplanationDto, { cause: '', result: '', documentIds: ['2'] })).length).toBeGreaterThan(0);
    expect(validateSync(plainToInstance(ReviewExplanationDto, { expectedVersion: 0, decision: 'OPEN', note: 'x' })).length).toBeGreaterThan(0);
    expect(validateSync(plainToInstance(SaveExplanationDto, { expectedVersion: 1, cause: '', result: '', documentIds: [1, 1] })).length).toBeGreaterThan(0);
  });
  it('fails before querying data when a legacy user has no explicit UC21 permission', async () => {
    const db = { fleetExceptionExplanation: { findMany: jest.fn() } };
    const service = new ExplanationsService(db as unknown as PrismaService, {} as never);
    await expect(service.list({ limit: 10 }, { id: 7, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM })).rejects.toThrow('Chưa được cấp quyền');
    expect(db.fleetExceptionExplanation.findMany).not.toHaveBeenCalled();
  });
});

describe('Grouped diary requests', () => {
  const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
  function setup() {
    const unit = { id: 138, name: 'DP1', complexCode: 'KOUN_MOM' };
    const db = {
      $transaction: (fn: any) => fn(db), $queryRaw: jest.fn(),
      vehicle: { findUniqueOrThrow: async () => ({ code: 'XE1', name: 'Máy' }) },
      driverManagementUnit: { findUniqueOrThrow: async () => unit },
      user: { findUniqueOrThrow: async () => ({ username: 'cg', fullName: 'CG' }) },
      alertEvent: {
        findUnique: async () => ({ id: 5, vehicleId: 1, sourceType: 'FLEET_UC19', managementUnitId: unit.id,
          alertType: 'MISSING', status: 'OPEN', metadataJson: { evidence: { details: { reportOverdue: true } } } }),
        findMany: jest.fn().mockResolvedValue([{ id: 5 }, { id: 8 }, { id: 9 }]),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      fleetExceptionExplanation: { findFirst: jest.fn(), create: jest.fn(({ data }) => ({ ...data, id: 20, documents: [], _count: { linkedAlerts: 0 } })) },
      operationalAuditLog: { create: jest.fn() },
    };
    return { db, service: new ExplanationsService(db as never, {} as never) };
  }
  const request = { source: 'UC19' as const, sourceId: 5, requestText: 'Giải trình', diaryAlertIds: [9, 5, 8] };
  it('links all uncovered vehicle days in the same unit, once', async () => {
    const { db, service } = setup();
    const result = await service.create(request, actor);
    expect(result.alertCount).toBe(3);
    expect(db.fleetExceptionExplanation.create).toHaveBeenCalledTimes(1);
    expect(db.alertEvent.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ managementUnitId: 138, explanation: null, sharedExplanationId: null,
        explanationClosedAt: null, id: { in: [8, 9] }, OR: [{ vehicleId: { not: null } }, { implementId: { not: null } }] }),
      data: { sharedExplanationId: 20 },
    }));
  });
  it('rejects a stale subset before creating any dossier', async () => {
    const { db, service } = setup();
    await expect(service.create({ ...request, diaryAlertIds: [5] }, actor)).rejects.toThrow(/thay đổi/);
    expect(db.fleetExceptionExplanation.create).not.toHaveBeenCalled();
  });
  it('denies preview without create and denies confirmation outside A03', async () => {
    const { service } = setup();
    const limited = { ...actor, role: Role.FARM_MANAGER, permissionGroupId: 2, permissionGroup: {
      code: 'A04', isActive: true, permissions: { exceptionExplanations: ['view','approve'], workExceptions: ['view'] },
    } };
    await expect(service.diaryPreview(138, limited)).rejects.toThrow(/quyền/);
    await expect(service.review(20, { decision: 'CLOSED', expectedVersion: 1, note: 'ok' }, limited)).rejects.toThrow(/A03/);
  });
});
it('requires signed evidence for active D+3 and resolves the grouped days and unit notices together', async () => {
  const actor = { id: 1, role: Role.FARM_MANAGER, unit: Unit.KOUN_MOM, permissionGroupId: 3, permissionGroup: {
    code: 'A03', isActive: true, permissions: { exceptionExplanations: ['view', 'approve'], workExceptions: ['view'] },
  } };
  const row = { id: 17, version: 1, status: 'SUBMITTED', complexCode: 'KOUN_MOM', diaryDossier: true,
    alertEventId: 7, _count: { linkedAlerts: 2 }, events: [], linkedInspections: [], documents: [], submissions: [{ documentIds: [] }] };
  const db = {
    $transaction: (fn: any) => fn(db), $queryRaw: jest.fn(), $executeRaw: jest.fn(),
    alertEvent: { findMany: jest.fn().mockResolvedValue([{ id: 8 }, { id: 9 }]), updateMany: jest.fn() },
    fleetExceptionExplanation: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), update: jest.fn(),
      findUniqueOrThrow: async () => ({ ...row, status: 'CLOSED' }) },
    user: { findUniqueOrThrow: async () => ({ username: 'a03', fullName: 'CG' }) },
    driverManagementAccessScope: { findFirst: async () => ({ complexCode: 'KOUN_MOM' }) },
    operationalAuditLog: { create: jest.fn() }, fleetDocument: { create: jest.fn().mockResolvedValue({ id: 42 }) },
  };
  const service = new ExplanationsService(db as never, {} as never);
  jest.spyOn(service as any, 'row').mockResolvedValue(row);
  jest.spyOn(service as any, 'overdueSources').mockResolvedValue([7,8,9].map(id => ({ id, assetKey: 'VEHICLE:' + id, decisionEligible: true })));
  const request = { expectedVersion: 1, decision: 'CONTINUE' as const, note: 'Hoàn thành' };
  await expect(service.review(17, request, actor)).rejects.toThrow(/đã ký/);
  expect(db.$executeRaw).not.toHaveBeenCalled();
  const result = await service.review(17, { ...request, documentRef: 'UNIT-TEST', documentUrl: 'https://drive.google.com/file/d/UnitTestSignedFileReferenceOnly/view' }, actor);
  expect(result.status).toBe('CLOSED');
  expect(db.$executeRaw).toHaveBeenCalledTimes(1);
  expect(db.$executeRaw.mock.calls[0].at(-1).values).toEqual([7,8,9]);
  expect(db.alertEvent.updateMany).toHaveBeenCalledWith(expect.objectContaining({
    where: { sourceType: 'FLEET_UC21_NOTICE', sourceId: '17', status: 'OPEN' },
    data: expect.objectContaining({ status: 'RESOLVED' }),
  }));
});
describe('Unit explanation recipient', () => {
  const manager = (id: number) => ({ id, role: Role.FARM_MANAGER, permissionGroupId: 4, permissionGroup: {
    code: 'A04', isActive: true, permissions: { exceptionExplanations: ['view', 'edit'] },
  } });
  const unit = { id: 138, complexCode: 'KOUN_MOM', parentId: null };
  const source = { managementUnitId: unit.id, inspectionId: 7, alertEventId: null };
  function setup(candidates: number[], primary?: number) {
    const scopes = candidates.map(id => ({ user: manager(id) }));
    return {
      driverManagementUnit: { findUnique: async () => unit, findMany: async () => [unit] },
      managementUnitManagerAssignment: { findMany: async () => primary ? [{ managementUnitId: 138, manager: manager(primary) }] : [] },
      driverManagementAccessScope: { findMany: async (query: { where: { userId?: number } }) =>
        query.where.userId ? [{ managementUnitId: 138, complexCode: 'KOUN_MOM', isManagerProjection: false }] : scopes },
    };
  }
  it('uses the primary A04 even without the standalone inspection menu', async () => {
    expect(await explanationRecipient(setup([8,9], 7) as never, source)).toBe(7);
  });
  it('selects a single direct A04 and refuses ambiguous recipients', async () => {
    expect(await explanationRecipient(setup([8]) as never, source)).toBe(8);
    expect(await explanationRecipient(setup([8,9]) as never, source)).toBeNull();
    expect(await explanationRecipient(setup([]) as never, source)).toBeNull();
  });
});
