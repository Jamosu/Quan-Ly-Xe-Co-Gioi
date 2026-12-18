import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess } from '../common/utils/management-scope';
import { workDriverMatches } from '../fleet-work/fleet-work.service';
import { permits, isFleetAdmin } from '../permissions/permission-catalog';

const personal = ['empCode', 'fullName', 'position', 'phone', 'email', 'joinedDate', 'idCardNumber'] as const;
const license = ['licenseClass', 'licenseNumber', 'licenseExpiryDate', 'healthCheckExpiryDate'] as const;
type Fields = Partial<Record<typeof personal[number] | typeof license[number], string>>;
type Action = 'create' | 'edit' | 'delete';
export async function changeUnitDriver(db: PrismaService, actor: OperationalActor, action: Action, input: Record<string, unknown>, id?: number) {
  const group = actor.permissionGroup;
  if (!isFleetAdmin(actor) && (actor.application !== 'FLEET' || actor.role !== Role.FARM_MANAGER || !group?.isActive ||
      !permits(group.permissions, 'menuCatalogUnits', 'view') || !permits(group.permissions, 'unitDrivers', action)))
    throw new ForbiddenException('Chưa được cấp quyền quản lý tài xế.');
  const unitId = input?.managementUnitId;
  const employeeId = id ?? input?.employeeId;
  if (typeof unitId !== 'number' || !Number.isSafeInteger(unitId) || unitId <= 0 ||
      (employeeId !== undefined && (typeof employeeId !== 'number' || !Number.isSafeInteger(employeeId) || employeeId <= 0)) ||
      (input.isTeamLeader !== undefined && typeof input.isTeamLeader !== 'boolean'))
    throw new BadRequestException('Đơn vị hoặc tài xế không hợp lệ.');
  const fields: Fields = {};
  const allowed = ['managementUnitId', 'expectedUpdatedAt', ...(action === 'create' ? ['employeeId'] : []),
    ...(action === 'delete' ? [] : ['isTeamLeader', ...personal, ...license])];
  if (Object.keys(input).some(k => !allowed.includes(k))) throw new BadRequestException('Trường hồ sơ không được phép.');
  for (const key of [...personal, ...license]) {
    const value = input[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > 191) throw new BadRequestException('Thông tin hồ sơ tối đa 191 ký tự mỗi trường.');
    fields[key] = value.trim();
    if (key.endsWith('Date') && value && (!/^\d{4}-\d\d-\d\d$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10) !== value))
      throw new BadRequestException('Ngày không hợp lệ.');
  }
  if (fields.fullName === '' || fields.empCode === '') throw new BadRequestException('Nhập mã và họ tên tài xế.');
  const conflict = () => new ConflictException('Hồ sơ đã thay đổi. Tải lại danh sách trước khi lưu.');
  return db.$transaction(async tx => {
    const unit = await assertManagementUnitAccess(tx, actor, unitId);
    const old = typeof employeeId === 'number' ? await tx.employeeRecord.findUnique({
      where: { id: employeeId },
      include: { accounts: { select: { id: true, role: true, application: true, isActive: true } }, hrmLink: { select: { sourceId: true } } },
    }) : null;
    if (employeeId && (!old || !workDriverMatches({ ...old, isFleetDriver: true }, [unit])))
      throw new ForbiddenException('Nhân viên không thuộc đơn vị hoặc đã ngưng làm việc.');
    if (old) {
      if (actor.employeeRecordId === old.id || old.accounts.some(a => a.id === actor.id || a.role === Role.SUPER_ADMIN))
        throw new ForbiddenException('Không thay đổi hồ sơ của chính mình hoặc quản trị viên.');
      if (old.updatedAt.toISOString() !== input.expectedUpdatedAt || old.isFleetDriver !== (action !== 'create')) throw conflict();
      if ((old.hrmLink || action === 'create') && personal.some(k => fields[k] !== undefined))
        throw new ForbiddenException('Giữ nguyên thông tin nhân viên khi liên kết hoặc dùng hồ sơ HRM.');
      if (action === 'delete' && (old.accounts.some(a => a.role === Role.DRIVER && a.isActive && a.application === 'FLEET') ||
          await tx.fleetWorkAssignment.count({ where: { driverEmployeeId: old.id, endAt: { gte: new Date() } } })))
        throw new ConflictException('Tài xế còn tài khoản hoạt động hoặc công việc chưa kết thúc.');
    }
    const flags = { isFleetDriver: action !== 'delete', isTeamLeader: action !== 'delete' && (typeof input.isTeamLeader === 'boolean' ? input.isTeamLeader : !!old?.isTeamLeader) };
    if (action === 'create' && (!(fields.licenseNumber ?? old?.licenseNumber) || !(fields.licenseExpiryDate ?? old?.licenseExpiryDate)))
      throw new BadRequestException('Nhập số và ngày hết hạn GPLX.');
    if (!old && (action !== 'create' || !fields.empCode || !fields.fullName)) throw new BadRequestException('Nhập mã và họ tên tài xế.');
    const saved = old
      ? await tx.employeeRecord.update({ where: { id: old.id, updatedAt: old.updatedAt }, data: { ...fields, ...flags } })
      : await tx.employeeRecord.create({ data: { ...fields, ...flags, empCode: fields.empCode!, fullName: fields.fullName!,
          position: fields.position || 'Tài xế', complex: unit.complexCode, enterprise: unit.name, team: unit.name } });
    await tx.operationalAuditLog.create({ data: { entityType: 'EMPLOYEE_RECORD', entityId: saved.id, actorId: actor.id,
      action: 'UNIT_DRIVER_' + action.toUpperCase(), oldValue: old ? { isFleetDriver: old.isFleetDriver, isTeamLeader: old.isTeamLeader } : undefined,
      newValue: { ...flags, managementUnitId: unitId, changedFields: Object.keys(fields) } } });
    return { id: saved.id };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
    if (error.code === 'P2002') throw new ConflictException('Mã nhân viên đã tồn tại. Hãy chọn từ Quản lý nhân viên.');
    if (['P2025','P2034'].includes(error.code)) throw conflict();
    throw error;
  });
}
