import { ForbiddenException } from '@nestjs/common';
import { OperationalActor } from '../common/utils/operational-access';
import { PrismaService } from '../prisma/prisma.service';
import { effectivePermissions } from './account-permissions';
import { administrationRequest, delegatedAdministration, PermissionAction, permits } from './permission-catalog';

export const catalogGrant = Symbol('catalogGrant');

type Actor = OperationalActor & { code?: string };

export function hasAdministrationGrant(request: { [catalogGrant]?: boolean; user?: Actor; originalUrl?: string; url?: string; method: string; body?: Record<string, unknown> }) {
  if (request[catalogGrant]) return true;
  const path = String(request.originalUrl || request.url).split('?')[0].replace(/^\/api(?=\/)/, '');
  const required = administrationRequest(path, request.method, request.body || {});
  return !!required?.screens.some(screen => delegatedAdministration(request.user, screen, required.action));
}

// A delegated administrator may only pass on permissions they hold.
export async function checkDelegation(db: PrismaService, actor: Actor, path: string, method: string, body: Record<string, unknown>) {
  if (['GET', 'HEAD'].includes(method)) return;
  const held = effectivePermissions({ ...actor.permissionGroup, code: actor.permissionGroup.code || '', id: actor.permissionGroupId });
  const check = (permissions: unknown) => {
    for (const [key, actions] of Object.entries(permissions || {})) {
      if (!Array.isArray(actions) || actions.some((action: PermissionAction) => !permits(held, key, action)))
        throw new ForbiddenException('Chỉ quản lý và cấp lại các quyền trong phạm vi được ủy quyền.');
    }
  };
  const targetId = Number(path.match(/^\/(?:users|permission-groups\/accounts)\/(\d+)/)?.[1] || body.accountId);
  if (targetId) {
    const target = await db.user.findUnique({ where: { id: targetId },
      select: { role: true, application: true, permissionGroup: true, personalAccess: true } });
    if (!target || targetId === actor.id || target.application !== 'FLEET' || target.role === 'SUPER_ADMIN')
      throw new ForbiddenException('Tài khoản nằm ngoài phạm vi ủy quyền.');
    if (target.permissionGroup) check(effectivePermissions(target.permissionGroup, target.personalAccess));
  }
  const editId = Number(path.match(/^\/permission-groups\/(\d+)$/)?.[1]);
  const groupId = editId || Number(body.groupId);
  if (groupId) {
    const group = await db.fleetPermissionGroup.findUnique({ where: { id: groupId } });
    if (!group || editId === actor.permissionGroupId || editId && body.code && body.code !== group.code)
      throw new ForbiddenException('Không được sửa nhóm của mình hoặc thay đổi mã nhóm.');
    if (editId && 'isActive' in body && body.isActive !== group.isActive && !permits(held, 'menuAdminGroups', 'status'))
      throw new ForbiddenException('Chưa có quyền thay đổi trạng thái nhóm.');
    check(effectivePermissions(group));
  }
  if (body.permissions) check(body.permissions);
}
