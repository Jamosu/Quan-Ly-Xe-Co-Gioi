import { limitGroup } from './group-policy';
import { IT_GROUP, IT_GROUP_ACTIONS, PermissionMap, withGpsKmzPermission, withMechanicalRolePermission, withWorkLocationPermissions } from './permission-catalog';

type Group = { id: number; code: string; permissions: unknown };
type Personal = { groupId: number; permissions: unknown } | null;

export function effectivePermissions(group: Group, personal?: Personal) {
  const { code } = group;
  if (code === IT_GROUP) return structuredClone(IT_GROUP_ACTIONS);
  const base = withWorkLocationPermissions(code, withGpsKmzPermission(code, withMechanicalRolePermission(code, group.permissions)));
  if (!personal || personal.groupId !== group.id) return limitGroup(code, base, base);
  const result = { ...base };
  for (const [key, actions] of Object.entries(personal.permissions as PermissionMap)) {
    result[key] = [...new Set([...(base[key] || []), ...actions])];
  }
  return limitGroup(code, result, base);
}
