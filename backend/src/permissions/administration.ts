import { Prisma, Unit } from '@prisma/client';
import { enterpriseCatalogs } from '../common/utils/enterprise-catalog';
import { entryComplexes } from './entry-scope';
import { IT_GROUP } from './permission-catalog';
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

export type ScopeActor = Pick<Actor, 'id' | 'permissionGroup'>;
export async function adminComplexes(db: PrismaService, actor?: ScopeActor) {
  if (actor?.permissionGroup?.code !== IT_GROUP) return null;
  const codes = (await entryComplexes(db, actor)).filter(code => code !== Unit.TOAN_KLH);
  if (!codes.length) throw new ForbiddenException('A06 cần được cấp ít nhất một KLH.');
  return codes;
}

// A mixed-scope account must never be managed through its primary KLH alone.
export function accountScope(codes: string[]): Prisma.UserWhereInput {
  return {
    application: 'FLEET', role: { in: ['FARM_MANAGER', 'WORKSHOP_MANAGER', 'DRIVER'] },
    unit: { in: codes as Unit[] },
    driverManagementScopes: { every: { complexCode: { in: codes } } },
    OR: [{ employeeRecordId: null }, { employeeRecord: { complex: { in: codes } } }],
  };
}

async function checkAdminTarget(db: PrismaService, codes: string[], path: string, body: Record<string, unknown>) {
  const deny = () => { throw new ForbiddenException('Tài khoản hoặc đơn vị ngoài KLH được giao.'); };
  const id = Number(path.match(/^\/(?:users|permission-groups\/accounts)\/(\d+)/)?.[1] || body.accountId);
  if (id && !await db.user.findFirst({ where: { id, ...accountScope(codes) }, select: { id: true } })) deny();
  if (body.complexCode && !codes.includes(String(body.complexCode))) deny();
  if (body.complexes && (!Array.isArray(body.complexes) || body.complexes.some(code => !codes.includes(code)))) deny();
  if (body.employeeRecordId && !await db.employeeRecord.findFirst({
    where: { id: Number(body.employeeRecordId), complex: { in: codes } }, select: { id: true },
  })) deny();
  if (body.enterpriseId && !(await enterpriseCatalogs(db)).some(row => row.id === body.enterpriseId && codes.includes(row.complexCode))) deny();
  const units = new Set<number>(Array.isArray(body.managementUnitIds) ? body.managementUnitIds : []);
  const region = path.match(/^\/permission-groups\/units\/(\d+)\/region-scope$/);
  if (region) units.add(Number(region[1]));
  if (units.size && await db.driverManagementUnit.count({ where: { id: { in: [...units] }, complexCode: { in: codes } } }) !== units.size) deny();
}

// A delegated administrator may only pass on permissions they hold.
export async function checkDelegation(db: PrismaService, actor: Actor, path: string, method: string, body: Record<string, unknown>) {
  const codes = await adminComplexes(db, actor);
  if (codes) {
    if (/^\/permission-groups\/units\//.test(path)) throw new ForbiddenException('Không cấp quyền đơn vị từ tài khoản.');
    await checkAdminTarget(db, codes, path, body);
  }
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
    if (codes && target.permissionGroup?.code === IT_GROUP) throw new ForbiddenException('Chỉ Admin hệ thống quản lý tài khoản A06.');
    if (target.permissionGroup && !(codes && ['DRIVER','A01','A02','A03','A04','A05'].includes(target.permissionGroup.code)))
      check(effectivePermissions(target.permissionGroup, target.personalAccess));
  }
  const editId = Number(path.match(/^\/permission-groups\/(\d+)$/)?.[1]);
  const groupId = editId || Number(body.groupId);
  if (groupId) {
    const group = await db.fleetPermissionGroup.findUnique({ where: { id: groupId } });
    if (!group || editId === actor.permissionGroupId || editId && body.code && body.code !== group.code)
      throw new ForbiddenException('Không được sửa nhóm của mình hoặc thay đổi mã nhóm.');
    if (editId && 'isActive' in body && body.isActive !== group.isActive && !permits(held, 'menuAdminGroups', 'status'))
      throw new ForbiddenException('Chưa có quyền thay đổi trạng thái nhóm.');
    if (codes && group.code === IT_GROUP) throw new ForbiddenException('Chỉ Admin hệ thống được cấp nhóm A06.');
    if (!(codes && ['DRIVER','A01','A02','A03','A04','A05'].includes(group.code))) check(effectivePermissions(group));
  }
  if (body.permissions) check(body.permissions);
}
