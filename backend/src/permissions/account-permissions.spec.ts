import { effectivePermissions } from './account-permissions';
import { checkDelegation } from './administration';
import { PermissionGroupsService } from './permission-groups.service';

it('saves personal grants, preserves inherited rights and rejects stale changes', async () => {
  const group = { id: 7, code: 'CUSTOM', permissions: { workplace: ['view'] } };
  const user = { permissionGroup: group, personalAccess: null };
  const tx = {
    user: { findFirst: jest.fn().mockResolvedValue(user) },
    fleetAccountPermission: { upsert: jest.fn(({ create }) => user.personalAccess = create) },
    operationalAuditLog: { create: jest.fn() },
  };
  const service = new PermissionGroupsService({ $transaction: run => run(tx), ...tx } as never);
  const dto = { groupId: 7, revision: 0, permissions: { menuAdminAudit: ['view', 'export'] } };
  await service.savePersonal(4, dto, 1);
  expect((await service.personal(4)).permissions).toEqual(dto.permissions);
  expect(effectivePermissions(group, user.personalAccess)).toMatchObject({ ...group.permissions, ...dto.permissions });
  expect(effectivePermissions({ ...group, id: 8 }, user.personalAccess)).not.toHaveProperty('menuAdminAudit');
  await expect(service.savePersonal(4, dto, 1)).rejects.toThrow('đã thay đổi');
  await expect(service.savePersonal(4, { ...dto, revision: 1 }, 4)).rejects.toThrow('tự cấp');
  await service.savePersonal(4, { ...dto, revision: 1, permissions: {} }, 1);
  expect(effectivePermissions(group, user.personalAccess)).not.toHaveProperty('menuAdminAudit');
  expect(tx.operationalAuditLog.create).toHaveBeenCalledTimes(2);
});

it('denies delegated changes to oneself, own group or superior privileges', async () => {
  const group = { id: 2, code: 'CUSTOM', isActive: true, permissions: { menuAdminGroups: ['view', 'edit', 'individual'] } };
  const actor = { id: 7, permissionGroupId: 2, permissionGroup: group } as never;
  const db = { user: { findUnique: async () => ({ role: 'FARM_MANAGER', application: 'FLEET', permissionGroup: group }) },
    fleetPermissionGroup: { findUnique: async () => group } } as never;
  await expect(checkDelegation(db, actor, '/permission-groups/2', 'PATCH', {})).rejects.toThrow('nhóm của mình');
  await expect(checkDelegation(db, actor, '/permission-groups/accounts/7/permissions', 'PATCH', {})).rejects.toThrow('phạm vi');
  await expect(checkDelegation(db, actor, '/permission-groups/accounts/8/permissions', 'PATCH', { permissions: { menuAdminAudit: ['view'] } })).rejects.toThrow('phạm vi');
});
