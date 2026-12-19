import { IT_GROUP } from '../../../../backend/src/permissions/permission-catalog';
import { isCatalogAdmin } from '../../config/fleetCatalogs';

interface Account {
  id: number;
  code?: string;
  role?: string;
  username: string;
  fullName: string;
  unit: string;
  isActive: boolean;
  createdAt: string;
}

// Only the display group changes. Admin privileges still come from the Fleet role.
export function adminAccounts(users: Account[], groups: { code: string; name: string }[]) {
  const group = groups.find(item => item.code === IT_GROUP);
  if (!group) return [];
  return users.filter(isCatalogAdmin).map(user => ({
    ...user, permissionGroup: { code: group.code, name: group.name },
    permissionGroupId: null, driverManagementScopes: [],
  }));
}
