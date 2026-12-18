import { ADMIN_GPS_MENUS } from '../../../../backend/src/permissions/permission-catalog';
import type { PermissionScreen } from '../../store/usePermissions';

// Sidebar order. Place secondary actions next to the menu that opens their screen.
const sections: [string, string[]][] = [
  ['Dashboard', ['dashboard']],
  ['Workplace', ['workplace']],
  ['Quản lý Xe & MMTB', ['fleet', 'meterChanges']],
  ['Quản lý Xe & MMTB thuê', ['rental']],
  ['Phân bổ & Mượn Xe/MMTB', ['allocation', 'menuAllocation', 'menuAllocationHistory', 'vehicleRequests', 'borrowing']],
  ['Công việc hằng ngày', ['workPlans', 'workAssignments', 'dailyReports', 'vehicleDayReports', 'reportWindows',
    'workExceptions', 'fieldInspections', 'exceptionExplanations', 'driverDailyReports']],
  ['GPS & Giám sát', ['gps', 'menuGpsLive', 'gpsPollingAdministration', 'menuGpsHistory', 'menuGpsDevices',
    'menuGpsFences', 'gpsKmzUpload']],
  ['Theo dõi trạng thái xe', ['inspection', 'repairs', 'maintenance']],
  ['Báo cáo', ['reports', 'menuReportFleet', 'menuReportDaily', 'operationalReports', 'diaryCompliance',
    'vehicleActivityReport', 'vehicleFuelReport', 'menuFleetHistory']],
  ['Danh mục', ['catalogs', 'menuCatalogJobs', 'menuCatalogVehicles', 'menuCatalogCompany', 'ownLandCatalogs',
    'menuCatalogUnits', 'unitDepots', 'worksites', 'mechanicalPersonnelRoles', 'unitDrivers', 'workLocationProposals', 'menuCatalogEmployees',
    'operators', 'employeeHrmSync', 'menuCatalogStatus', 'menuCatalogInspection', 'menuCatalogMaintenance',
    'menuCatalogGps', 'gpsRuleCatalog', 'gpsIconAdministration', 'gpsMapAdministration', 'kmzAdministration']],
  ['Lịch sử cảnh báo', ['alerts', 'menuAlertsOpen', 'menuAlertsHistory']],
  ['Quản trị hệ thống', ['menuAdminUsers', 'menuAdminGroups', 'menuAdminAudit']],
];

export function permissionMenu(screens: PermissionScreen[]) {
  const remaining = new Map(screens.filter(s => !ADMIN_GPS_MENUS.has(s.key)).map(s => [s.key, s]));
  const ordered: PermissionScreen[] = [];
  for (const [group, keys] of sections) {
    for (const key of keys) {
      const screen = remaining.get(key);
      if (screen) ordered.push({ ...screen, group });
      remaining.delete(key);
    }
  }
  return [...ordered, ...remaining.values()];
}
