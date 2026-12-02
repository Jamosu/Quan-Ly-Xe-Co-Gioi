import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import {
  IT_GROUP,
  IT_GROUP_ACTIONS,
  PERMISSION_SCREENS,
  TCG_UNIT_GROUP,
  permits,
  requestPermission,
  requestMenus,
} from "./permission-catalog";
import { PrismaService } from "../prisma/prisma.service";
import { rentalOwnership } from "../common/utils/rental";
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { driveDocumentUrl } from '../common/utils/document-url';
import { canReadLinkedFleetProfile } from '../vehicles/fleet-profile-history-access';

@Injectable()
export class FleetPermissionGuard implements CanActivate {
  constructor(private readonly db: PrismaService) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    const adminPath = String(req.originalUrl || req.url).split('?')[0].replace(/^\/api\/?/, '/');
    if (/^\/permission-groups(?:\/|$)/.test(adminPath) && adminPath !== '/permission-groups/access' && req.user?.role !== 'SUPER_ADMIN')
      throw new ForbiddenException('Quản trị tài khoản và nhóm quyền chỉ dành cho Admin.');
    if (req.user?.application === 'FLEET') {
      if (/^multipart\/form-data(?:;|$)/i.test(String(req.headers?.['content-type'] || ''))) {
        throw new ForbiddenException('Fleet nhận liên kết Google Drive cho chứng từ và nguồn nhập.');
      }
      if (Array.isArray(req.body?.documentUrls)) req.body.documentUrls = req.body.documentUrls.map(driveDocumentUrl);
    }
    if (!req.user?.permissionGroupId || req.user.application !== "FLEET")
      return true;
    const path = String(req.originalUrl || req.url)
      .split("?")[0]
      .replace(/^\/api\/?/, "/");
    const group = req.user.permissionGroup;
    if (
      path === "/permission-groups/access" ||
      /^\/auth\/(profile|heartbeat|logout)$/.test(path)
    )
      return true;
    if (!group?.isActive)
      throw new ForbiddenException("Nhóm quyền đã ngưng hoạt động.");
    const read = ["GET", "HEAD"].includes(req.method);
    if (group.code === IT_GROUP) {
      const scopedRead = /^\/(vehicles|implements)(?:\/(\d+|statistics|filter-options))?$/.test(path)
        || path === '/dashboard/fleet-report' || path === '/fleet-insights/dashboard' || path === '/fleet-insights/reports';
      const reference = path === '/driver-management/units' || path === '/vehicle-types'
        || path === '/catalogs' && ['COMPLEX', 'REGION', 'VEHICLE_GROUP'].includes(req.query.type);
      if (req.user.role !== 'FARM_MANAGER' || !read || (!scopedRead && !reference))
        throw new ForbiddenException('CNTT chỉ sử dụng các chức năng đã hỗ trợ phạm vi KLH.');
      if (reference) return true;
    }
    if (group.code === TCG_UNIT_GROUP) {
      const scopedAssetRead = read && (/^\/(vehicles|implements)(?:\/(\d+|statistics|filter-options))?$/.test(path) || path === '/vehicles/history/events' || /^\/vehicles\/\d+\/(?:fuel|meter)-history(?:\/\d+\/document)?$/.test(path) || /^\/implements\/\d+\/repair-history$/.test(path) || /^\/maintenance\/vehicles\/\d+\/profile$/.test(path));
      const scopedDailyReports = path === '/fleet-drive/file' && req.body?.kind === 'excel' || /^\/(daily-reports|fleet-work|fleet-work-plans)(?:\/|$)/.test(path) || read && (/^\/fleet-insights(?:\/|$)/.test(path) || /^\/field-inspections(?:\/|$)/.test(path)) || req.method === 'POST' && path === '/fleet-insights/remind' || req.method === 'PATCH' && /^\/fleet-insights\/reminders\/\d+\/read$/.test(path);
      const scopedExceptions = read && /^\/fleet-exceptions(?:\/|$)/.test(path) || req.method === 'POST' && path === '/fleet-exceptions/reconcile';
      const scopedAlerts = read && /^\/alerts(?:\/statistics|\/\d+)?$/.test(path) || req.method === 'PATCH' && /^\/alerts\/\d+\/read$/.test(path);
      const scopedOperators = read && /^\/catalogs\/employees\/(?:list|hrm\/directory)$/.test(path);
      const scopedDailyAggregate = read && path === '/unit-dispatch/sheet-import/report';
      const allocationWorkflow = /^\/allocation-workflow(?:\/|$)/.test(path);
      const scopedEnterpriseHistory = read && /^\/enterprise-fleet-history(?:\/transfers\/\d+)?$/.test(path);
      const scopedBorrowing = /^\/fleet-borrowings(?:\/(context|reminders)|\/\d+(?:\/documents(?:\/\d+)?)?)?$/.test(path);
      const scopedTransferWrite = req.method === 'PATCH' && /^\/fleet-transfers\/\d+$/.test(path);
      const scopedTransferRead = read && (/^\/fleet-transfers$/.test(path) || /^\/fleet-transfers\/\d+\/documents\/\d+$/.test(path));
      const sharedReference = read && (path === '/vehicle-types' || (path === '/catalogs' &&
        ['VEHICLE_GROUP', 'VEHICLE_CATEGORY', 'COMPLEX', 'REGION'].includes(req.query.type)) || path === '/driver-management/units');
      const scopedExplanations = /^\/exception-explanations(?:\/|$)/.test(path) && (read || req.method === 'PATCH' && /^\/exception-explanations\/\d+\/draft$/.test(path) || req.method === 'POST' && /^\/exception-explanations\/\d+\/submit$/.test(path));
      const scopedGpsReports = read && (path === '/gps/live' || path === '/gps/alarms' || path === '/gps/report-alert-summary' || path === '/gps/map-settings' || path === '/gps/vehicle-icons' || /^\/gps\/geofences(?:\/|$)/.test(path) || /^\/gps\/speed-alerts\/\d+$/.test(path) || /^\/gps\/vehicles\/\d+\/(?:history|address)$/.test(path));
      if (!scopedAssetRead && !scopedDailyReports && !scopedExceptions && !scopedAlerts && !scopedDailyAggregate && !scopedOperators && !sharedReference && !allocationWorkflow && !scopedTransferRead && !scopedTransferWrite && !scopedEnterpriseHistory && !scopedBorrowing && !scopedExplanations && !scopedGpsReports) {
        throw new ForbiddenException('Chức năng này chưa áp dụng phạm vi dữ liệu XN cho nhóm TCG.');
      }
    }
    if (path === "/implements/import")
      throw new ForbiddenException(
        "Nhập Excel bằng chức năng Nhập Xe/MMTB để kiểm tra từng dòng và phạm vi đơn vị.",
      );
    const hasView = PERMISSION_SCREENS.some((s) =>
      permits(group.permissions, s.key, "view"),
    );
    const alertId = path.match(/^\/alerts\/(\d+)(?:\/read)?$/)?.[1];
    const alert = alertId ? await this.db.alertEvent.findUnique({ where: { id: Number(alertId) }, select: { status: true } }) : null;
    const catalogId = !read ? path.match(/^\/catalogs\/([^/]+)(?:\/deactivate)?$/)?.[1] : undefined;
    const catalog = catalogId && !['bulk-sync', 'work', 'companies', 'employees', 'personnel', 'organization'].includes(catalogId) ? await this.db.catalogItem.findUnique({ where: { id: catalogId }, select: { type: true } }) : null;
    if (
      read &&
      hasView &&
      (/^\/(catalogs|vehicle-types|operational-locations)(\/|$)/.test(path) ||
        /^\/driver-management\/units(\/|$)/.test(path))
    )
      return true;
    let asset: string[] | null = path.match(/^\/(vehicles|implements)\/(\d+)(?:\/|$)/);
    const maintenanceAsset = read && path.match(/^\/maintenance\/vehicles\/(\d+)\/profile$/);
    if (maintenanceAsset) asset = ['', 'vehicles', maintenanceAsset[1]];
    if (read && /^\/(fleet-transfers|fleet-borrowings)$/.test(path)) {
      if (/^\d+$/.test(String(req.query.vehicleId))) asset = ['', 'vehicles', String(req.query.vehicleId)];
      else if (/^\d+$/.test(String(req.query.implementId))) asset = ['', 'implements', String(req.query.implementId)];
    }
    const document = read && path.match(/^\/(fleet-transfers|fleet-borrowings)\/(\d+)\/documents\/\d+$/);
    if (document) {
      const record = document[1] === 'fleet-transfers'
        ? await this.db.fleetTransfer.findUnique({ where: { id: Number(document[2]) }, select: { vehicleId: true, implementId: true } })
        : await this.db.fleetBorrowing.findUnique({ where: { id: Number(document[2]) }, select: { vehicleId: true, implementId: true } });
      if (record?.vehicleId) asset = ['', 'vehicles', String(record.vehicleId)];
      else if (record?.implementId) asset = ['', 'implements', String(record.implementId)];
    }
    const linkedHistory = document || read && /^\/(fleet-transfers|fleet-borrowings)$/.test(path) && (req.query.vehicleId || req.query.implementId);
    const canReadFromProfile = !!linkedHistory && !!asset && await canReadLinkedFleetProfile(this.db, req.user,
      asset[1] === 'vehicles' ? { vehicleId: Number(asset[2]) } : { implementId: Number(asset[2]) },
      await scopedManagementUnitIds(this.db, req.user) ?? []);
    const menus = requestMenus(path, req.method, { ...req.query, ...(alert ? { status: alert.status } : {}), catalogType: catalog?.type || '' }, req.body || {});
    if (!canReadFromProfile && menus.length && !menus.some(key => permits(group.permissions, key, 'view')))
      throw new ForbiddenException('Tài khoản chưa được cấp quyền menu con này.');
    let actualOwner: string | undefined;
    if (asset) {
      const record =
        asset[1] === "vehicles"
          ? await this.db.vehicle.findUnique({
              where: { id: Number(asset[2]) },
              select: { catalogAttributes: true },
            })
          : await this.db.agriculturalImplement.findUnique({
              where: { id: Number(asset[2]) },
              select: { catalogAttributes: true },
            });
      if (record)
        actualOwner = rentalOwnership(record.catalogAttributes) || "KLH";
    }
    if (
      read &&
      /^\/(vehicles|implements)$/.test(path) &&
      !req.query.ownership
    ) {
      const fleet = permits(group.permissions, "fleet", "view"),
        rental = permits(group.permissions, "rental", "view");
      if (fleet !== rental) req.query.ownership = rental ? "THUÊ" : "KLH";
    }
    let workshopType=req.query.type||req.body?.type;
    const workshopId=path.match(/^\/workshop\/requests\/(\d+)(?:\/|$)/);
    if(workshopId){const record=await this.db.workshopRequest.findUnique({where:{id:Number(workshopId[1])},select:{type:true}});if(record)workshopType=record.type;}
    const workshopScreen=(type:string)=>({REPAIR:'repairs',MAINTENANCE:'maintenance',INSPECTION:'inspection'} as Record<string,string>)[type];
    if(path==='/workshop/requests' && read && !workshopType && !['repairs','maintenance','inspection'].every(s=>permits(group.permissions,s,'view')))throw new ForbiddenException('Chọn loại phiếu xưởng đã được cấp quyền.');
    if(path==='/workshop/candidates/confirm' && Array.isArray(req.body?.candidates) && req.body.candidates.some(c=>!permits(group.permissions,workshopScreen(c.type),'confirm')))throw new ForbiddenException('Chưa được cấp quyền tiếp nhận loại phiếu đã chọn.');
    const required = requestPermission(
      path,
      req.method,
      req.body,
      {...req.query,...(actualOwner?{ownership:actualOwner}:{}),...(workshopType?{type:workshopType}:{})},
      group.code,
      req.user.role,
    );
    if (linkedHistory && !canReadFromProfile) required.screens = required.screens.filter(screen => screen !== 'fleet' && screen !== 'rental');
    if (!/^\/(?:daily-reports(?:\/|$)|vehicles\/\d+\/inspection$)/.test(path)) {
      if(!read && req.body?.status==='CANCELLED')required.action='cancel';
      else if(!read && ['COMPLETED','HANDED_OVER','RESOLVED','DISMISSED'].includes(req.body?.status))required.action='confirm';
    }
    if (read && path !== '/vehicles/history/events' && /^\/(vehicles|implements)(\/|$)/.test(path)) required.screens.push('repairs','maintenance','inspection','reports');
    if (required.action === 'import' && !required.screens.some(screen => permits(group.permissions,screen,'create')))
      throw new ForbiddenException('Nhập Excel cần quyền Tạo mới.');
    if (read && path === "/fleet-borrowings/context")
      required.screens.push("allocation");
    if (!read && /^\/(vehicles|implements)\//.test(path)) {
      const targetOwner = req.body?.catalogAttributes?.ownership;
      if (
        targetOwner &&
        actualOwner &&
        targetOwner !== actualOwner &&
        !permits(
          group.permissions,
          targetOwner === "THUÊ" ? "rental" : "fleet",
          "edit",
        )
      )
        throw new ForbiddenException("Chưa có quyền chuyển nguồn sở hữu.");
      const targetComplex = req.body?.complexCode || req.body?.unit;
      if (targetComplex) {
        const scopes = await this.db.driverManagementAccessScope.findMany({
          where: { userId: req.user.id, complexCode: targetComplex },
          select: { id: true },
        });
        if (!scopes.length)
          throw new ForbiddenException("KLH ngoài phạm vi tài khoản.");
      }
    }
    if (
      !required.screens.some((screen) =>
        permits(group.permissions, screen, required.action) &&
        (group.code !== IT_GROUP || IT_GROUP_ACTIONS[screen]?.includes(required.action)) &&
        (group.code !== TCG_UNIT_GROUP || !['fleet', 'rental'].includes(screen) || required.action === 'view'),
      )
    ) {
      throw new ForbiddenException(
        "Tài khoản chưa được cấp thao tác này trong nhóm quyền.",
      );
    }
    return true;
  }
}
