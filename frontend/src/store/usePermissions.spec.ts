import { useFleetStatusCatalog, vehicleStatusName } from './useFleetStatusCatalog';
import { afterEach, expect, it, vi } from 'vitest';
import { canUsePath, canUseScreen, usePermissions } from './usePermissions';
import { useAppStore } from './useAppStore';
import { apiClient } from '../api/client';
vi.mock('../api/client',()=>({apiClient:{get:vi.fn()}}));
afterEach(()=>{usePermissions.setState({userId:'',access:null,error:''});vi.clearAllMocks();});
const setup=()=>{
 useAppStore.setState({currentUser:{id:1,username:'entry',fullName:'Entry',role:'FARM_MANAGER',permissionGroupId:2}});
 usePermissions.setState({userId:'1',access:{groupId:2,isActive:true,permissions:{fleet:['view','edit']},screens:[{key:'fleet',name:'Fleet',group:'Fleet',paths:['^/doi-xe$'],actions:['view','edit']}],actions:{view:'Xem',edit:'Sửa'}}});
};
it('keeps A01 catalog access read-only even with stale grants', () => {
  setup();
  usePermissions.setState({ access: { ...usePermissions.getState().access!, groupCode: 'A01',
    permissions: { catalogs: ['view','create'], menuCatalogJobs: ['view','edit'], employeeHrmSync: ['view','sync'], fleet: ['view','edit'] } } });
  expect(canUseScreen('menuCatalogJobs')).toBe(true);
  expect(canUseScreen('menuCatalogJobs', 'edit')).toBe(false);
  expect(canUseScreen('employeeHrmSync', 'sync')).toBe(false);
  expect(canUseScreen('catalogs', 'create')).toBe(false);
  expect(canUseScreen('fleet', 'edit')).toBe(true);
});
it('gives ungrouped Admin all menus and actions, independently of A01-A06',()=>{
  useAppStore.setState({currentUser:{id:1,username:'admin',code:'USR-001',fullName:'Admin',role:'SUPER_ADMIN',permissionGroupId:null}});
  usePermissions.setState({userId:'1',access:{groupId:null,isActive:true,permissions:null,screens:[],actions:{}}});
  expect(canUsePath('/doi-xe/phan-xe')).toBe(true);
  expect(canUsePath('/phan-quyen/nhom-quyen')).toBe(true);
  expect(canUseScreen('allocation','approve')).toBe(true);
});
it.each(['/gps/speed-alert', '/gps/offline-logs'])('reserves %s for Fleet Admin despite saved grants', path => {
  setup();
  usePermissions.setState({ access: { ...usePermissions.getState().access!, permissions: { gps: ['view'], menuGpsSpeed: ['view'], menuGpsOffline: ['view'] } } });
  const user = useAppStore.getState().currentUser!;
  useAppStore.setState({ currentUser: { ...user, application: 'FLEET' } });
  expect(canUsePath(path)).toBe(false);
  expect(canUsePath(path + '/?x=1')).toBe(false);
  useAppStore.setState({ currentUser: { ...user, application: 'FLEET', role: 'SUPER_ADMIN', permissionGroupId: null } });
  expect(canUsePath(path)).toBe(true);
});
it('allows only granted screens and actions',()=>{setup();expect(canUsePath('/doi-xe')).toBe(true);expect(canUseScreen('fleet','edit')).toBe(true);expect(canUseScreen('fleet','create')).toBe(false);expect(canUsePath('/phan-quyen/nguoi-dung')).toBe(false);});
it('keeps account administration restricted after retiring the separate contacts page', () => {
  setup();
  usePermissions.setState({ access: { ...usePermissions.getState().access!, groupCode: 'A03', permissions: { diaryCompliance: ['view', 'edit'] } } });
  expect(canUsePath('/phan-quyen/dau-moi-nhap-lieu')).toBe(false);
  expect(canUsePath('/phan-quyen/nhom-quyen')).toBe(false);
  expect(canUsePath('/phan-quyen/nguoi-dung')).toBe(false);
  usePermissions.setState({ access: { ...usePermissions.getState().access!, permissions: { diaryCompliance: ['view'] } } });
  expect(canUsePath('/phan-quyen/dau-moi-nhap-lieu')).toBe(false);
  usePermissions.setState({ access: { ...usePermissions.getState().access!, groupCode: 'A04', permissions: { diaryCompliance: ['view', 'edit'] } } });
  expect(canUsePath('/phan-quyen/dau-moi-nhap-lieu')).toBe(false);
});
it('requires an explicit UC21 grant and does not inherit legacy ungrouped access', () => {
  setup();
  expect(canUsePath('/giai-trinh-ngoai-le')).toBe(false);
  usePermissions.setState({ access: { ...usePermissions.getState().access!, permissions: { exceptionExplanations: ['view', 'edit'] } } });
  expect(canUsePath('/giai-trinh-ngoai-le')).toBe(true);
  expect(canUseScreen('exceptionExplanations', 'approve')).toBe(false);
  useAppStore.setState({ currentUser: { ...useAppStore.getState().currentUser!, permissionGroupId: null } });
  usePermissions.setState({ access: { ...usePermissions.getState().access!, groupId: null, permissions: null } });
  expect(canUsePath('/giai-trinh-ngoai-le')).toBe(false);
});
it('honors all 30 A06 grants and still checks each stored permission', () => {
  setup();
  const permissions = {
    workplace: ['view'], menuAllocation: ['view'], menuAllocationHistory: ['view'],
    fleet: ['view','create','edit','delete','import','export','status'],
    rental: ['view','create','edit','delete','import','export','status'],
    meterChanges: ['view','create'], allocation: ['view','create','edit','export','confirm','approve'],
    vehicleRequests: ['view','create','edit','export','confirm'],
  };
  const access = { ...usePermissions.getState().access!, groupCode: 'A06', permissions };
  usePermissions.setState({ access });
  expect(Object.values(permissions).flat()).toHaveLength(30);
  for (const [screen, actions] of Object.entries(permissions))
    for (const action of actions) expect(canUseScreen(screen, action), screen + '.' + action).toBe(true);
  expect(canUseScreen('vehicleRequests', 'approve')).toBe(false);
  usePermissions.setState({ access: { ...access, permissions: { fleet: ['view'] } } });
  expect(canUseScreen('fleet', 'edit')).toBe(false);
  expect(canUseScreen('allocation', 'create')).toBe(false);
});
it('keeps A04 fleet and rental profiles read-only even with a legacy edit grant', () => {
  setup();
  usePermissions.setState({ access: { ...usePermissions.getState().access!, groupCode: 'A04', permissions: { fleet: ['view', 'edit'], rental: ['view', 'edit'] } } });
  for (const screen of ['fleet', 'rental']) {
    expect(canUseScreen(screen)).toBe(true);
    expect(canUseScreen(screen, 'edit')).toBe(false);
  }
});
it('requires a Workplace grant and clears a saved header selection for an XN account', async () => {
  setup();
  const state = useAppStore.getState();
  state.setSelectedKLH('KOUN_MOM');
  state.setSelectedRegion('DP');
  state.setSelectedManagementUnit('128');
  const access = usePermissions.getState().access!;
  const data = { ...access, groupCode: 'A04', permissions: { operationalReports: ['view'] } };
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data } });
  await usePermissions.getState().load('1');
  expect(useAppStore.getState()).toMatchObject({ selectedKLH: 'ALL', selectedRegion: 'ALL', selectedManagementUnit: 'ALL' });
  expect(localStorage.getItem('thaco_selected_management_unit')).toBeNull();
  expect(canUsePath('/workplace')).toBe(false);
  usePermissions.setState({ access: { ...data, permissions: { workplace: ['view'] } } });
  expect(canUsePath('/workplace')).toBe(true);
  expect(canUsePath('/workplace', 'edit')).toBe(false);
});
it('denies a disabled group and a stale session',()=>{setup();usePermissions.setState({access:{...usePermissions.getState().access!,isActive:false}});expect(canUsePath('/doi-xe')).toBe(false);setup();usePermissions.setState({userId:'other'});expect(canUsePath('/doi-xe')).toBe(false);});
it('blocks administrative URLs for legacy non-admin accounts too',()=>{setup();usePermissions.setState({access:{...usePermissions.getState().access!,groupId:null,permissions:null}});expect(canUsePath('/phan-quyen/nhom-quyen')).toBe(false);expect(canUsePath('/doi-xe')).toBe(true);});

it('requires both child-menu access and parent operations, independently for siblings', () => {
  setup();
  usePermissions.setState({ access: { ...usePermissions.getState().access!, permissions: { allocation: ['view', 'confirm'], menuAllocationHistory: ['view'] }, screens: [
    { key: 'allocation', group: 'Phân bổ', name: 'Thao tác', paths: ['^/doi-xe/(phan-xe|lich-su-phan-xe)$'], actions: ['view', 'confirm'] },
    { key: 'menuAllocation', parent: 'allocation', group: 'Phân bổ', name: 'Phân xe', paths: ['^/doi-xe/phan-xe$'], actions: ['view'] },
    { key: 'menuAllocationHistory', parent: 'allocation', group: 'Phân bổ', name: 'Lịch sử', paths: ['^/doi-xe/lich-su-phan-xe$'], actions: ['view'] },
  ] } });
  expect(canUsePath('/doi-xe/phan-xe')).toBe(false);
  expect(canUsePath('/doi-xe/lich-su-phan-xe')).toBe(true);
  expect(canUsePath('/doi-xe/lich-su-phan-xe', 'confirm')).toBe(true);
  expect(canUsePath('/doi-xe/lich-su-phan-xe', 'create')).toBe(false);
});
it('applies the same enterprise history permissions to both URLs and keeps vehicle profiles separate', () => {
  setup();
  expect(canUsePath('/doi-xe/lich-su')).toBe(false);
  expect(canUsePath('/doi-xe/ho-so-xe/bien-dong')).toBe(true);
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, permissions: { borrowing: ['view'] } } });
  expect(canUsePath('/doi-xe/lich-su')).toBe(true);
  expect(canUsePath('/doi-xe/lich-su-phan-xe')).toBe(true);
  expect(canUsePath('/doi-xe/lich-su', 'confirm')).toBe(false);
  usePermissions.setState({ access: { ...access, groupId: null, permissions: null } });
  expect(canUsePath('/doi-xe/lich-su')).toBe(false);
});
it('exposes the reports menu only to groups with both the history menu and profile viewing', () => {
  setup();
  const access = usePermissions.getState().access!;
  const report = '/bao-cao/lich-su-xe';
  expect(canUsePath(report)).toBe(false);
  usePermissions.setState({ access: { ...access, permissions: { reports: ['view'], menuFleetHistory: ['view'] } } });
  expect(canUsePath(report)).toBe(false);
  usePermissions.setState({ access: { ...access, permissions: { rental: ['view'], menuFleetHistory: ['view'] } } });
  expect(canUsePath(report)).toBe(true);
  expect(canUsePath(report, 'edit')).toBe(false);
});
it('ignores an access response from the previous signed-in user',async()=>{setup();vi.mocked(apiClient.get).mockResolvedValue({data:{data:{groupId:null}}} as never);await usePermissions.getState().load('old');expect(usePermissions.getState().access?.groupId).toBe(2);});

it('applies updated, reassigned and inactive group permissions without logging in again', async () => {
  setup();
  const original = usePermissions.getState().access!;
  for (const changed of [
    { ...original, permissions: { fleet: ['view'] } },
    { ...original, groupId: 5, permissions: { fleet: ['view', 'edit'] } },
    { ...original, isActive: false },
  ]) {
    vi.mocked(apiClient.get).mockResolvedValue({ data: { data: changed } });
    await usePermissions.getState().load('1');
    expect(usePermissions.getState().access).toEqual(changed);
    expect(canUseScreen('fleet', 'edit')).toBe(changed.isActive && changed.permissions!.fleet.includes('edit'));
  }
});

it('ignores a slower permission response after a newer refresh has completed', async () => {
  setup();
  const old = usePermissions.getState().access!;
  let complete!: (value: unknown) => void;
  vi.mocked(apiClient.get).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  const pending = usePermissions.getState().load('1');
  vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { data: { ...old, isActive: false } } });
  await usePermissions.getState().load('1');
  complete({ data: { data: old } });
  await pending;
  expect(canUseScreen('fleet')).toBe(false);
});

it('loads renamed status metadata without changing permissions and ignores a response for another user', async () => {
 setup();
 const old = usePermissions.getState().access!;
 vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { ...old, assetStatuses: [{ code: 'SUA_CHUA', name: 'Tên mới' }] } } });
 await usePermissions.getState().load('1');
 expect(vehicleStatusName('SUA_CHUA')).toBe('Tên mới');
 expect(usePermissions.getState().access?.permissions).toEqual(old.permissions);
 vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { ...old, assetStatuses: [{ code: 'SUA_CHUA', name: 'Tên phiên cũ' }] } } });
 await usePermissions.getState().load('old');
 expect(vehicleStatusName('SUA_CHUA')).toBe('Tên mới');
 useFleetStatusCatalog.getState().setItems([]);
});

it('retains compliance-only access after menu consolidation without granting unrelated reports', () => {
  setup();
  usePermissions.setState({ access: { ...usePermissions.getState().access!, permissions: { diaryCompliance: ['view'] } } });
  expect(canUsePath('/bao-cao/hieu-qua-van-hanh')).toBe(true);
  expect(canUsePath('/bao-cao/hieu-qua-van-hanh?report=tuan-thu')).toBe(true);
  expect(canUsePath('/bao-cao/hieu-qua-van-hanh?report=nhien-lieu')).toBe(false);
  expect(canUsePath('/bao-cao/tuan-thu-nhap-lieu')).toBe(true);
  expect(canUseScreen('operationalReports')).toBe(false);
  expect(canUseScreen('diaryCompliance', 'edit')).toBe(false);
});

it('gates the GPS operational report card by operationalReports permission and BC10 role scope', () => {
  setup();
  usePermissions.setState({ access: { ...usePermissions.getState().access!, groupCode: 'A04', permissions: { operationalReports: ['view', 'export'] } } });
  expect(canUsePath('/bao-cao/hieu-qua-van-hanh?report=gps')).toBe(true);
  expect(canUsePath('/bao-cao/hieu-qua-van-hanh?report=gps', 'export')).toBe(true);
  usePermissions.setState({ access: { ...usePermissions.getState().access!, groupCode: 'A01', permissions: { operationalReports: ['view', 'export'] } } });
  expect(canUsePath('/bao-cao/hieu-qua-van-hanh?report=gps')).toBe(false);
  expect(canUsePath('/bao-cao/hieu-qua-van-hanh?report=gps', 'export')).toBe(false);
});
