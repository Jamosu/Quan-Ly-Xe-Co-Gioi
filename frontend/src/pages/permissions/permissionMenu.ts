import { ADMIN_GPS_MENUS } from '../../../../backend/src/permissions/permission-catalog';
import { operationalReportTypes } from '../../components/reports/OperationalReportCards';
import { fleetNavigation } from '../../config/fleetNavigation';
import type { PermissionScreen } from '../../store/usePermissions';

export const OUTSIDE_WEB_MENU = 'Quyền ngoài menu web';

// Visual grouping only. The API's parent field still controls required view grants.
const subScreens: Record<string, string[]> = {
  fleet: ['meterChanges'],
  dailyReports: ['vehicleDayReports', 'reportWindows'],
  menuGpsLive: ['gpsPollingAdministration'],
  menuGpsFences: ['gpsKmzUpload'],
  operationalReports: ['diaryCompliance'],
  menuCatalogCompany: ['ownLandCatalogs'],
  menuCatalogUnits: ['unitDepots', 'worksites', 'mechanicalPersonnelRoles', 'unitDrivers'],
  menuCatalogEmployees: ['operators', 'employeeHrmSync'],
  menuCatalogGps: ['gpsRuleCatalog', 'gpsIconAdministration', 'gpsMapAdministration', 'kmzAdministration'],
};
const commonKeys: Record<string, string> = {
  allocation: 'allocation', gps: 'gps', reports: 'reports', 'master-data': 'catalogs',
};
const navigation = fleetNavigation(() => true);
const compliance = operationalReportTypes.find(report => report.code === 'BC07')!;
const subLabels: Record<string, string> = {
  diaryCompliance: compliance.title,
  employeeHrmSync: 'Thao tác quản lý nhân viên',
  gpsKmzUpload: 'Lớp phủ KMZ',
  worksites: 'Vị trí làm việc',
  vehicleDayReports: 'Tình trạng xe không hoạt động',
  reportWindows: 'Mở sổ nhật ký đã hoàn thành',
};

interface MenuScreen extends PermissionScreen {
  menuKey: string;
  menuLabel: string;
  searchName: string;
  viewAnyOf?: readonly string[];
}

export function permissionMenu(screens: PermissionScreen[]) {
  const remaining = new Map(screens.filter(s => !ADMIN_GPS_MENUS.has(s.key)).map(s => [s.key, s]));
  const ordered: MenuScreen[] = [];
  function add(group: string, menuKey: string, menuLabel: string) {
    for (const key of [menuKey, ...(subScreens[menuKey] || [])]) {
      const screen = remaining.get(key);
      if (!screen) continue;
      const name = key === menuKey ? menuLabel : subLabels[key] || screen.name;
      const row = { ...screen, group, menuKey, menuLabel, name, searchName: screen.name };
      if (key === 'diaryCompliance') row.operationNote = 'Thẻ báo cáo theo dõi nhật ký xe đúng hạn, trễ hoặc còn thiếu.';
      if (key === 'employeeHrmSync') row.operationNote = 'Xóa hồ sơ lập tay chưa liên kết.';
      ordered.push(row);
      remaining.delete(key);
    }
  }
  for (const section of navigation) {
    const common = commonKeys[section.id];
    if (common) add(section.title, common, 'Thao tác chung của ' + section.title);
    if (section.path) add(section.title, section.id, section.title);
    for (const item of section.children || []) {
      if (item.permissionKey) add(section.title, item.permissionKey, item.label);
      if (item.viewAnyOf && item.viewAnyOf.some(key => screens.some(s => s.key === key))) {
        // Read-only menu with no permission key of its own. Never include it in grants.
        ordered.push({
          key: item.path, menuKey: item.path, group: section.title, menuLabel: item.label,
          name: item.label, searchName: item.label, viewAnyOf: item.viewAnyOf, paths: [item.path], actions: [],
        });
      }
    }
  }
  for (const screen of remaining.values()) add(OUTSIDE_WEB_MENU, screen.key, screen.name);
  return ordered;
}
