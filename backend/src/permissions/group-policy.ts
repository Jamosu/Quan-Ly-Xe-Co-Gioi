import { blockedCatalogAction, adminOnlyGrant, GPS_KMZ_UPLOAD, allowsVehicleRequestAction, PermissionMap, PermissionAction, PERMISSION_SCREENS, isGpsKmzUploadGroup, usesFixedUnitScope } from './permission-catalog';

const unitRead = new Set([
  'workplace','dashboard','fleet','rental','allocation',
  'menuAllocation','menuAllocationHistory','menuFleetHistory','gps','menuGpsLive','menuGpsHistory',
  'reports','menuReportDaily','menuReportFleet','operationalReports','vehicleActivityReport',
  'vehicleFuelReport','diaryCompliance','workExceptions','fieldInspections','workPlanAcceptance','menuReportTrips',
]);
const unitEntry = new Set(['workPlans','workAssignments','dailyReports','vehicleDayReports',
  'exceptionExplanations','workLocationProposals','ownLandCatalogs','operators']);
const crud = ['view','create','edit','delete'];

function allowed(code: string, key: string, action: PermissionAction, previous: PermissionMap) {
  // Only explicit group grants may enable delegated administration, never a preset or a personal override.
  const saved = !!previous[key]?.includes(action);
  if (code === 'A03' && ['menuAdminUsers','menuAdminAudit'].includes(key)) return saved;
  if (['A01','A03'].includes(code) && (key === 'gpsPollingAdministration' || key === 'gps' && !['view','export'].includes(action)))
    return action === 'view' || saved;
  if (code === 'A01' && key === GPS_KMZ_UPLOAD) return saved;
  if (/^(menuAdmin|menuAlerts|alerts)/.test(key)) return false;
  if (key === 'gpsRuleCatalog' && code === 'A01') return false;
  if (['gpsRuleCatalog','menuCatalogGps','gpsIconAdministration','gpsMapAdministration','kmzAdministration'].includes(key))
    return action === 'view' || code === 'A02' || code === 'A03';
  if (usesFixedUnitScope(code)) {
    if (['unitDrivers','unitDepots','worksites'].includes(key)) return code === 'A04' ? crud.includes(action) : action === 'view';
    if (key === 'ownLandCatalogs') return crud.includes(action);
    if (key.startsWith('menuCatalog') || ['catalogs','employeeHrmSync','operators'].includes(key))
      return action === 'view';
  }
  if (key === 'gpsKmzUpload') return isGpsKmzUploadGroup(code) && (action === 'view' || action === 'create');
  if ((code === 'A02' || code === 'A03') && ['mechanicalPersonnelRoles','employeeHrmSync'].includes(key))
    return PERMISSION_SCREENS.some(screen => screen.key === key && (screen.actions as readonly string[]).includes(action));
  if (['mechanicalPersonnelRoles','gpsPollingAdministration'].includes(key))
    return !usesFixedUnitScope(code) && action === 'view' && key !== 'mechanicalPersonnelRoles';
  if (key === 'employeeHrmSync') return crud.includes(action);
  if (key.startsWith('menuCatalog') || key === 'catalogs') return crud.includes(action) || !usesFixedUnitScope(code);
  if (key === 'gps') return action === 'view' || (!usesFixedUnitScope(code) && action === 'export');
  if (key === 'vehicleRequests') {
    if (action === 'create' && ['A02','A03'].includes(code) || usesFixedUnitScope(code) && ['edit','confirm'].includes(action))
      return saved && allowsVehicleRequestAction(code, action);
    return allowsVehicleRequestAction(code, action);
  }
  if (!usesFixedUnitScope(code)) return true;
  if (key === 'borrowing') return true;
  if (['fleet','rental'].includes(key)) return action === 'view' || action === 'status';
  if (key === 'reportWindows' || ['confirm','approve','cancel'].includes(action))
    return (key === 'reportWindows' || unitEntry.has(key) || key === 'workPlanAcceptance') && !!previous[key]?.includes(action);
  if (key === 'exceptionExplanations') return ['view','edit'].includes(action);
  if (unitEntry.has(key)) return ['view','create','edit'].includes(action);
  return unitRead.has(key) && action === 'view';
}

// Restrict the union of group and individual grants. Never synthesize grants at login.
export function limitGroup(code: string, input: PermissionMap, previous: PermissionMap): PermissionMap {
  const standard = /^A0[1-5]$/.test(code);
  return Object.fromEntries(Object.entries(input).map(([key, actions]) =>
    [key, actions.filter(action => !adminOnlyGrant(key, action) && !blockedCatalogAction(code, key, action) && (!standard || allowed(code, key, action, previous)))]));
}

export function groupPreset(code: string, previous: PermissionMap) {
  if (!/^A0[1-5]$/.test(code)) throw new Error('Nhóm ngoài phạm vi cập nhật');
  const all: PermissionMap = Object.fromEntries(PERMISSION_SCREENS.map(s => [s.key, [...s.actions]]));
  if (previous.workPlanAcceptance) all.workPlanAcceptance = previous.workPlanAcceptance;
  // Presets must not enable new request actions, especially approval.
  if (usesFixedUnitScope(code)) {
    all.vehicleRequests = previous.vehicleRequests ?? ['view'];
    all.borrowing = previous.borrowing ?? ['view'];
  }
  return limitGroup(code, all, previous);
}
