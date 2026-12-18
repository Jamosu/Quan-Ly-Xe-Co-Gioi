import { driverManagementApi, DriverManagementUnit } from '../api/driverManagementApi';

export async function fleetImportUnits(complex: string) {
  const scope = complex;
  // The API restricts units by the authenticated user's effective grants.
  const units = await driverManagementApi.getUnits({ status: 'ACTIVE', level: 'TEAM', ...(scope !== 'ALL' ? { complexCode: scope } : {}) });
  return units.filter(unit => unit.status === 'ACTIVE' && unit.level === 'TEAM' && (scope === 'ALL' || unit.complexCode === scope));
}

export function importUnitManager(unit: DriverManagementUnit) {
  if (unit.responsibleEmployee) return {
    code: unit.responsibleEmployee.empCode,
    name: unit.responsibleEmployee.fullName,
    phone: unit.responsibleEmployee.phone || '',
  };
  return { code: '', name: unit.managerName || '', phone: unit.managerPhone || '' };
}
