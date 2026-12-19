import { adminComplexes } from './administration';
import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import {
  IT_GROUP,
  DASHBOARD_ASSETS_PATH,
  REPAIR_STAFF_GROUP,
  GPS_KMZ_UPLOAD,
  FLEET_MAINTENANCE_STANDARDS_ENABLED,
  isFleetAdmin,
  administrationRequest,
  delegatedAdministration,
  permitsGpsKmzUpload,
  withGpsKmzPermission,
  withWorkLocationPermissions,
  WORKSITES,
  IT_GROUP_ACTIONS,
  vehicleReferenceTypes,
  PERMISSION_SCREENS,
  TCG_UNIT_GROUP, usesFixedUnitScope,
  MECHANICAL_PERSONNEL_ROLES,
  isExplanationReminderRequest,
  isMechanicalRoleAssignmentPath,
  permitsMechanicalRoleAssignment,
  permits,
  requestPermission,
  requestMenus,
} from "./permission-catalog";
import { catalogGrant, checkDelegation } from './administration';
import { AUDIT_VISIT_PATH } from '../audit/audit-activity';
import { PrismaService } from "../prisma/prisma.service";
import { rentalOwnership } from "../common/utils/rental";
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { httpsDocumentUrl } from '../common/utils/document-url';
import { canReadLinkedFleetProfile } from '../vehicles/fleet-profile-history-access';

@Injectable()
export class FleetPermissionGuard implements CanActivate {
  constructor(private readonly db: PrismaService) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    const path = String(req.originalUrl || req.url).split('?')[0].replace(/^\/api\/?/, '/');
    if (req.user?.application === 'FLEET') {
      if (!FLEET_MAINTENANCE_STANDARDS_ENABLED && /^\/maintenance\/(?:standards(?:\/|$)|(?:standard-templates|policy-coverage|upcoming-schedule)\/?$|vehicles\/\d+\/standards\/?$)/.test(path)) {
        throw new ForbiddenException('Fleet đang tạm ngưng sử dụng định mức bảo dưỡng.');
      }
      const planUpload = req.method === 'POST' && /^\/fleet-work-plans(?:\/preview)?\/?$/.test(path);
      const inspectionUpload = req.method === 'POST' && /^\/field-inspections\/import(?:\/preview)?$/.test(path);
      const kmzUpload = req.method === 'POST' && /^\/gps\/overlays\/?$/.test(path);
      if (kmzUpload && !permitsGpsKmzUpload(req.user)) throw new ForbiddenException('Chưa có quyền thêm KMZ.');
      if (!planUpload && !inspectionUpload && !kmzUpload && /^multipart\/form-data(?:;|$)/i.test(String(req.headers?.['content-type'] || ''))) {
        throw new ForbiddenException('Ảnh và chứng từ chỉ nhận liên kết HTTPS. Để nhập Excel, hãy chọn tệp tại chức năng Nhập Excel.');
      }
      if (Array.isArray(req.body?.documentUrls)) req.body.documentUrls = req.body.documentUrls.map(httpsDocumentUrl);
    }
    if (req.user?.application !== 'FLEET' || isFleetAdmin(req.user)) return true;
    if (path === DASHBOARD_ASSETS_PATH && ['GET', 'HEAD'].includes(req.method)) return true;
    const group = req.user.permissionGroup;
    if (
      path === "/permission-groups/access" ||
      /^\/auth\/(profile|heartbeat|logout)$/.test(path)
    )
      return true;
    if (!req.user.permissionGroupId) throw new ForbiddenException('Liên hệ Admin để cấu hình nhóm quyền.');
    if (!group?.isActive)
      throw new ForbiddenException("Nhóm quyền đã ngưng hoạt động.");
    // This endpoint can append only the current user's visit. It grants no screen or data access.
    if (path === AUDIT_VISIT_PATH && req.method === 'POST') return true;
    const read = ["GET", "HEAD"].includes(req.method);
    if (group.code === IT_GROUP) {
      if (req.user.role !== 'FARM_MANAGER') throw new ForbiddenException('Vai trò A06 không hợp lệ.');
      const codes = await adminComplexes(this.db, req.user);
      if ([req.body?.complexCode, req.body?.unit].some(code => code && !codes?.includes(code)))
        throw new ForbiddenException('Ngoài KLH được giao.');
    }
    const admin = administrationRequest(path, req.method, req.body || {});
    if (admin && (!admin.screens.includes('gpsRuleCatalog') || permits(group.permissions, 'gpsRuleCatalog', 'view'))) {
      if (admin.screens.includes('gpsRuleCatalog') && !permits(group.permissions, 'menuCatalogGps', 'view'))
        throw new ForbiddenException('Chưa được cấp menu Cấu hình GPS.');
      if (!admin.screens.some(screen => delegatedAdministration(req.user, screen, admin.action)))
        throw new ForbiddenException('Chưa được cấp thao tác quản trị này.');
      if (admin.screens.includes('gpsPollingAdministration') && (req.body?.historyFullResolutionDays !== undefined || req.body?.historyReductionPercent !== undefined) && !delegatedAdministration(req.user, 'gpsPollingAdministration', 'retention'))
        throw new ForbiddenException('Chưa được cấp quyền lưu trữ hành trình.');
      if (admin.screens.includes('menuCatalogUnits') &&
        !['menuAdminGroups', 'menuAdminUsers'].some(key => delegatedAdministration(req.user, key, 'assign'))) {
        if (!['A02', 'A03'].includes(group.code)) throw new ForbiddenException('Chưa được cấp quyền quản lý khu vực.');
        const unitId = Number(path.split('/')[3]);
        const source = await this.db.driverManagementUnit.findUnique({ where: { id: unitId }, select: { complexCode: true } });
        if (!source || req.user.role !== 'FARM_MANAGER' || !permits(group.permissions, 'menuCatalogUnits', 'assign')
          || !permits(group.permissions, 'menuCatalogUnits', read ? 'view' : 'edit')
          || (!read && Number(req.body?.accountId) === req.user.id)
          || !await this.db.driverManagementAccessScope.findFirst({ where: {
            userId: req.user.id, complexCode: source.complexCode, managementUnitId: null, isManagerProjection: false,
          }, select: { id: true } }))
          throw new ForbiddenException('Không được cấp phạm vi cho tài khoản này hoặc ngoài KLH phụ trách.');
        return true;
      }
      if (admin.screens.includes('employeeHrmSync')) {
        if (!permits(group.permissions, 'menuCatalogEmployees', 'view') ||
          (req.body?.softwareRole !== undefined || req.body?.isFleetDriver !== undefined || req.body?.isTeamLeader !== undefined) &&
            !permits(group.permissions, 'employeeHrmSync', 'roles'))
          throw new ForbiddenException('Chưa được cấp quyền quản lý nhân sự hoặc phân vai trò.');
      } else if (admin.screens.includes('menuAdminGroups') || admin.screens.includes('menuAdminUsers')) {
        await checkDelegation(this.db, req.user, path, req.method, req.body || {});
      }
      return true;
    }
    if (/^\/(permission-groups|users)(?:\/|$)/.test(path))
      throw new ForbiddenException('Thao tác tài khoản chưa được cấp quyền.');
    if (group.code === REPAIR_STAFF_GROUP) {
      const required = requestPermission(path, req.method, req.body, req.query, group.code);
      if (req.user.role === 'WORKSHOP_MANAGER' && required.screens.some(screen => permits(group.permissions, screen, required.action)))
        return true;
      throw new ForbiddenException('Nhân sự sửa chữa chỉ được xem và cập nhật xử lý phiếu sửa chữa trong KLH được cấp.');
    }
    if (group.code === IT_GROUP) {
      const canView = (key: string) => permits(group.permissions, key, 'view');
      const assignment = canView('allocation') && canView('menuAllocation');
      const history = canView('allocation') && canView('menuAllocationHistory');
      // These reads still pass the menu and action checks below. Services scope rows by KLH.
      const allocationRead = path === '/allocation-workflow' || path === '/allocation-workflow/notifications'
        || /^\/allocation-workflow\/requests\/\d+\/documents\/\d+$/.test(path)
        || path === '/fleet-insights/sources' && (assignment || canView('vehicleRequests'))
        || path === '/fleet-borrowings/context' && assignment
        || path === '/fleet-transfers' && (assignment || history)
        || history && (/^\/enterprise-fleet-history(?:\/transfers\/\d+)?$/.test(path)
          || /^\/fleet-transfers\/\d+\/documents\/\d+$/.test(path));
      const profile = canView('fleet') || canView('rental');
      const meterRead = canView('meterChanges') && (path === '/daily-reports/activity/context'
        || /^\/daily-reports\/meters\/(list|\d+\/document)$/.test(path));
      const profileRead = profile && (/^\/vehicles\/(next-code|rental-contractors\/history)$/.test(path)
        || /^\/vehicles\/\d+\/(fuel|meter)-history(?:\/\d+\/document)?$/.test(path)
        || /^\/implements\/\d+\/repair-history$/.test(path) || /^\/maintenance\/vehicles\/\d+\/profile$/.test(path));
      const scopedRead = meterRead || profileRead || /^\/(vehicles|implements)(?:\/(\d+|statistics|filter-options))?$/.test(path)
        || allocationRead || path === '/vehicles/history/events'
        || path === '/dashboard/fleet-report' || path === '/fleet-insights/dashboard' || path === '/fleet-insights/reports';
      const reference = permits(group.permissions, 'menuCatalogEmployees', 'view') && /^\/catalogs\/employees\/(?:list|hrm\/directory)$/.test(path) || path === '/driver-management/units' || path === '/vehicle-types'
        || path === '/operational-locations' && req.query.type === 'DEPOT' && assignment
        || path === '/catalogs' && ['COMPLEX', 'REGION', 'VEHICLE_GROUP', 'VEHICLE_CATEGORY'].includes(req.query.type);
      const profileReference = profile && (path === '/catalogs' && (!req.query.type || vehicleReferenceTypes.includes(req.query.type))
        || /^\/vehicles\/(manufacturers|models)\/list$/.test(path));
      // Admit only the supported routes. The common checks below enforce the actual
      // owner, menu and action, and the services check the assigned complex.
      const write = req.method === 'POST' && (
          /^\/(vehicles|implements)(\/import-row)?$/.test(path) || path === '/implements/import'
          || path === '/daily-reports/meters' || /^\/allocation-workflow(?:\/(requests|recall|signed))?$/.test(path))
        || req.method === 'PATCH' && (
          /^\/(vehicles|implements)\/\d+(\/status|\/rental\/(renew|pause))?$/.test(path)
          || profile && /^\/vehicles\/\d+\/meter-evidence$/.test(path)
          || /^\/allocation-workflow\/(requests\/\d+|\d+\/[a-z_]+)$/.test(path)
          || /^\/fleet-transfers\/\d+$/.test(path))
        || req.method === 'DELETE' && /^\/(vehicles|implements)\/\d+$/.test(path);
      const operational = /^\/(daily-reports|fleet-work|fleet-work-plans|fleet-insights|fleet-exceptions|field-inspections|exception-explanations|work-location-proposals|alerts|workshop|maintenance|repairs)(\/|$)/.test(path)
        || canView('borrowing') && /^\/fleet-borrowings(\/|$)/.test(path)
        || /^\/gps(\/|$)/.test(path) && (read || req.method === 'POST' && /^\/gps\/overlays\/?$/.test(path))
        || /^\/operational-locations(\/|$)/.test(path) && canView('menuCatalogUnits')
        || path.startsWith('/catalogs/unit-drivers/')
        || read && path === '/unit-dispatch/sheet-import/report'
        || /^\/dashboard\/dispatch-report\/exports(?:\/|$)/.test(path)
        || read && path === '/catalogs/work' && canView('menuCatalogJobs')
        || path === '/fleet-drive/file' && req.body?.kind === 'excel'
        || read && canView('catalogs') && (path === '/catalogs' || path.startsWith('/driver-management/unit-directory'));
      if (!operational && !(read ? scopedRead || reference || profileReference : write))
        throw new ForbiddenException('Thao tác ngoài phạm vi được cấp cho A06.');
      if (read && (reference || profileReference)) return true;
    }
    const scopedLocation = ['A02', 'A03', 'A04', IT_GROUP].includes(group.code) && /^\/operational-locations(?:\/|$)/.test(path);
    if (path.startsWith('/catalogs/unit-drivers/') || scopedLocation && (!read || path === '/operational-locations' && req.query.type === 'DEPOT')) {
      const required = requestPermission(path, req.method, req.body, req.query, group.code);
      if (req.user.role !== 'FARM_MANAGER' || !permits(group.permissions, 'menuCatalogUnits', 'view') ||
          !required.screens.some(key => permits(group.permissions, key, required.action)))
        throw new ForbiddenException('Chưa được cấp thao tác này trong Cơ cấu đơn vị.');
      if (!read) req[catalogGrant] = true;
      return true;
    }
    if (group.code === TCG_UNIT_GROUP) {
      const scopedAssetRead = read && (/^\/(vehicles|implements)(?:\/(\d+|statistics|filter-options))?$/.test(path) || path === '/vehicles/history/events' || /^\/vehicles\/\d+\/(?:fuel|meter)-history(?:\/\d+\/document)?$/.test(path) || /^\/implements\/\d+\/repair-history$/.test(path) || /^\/maintenance\/vehicles\/\d+\/profile$/.test(path));
      const scopedLocations = /^\/(?:work-location-proposals|operational-locations\/worksites)(?:\/|$)/.test(path) || permits(group.permissions, 'ownLandCatalogs', 'view') && /^\/catalogs(?:\/organization\/(?:preview|apply)|\/[^/]+)?$/.test(path) && (read || ['PUT', 'PATCH'].includes(req.method) && /^\/catalogs\/[^/]+$/.test(path) || ['FARM', 'PLOT', 'LAND_PARCEL'].includes(String(req.body?.type)) || /^\/catalogs\/organization\//.test(path));
      const scopedDailyReports = path === '/fleet-drive/file' && req.body?.kind === 'excel' || /^\/(daily-reports|fleet-work|fleet-work-plans)(?:\/|$)/.test(path) || read && (/^\/fleet-insights(?:\/|$)/.test(path) || /^\/field-inspections(?:\/|$)/.test(path)) || req.method === 'POST' && path === '/fleet-insights/remind' || req.method === 'PATCH' && /^\/fleet-insights\/reminders\/\d+\/read$/.test(path);
      const scopedExceptions = read && /^\/fleet-exceptions(?:\/|$)/.test(path) || req.method === 'POST' && path === '/fleet-exceptions/reconcile';
      const scopedAlerts = read && /^\/alerts(?:\/statistics|\/\d+)?$/.test(path) || req.method === 'PATCH' && /^\/alerts\/\d+\/read$/.test(path);
      const scopedOperators = isMechanicalRoleAssignmentPath(path) || read && /^\/catalogs\/employees\/(?:list|hrm\/directory)$/.test(path);
      const scopedDailyAggregate = read && path === '/unit-dispatch/sheet-import/report';
      const allocationWorkflow = /^\/allocation-workflow(?:\/|$)/.test(path);
      const scopedEnterpriseHistory = read && /^\/enterprise-fleet-history(?:\/transfers\/\d+)?$/.test(path);
      const scopedBorrowing = /^\/fleet-borrowings(?:\/(context|reminders|repeat-check)|\/\d+(?:\/documents(?:\/\d+)?)?)?$/.test(path);
      const scopedTransferWrite = req.method === 'PATCH' && /^\/fleet-transfers\/\d+$/.test(path);
      const scopedTransferRead = read && (/^\/fleet-transfers$/.test(path) || /^\/fleet-transfers\/\d+\/documents\/\d+$/.test(path));
      const sharedReference = read && (path === '/vehicle-types' || (path === '/catalogs' &&
        ['VEHICLE_GROUP', 'VEHICLE_CATEGORY', 'COMPLEX', 'REGION'].includes(req.query.type)) || path === '/driver-management/units');
      const scopedExplanations = isExplanationReminderRequest(path, req.method) || /^\/exception-explanations(?:\/|$)/.test(path) && (read || req.method === 'PATCH' && /^\/exception-explanations\/\d+\/draft$/.test(path) || req.method === 'POST' && /^\/exception-explanations\/\d+\/submit$/.test(path));
      const scopedGpsReports = read && (path === '/gps/live' || path === '/gps/alarms' || path === '/gps/report-alert-summary' || /^\/gps\/overlays(?:\/|$)/.test(path) || path === '/gps/map-settings' || path === '/gps/vehicle-icons' || /^\/gps\/geofences(?:\/|$)/.test(path) || /^\/gps\/speed-alerts\/\d+$/.test(path) || /^\/gps\/vehicles\/\d+\/(?:history|address)$/.test(path));
      const statusChange = req.method === 'PATCH' && /^\/(vehicles|implements)\/\d+\/status$/.test(path);
      const catalogOperation = permits(group.permissions, "catalogs", "view") &&
        Object.keys(group.permissions).some(key => key.startsWith("menuCatalog") && permits(group.permissions, key, "view")) && /^\/(?:catalogs|vehicle-types|vehicles\/(?:manufacturers|models)|driver-management\/(?:units|unit-directory))(?:\/|$)/.test(path);
      if (!statusChange && !catalogOperation && !scopedLocations && !scopedAssetRead && !scopedDailyReports && !scopedExceptions && !scopedAlerts && !scopedDailyAggregate && !scopedOperators && !sharedReference && !allocationWorkflow && !scopedTransferRead && !scopedTransferWrite && !scopedEnterpriseHistory && !scopedBorrowing && !scopedExplanations && !scopedGpsReports) {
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
    const permissions = withWorkLocationPermissions(group.code, withGpsKmzPermission(group.code, group.permissions));
    const menus = requestMenus(path, req.method, { ...req.query, ...(alert ? { status: alert.status } : {}), catalogType: catalog?.type || '' }, req.body || {});
    if (!canReadFromProfile && menus.length && !menus.some(key => permits(permissions, key, 'view')))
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
      {...req.query, ...(catalog ? { catalogType: catalog.type } : {}),...(actualOwner?{ownership:actualOwner}:{}),...(workshopType?{type:workshopType}:{})},
      group.code,
      req.user.role,
    );
    if (linkedHistory && !canReadFromProfile) required.screens = required.screens.filter(screen => screen !== 'fleet' && screen !== 'rental');
    if (!/^\/(?:daily-reports(?:\/|$)|vehicles\/\d+\/inspection$)/.test(path)) {
      if(!read && req.body?.status==='CANCELLED')required.action='cancel';
      else if(!read && ['COMPLETED','HANDED_OVER','RESOLVED','DISMISSED'].includes(req.body?.status))required.action='confirm';
    }
    if (read && path !== '/vehicles/history/events' && /^\/(vehicles|implements)(\/|$)/.test(path)) required.screens.push('repairs','maintenance','inspection','reports');
    // Resolve the persisted catalog type before letting role guards accept a menu grant.
    const catalogRoute = /^\/vehicles\/(?:manufacturers|models)(?:\/\d+)?$/.test(path)
      || /^\/(?:catalogs\/work(?:\/[^/]+)?|vehicle-types(?:\/[^/]+(?:\/deactivate)?)?|driver-management\/(?:units(?:\/\d+(?:\/deactivate)?)?|unit-directory\/(?:regions\/[^/]+\/enterprises|[^/]+\/configure)))$/.test(path)
      || path === '/catalogs' && req.method === 'POST' || !!catalog && /^\/catalogs\/[^/]+(?:\/deactivate)?$/.test(path);
    if (usesFixedUnitScope(group.code) && !read && /^\/catalogs(?:\/|$)/.test(path)) {
      const land = ['FARM', 'PLOT', 'LAND_PARCEL'];
      const single = path === '/catalogs' && req.method === 'POST' && land.includes(req.body?.type)
        || catalog && land.includes(catalog.type) && ['PUT','DELETE'].includes(req.method) && /^\/catalogs\/[^/]+$/.test(path);
      const importing = /^\/catalogs\/organization\/(preview|apply)$/.test(path) && req.method === 'POST'
        && Array.isArray(req.body?.rows) && req.body.rows.length && req.body.rows.every(row => land.includes(row.type));
      if ((!single && !importing) || !permits(permissions, 'ownLandCatalogs', required.action)
          || !permits(permissions, 'menuCatalogCompany', 'view') || req.user.role !== 'FARM_MANAGER')
        throw new ForbiddenException('Chỉ được thay đổi Trang trại, Lô, Thửa của đơn vị được giao.');
      // The controller and service validate the existing and destination enterprise.
      if (single && req.method === 'DELETE') req[catalogGrant] = true;
      return true;
    }
    if (catalogRoute && !read && req.user.role === 'FARM_MANAGER' &&
      ['create', 'edit', 'delete'].includes(required.action) &&
      menus.some(key => key.startsWith('menuCatalog') && permits(permissions, key, required.action))) {
      req[catalogGrant] = true;
      return true;
    }
    if (required.action === 'import') {
      if (path === '/vehicle-types/import') {
        if (!(['create', 'edit'] as const).every(action => permits(permissions, 'catalogs', action) || permits(permissions, 'menuCatalogVehicles', action)))
          throw new ForbiddenException('Nhập loại xe cần quyền Tạo và Sửa danh mục.');
      } else if (!required.screens.some(screen => permits(permissions, screen, 'create'))) {
        throw new ForbiddenException('Nhập Excel cần quyền Tạo mới.');
      }
    }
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
        (screen === MECHANICAL_PERSONNEL_ROLES ? permitsMechanicalRoleAssignment(req.user, required.action) : screen === GPS_KMZ_UPLOAD ? permitsGpsKmzUpload(req.user, required.action) :
          permits(screen === WORKSITES || screen === 'workLocationProposals' ? permissions : group.permissions, screen, required.action)) &&
        (group.code !== IT_GROUP || IT_GROUP_ACTIONS[screen]?.includes(required.action)) &&
        (group.code !== TCG_UNIT_GROUP || !['fleet', 'rental'].includes(screen) || ['view', 'status'].includes(required.action)),
      )
    ) {
      throw new ForbiddenException(
        "Tài khoản chưa được cấp thao tác này trong nhóm quyền.",
      );
    }
    return true;
  }
}
