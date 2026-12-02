import { Role, Unit } from '@prisma/client';
import { WorkPlansService } from './work-plans.service';
import { scopedManagementUnitIds } from '../common/utils/management-scope';

jest.mock('../common/utils/management-scope', () => ({ scopedManagementUnitIds: jest.fn(), assertManagementUnitAccess: jest.fn() }));
const catalogs = [
  { id: 'KM', code: 'KOUN_MOM', name: 'Koun Mom', type: 'COMPLEX', metadataJson: {} },
  { id: 'DP1', code: 'DP1', name: 'Xí nghiệp DP1', type: 'ENTERPRISE', metadataJson: { organizationParentId: 'KM' } },
  { id: 'DP2', code: 'DP2', name: 'Xí nghiệp DP2', type: 'ENTERPRISE', metadataJson: { organizationParentId: 'KM' } },
];
function setup() {
  const db = {
    catalogItem: { findMany: jest.fn().mockImplementation(({ where }) => Promise.resolve(where.type === 'DISPATCH_JOB_ITEM' ? [] : catalogs)) },
    driverManagementUnit: { findMany: jest.fn().mockResolvedValue([{ id: 8, name: 'CGTC DP', level: 'TEAM', complexCode: 'KOUN_MOM' }]), findUnique: jest.fn().mockResolvedValue({ id: 8, status: 'ACTIVE', complexCode: 'KOUN_MOM' }) },
    driverManagementAccessScope: { findMany: jest.fn().mockResolvedValue([]) },
    fleetWorkPlan: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 1, ...data })) },
    operationalAuditLog: { create: jest.fn() }, $transaction: jest.fn(),
  };
  db.$transaction.mockImplementation(fn => fn(db));
  jest.mocked(scopedManagementUnitIds).mockResolvedValue(null);
  return { db, service: new WorkPlansService(db as never) };
}
const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
const body = { clientRequestId: '25fef37b-7c03-401d-bae2-a1d05eed9b8f', title: 'Kế hoạch DP1', managementUnitId: '8', requestingEnterpriseId: 'DP1', mode: 'manual' };

it('lists company enterprises separately from mechanical executing units', async () => {
  const { service, db } = setup();
  db.driverManagementUnit.findMany.mockResolvedValue([{ id: 9, name: 'Khu vực Daun Penh', level: 'OWNER', complexCode: 'KOUN_MOM' }, { id: 8, name: 'CGTC DP', level: 'TEAM', complexCode: 'KOUN_MOM' }]);
  const context = await service.context(actor);
  expect(context.requestingEnterprises.map(row => row.id)).toEqual(['DP1', 'DP2']);
  expect(context.executingUnits.map(row => row.id)).toEqual([8]);
  expect(context.executingUnits[0].name).toBe('CGTC DP');
});

it('keeps an enterprise account limited to its own sender even without fleet scopes', async () => {
  const { service, db } = setup();
  jest.mocked(scopedManagementUnitIds).mockResolvedValue([]);
  const enterpriseActor = { ...actor, enterpriseId: 'DP1' };
  expect((await service.context(enterpriseActor)).requestingEnterprises.map(row => row.id)).toEqual(['DP1']);
  await expect(service.upload({ ...body, requestingEnterpriseId: 'DP2' }, undefined, enterpriseActor)).rejects.toThrow('không thuộc tài khoản');
  expect(db.fleetWorkPlan.create).not.toHaveBeenCalled();
});

it('creates a manual plan without a file and preserves the enterprise source', async () => {
  const { service, db } = setup();
  expect(await service.upload(body, undefined, actor)).toMatchObject({ requestingEnterpriseId: 'DP1', requestingUnitId: null, sourceFilePath: null, sourceFileName: null, extractionStatus: 'NEEDS_REVIEW', itemsJson: [] });
  expect(db.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'FLEET_PLAN_RECEIVE' }) }));
});

it('requires a source in file mode and validates invalid enterprise identifiers', async () => {
  const { service } = setup();
  await expect(service.upload({ ...body, mode: 'file' }, undefined, actor)).rejects.toThrow('Đính kèm file');
  await expect(service.upload({ ...body, requestingEnterpriseId: '8' }, undefined, actor)).rejects.toThrow('Xí nghiệp gửi');
});

it('does not let A05 without an assigned enterprise choose a sender from broad scopes', async () => {
  const { service } = setup();
  const unassigned = { ...actor, role: Role.FARM_MANAGER, permissionGroup: { code: 'A05', isActive: true, permissions: { workPlans: ['view'] } } };
  await expect(service.context(unassigned)).rejects.toThrow('chưa được gán xí nghiệp');
});

it('loads a direct plan by id for its sender or executing unit and hides the storage path', async () => {
  const { service, db } = setup();
  db.fleetWorkPlan.findUnique.mockResolvedValue({ id: 71, managementUnitId: 8, requestingEnterpriseId: 'DP1', sourceFilePath: 'internal-file', batches: [{ id: 25 }] });
  jest.mocked(scopedManagementUnitIds).mockResolvedValue([]);
  const sender = { ...actor, role: Role.FARM_MANAGER, enterpriseId: 'DP1' };
  const detail = await service.detail(71, sender);
  expect(detail).toMatchObject({ id: 71, batches: [{ id: 25 }] });
  expect(detail).not.toHaveProperty('sourceFilePath');
  await expect(service.detail(71, { ...sender, enterpriseId: 'DP2' })).rejects.toThrow('không thuộc');
  jest.mocked(scopedManagementUnitIds).mockResolvedValue([8]);
  await expect(service.detail(71, { ...sender, enterpriseId: 'DP2' })).resolves.toMatchObject({ id: 71 });
});
