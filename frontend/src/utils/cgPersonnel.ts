import type { DriverManagementUnit } from '../api/driverManagementApi';

export interface CGPersonnel {
  id: number; empCode: string; fullName: string; position?: string; phone?: string;
  complex?: string; enterprise?: string; username?: string; status?: string;
}

const normalize = (value: string = '') => value.normalize('NFC').trim().toLocaleLowerCase('vi-VN');

export const isCGPersonnel = (employee: CGPersonnel, units: DriverManagementUnit[]) =>
  /quản lý|đội trưởng|tổ trưởng|phụ trách|trưởng (trạm|phòng|ban)/i.test(normalize(employee.position)) || personnelUnits(employee, units).some((unit) =>
    !!employee.phone && employee.phone === (unit.managerPhone || unit.currentManager?.manager?.phone)
    && normalize(unit.managerName || unit.currentManager?.manager?.fullName) === normalize(employee.fullName));

export const personnelUnits = (employee: CGPersonnel, units: DriverManagementUnit[]) => units.filter((unit) =>
  unit.complexCode === employee.complex && (
    normalize(unit.managerName || unit.currentManager?.manager?.fullName) === normalize(employee.fullName)
    || employee.enterprise?.split(' · ').some((name) => normalize(unit.name) === normalize(name))));

export const matchesPersonnelScope = (employee: CGPersonnel, units: DriverManagementUnit[], complex: string, owner: string) =>
  (complex === 'ALL' || employee.complex === complex)
  && (owner === 'ALL' || personnelUnits(employee, units).some((unit) => String(unit.parentId) === owner));
