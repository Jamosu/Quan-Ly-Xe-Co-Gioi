import { limitGroup } from './group-policy';
import { effectivePermissions } from './account-permissions';
import { ADMIN_GPS_MENUS, isFleetAdmin } from './permission-catalog';
import { AccountPermissionsDto } from './permission-group.dto';
import { requireActiveComplex } from '../common/utils/active-complex';
import { accountScope, adminComplexes, ScopeActor } from './administration';
import { enterpriseCatalogs } from '../common/utils/enterprise-catalog';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, Role, Unit, VehicleStatus } from "@prisma/client";
import * as bcrypt from "bcrypt";
import { PrismaService } from "../prisma/prisma.service";
import {
  ApproveSsoRequestDto, AssignPermissionGroupDto,
  CreateEntryAccountDto,
  CreatePermissionGroupDto,
  UpdatePermissionGroupDto,
  UpdateUnitRegionScopeDto,
} from "./permission-group.dto";
import { blockedCatalogAction, adminOnlyGrant, IT_GROUP, IT_GROUP_ACTIONS, PERMISSION_ACTIONS, PERMISSION_SCREENS, TCG_UNIT_ACTIONS, TCG_UNIT_GROUP, PermissionAction, PermissionMap, usesFixedUnitScope } from "./permission-catalog";
import { accountEmployee, accountEmployeeFields } from '../common/utils/account-employee';
import { DRIVER_GROUP, DRIVER_GROUP_ACTIONS, REPAIR_STAFF_GROUP, REPAIR_STAFF_ACTIONS } from './permission-catalog';
import { employeeIsDriver, syncEmployeePersonnel } from '../common/utils/unit-personnel';
import { headerViewScope } from '../common/utils/header-view-scope';
import { DELETED_ACCOUNT_PREFIX, visibleAccount } from '../common/utils/organization-sample-archive';
import { loadUnitRegionScope } from './unit-region-scope';
import { isPendingSsoRequest, SSO_REJECTED_PREFIX, SSO_WORKSPACE_PREFIX, ssoRequestAlertKey } from './sso-access-request';
import { isMechanicalRoleDelegator, MECHANICAL_PERSONNEL_ROLES, withMechanicalRolePermission, GPS_KMZ_UPLOAD, isGpsKmzUploadGroup, withGpsKmzPermission, withWorkLocationPermissions } from './permission-catalog';

@Injectable()
export class PermissionGroupsService {
  private async initialPasswordHash(dto: { password?: string; useInitialPassword?: boolean }) {
    if (dto.useInitialPassword && dto.password !== undefined)
      throw new BadRequestException('Chỉ chọn một cách cấp mật khẩu.');
    const password = dto.useInitialPassword ? process.env.FLEET_INITIAL_PASSWORD : dto.password;
    if (!password?.trim() || password.length < 6 || password.length > 128)
      throw new BadRequestException('Chưa cấu hình mật khẩu khởi tạo. Hãy nhập mật khẩu riêng cho tài khoản.');
    return bcrypt.hash(password, 10);
  }

  constructor(private readonly db: PrismaService) {}
  private validate(permissions: Record<string, string[]>, code: string, previous?: Prisma.JsonValue, adminEditor = false) {
    const stored = previous && typeof previous === 'object' && !Array.isArray(previous) ? previous : {};
    for (const [key, actions] of Object.entries(permissions)) {
      if (code === DRIVER_GROUP && ['alerts', 'menuAlertsOpen'].includes(key)
        && Array.isArray(stored[key]) && JSON.stringify(stored[key]) === JSON.stringify(actions)) continue;
      if (!adminEditor && code === REPAIR_STAFF_GROUP && (!REPAIR_STAFF_ACTIONS[key] || !Array.isArray(actions) ||
        actions.some(action => !REPAIR_STAFF_ACTIONS[key].includes(action as PermissionAction)))) {
        throw new BadRequestException('Nhóm Nhân sự sửa chữa chỉ có quyền xem và cập nhật phiếu sửa chữa.');
      }
      if (key === 'technicalStandards' && Array.isArray(actions) && actions.every(a => ['view', 'create', 'edit', 'approve'].includes(a))) continue; // Quyền cũ chỉ được giữ để đọc cấu hình, không còn màn hình hay thao tác duyệt.
      if (key === 'workPlanAcceptance' && Array.isArray(actions) && actions.every(a => ['view', 'edit', 'confirm'].includes(a))) continue;
      if (key === 'workReminders' && Array.isArray(actions) && actions.every(a => ['view', 'create'].includes(a))) continue;
      if (key === 'menuReportTrips' && Array.isArray(actions) && actions.every(a => a === 'view')) continue; // Menu cũ đã gộp vào Hiệu quả vận hành (?report=gps); giữ tương thích cấu hình đã lưu.
      if (key === 'menuAllocationDecisions' && Array.isArray(actions) && actions.every(a => a === 'view')) continue; // Mã cũ cho các nhóm đã có cấu hình.
      if (!adminEditor && key === GPS_KMZ_UPLOAD && Array.isArray(actions) && actions.length && !isGpsKmzUploadGroup(code))
        throw new BadRequestException('Quyền thêm KMZ dành cho nhóm A01, A02 và A03.');
      // Preserve retired codes on existing groups without assigning their old meaning to new grants.
      const legacy = key === 'menuCatalogGps' ? ['create', 'edit', 'delete'] : key === 'catalogs' ? ['delete'] : [];
      const validActions = Array.isArray(actions) ? actions.filter(action => !legacy.includes(action) ||
        !Array.isArray(stored[key]) || !stored[key].includes(action)) : actions;
      const screen = PERMISSION_SCREENS.find((s) => s.key === key);
      if (
        !screen ||
        !Array.isArray(actions) ||
        new Set(actions).size !== actions.length ||
        validActions.some(action => adminOnlyGrant(key, action) || blockedCatalogAction(code, key, action)) ||
        validActions.some(
          (a) => !(screen.actions as readonly string[]).includes(a),
        ) ||
        (actions.length && !actions.includes("view"))
      )
        throw new BadRequestException(
          "Quyền màn hình/thao tác không hợp lệ; quyền thao tác phải kèm Hiển thị.",
        );
      // An administrator can configure any catalogued action. Runtime role and data scope checks still apply.
      if (adminEditor) {
        if (screen.parent && actions.length && !permissions[screen.parent]?.includes('view'))
          throw new BadRequestException('Quyền menu con cần kèm quyền Hiển thị của phân hệ.');
        continue;
      }
      if (code === 'A05' && ['dailyReports', 'vehicleDayReports'].includes(key) && actions.some(action => !['view', 'create', 'edit'].includes(action)))
        throw new BadRequestException('Kế hoạch XN chỉ được xem, nhập và sửa nháp nhật ký.');
      if (!usesFixedUnitScope(code) && key === 'workAssignments' && actions.includes('confirm'))
        throw new BadRequestException('Nhận việc hộ chỉ áp dụng cho A04 và A05.');
      if (key === MECHANICAL_PERSONNEL_ROLES && actions.length && !isMechanicalRoleDelegator(code))
        throw new BadRequestException('Quyền gán vai trò cơ giới theo phạm vi chỉ áp dụng cho nhóm A02 đến A05.');
      if (screen.administrative && code !== DRIVER_GROUP && (!screen.parent || permissions[screen.parent]?.includes('view'))) continue;
      if (code === TCG_UNIT_GROUP && actions.some(action => !TCG_UNIT_ACTIONS[key]?.includes(action as PermissionAction)))
        throw new BadRequestException('Quyền này chưa hỗ trợ giới hạn dữ liệu theo XN cho nhóm TCG.');
      if (code === DRIVER_GROUP && actions.some(action => !DRIVER_GROUP_ACTIONS[key]?.includes(action as PermissionAction)))
        throw new BadRequestException('Nhóm Tài xế chỉ xem và xác nhận đã nhận công việc được giao.');
      if (code === IT_GROUP && actions.some(action => !IT_GROUP_ACTIONS[key]?.includes(action as PermissionAction)))
        throw new BadRequestException('Chọn quyền đã hỗ trợ giới hạn theo KLH cho CNTT.');
      if (screen?.parent && actions.length && !permissions[screen.parent]?.includes('view'))
        throw new BadRequestException('Quyền menu con cần kèm quyền Hiển thị của phân hệ.');
    }
  }
  async access(userId: number) {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { application: true, role: true, code: true, permissionGroupId: true, permissionGroup: true, personalAccess: true },
    });
    if (!user) throw new NotFoundException("Không tìm thấy tài khoản.");
    const group = isFleetAdmin(user) ? null : user.permissionGroup;
    return {
      assetStatuses: await this.db.catalogItem.findMany({ where: { type: 'ASSET_STATUS', code: { in: [...Object.values(VehicleStatus), 'HU_HONG'] } }, select: { code: true, name: true } }),
      groupId: group ? user.permissionGroupId : null,
      groupName: group?.name,
      groupCode: group?.code,
      isActive: group?.isActive ?? true,
      permissions: group ? effectivePermissions(group, user.personalAccess) : null,
      screens: PERMISSION_SCREENS.filter(screen => !ADMIN_GPS_MENUS.has(screen.key)),
      actions: PERMISSION_ACTIONS,
      scopedGroupActions: { [TCG_UNIT_GROUP]: TCG_UNIT_ACTIONS, [DRIVER_GROUP]: DRIVER_GROUP_ACTIONS, [IT_GROUP]: IT_GROUP_ACTIONS, [REPAIR_STAFF_GROUP]: REPAIR_STAFF_ACTIONS },
    };
  }
  async list(actor?: ScopeActor) {
    const codes = await adminComplexes(this.db, actor);
    const groups = await this.db.fleetPermissionGroup.findMany({
      orderBy: { id: "desc" },
      include: { _count: { select: { users: codes ? { where: accountScope(codes) } : true } } },
    });
    return groups.map(group => {
      if (group.code === IT_GROUP) return { ...group, permissions: effectivePermissions(group) };
      const grants = withWorkLocationPermissions(group.code, withGpsKmzPermission(group.code, withMechanicalRolePermission(group.code, group.permissions)));
      const permissions = Object.fromEntries(Object.entries(grants).map(([key, actions]) =>
        [key, actions.filter(action => !adminOnlyGrant(key, action) && !blockedCatalogAction(group.code, key, action))]));
      return { ...group, permissions };
    });
  }
  async enterprises(actor?: ScopeActor) {
    const codes = await adminComplexes(this.db, actor);
    return (await enterpriseCatalogs(this.db)).filter(row => !codes || codes.includes(row.complexCode));
  }
  unitRegionScope(unitId: number) {
    return headerViewScope.exit(() => loadUnitRegionScope(this.db, unitId));
  }

  async updateUnitRegionScope(unitId: number, dto: UpdateUnitRegionScopeDto, actorId: number) {
    return this.db.$transaction(async tx => {
      const scope = await loadUnitRegionScope(tx, unitId);
      if (!scope.account || scope.account.id !== dto.accountId) throw new ConflictException('Tài khoản người phụ trách đã thay đổi. Mở lại thông tin trước khi lưu.');
      const allowed = new Set(scope.units.filter(unit => !unit.locked).map(unit => unit.id));
      if (dto.managementUnitIds.some(id => !allowed.has(id))) throw new ForbiddenException('Chỉ chọn xí nghiệp đang hoạt động trong cùng KLH.');
      const before = scope.selectedIds;
      if (before.length !== dto.expectedUnitIds.length || before.some(id => !dto.expectedUnitIds.includes(id))) {
        throw new ConflictException('Phạm vi tài khoản đã thay đổi. Mở lại thông tin trước khi lưu.');
      }
      const added = dto.managementUnitIds.filter(id => !before.includes(id));
      const removed = before.filter(id => !dto.managementUnitIds.includes(id));
      if (removed.length) await tx.driverManagementAccessScope.deleteMany({
        where: { userId: scope.account.id, complexCode: scope.complexCode, managementUnitId: { in: removed },
          isManagerProjection: false, canManageCatalog: false, canAssignDrivers: false },
      });
      if (added.length) await tx.driverManagementAccessScope.createMany({ data: added.map(managementUnitId => ({
        userId: scope.account!.id, complexCode: scope.complexCode, managementUnitId, grantedById: actorId,
      })) });
      if (added.length || removed.length) await tx.operationalAuditLog.create({ data: {
        entityType: 'HTTP_REQUEST', entityId: scope.account.id, actorId, action: 'ACCOUNT_INDEPENDENT_UNIT_SCOPE',
        reason: 'Cập nhật phạm vi xí nghiệp của người phụ trách',
        oldValue: { managementUnitIds: before }, newValue: { sourceUnitId: unitId, managementUnitIds: dto.managementUnitIds },
      } });
      return { added: added.length, removed: removed.length };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
  async accounts(actor?: ScopeActor) {
    const codes = await adminComplexes(this.db, actor);
    return this.db.user.findMany({
      where: { application: "FLEET", role: {in:[Role.FARM_MANAGER,Role.WORKSHOP_MANAGER,Role.DRIVER]}, AND: codes ? [visibleAccount, accountScope(codes)] : [visibleAccount] },
      select: {
        id: true,
        code: true,
        username: true,
        fullName: true,
        unit: true,
        isActive: true,
        createdAt: true,
        role: true,
        permissionGroupId: true,
        permissionGroup: { select: { name: true, code: true } },
        enterpriseId: true,
        enterprise: { select: { id: true, code: true, name: true } },
        employeeRecord: { select: accountEmployeeFields },
        driverManagementScopes: { include: { managementUnit: { select: { id: true, name: true } } } },
      },
      orderBy: { fullName: "asc" },
    });
  }
  async personal(userId: number, db: Prisma.TransactionClient = this.db) {
    const user = await db.user.findFirst({
      where: { id: userId, application: 'FLEET', role: { not: Role.SUPER_ADMIN }, AND: [visibleAccount] },
      select: { permissionGroup: true, personalAccess: true },
    });
    const group = user?.permissionGroup;
    if (!group) throw new BadRequestException('Gán nhóm quyền cho tài khoản trước khi cấp quyền cá nhân.');
    const personal = user.personalAccess;
    return {
      groupId: group.id, code: group.code, revision: personal?.revision ?? 0,
      permissions: personal?.groupId === group.id ? personal.permissions : {},
      inherited: effectivePermissions(group),
    };
  }

  async savePersonal(userId: number, dto: AccountPermissionsDto, actorId: number, adminEditor = false) {
    if (userId === actorId) throw new ForbiddenException('Không thể tự cấp quyền cá nhân.');
    return this.db.$transaction(async tx => {
      const before = await this.personal(userId, tx);
      if (before.code === IT_GROUP) throw new BadRequestException('Quyền A06 áp dụng theo KLH được giao.');
      if (before.groupId !== dto.groupId || before.revision !== dto.revision)
        throw new ConflictException('Quyền đã thay đổi. Mở lại tài khoản để cập nhật.');
      this.validate(dto.permissions, before.code, undefined, adminEditor);
      const limited = limitGroup(before.code, dto.permissions as PermissionMap, before.inherited);
      if (Object.keys(limited).some(key => limited[key].length !== dto.permissions[key].length))
        throw new BadRequestException("Quyền cá nhân vượt phạm vi của nhóm " + before.code);
      const data = { groupId: dto.groupId, permissions: dto.permissions, revision: dto.revision + 1 };
      await tx.fleetAccountPermission.upsert({ where: { userId }, create: { userId, ...data }, update: data });
      await tx.operationalAuditLog.create({ data: {
        entityType: 'HTTP_REQUEST', entityId: userId, actorId, action: 'ACCOUNT_PERMISSIONS',
        reason: 'Cập nhật quyền cá nhân', oldValue: { permissions: before.permissions }, newValue: data,
      } });
      return { revision: data.revision };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async create(dto: CreatePermissionGroupDto, actor: string, adminEditor = false) {
    this.validate(dto.permissions, dto.code, undefined, adminEditor);
    if (
      await this.db.fleetPermissionGroup.findUnique({
        where: { code: dto.code },
      })
    )
      throw new ConflictException("Mã nhóm quyền đã tồn tại.");
    return this.db.fleetPermissionGroup.create({
      data: {
        ...dto,
        name: dto.name.trim(),
        permissions: dto.permissions as Prisma.InputJsonValue,
        createdBy: actor,
        updatedBy: actor,
      },
    });
  }
  async update(id: number, dto: UpdatePermissionGroupDto, actor: string, adminEditor = false) {
    const current = await this.db.fleetPermissionGroup.findUnique({ where: { id } });
    if (!current)
      throw new NotFoundException("Không tìm thấy nhóm quyền.");
    if (dto.code && dto.code !== current.code && [TCG_UNIT_GROUP, DRIVER_GROUP, IT_GROUP, REPAIR_STAFF_GROUP].some(code => dto.code === code || current.code === code))
      throw new BadRequestException('Giữ nguyên mã nhóm có quy tắc phạm vi riêng.');
    if (current.code === IT_GROUP && dto.permissions)
      throw new BadRequestException('A06 tự động có quyền quản trị theo KLH. Hãy sửa phạm vi tài khoản.');
    if (dto.permissions) this.validate(dto.permissions, current.code, current.permissions, adminEditor);
    if (
      dto.code &&
      (await this.db.fleetPermissionGroup.findFirst({
        where: { code: dto.code, id: { not: id } },
      }))
    )
      throw new ConflictException("Mã nhóm quyền đã tồn tại.");
    return this.db.fleetPermissionGroup.update({
      where: { id },
      data: {
        ...dto,
        permissions: dto.permissions as Prisma.InputJsonValue,
        updatedBy: actor,
      },
    });
  }
  async remove(id: number) {
    return this.db.$transaction(async (tx) => {
      const group = await tx.fleetPermissionGroup.findUnique({
        where: { id },
        include: { _count: { select: { users: true } } },
      });
      if (!group) throw new NotFoundException("Không tìm thấy nhóm quyền.");
      if (group._count.users)
        throw new ConflictException(
          "Nhóm đang được gán cho tài khoản; hãy ngưng hoạt động hoặc chuyển tài khoản sang nhóm khác.",
        );
      return tx.fleetPermissionGroup.delete({ where: { id } });
    });
  }
  private async syncAccountEmployee(tx: Prisma.TransactionClient, id: number, groupCode: string, actorId: number, expected?: string) {
    const driver = groupCode === DRIVER_GROUP;
    const employee = await accountEmployee(tx, id, driver, true);
    if (employee.softwareRole === REPAIR_STAFF_GROUP) throw new BadRequestException('Kiểm tra hồ sơ nhân sự sửa chữa trước khi chuyển vai trò.');
    if (expected && expected !== employee.softwareRole) throw new ConflictException('Vai trò nhân sự vừa thay đổi. Vui lòng tải lại.');
    const softwareRole = /^A0[1-6]$/.test(groupCode) ? groupCode : 'EMPLOYEE';
    if (employee.softwareRole === softwareRole && (!driver || employee.isFleetDriver)) return employee;
    if (employee.softwareRole !== 'EMPLOYEE' && !expected) throw new ConflictException('Xác nhận thay đổi vai trò hiện tại của nhân sự.');
    const updated = await tx.employeeRecord.update({
      where: { id, softwareRole: employee.softwareRole, status: employee.status, complex: employee.complex },
      data: { softwareRole, ...(driver && { isFleetDriver: true }) },
    });
    await syncEmployeePersonnel(tx, { ...updated, position: updated.position || '', phone: updated.phone || '', complex: updated.complex || undefined });
    await tx.operationalAuditLog.create({ data: { entityType: 'EMPLOYEE_RECORD', entityId: id, actorId,
      action: softwareRole === 'EMPLOYEE' ? 'EMPLOYEE_MECHANICAL_ROLE_REMOVE' : employee.softwareRole === 'EMPLOYEE' ? 'EMPLOYEE_MECHANICAL_ROLE_ASSIGN' : 'EMPLOYEE_MECHANICAL_ROLE_CHANGE',
      oldValue: { softwareRole: employee.softwareRole, isFleetDriver: employee.isFleetDriver },
      newValue: { softwareRole, isFleetDriver: updated.isFleetDriver, complex: updated.complex }, reason: 'Cập nhật vai trò từ tài khoản Fleet' } });
    return updated;
  }

  async assign(userId: number, groupId: number, enterpriseId?: string, managementUnitIds?: number[], grantedById?: number, scopeLevel?: 'UNIT' | 'COMPLEX', grantedComplexes?: string[], profile?: AssignPermissionGroupDto) {
    const [user, group] = await Promise.all([
      this.db.user.findUnique({ where: { id: userId }, include: { permissionGroup: true, personalAccess: true, driverManagementScopes: true } }),
      this.db.fleetPermissionGroup.findUnique({ where: { id: groupId } }),
    ]);
    if (
      !user ||
      user.notes?.startsWith(DELETED_ACCOUNT_PREFIX) ||
      user.application !== "FLEET" ||
      ![Role.FARM_MANAGER,Role.WORKSHOP_MANAGER,Role.DRIVER].includes(user.role as 'FARM_MANAGER'|'WORKSHOP_MANAGER'|'DRIVER')
    )
      throw new ForbiddenException(
        "Chỉ gán nhóm nhập liệu cho tài khoản nhân sự Fleet; giữ nguyên các tài khoản quản trị.",
      );
    if (!group?.isActive)
      throw new BadRequestException("Chọn nhóm quyền đang hoạt động.");
    const driver = group.code === DRIVER_GROUP;
    const fixed = usesFixedUnitScope(group.code);
    const personnel = fixed || driver;
    const switching = user.permissionGroupId !== groupId;
    const employeeId = user.employeeRecordId ?? profile?.employeeRecordId;
    if (profile?.username && profile.username.trim() !== user.username && await this.db.user.findFirst({
      where: { username: profile.username.trim(), id: { not: userId } }, select: { id: true },
    })) throw new ConflictException('Tên đăng nhập đã tồn tại.');
    if (!personnel && !user.employeeRecordId && profile?.employeeRecordId) throw new BadRequestException('Chỉ liên kết hồ sơ mới khi chọn Tài xế, A04 hoặc A05.');
    if (profile?.employeeRecordId && user.employeeRecordId && profile.employeeRecordId !== user.employeeRecordId)
      throw new BadRequestException('Không thể chuyển tài khoản sang nhân viên khác.');
    if (personnel && (managementUnitIds?.length || scopeLevel === 'COMPLEX' || fixed && enterpriseId))
      throw new BadRequestException(driver ? 'Tài xế chỉ xem công việc được giao.' : 'Phân công xí nghiệp cụ thể tại Cơ cấu đơn vị.');
    if (personnel && (!employeeId || !grantedById || user.role === Role.WORKSHOP_MANAGER))
      throw new BadRequestException('Chọn hồ sơ nhân sự đang làm việc để cập nhật tài khoản.');
    if (user.role === Role.DRIVER && !driver && (!grantedById || !employeeId || !fixed && !scopeLevel))
      throw new BadRequestException('Kiểm tra hồ sơ và phạm vi khi đổi nhóm tài xế.');
    if (group.code === REPAIR_STAFF_GROUP || user.permissionGroup?.code === REPAIR_STAFF_GROUP) {
      const employee = user.employeeRecordId ? await this.db.employeeRecord.findUnique({
        where: { id: user.employeeRecordId }, select: { softwareRole: true, complex: true, status: true },
      }) : null;
      if (group.code === REPAIR_STAFF_GROUP) {
        if (user.permissionGroup?.code === TCG_UNIT_GROUP || !grantedById || enterpriseId || managementUnitIds?.length || grantedComplexes?.length || scopeLevel === 'UNIT')
          throw new BadRequestException('Nhân sự sửa chữa sử dụng phạm vi một KLH; kiểm tra nhóm quyền và phạm vi hiện có.');
        if (employee?.softwareRole !== REPAIR_STAFF_GROUP || !['Hoạt động', 'Đang làm việc'].includes(employee.status) ||
          employee.complex !== user.unit || user.unit === Unit.TOAN_KLH)
          throw new BadRequestException('Chọn nhân viên đang làm việc có vai trò Nhân sự sửa chữa và cùng KLH với tài khoản.');
        const complexCode = await requireActiveComplex(this.db, user.unit);
        return this.db.$transaction(async tx => {
          const result = await tx.user.update({
            where: { id: userId },
            data: { role: Role.WORKSHOP_MANAGER, permissionGroupId: groupId, enterpriseId: null, ...(user.personalAccess && user.permissionGroupId !== groupId && { personalAccess: { delete: true } }) },
            select: { id: true, username: true, permissionGroupId: true },
          });
          await tx.driverManagementAccessScope.deleteMany({ where: { userId, isManagerProjection: false } });
          await tx.driverManagementAccessScope.create({
            data: { userId, complexCode, canManageCatalog: false, canAssignDrivers: false, grantedById },
          });
          await tx.operationalAuditLog.create({ data: {
            entityType: 'HTTP_REQUEST', entityId: userId, actorId: grantedById,
            action: 'ACCOUNT_GROUP_SCOPE_ASSIGN', reason: 'Admin cấp quyền Nhân sự sửa chữa',
            oldValue: { groupId: user.permissionGroupId, role: user.role },
            newValue: { groupId, role: Role.WORKSHOP_MANAGER, complexCode },
          } });
          return result;
        });
      }
      if (employee?.softwareRole === REPAIR_STAFF_GROUP)
        throw new BadRequestException('Cập nhật vai trò phần mềm trong danh mục nhân viên trước khi đổi nhóm quyền.');
    }
    const itAccount = group.code === IT_GROUP;
    if (itAccount && (![Role.FARM_MANAGER, Role.DRIVER].some(role => role === user.role) || scopeLevel !== 'COMPLEX' || !grantedComplexes?.length || enterpriseId || managementUnitIds?.length))
      throw new BadRequestException('CNTT cần được cấp ít nhất một KLH, theo cấp KLH.');
    if (!itAccount && grantedComplexes !== undefined)
      throw new BadRequestException('Chỉ tài khoản CNTT được chọn danh sách KLH qua thao tác này.');
    const changeScope = personnel || managementUnitIds !== undefined || scopeLevel !== undefined;
    if (changeScope && !grantedById) throw new BadRequestException('Phạm vi tài khoản phải được Admin cấp.');
    if (scopeLevel === 'COMPLEX' && managementUnitIds?.length) throw new BadRequestException('Phạm vi KLH không chọn thêm đơn vị.');
    if (changeScope && user.role === Role.WORKSHOP_MANAGER && (scopeLevel !== 'COMPLEX' || managementUnitIds?.length)) throw new BadRequestException('Nhân sự xưởng sử dụng phạm vi KLH.');
    const ids = personnel || scopeLevel === 'COMPLEX' ? [] : managementUnitIds ?? user.driverManagementScopes.flatMap(scope => scope.managementUnitId ?? []);
    if (!personnel && changeScope && scopeLevel !== 'COMPLEX' && !ids.length) throw new BadRequestException('Chọn ít nhất một khu vực hoặc đơn vị quản lý.');
    let enterpriseComplex: string | undefined;
    if (enterpriseId) {
      const enterprise = (await enterpriseCatalogs(this.db)).find(row => row.id === (enterpriseId ?? user.enterpriseId));
      if (!enterprise || user.role === Role.WORKSHOP_MANAGER || ![user.unit, ...user.driverManagementScopes.map(scope => scope.complexCode)].includes(enterprise.complexCode))
        throw new BadRequestException('Xí nghiệp phải hoạt động và thuộc KLH của tài khoản.');
      enterpriseComplex = enterprise.complexCode;
    }
    const update = (db: PrismaService | Prisma.TransactionClient) => db.user.update({
      where: { id: userId, updatedAt: user.updatedAt },
      data: { permissionGroupId: groupId,
        ...(profile?.username && { username: profile.username.trim() }),
        ...(profile?.fullName && { fullName: profile.fullName.trim() }),
        ...(employeeId && { employeeRecordId: employeeId }),
        ...(driver ? { role: Role.DRIVER } : user.role === Role.DRIVER ? { role: Role.FARM_MANAGER } : {}),
        ...(fixed && { enterpriseId: null }), ...(user.personalAccess && user.permissionGroupId !== groupId && { personalAccess: { delete: true } }), ...(itAccount ? { unit: grantedComplexes![0], enterpriseId: null } : enterpriseId !== undefined ? { enterpriseId: enterpriseId || null } : {}) },
      select: { id: true, username: true, permissionGroupId: true },
    });
    const sync = !!employeeId && (fixed || driver && (switching || !user.employeeRecordId) || switching && (usesFixedUnitScope(user.permissionGroup?.code) || user.role === Role.DRIVER));
    if (!changeScope && !sync && !profile) return update(this.db);
    const complexes = itAccount
      ? await Promise.all([...new Set(grantedComplexes)].map(code => requireActiveComplex(this.db, code)))
      : [...new Set([user.unit, ...user.driverManagementScopes.map(scope => scope.complexCode)])].filter(code => code !== Unit.TOAN_KLH);
    if (!complexes.length || user.role === Role.WORKSHOP_MANAGER && complexes.length !== 1) throw new BadRequestException('Kiểm tra phạm vi KLH hiện có của tài khoản.');
    const units = personnel || !changeScope || scopeLevel === 'COMPLEX' ? [] : await this.db.driverManagementUnit.findMany({ where: { id: { in: ids }, status: 'ACTIVE', ...(group.code === 'A05' ? { level: 'TEAM' as const } : {}), complexCode: enterpriseComplex || { in: complexes } } });
    if (changeScope && units.length !== ids.length) throw new BadRequestException('Chọn phạm vi khu vực / đơn vị đang hoạt động trong KLH của tài khoản.');
    return this.db.$transaction(async tx => {
      if (sync) {
        const employee = await this.syncAccountEmployee(tx, employeeId!, group.code, grantedById!, profile?.expectedSoftwareRole);
        if (!employee.complex || employee.complex !== user.unit || enterpriseComplex && enterpriseComplex !== employee.complex)
          throw new BadRequestException('Hồ sơ, tài khoản và xí nghiệp phải cùng Khu liên hợp.');
        if (!user.employeeRecordId && await tx.user.findFirst({ where: { employeeRecordId: employee.id, application: 'FLEET', id: { not: userId } } }))
          throw new ConflictException('Nhân viên đã có tài khoản Fleet khác.');
      }
      if (changeScope && (!personnel || switching)) await tx.driverManagementAccessScope.deleteMany({ where: { userId, ...((itAccount || personnel) && { isManagerProjection: false }) } });
      if (changeScope && !personnel) await tx.driverManagementAccessScope.createMany({ data: scopeLevel === 'COMPLEX' ? complexes.map(complexCode => ({ userId, complexCode, managementUnitId: null, canManageCatalog: false, canAssignDrivers: false, grantedById })) : units.map(unit => ({ userId, complexCode: unit.complexCode, managementUnitId: unit.id, canManageCatalog: false, canAssignDrivers: false, grantedById })) });
      const result = await update(tx);
      await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', entityId: userId, actorId: grantedById, action: 'ACCOUNT_GROUP_SCOPE_ASSIGN', reason: 'Admin cập nhật nhóm quyền và phạm vi đơn vị', oldValue: { username: user.username, fullName: user.fullName, role: user.role, groupId: user.permissionGroupId, enterpriseId: user.enterpriseId, scopes: user.driverManagementScopes.map(scope => ({ complexCode: scope.complexCode, managementUnitId: scope.managementUnitId })) }, newValue: { username: profile?.username ?? user.username, fullName: profile?.fullName ?? user.fullName, role: driver ? Role.DRIVER : user.role === Role.DRIVER ? Role.FARM_MANAGER : user.role, groupId, enterpriseId: fixed ? null : enterpriseId ?? user.enterpriseId, employeeRecordId: employeeId ?? null, managementUnitIds: ids, scopeLevel: scopeLevel || 'UNIT', complexes } } });
      return result;
    });
  }
  private async pendingSsoRequest(id: number) {
    const account = await this.db.user.findUnique({
      where: { id }, select: { id: true, code: true, isActive: true, application: true, role: true, username: true, employeeRecordId: true },
    });
    if (!account || account.application !== 'FLEET' || account.role !== Role.FARM_MANAGER || !isPendingSsoRequest(account))
      throw new BadRequestException('Yêu cầu cấp tài khoản không còn chờ duyệt. Làm mới danh sách.');
    return account;
  }

  /**
   * Approve a Workspace SSO access request: link the employee when the request has none, grant the group and
   * area through the regular assignment rules, then give the account a regular code and activate it.
   */
  async approveSsoRequest(id: number, dto: ApproveSsoRequestDto, actorId: number) {
    const account = await this.pendingSsoRequest(id);
    const group = await this.db.fleetPermissionGroup.findUnique({ where: { id: dto.groupId } });
    if (!group?.isActive) throw new BadRequestException('Chọn nhóm quyền đang hoạt động.');
    if ([DRIVER_GROUP, REPAIR_STAFF_GROUP].includes(group.code))
      throw new BadRequestException('Tài xế và nhân sự sửa chữa được tạo tại Tạo tài khoản.');
    const itAccount = group.code === IT_GROUP;
    if (itAccount && (dto.scopeLevel !== 'COMPLEX' || dto.enterpriseId || dto.managementUnitIds?.length))
      throw new BadRequestException('A06 chỉ được cấp theo Khu liên hợp.');
    if (dto.complexes && !itAccount) throw new BadRequestException('Chỉ A06 được duyệt với nhiều KLH.');
    const employeeId = account.employeeRecordId ?? dto.employeeRecordId;
    if (usesFixedUnitScope(group.code) && (!employeeId || dto.managementUnitIds?.length || dto.enterpriseId || dto.scopeLevel !== 'UNIT'))
      throw new BadRequestException('Chọn hồ sơ nhân sự. Phân công xí nghiệp tại Cơ cấu đơn vị.');
    if (account.employeeRecordId && dto.employeeRecordId && dto.employeeRecordId !== account.employeeRecordId)
      throw new BadRequestException('Yêu cầu đã liên kết với một nhân viên khác.');
    const passwordHash = await this.initialPasswordHash(dto);
    // The employee record is optional: without one the account is identified by its Workspace email.
    const employee = await this.db.$transaction(async tx => {
      for (const code of dto.complexes ?? []) await requireActiveComplex(tx, code);
      if (!employeeId) {
        if (!dto.complexCode) throw new BadRequestException('Chọn Khu liên hợp cho tài khoản.');
        const unit = await requireActiveComplex(tx, dto.complexCode);
        await tx.user.update({ where: { id }, data: { unit, ...(dto.fullName?.trim() ? { fullName: dto.fullName.trim() } : {}) } });
        return null;
      }
      const row = await accountEmployee(tx, employeeId);
      if (usesFixedUnitScope(group.code) && row.softwareRole !== group.code) throw new BadRequestException('Vai trò hồ sơ và nhóm quyền phải khớp khi duyệt Workspace.');
      if (row.isFleetDriver || row.softwareRole === REPAIR_STAFF_GROUP)
        throw new BadRequestException('Tài xế và nhân sự sửa chữa được tạo tại Tạo tài khoản.');
      if (!row.complex) throw new BadRequestException('Bổ sung Khu liên hợp cho hồ sơ nhân viên trước khi duyệt.');
      if (await tx.user.findFirst({ where: { employeeRecordId: row.id, application: 'FLEET', id: { not: id } }, select: { id: true } }))
        throw new ConflictException('Nhân viên đã có tài khoản Fleet khác.');
      await requireActiveComplex(tx, row.complex);
      await tx.user.update({ where: { id }, data: { employeeRecordId: row.id, fullName: row.fullName, phone: row.phone, unit: row.complex } });
      return row;
    });
    const complexCode = employee?.complex ?? dto.complexCode;
    await this.assign(id, dto.groupId, dto.enterpriseId, dto.scopeLevel === 'UNIT' ? dto.managementUnitIds ?? [] : [], actorId, dto.scopeLevel,
      itAccount ? [...new Set([complexCode!, ...(dto.complexes ?? [])])] : undefined);
    const now = new Date();
    return this.db.$transaction(async tx => {
      const result = await tx.user.update({
        where: { id }, data: {
          isActive: true, passwordHash,
          code: employee ? `INPUT-${Date.now()}-${employee.empCode}` : `${SSO_WORKSPACE_PREFIX}${id}-${Date.now()}`,
          notes: employee ? 'Tài khoản SSO Workspace đã được Admin duyệt.' : 'Tài khoản SSO Workspace đã được Admin duyệt, không liên kết hồ sơ nhân viên.',
        },
        select: { id: true, username: true, permissionGroupId: true, isActive: true },
      });
      await tx.alertEvent.updateMany({ where: { dedupeKey: ssoRequestAlertKey(id) }, data: { status: 'RESOLVED', resolvedAt: now, handledAt: now, handledById: actorId, handlingReason: 'Đã duyệt, cấp nhóm quyền và khu vực.' } });
      await tx.operationalAuditLog.create({ data: {
        entityType: 'HTTP_REQUEST', entityId: id, actorId, action: 'ACCOUNT_SSO_REQUEST_APPROVE', reason: 'Admin duyệt yêu cầu tài khoản SSO Workspace',
        newValue: { username: account.username, employeeRecordId: employee?.id ?? null, complexCode: employee?.complex ?? dto.complexCode, groupId: dto.groupId, scopeLevel: dto.scopeLevel, managementUnitIds: dto.managementUnitIds ?? [] },
      } });
      return result;
    });
  }

  async rejectSsoRequest(id: number, reason: string | undefined, actorId: number) {
    const account = await this.pendingSsoRequest(id);
    const now = new Date();
    const note = reason?.trim() || 'Admin từ chối yêu cầu cấp tài khoản.';
    return this.db.$transaction(async tx => {
      const result = await tx.user.update({
        where: { id }, data: { code: `${SSO_REJECTED_PREFIX}${id}-${Date.now()}`, notes: note },
        select: { id: true, username: true, isActive: true },
      });
      await tx.alertEvent.updateMany({ where: { dedupeKey: ssoRequestAlertKey(id) }, data: { status: 'DISMISSED', handledAt: now, handledById: actorId, handlingReason: note } });
      await tx.operationalAuditLog.create({ data: {
        entityType: 'HTTP_REQUEST', entityId: id, actorId, action: 'ACCOUNT_SSO_REQUEST_REJECT', reason: note,
        oldValue: { username: account.username, code: account.code },
      } });
      return result;
    });
  }

  async createAccount(dto: CreateEntryAccountDto, grantedById: number) {
    await Promise.all(dto.complexes.map(code => requireActiveComplex(this.db, code)));
    const primaryComplex = dto.complexes[0];
    const group = await this.db.fleetPermissionGroup.findUnique({
      where: { id: dto.groupId },
    });
    if (!group?.isActive)
      throw new BadRequestException("Chọn nhóm quyền đang hoạt động.");
    const repairAccount = group.code === REPAIR_STAFF_GROUP;
    const role = group.code === DRIVER_GROUP ? Role.DRIVER : repairAccount ? Role.WORKSHOP_MANAGER : dto.role || Role.FARM_MANAGER;
    if (role === Role.WORKSHOP_MANAGER && (dto.complexes.length !== 1 || dto.managementUnitIds?.length || dto.enterpriseId))
      throw new BadRequestException('Nhân sự xưởng sử dụng phạm vi một KLH; chọn đúng một KLH.');
    const itAccount = group.code === IT_GROUP;
    if (itAccount && (role !== Role.FARM_MANAGER || dto.enterpriseId || dto.managementUnitIds?.length))
      throw new BadRequestException('CNTT sử dụng phạm vi KLH; chọn ít nhất một KLH.');
    if (dto.role === 'DRIVER' && group.code !== DRIVER_GROUP) throw new BadRequestException('Chọn Nhóm quyền Tài xế cho tài khoản tài xế.');
    const fixed = usesFixedUnitScope(group.code);
    const ids = dto.managementUnitIds || [];
    if (role === Role.DRIVER && ids.length) throw new BadRequestException('Tài xế không được cấp phạm vi quản lý xe.');
    if (fixed && (ids.length || dto.enterpriseId || role !== Role.FARM_MANAGER || dto.complexes.length !== 1 || !dto.employeeRecordId))
      throw new BadRequestException('Chọn nhân sự cùng KLH. Phân công xí nghiệp tại Cơ cấu đơn vị.');
    const units = ids.length
      ? await this.db.driverManagementUnit.findMany({
          where: {
            id: { in: ids },
            status: "ACTIVE",
            ...(group.code === 'A05' ? { level: 'TEAM' } : {}),
            complexCode: { in: dto.complexes },
          },
        })
      : [];
    if (units.length !== ids.length)
      throw new BadRequestException(
        "Đơn vị phải hoạt động và thuộc KLH đã chọn.",
      );
    if (dto.enterpriseId) {
      const enterprise = (await enterpriseCatalogs(this.db)).find(row => row.id === dto.enterpriseId);
      if (!enterprise || dto.role === Role.WORKSHOP_MANAGER || !dto.complexes.includes(enterprise.complexCode)) throw new BadRequestException('Chọn xí nghiệp đang hoạt động trong KLH được cấp.');
      if (group.code === 'A05' && units.some(unit => unit.complexCode !== enterprise.complexCode)) throw new BadRequestException('Phạm vi xe phải cùng KLH với Xí nghiệp của tài khoản.');
    }
    if (role === Role.DRIVER && !dto.employeeRecordId) throw new BadRequestException('Chọn hồ sơ tài xế cho tài khoản tài xế.');
    const passwordHash = await this.initialPasswordHash(dto);
    return this.db.$transaction(async (tx) => {
      const employee = fixed ? await this.syncAccountEmployee(tx, dto.employeeRecordId!, group.code, grantedById, dto.expectedSoftwareRole)
        : dto.employeeRecordId ? await accountEmployee(tx, dto.employeeRecordId, role === Role.DRIVER) : null;
      if (employee && role !== Role.DRIVER && (employee.softwareRole === REPAIR_STAFF_GROUP) !== repairAccount)
        throw new BadRequestException('Vai trò phần mềm của nhân viên và nhóm quyền Nhân sự sửa chữa phải khớp.');
      const plannerEmail = group.code === 'A05' && employee ? employee.email!.trim().toLowerCase() : undefined;
      const typed = dto.username.trim();
      let username = typed.includes('@') ? typed.toLowerCase() : typed;
      if (plannerEmail && employee) {
        const employeeCode = employee.empCode.trim();
        username = employeeCode && dto.username.toLowerCase() === employeeCode.toLowerCase() ? employeeCode : plannerEmail;
      }
      if (await tx.user.findUnique({ where: { username } })) throw new ConflictException('Tên đăng nhập đã tồn tại.');
      if (role === Role.DRIVER && (!employee || !(employee.isFleetDriver ?? employeeIsDriver(employee.position)) || dto.complexes.length !== 1 || dto.complexes[0] !== employee.complex)) throw new BadRequestException('Tài khoản tài xế phải liên kết nhân viên tài xế và đúng KLH của hồ sơ.');
      if (employee && !itAccount && (!employee.complex || !dto.complexes.includes(employee.complex)))
        throw new BadRequestException('KLH tài khoản phải phù hợp hồ sơ nhân viên.');
      if (employee && await tx.user.findFirst({ where: { employeeRecordId: employee.id, application: 'FLEET' }, select: { id: true } }))
        throw new ConflictException('Nhân viên đã có tài khoản Fleet.');
      if (plannerEmail && await tx.user.findFirst({ where: { application: 'FLEET', employeeRecord: { email: plannerEmail } }, select: { id: true } }))
        throw new ConflictException('Email nhân viên đã được sử dụng cho một tài khoản Fleet.');
      if (role === Role.DRIVER && employee) await tx.employeeRecord.update({ where: { id: employee.id }, data: { isFleetDriver: true } });
      const user = await tx.user.create({
        data: {
          username,
          fullName: employee?.fullName || dto.fullName.trim(),
          phone: employee?.phone ?? null,
          employeeRecordId: employee?.id ?? null,
          passwordHash,
          code: `INPUT-${Date.now()}-${group.code === 'A05' && employee ? employee.empCode : username}`,
          role,
          application: "FLEET",
          unit: primaryComplex,
          permissionGroupId: group.id,
          enterpriseId: dto.enterpriseId || null,
        },
        select: { id: true, username: true },
      });
      if (!fixed && role !== Role.DRIVER) await tx.driverManagementAccessScope.createMany({
        data: dto.complexes.flatMap((complexCode) => {
          const selected = units.filter((u) => u.complexCode === complexCode);
          return selected.length
            ? selected.map((u) => ({
                userId: user.id,
                complexCode,
                managementUnitId: u.id,
                canManageCatalog: false,
                canAssignDrivers: false,
                grantedById,
              }))
            : dto.enterpriseId ? [] : [
                {
                  userId: user.id,
                  complexCode,
                  managementUnitId: null,
                  canManageCatalog: false,
                  canAssignDrivers: false,
                  grantedById,
                },
              ];
        }),
      });
      return user;
    }).catch(error => {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')
        throw new ConflictException('Nhân viên hoặc tên đăng nhập đã có tài khoản.');
      throw error;
    });
  }
}
