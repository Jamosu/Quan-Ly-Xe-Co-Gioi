import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export const UNIT_MANAGER_TITLE = 'Trưởng cơ giới XN';
export const employed = (status: string) => ['Hoạt động', 'Đang làm việc'].includes(status);
export const employeeIsDriver = (position?: string | null) => /tài xế|lái xe|thợ lái/.test((position || '').normalize('NFC').trim().toLocaleLowerCase('vi-VN'));
export const eligibleUnitPersonnel = (employee: { position?: string | null; isTeamLeader?: boolean }) => employee.position === UNIT_MANAGER_TITLE;

export async function setUnitDepots(tx: Prisma.TransactionClient, unitId: number, complexCode: string, depotIds: number[], mainDepotId?: number | null) {
  const ids = [...new Set(depotIds)];
  if (!ids.length) throw new BadRequestException('Phạm vi phụ trách phải có ít nhất một bãi giữ xe.');
  const depots = await tx.operationalLocation.findMany({ where: { id: { in: ids } } });
  if (depots.length !== ids.length || depots.some(depot => depot.type !== 'DEPOT' || depot.complexCode !== complexCode || !depot.active)) {
    throw new BadRequestException('Chọn bãi giữ xe đang hoạt động trong cùng Khu liên hợp.');
  }
  const primary = mainDepotId || ids[0];
  if (!ids.includes(primary)) throw new BadRequestException('Bãi chính phải nằm trong danh sách bãi của phạm vi.');
  await tx.managementUnitDepot.deleteMany({ where: { managementUnitId: unitId, depotId: { notIn: ids } } });
  await tx.managementUnitDepot.createMany({ data: ids.map(depotId => ({ managementUnitId: unitId, depotId })), skipDuplicates: true });
  await tx.driverManagementUnit.update({ where: { id: unitId }, data: { mainDepotId: primary } });
}

export async function setUnitPersonnel(tx: Prisma.TransactionClient, unitId: number, employeeId: number | null,
  options: { replaceExisting?: boolean; expectedEmployeeId?: number | null; reason?: string } = {}) {
  await tx.$queryRaw`SELECT id FROM driver_management_units WHERE id = ${unitId} FOR UPDATE`;
  const unit = await tx.driverManagementUnit.findUnique({ where: { id: unitId }, include: { depots: { include: { depot: true } } } });
  if (!unit) throw new NotFoundException('Không tìm thấy phạm vi phụ trách.');
  if (options.expectedEmployeeId !== undefined && options.expectedEmployeeId !== unit.responsibleEmployeeId) {
    throw new ConflictException('Người phụ trách vừa thay đổi. Làm mới trang trước khi lưu.');
  }
  const employee = employeeId === null ? null : await tx.employeeRecord.findUnique({ where: { id: employeeId } });
  if (employeeId !== null) {
    if (!employee || employee.complex !== unit.complexCode || !employed(employee.status) || !eligibleUnitPersonnel(employee) || unit.status !== 'ACTIVE') {
      throw new BadRequestException('Chọn Trưởng cơ giới XN đang làm việc, thuộc cùng KLH với phạm vi đang hoạt động.');
    }
    if (!unit.depots.some(link => link.depot.active && link.depot.type === 'DEPOT' && link.depot.complexCode === unit.complexCode)) {
      throw new BadRequestException('Phạm vi chưa có bãi giữ xe. Gắn bãi tại Cơ cấu đơn vị trước khi phân công.');
    }
    if ((unit.responsibleEmployeeId || unit.managerName) && unit.responsibleEmployeeId !== employee.id && !options.replaceExisting) {
      throw new ConflictException('Phạm vi đã có người phụ trách. Dùng Thay thế nhân sự để giữ lịch sử.');
    }
  }
  if (unit.responsibleEmployeeId !== employeeId) {
    const now = new Date();
    await tx.unitPersonnelAssignment.updateMany({ where: { managementUnitId: unitId, kind: 'MECHANICAL_HEAD', endedAt: null }, data: { endedAt: now } });
    if (employee) await tx.unitPersonnelAssignment.create({ data: {
      managementUnitId: unitId, employeeId: employee.id, employeeCode: employee.empCode,
      employeeName: employee.fullName, employeePhone: employee.phone, position: employee.position,
      startedAt: now, reason: options.reason || 'Phân công nhân sự phụ trách',
    } });
  }
  return tx.driverManagementUnit.update({ where: { id: unitId }, data: {
    responsibleEmployeeId: employeeId, managerName: employee?.fullName || null, managerPhone: employee?.phone || null,
  } });
}

export async function syncEmployeePersonnel(tx: Prisma.TransactionClient, employee: { id: number; position: string; isTeamLeader?: boolean; status: string; fullName: string; phone: string }, managementUnitId?: number) {
  const current = await tx.driverManagementUnit.findMany({ where: { responsibleEmployeeId: employee.id }, orderBy: { id: 'asc' } });
  if (!eligibleUnitPersonnel(employee) || !employed(employee.status)) {
    for (const unit of current) await setUnitPersonnel(tx, unit.id, null, { expectedEmployeeId: employee.id, reason: 'Nhân viên đổi chức danh hoặc ngưng làm việc' });
    return;
  }
  if (managementUnitId !== undefined) {
    await setUnitPersonnel(tx, managementUnitId, employee.id, { reason: 'Phân công từ hồ sơ nhân viên' });
    for (const unit of current) if (unit.id !== managementUnitId) await setUnitPersonnel(tx, unit.id, null, { expectedEmployeeId: employee.id, reason: 'Điều chuyển phạm vi phụ trách từ hồ sơ nhân viên' });
  }
  await tx.driverManagementUnit.updateMany({ where: { responsibleEmployeeId: employee.id }, data: { managerName: employee.fullName, managerPhone: employee.phone || null } });
}
