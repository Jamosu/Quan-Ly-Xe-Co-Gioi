import { groupPreset } from './group-policy';
import { effectivePermissions } from './account-permissions';
import { PERMISSION_SCREENS, requestPermission } from './permission-catalog';
import { VehicleStatus as FleetStatus } from '@prisma/client';
import { assetStatusInput, requireAssetStatusAccess } from '../vehicles/asset-status';

it.each(['A04','A05'])('preserves borrowing grants separately from approval and allocation for %s', code => {
  const borrowing = ['view','create','edit','export','confirm', ...(code === 'A04' ? ['cancel'] : [])];
  const group = { id: 1, code, permissions: { borrowing, allocation: ['view','create'] } };
  const rights = effectivePermissions(group);
  expect(rights.borrowing).toEqual(borrowing);
  expect(rights.allocation).toEqual(['view']);
  expect(groupPreset(code, {}).borrowing).toEqual(['view']);
  expect(groupPreset(code, { borrowing: ['view','create'] }).borrowing).toEqual(['view','create']);
  expect(effectivePermissions({ ...group, permissions: { borrowing: ['view'] } }).borrowing).toEqual(['view']);
});

it.each(['A04','A05'])('honors saved vehicle request actions for %s without expanding presets', code => {
  const actions = ['view','create','edit','export', ...(code === 'A04' ? ['confirm'] : [])] as const;
  const group = { id: 1, code, permissions: { vehicleRequests: actions } };
  expect(effectivePermissions(group).vehicleRequests).toEqual(actions);
  expect(effectivePermissions(group, { groupId: 1, permissions: { vehicleRequests: ['view','approve'] } }).vehicleRequests).toEqual(actions);
  expect(effectivePermissions({ ...group, permissions: { vehicleRequests: ['view'] } }).vehicleRequests).toEqual(['view']);
  expect(groupPreset(code, {}).vehicleRequests).toEqual(['view']);
  expect(groupPreset(code, { vehicleRequests: ['view','create'] }).vehicleRequests).toEqual(['view','create']);
});

it.each(['A01','A03'])('honors saved GPS and delegated actions without adding them to %s presets', code => {
  const permissions = { gps: ['view','create','edit','delete'], gpsPollingAdministration: ['view','polling','retention'],
    gpsKmzUpload: ['view','create'], menuAdminAudit: ['view','restore'], menuAdminUsers: ['view','password'] };
  const rights = effectivePermissions({ code, id: 1, permissions });
  expect(rights.gps).toEqual(permissions.gps);
  expect(rights.gpsKmzUpload).toEqual(permissions.gpsKmzUpload);
  expect(rights.gpsPollingAdministration).toEqual(permissions.gpsPollingAdministration);
  expect(rights.menuAdminAudit).toEqual(code === 'A03' ? permissions.menuAdminAudit : []);
  expect(rights.menuAdminUsers).toEqual(code === 'A03' ? permissions.menuAdminUsers : []);
  expect(groupPreset(code, {}).menuAdminAudit).toEqual([]);
  expect(groupPreset(code, {}).gpsPollingAdministration).not.toContain('retention');
});

it.each(['A02','A03'])('keeps KMZ grants and respects revocation for %s', code => {
  for (const actions of [[], ['view'], ['view','create']]) {
    expect(effectivePermissions({ id: 1, code, permissions: { gpsKmzUpload: actions } }).gpsKmzUpload).toEqual(actions);
  }
});

it.each(['A01','A02','A03','A04','A05'])('limits combined grants for %s', code => {
  const permissions = groupPreset(code, { workAssignments: ['view','confirm'] });
  const result = effectivePermissions({ code, id: 1, permissions }, { groupId: 1, permissions: {
    fleet: ['view','edit'], menuAdminUsers: ['view'], alerts: ['view'], employeeHrmSync: ['view','sync','edit'],
    menuCatalogJobs: ['view','edit'], catalogs: ['view','edit'], gpsMapAdministration: ['view','edit'],
    dailyReports: ['view','confirm'], reportWindows: ['view','create'],
  } });
  for (const screen of PERMISSION_SCREENS) {
    if (result[screen.key].length && screen.parent) expect(result[screen.parent]).toContain('view');
  }
  expect(result.menuAdminUsers).toEqual([]);
  expect(result.alerts).toEqual([]);
  const fixed = ['A04','A05'].includes(code);
  expect(result.employeeHrmSync).toEqual(fixed || code === 'A01' ? ['view']
    : ['view','create','edit','delete','export','status','titles','roles','sync']);
  if (['A02','A03'].includes(code)) {
    for (const screen of PERMISSION_SCREENS.filter(s => s.group === 'Danh mục'))
      expect(result[screen.key]).toEqual(screen.actions.filter(action => action !== 'assign'));
    expect(effectivePermissions({ code, id: 1, permissions: { menuCatalogUnits: ['view'] } }).menuCatalogUnits).toEqual(['view']);
  }
  if (code === 'A01') {
    for (const screen of PERMISSION_SCREENS.filter(s => s.group === 'Danh mục'))
      expect(result[screen.key].filter(action => action !== 'view')).toEqual([]);
  }
  expect(result.menuCatalogJobs).toEqual(fixed || code === 'A01' ? ['view'] : ['view','create','edit','delete']);
  expect(result.gpsRuleCatalog).toEqual(fixed ? ['view'] : code === 'A01' ? [] : ['view','create','edit','delete']);
  expect(result.gpsMapAdministration).toEqual(['A02','A03'].includes(code) ? ['view','edit'] : ['view']);
  if (fixed) {
    for (const key of ['catalogs','menuCatalogVehicles','menuCatalogCompany','menuCatalogUnits',
      'menuCatalogEmployees','menuCatalogStatus','menuCatalogInspection','menuCatalogGps','operators',
      'gpsIconAdministration','kmzAdministration']) expect(result[key]).toEqual(['view']);
    expect(result.ownLandCatalogs).toEqual(['view','create','edit','delete']);
  }
  expect(result.workAssignments).toContain('confirm');
  if (['A04','A05'].includes(code)) {
    expect(result.fleet).toEqual(['view','status']);
    expect(result.rental).toEqual(['view','status']);
    expect(result.dailyReports).not.toContain('confirm');
    expect(result.reportWindows).toEqual([]);
    expect(result.exceptionExplanations).toContain('edit');
  } else {
    expect(result.fleet).toContain('edit');
    expect(result.dailyReports).toContain('confirm');
  }
});

it.each(['vehicles','implements'])('distinguishes status from profile edits on %s', root => {
  expect(requestPermission('/'+root+'/42/status','PATCH',{}, { ownership:'THUÊ' })).toEqual({ screens:['rental'], action:'status' });
  expect(requestPermission('/'+root+'/42','PATCH',{}, { ownership:'KLH' }).action).toBe('edit');
  const data = { status: 'SUA_CHUA', statusChangeReason: 'Hỏng máy' };
  expect(assetStatusInput(data)).toEqual(data);
  expect(() => assetStatusInput({ ...data, code: 'X' })).toThrow();
  expect(() => assetStatusInput({ ...data, statusChangeReason: ' ' })).toThrow();
});

it.each(['A02','A03','A04','A05'])('validates manual pause for %s', code => {
  const actor = { id: 1, role: 'FARM_MANAGER', application: 'FLEET', unit: 'TEST', permissionGroup: { code, isActive: true, permissions: {} } } as const;
  for (const status of [FleetStatus.CHO_PHAN_CONG, FleetStatus.BAO_DUONG, FleetStatus.SUA_CHUA, FleetStatus.DANG_XU_LY_XUONG])
    expect(() => requireAssetStatusAccess(actor, status)).not.toThrow();
  const pause = () => requireAssetStatusAccess(actor, FleetStatus.TAM_DUNG);
  if (['A02','A03'].includes(code)) expect(pause).not.toThrow();
  else expect(pause).toThrow(/Tạm dừng/);
});
