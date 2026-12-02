import { requireActiveComplex } from '../common/utils/active-complex';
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
  CreateEntryAccountDto,
  CreatePermissionGroupDto,
  UpdatePermissionGroupDto,
} from "./permission-group.dto";
import { IT_GROUP, IT_GROUP_ACTIONS, PERMISSION_ACTIONS, PERMISSION_SCREENS, TCG_UNIT_ACTIONS, TCG_UNIT_GROUP, PermissionAction, usesFixedUnitScope } from "./permission-catalog";
import { accountEmployee, accountEmployeeFields } from '../common/utils/account-employee';
import { DRIVER_GROUP, DRIVER_GROUP_ACTIONS } from './permission-catalog';
import { employeeIsDriver } from '../common/utils/unit-personnel';

@Injectable()
export class PermissionGroupsService {
  constructor(private readonly db: PrismaService) {}
  private validate(permissions: Record<string, string[]>, code: string) {
    for (const [key, actions] of Object.entries(permissions)) {
      if (key === 'technicalStandards' && Array.isArray(actions) && actions.every(a => ['view', 'create', 'edit', 'approve'].includes(a))) continue; // Quyền cũ chỉ được giữ để đọc cấu hình, không còn màn hình hay thao tác duyệt.
      if (key === 'menuReportTrips' && Array.isArray(actions) && actions.every(a => a === 'view')) continue; // Menu cũ đã gộp vào Hiệu quả vận hành (?report=gps); giữ tương thích cấu hình đã lưu.
      const screen = PERMISSION_SCREENS.find((s) => s.key === key);
      if (
        !screen ||
        !Array.isArray(actions) ||
        new Set(actions).size !== actions.length ||
        actions.some(
          (a) => !(screen.actions as readonly string[]).includes(a),
        ) ||
        (actions.length && !actions.includes("view"))
      )
        throw new BadRequestException(
          "Quyền màn hình/thao tác không hợp lệ; quyền thao tác phải kèm Hiển thị.",
        );
      if (code === TCG_UNIT_GROUP && actions.some(action => !TCG_UNIT_ACTIONS[key]?.includes(action as PermissionAction)))
        throw new BadRequestException('Quyền này chưa hỗ trợ giới hạn dữ liệu theo XN cho nhóm TCG.');
      if (code === DRIVER_GROUP && actions.some(action => !DRIVER_GROUP_ACTIONS[key]?.includes(action as PermissionAction)))
        throw new BadRequestException('Nhóm Tài xế chỉ được cấp công việc, nhật ký cá nhân và thông báo.');
      if (code === IT_GROUP && actions.some(action => !IT_GROUP_ACTIONS[key]?.includes(action as PermissionAction)))
        throw new BadRequestException('Chọn quyền đã hỗ trợ giới hạn theo KLH cho CNTT.');
      if (screen?.parent && actions.length && !permissions[screen.parent]?.includes('view'))
        throw new BadRequestException('Quyền menu con cần kèm quyền Hiển thị của phân hệ.');
    }
  }
  async access(userId: number) {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: { permissionGroupId: true, permissionGroup: true },
    });
    if (!user) throw new NotFoundException("Không tìm thấy tài khoản.");
    return {
      assetStatuses: await this.db.catalogItem.findMany({ where: { type: 'ASSET_STATUS', code: { in: Object.values(VehicleStatus) } }, select: { code: true, name: true } }),
      groupId: user.permissionGroupId,
      groupName: user.permissionGroup?.name,
      groupCode: user.permissionGroup?.code,
      isActive: user.permissionGroup?.isActive ?? true,
      permissions: user.permissionGroup?.permissions ?? null,
      screens: PERMISSION_SCREENS,
      actions: PERMISSION_ACTIONS,
      scopedGroupActions: { [TCG_UNIT_GROUP]: TCG_UNIT_ACTIONS, [DRIVER_GROUP]: DRIVER_GROUP_ACTIONS, [IT_GROUP]: IT_GROUP_ACTIONS },
    };
  }
  list() {
    return this.db.fleetPermissionGroup.findMany({
      orderBy: { id: "desc" },
      include: { _count: { select: { users: true } } },
    });
  }
  enterprises() { return enterpriseCatalogs(this.db); }
  accounts() {
    return this.db.user.findMany({
      where: { application: "FLEET", role: {in:[Role.FARM_MANAGER,Role.WORKSHOP_MANAGER,Role.DRIVER]} },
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
  async create(dto: CreatePermissionGroupDto, actor: string) {
    this.validate(dto.permissions, dto.code);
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
  async update(id: number, dto: UpdatePermissionGroupDto, actor: string) {
    const current = await this.db.fleetPermissionGroup.findUnique({ where: { id } });
    if (!current)
      throw new NotFoundException("Không tìm thấy nhóm quyền.");
    if (dto.code && dto.code !== current.code && [TCG_UNIT_GROUP, DRIVER_GROUP, IT_GROUP].some(code => dto.code === code || current.code === code))
      throw new BadRequestException('Giữ nguyên mã nhóm có quy tắc phạm vi riêng.');
    if (dto.permissions) this.validate(dto.permissions, current.code);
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
  async assign(userId: number, groupId: number, enterpriseId?: string, managementUnitIds?: number[], grantedById?: number, scopeLevel?: 'UNIT' | 'COMPLEX', grantedComplexes?: string[]) {
    const [user, group] = await Promise.all([
      this.db.user.findUnique({ where: { id: userId }, include: { permissionGroup: true, driverManagementScopes: true } }),
      this.db.fleetPermissionGroup.findUnique({ where: { id: groupId } }),
    ]);
    if (
      !user ||
      user.application !== "FLEET" ||
      ![Role.FARM_MANAGER,Role.WORKSHOP_MANAGER,Role.DRIVER].includes(user.role as 'FARM_MANAGER'|'WORKSHOP_MANAGER'|'DRIVER')
    )
      throw new ForbiddenException(
        "Chỉ gán nhóm nhập liệu cho tài khoản nhân sự Fleet; giữ nguyên các tài khoản quản trị.",
      );
    if (!group?.isActive)
      throw new BadRequestException("Chọn nhóm quyền đang hoạt động.");
    if ((user.role === Role.DRIVER) !== (group.code === DRIVER_GROUP)) throw new BadRequestException('Tài khoản tài xế phải dùng Nhóm quyền Tài xế.');
    const itAccount = group.code === IT_GROUP;
    if (itAccount && (user.role !== Role.FARM_MANAGER || scopeLevel !== 'COMPLEX' || !grantedComplexes?.length || enterpriseId || managementUnitIds?.length))
      throw new BadRequestException('CNTT cần được cấp ít nhất một KLH, theo cấp KLH.');
    if (!itAccount && grantedComplexes !== undefined)
      throw new BadRequestException('Chỉ tài khoản CNTT được chọn danh sách KLH qua thao tác này.');
    const changeScope = managementUnitIds !== undefined || scopeLevel !== undefined;
    if (changeScope && !grantedById) throw new BadRequestException('Phạm vi tài khoản phải được Admin cấp.');
    if (changeScope && user.role === Role.DRIVER) throw new BadRequestException('Tài xế chỉ xem công việc được giao; không cấp phạm vi quản lý đơn vị.');
    if (scopeLevel === 'COMPLEX' && (usesFixedUnitScope(group.code) || managementUnitIds?.length)) throw new BadRequestException('A04/A05 phải có phạm vi đơn vị cụ thể.');
    if (changeScope && user.role === Role.WORKSHOP_MANAGER && (scopeLevel !== 'COMPLEX' || managementUnitIds?.length)) throw new BadRequestException('Nhân sự xưởng sử dụng phạm vi KLH.');
    if (user.permissionGroup?.code === TCG_UNIT_GROUP && group.code !== TCG_UNIT_GROUP)
      throw new BadRequestException('Tài khoản TCG phải dùng nhóm quyền có giới hạn dữ liệu XN.');
    if (group.code === 'A05' && !(enterpriseId ?? user.enterpriseId))
      throw new BadRequestException('Tài khoản A05 Kế hoạch XN phải được gán một xí nghiệp trong Cơ cấu công ty.');
    const ids = scopeLevel === 'COMPLEX' ? [] : managementUnitIds ?? user.driverManagementScopes.flatMap(scope => scope.managementUnitId ?? []);
    if (group.code === 'A05' && (ids.length !== 1 || managementUnitIds === undefined && user.driverManagementScopes.some(scope => scope.managementUnitId == null)))
      throw new BadRequestException('Chọn một phạm vi xe Xí nghiệp cho Kế hoạch XN; không để trống hoặc cấp toàn KLH.');
    if (changeScope && scopeLevel !== 'COMPLEX' && !ids.length) throw new BadRequestException('Chọn ít nhất một khu vực hoặc đơn vị quản lý.');
    if (group.code === TCG_UNIT_GROUP && (user.role !== Role.FARM_MANAGER || !ids.length || managementUnitIds === undefined && user.driverManagementScopes.some(scope => scope.managementUnitId == null)))
      throw new BadRequestException('Nhóm Trưởng cơ giới yêu cầu phạm vi khu vực hoặc đơn vị cụ thể, không cấp toàn KLH.');
    let enterpriseComplex: string | undefined;
    if (enterpriseId || group.code === 'A05') {
      const enterprise = (await enterpriseCatalogs(this.db)).find(row => row.id === (enterpriseId ?? user.enterpriseId));
      if (!enterprise || user.role === Role.WORKSHOP_MANAGER || ![user.unit, ...user.driverManagementScopes.map(scope => scope.complexCode)].includes(enterprise.complexCode))
        throw new BadRequestException('Xí nghiệp phải hoạt động và thuộc KLH của tài khoản.');
      enterpriseComplex = enterprise.complexCode;
    }
    const update = (db: PrismaService | Prisma.TransactionClient) => db.user.update({
      where: { id: userId },
      data: { permissionGroupId: groupId, ...(itAccount ? { unit: grantedComplexes![0], enterpriseId: null } : enterpriseId !== undefined ? { enterpriseId: enterpriseId || null } : {}) },
      select: { id: true, username: true, permissionGroupId: true },
    });
    if (!changeScope) return update(this.db);
    const complexes = itAccount
      ? await Promise.all([...new Set(grantedComplexes)].map(code => requireActiveComplex(this.db, code)))
      : [...new Set([user.unit, ...user.driverManagementScopes.map(scope => scope.complexCode)])].filter(code => code !== Unit.TOAN_KLH);
    if (!complexes.length || user.role === Role.WORKSHOP_MANAGER && complexes.length !== 1) throw new BadRequestException('Kiểm tra phạm vi KLH hiện có của tài khoản.');
    const units = scopeLevel === 'COMPLEX' ? [] : await this.db.driverManagementUnit.findMany({ where: { id: { in: ids }, status: 'ACTIVE', complexCode: enterpriseComplex || { in: complexes } } });
      if (units.length !== ids.length) throw new BadRequestException('Chọn phạm vi khu vực / đơn vị đang hoạt động trong KLH của tài khoản.');
    return this.db.$transaction(async tx => {
      await tx.driverManagementAccessScope.deleteMany({ where: { userId, ...(itAccount && { isManagerProjection: false }) } });
      await tx.driverManagementAccessScope.createMany({ data: scopeLevel === 'COMPLEX' ? complexes.map(complexCode => ({ userId, complexCode, managementUnitId: null, canManageCatalog: false, canAssignDrivers: false, grantedById })) : units.map(unit => ({ userId, complexCode: unit.complexCode, managementUnitId: unit.id, canManageCatalog: false, canAssignDrivers: false, grantedById })) });
      const result = await update(tx);
      await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', entityId: userId, actorId: grantedById, action: 'ACCOUNT_GROUP_SCOPE_ASSIGN', reason: 'Admin cập nhật nhóm quyền và phạm vi đơn vị', oldValue: { groupId: user.permissionGroupId, enterpriseId: user.enterpriseId, scopes: user.driverManagementScopes.map(scope => ({ complexCode: scope.complexCode, managementUnitId: scope.managementUnitId })) }, newValue: { groupId, enterpriseId: enterpriseId ?? user.enterpriseId, managementUnitIds: ids, scopeLevel: scopeLevel || 'UNIT', complexes } } });
      return result;
    });
  }
  async createAccount(dto: CreateEntryAccountDto, grantedById: number) {
    if (!dto.employeeRecordId) throw new BadRequestException('Chọn nhân viên từ danh mục trước khi tạo tài khoản.');
    await Promise.all(dto.complexes.map(code => requireActiveComplex(this.db, code)));
    const primaryComplex = dto.complexes[0];
    if(dto.role===Role.WORKSHOP_MANAGER && (dto.complexes.length!==1 || dto.managementUnitIds?.length))throw new BadRequestException('Nhân sự xưởng sử dụng phạm vi một KLH; chọn đúng một KLH và không giới hạn đơn vị.');
    const group = await this.db.fleetPermissionGroup.findUnique({
      where: { id: dto.groupId },
    });
    if (!group?.isActive)
      throw new BadRequestException("Chọn nhóm quyền đang hoạt động.");
    const role = group.code === DRIVER_GROUP ? Role.DRIVER : dto.role || Role.FARM_MANAGER;
    const itAccount = group.code === IT_GROUP;
    if (itAccount && (role !== Role.FARM_MANAGER || dto.enterpriseId || dto.managementUnitIds?.length))
      throw new BadRequestException('CNTT sử dụng phạm vi KLH; chọn ít nhất một KLH.');
    if (dto.role === 'DRIVER' && group.code !== DRIVER_GROUP) throw new BadRequestException('Chọn Nhóm quyền Tài xế cho tài khoản tài xế.');
    if (await this.db.user.findUnique({ where: { username: dto.username } }))
      throw new ConflictException("Tên đăng nhập đã tồn tại.");
    const ids = dto.managementUnitIds || [];
    const units = ids.length
      ? await this.db.driverManagementUnit.findMany({
          where: {
            id: { in: ids },
            status: "ACTIVE",
            complexCode: { in: dto.complexes },
          },
        })
      : [];
    if (units.length !== ids.length)
      throw new BadRequestException(
        "Đơn vị phải hoạt động và thuộc KLH đã chọn.",
      );
    if (group.code === 'A05' && !dto.enterpriseId)
      throw new BadRequestException('Chọn xí nghiệp của tài khoản A05 Kế hoạch XN.');
    if (group.code === 'A05' && ids.length !== 1)
      throw new BadRequestException('Chọn một phạm vi xe Xí nghiệp cho Kế hoạch XN; không để trống hoặc cấp toàn KLH.');
    if (group.code === TCG_UNIT_GROUP && (dto.role === Role.WORKSHOP_MANAGER || dto.complexes.some(complex => !units.some(unit => unit.complexCode === complex))))
      throw new BadRequestException('Chọn XN cụ thể cho mỗi KLH của tài khoản TCG.');
    if (dto.enterpriseId) {
      const enterprise = (await enterpriseCatalogs(this.db)).find(row => row.id === dto.enterpriseId);
      if (!enterprise || dto.role === Role.WORKSHOP_MANAGER || !dto.complexes.includes(enterprise.complexCode)) throw new BadRequestException('Chọn xí nghiệp đang hoạt động trong KLH được cấp.');
      if (group.code === 'A05' && units.some(unit => unit.complexCode !== enterprise.complexCode)) throw new BadRequestException('Phạm vi xe phải cùng KLH với Xí nghiệp của tài khoản.');
    }
    const passwordHash = await bcrypt.hash(dto.password, 10);
    return this.db.$transaction(async (tx) => {
      const employee = await accountEmployee(tx, dto.employeeRecordId);
      if (role === Role.DRIVER && (!employeeIsDriver(employee.position) || dto.complexes.length !== 1 || dto.complexes[0] !== employee.complex)) throw new BadRequestException('Tài khoản tài xế phải liên kết nhân viên tài xế và đúng KLH của hồ sơ.');
      if (!itAccount && (!employee.complex || !dto.complexes.includes(employee.complex)))
        throw new BadRequestException('KLH tài khoản phải phù hợp hồ sơ nhân viên.');
      if (await tx.user.findFirst({ where: { employeeRecordId: employee.id, application: 'FLEET' }, select: { id: true } }))
        throw new ConflictException('Nhân viên đã có tài khoản Fleet.');
      const user = await tx.user.create({
        data: {
          username: dto.username,
          fullName: employee.fullName,
          phone: employee.phone,
          employeeRecordId: employee.id,
          passwordHash,
          code: `INPUT-${Date.now()}-${dto.username}`,
          role,
          application: "FLEET",
          unit: primaryComplex,
          permissionGroupId: group.id,
          enterpriseId: dto.enterpriseId || null,
        },
        select: { id: true, username: true },
      });
      if (role !== Role.DRIVER) await tx.driverManagementAccessScope.createMany({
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
