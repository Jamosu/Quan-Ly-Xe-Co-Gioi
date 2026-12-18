import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { MechanicalPersonnelTable } from './MechanicalPersonnelTable';
import { MechanicalUnitDirectory } from './MechanicalUnitDirectory';
import { driverManagementApi, MechanicalDirectoryRow } from '../../api/driverManagementApi';
import { apiClient, apiService } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { chooseSelect } from '../../test/selectText';
import { usePermissions } from '../../store/usePermissions';

vi.mock('../../api/driverManagementApi', () => ({ driverManagementApi: { unitDirectory: vi.fn(), assignRegionEnterprises: vi.fn().mockResolvedValue({ changed: 1 }), updateUnit: vi.fn(), configureEnterprise: vi.fn(), getPersonnelHistory: vi.fn() } }));
const employees = [
  { id: 1, empCode: 'HEAD', fullName: 'Trưởng cơ giới một', position: 'Trưởng cơ giới XN', softwareRole: 'A04', complex: 'KM', team: 'Đơn vị công tác', status: 'Đang làm việc', phone: '0901', email: 'head@example.test', accounts: [] },
  { id: 2, empCode: 'PLAN1', fullName: 'Kế hoạch một', position: 'Kế hoạch XN', softwareRole: 'A05', complex: 'KM', status: 'Đang làm việc' },
  { id: 3, empCode: 'PLAN2', fullName: 'Kế hoạch hai', position: 'Kế hoạch XN', softwareRole: 'A05', complex: 'KM', status: 'Đang làm việc' },
  { id: 4, empCode: 'TX', fullName: 'Tài xế', position: 'Tài xế', complex: 'KM', status: 'Đang làm việc' },
  { id: 5, empCode: 'OTHER', fullName: 'Khác KLH', position: 'Trưởng cơ giới XN', softwareRole: 'A04', complex: 'OTHER', status: 'Đang làm việc' },
];
const unit: any = { id: 10, code: 'XN', name: 'Xí nghiệp một', level: 'OWNER', unitType: 'XI_NGHIEP', complexCode: 'KM', status: 'ACTIVE', mainDepotId: 7, enterpriseCatalogId: 'xn', regionCatalogId: 'r', responsibleEmployeeId: 1, responsibleEmployee: employees[0], planningPersonnel: [employees[1]], depots: [{ depotId: 7, depot: { id: 7, name: 'Bãi', active: true } }] };
const row: MechanicalDirectoryRow = { id: 'enterprise:xn', enterpriseId: 'xn', code: 'XN', name: 'Xí nghiệp một', complexCode: 'KM', sourceStatus: 'HOAT_DONG', configurationStatus: 'CONFIGURED', unit };
const base = { units: [unit], regions: [{ id: 'r', type: 'REGION', code: 'R', name: 'Khu vực', parentCode: 'KM', status: 'HOAT_DONG' } as any], complexes: [], employees: employees as any,
  depots: [{ id: 7, name: 'Bãi', type: 'DEPOT', complexCode: 'KM', active: true } as any], complex: 'KM', canEdit: true, canDelete: true, onChanged: vi.fn().mockResolvedValue(undefined), onDeleteLegacy: vi.fn() };
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 300, height: 40, x: 0, y: 0, left: 0, top: 0, right: 300, bottom: 40, toJSON: () => ({}) });
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', role: 'SUPER_ADMIN' } as any });
  usePermissions.setState({ userId: '1', access: { groupId: null, permissions: null, screens: [], actions: {}, isActive: true } });
  vi.mocked(driverManagementApi.unitDirectory).mockResolvedValue([row]);
  vi.mocked(driverManagementApi.updateUnit).mockResolvedValue(unit);
  vi.mocked(driverManagementApi.getPersonnelHistory).mockResolvedValue([]);
  vi.mocked(driverManagementApi.assignRegionEnterprises).mockResolvedValue({ changed: 1 });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.restoreAllMocks(); });
const openUnits = () => render(<MemoryRouter><MechanicalUnitDirectory {...base} /></MemoryRouter>);

it('counts units with current A04 and A05 assignments below the filters and updates the counts when searching', async () => {
  vi.mocked(driverManagementApi.unitDirectory).mockResolvedValue([
    row,
    { ...row, id: 'unit:11', code: 'MISSING', name: 'Đơn vị thiếu kế hoạch',
      unit: { ...unit, id: 11, planningPersonnel: [{ ...employees[1], status: 'Nghỉ việc' }] } },
    { ...row, id: 'unit:12', code: 'LEGACY', name: 'Đơn vị chỉ có quản lý cũ',
      unit: { ...unit, id: 12, responsibleEmployee: null, managerName: 'Người phụ trách cũ' } },
  ]);
  openUnits();
  const stats = screen.getByRole('region', { name: 'Thống kê nhân sự nhập liệu' });
  await waitFor(() => expect(stats).toHaveAttribute('aria-busy', 'false'));
  const cardValues = () => Array.from(stats.querySelectorAll('.tabular-nums')).map(cell => cell.textContent);
  expect(cardValues()).toEqual(['3', '2', '1']);
  fireEvent.click(within(stats).getByRole('button', { name: 'Đơn vị đủ người nhập liệu · 1' }));
  expect(within(stats).getByRole('button', { name: 'Đơn vị đủ người nhập liệu · 1' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText(row.name)).toBeVisible();
  expect(screen.queryByText('Đơn vị thiếu kế hoạch')).toBeNull();
  fireEvent.click(within(stats).getByRole('button', { name: 'Đơn vị chưa đủ người nhập liệu · 2' }));
  expect(screen.queryByText(row.name)).toBeNull();
  expect(screen.getByText('Đơn vị thiếu kế hoạch')).toBeVisible();
  expect(cardValues()).toEqual(['3', '2', '1']);
  const search = screen.getByRole('searchbox', { name: 'Tìm đơn vị' });
  expect(search.compareDocumentPosition(stats) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.change(search, { target: { value: 'MISSING' } });
  expect(cardValues()).toEqual(['1', '1', '0']);
  fireEvent.click(within(stats).getByRole('button', { name: 'Tổng · 1' }));
  expect(search).toHaveValue('MISSING');
  expect(screen.getByText('Đơn vị thiếu kế hoạch')).toBeVisible();
  expect(within(stats).queryByText('Thiếu Trưởng cơ giới hoặc Nhân sự kế hoạch')).toBeNull();
});

it('lets an A04 remove only A06 roles through the scoped API', async () => {
  useAppStore.setState({ currentUser: { id: 2, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 20 } as any });
  usePermissions.setState({ userId: '2', access: { groupId: 20, groupCode: 'A04',
    permissions: { mechanicalPersonnelRoles: ['view', 'edit'] }, screens: [], actions: {}, isActive: true } });
  const itEmployee = { ...employees[0], id: 6, softwareRole: 'A06', fullName: 'Nhân viên CNTT', updatedAt: '2026-12-11T00:00:00.000Z' };
  const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue({ data: {} });
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  const changed = vi.fn().mockResolvedValue(undefined);
  render(<MemoryRouter><MechanicalPersonnelTable employees={[...employees, itEmployee] as any}
    complexes={[]} complex="KM" loading={false} delegated onChanged={changed} /></MemoryRouter>);
  expect(screen.getAllByRole('button', { name: 'Chỉnh sửa' })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Gỡ vai trò' }));
  await waitFor(() => expect(patch).toHaveBeenCalledWith('/mechanical-personnel/roles/6', {
    softwareRole: 'EMPLOYEE', expectedUpdatedAt: itEmployee.updatedAt,
  }));
  await waitFor(() => expect(changed).toHaveBeenCalledOnce());
});

it('keeps the delegated role form open when the header applies its default complex', async () => {
  useAppStore.setState({ currentUser: { id: 2, role: 'FARM_MANAGER', application: 'FLEET', permissionGroupId: 20 } as any });
  usePermissions.setState({ userId: '2', access: { groupId: 20, groupCode: 'A02',
    permissions: { mechanicalPersonnelRoles: ['view', 'edit'] }, screens: [], actions: {}, isActive: true } });
  const table = (complex: string) => <MemoryRouter><MechanicalPersonnelTable employees={employees as any}
    complexes={[]} complex={complex} loading={false} delegated /></MemoryRouter>;
  const view = render(table('ALL'));
  fireEvent.click(screen.getByRole('button', { name: 'Thêm nhân sự có vai trò' }));
  view.rerender(table('KM'));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByRole('combobox', { name: 'Nhân sự phân vai trò' })).toBeEnabled();
  expect(dialog.getByRole('combobox', { name: 'KLH nhân sự có vai trò' })).toBeDisabled();
});

it('shows clear filters only for local search or advanced filters', async () => {
  render(<MemoryRouter><MechanicalUnitDirectory {...base} initialRegion="r" /></MemoryRouter>);
  await screen.findByText(row.name);
  const clear = () => screen.queryByRole('button', { name: 'Xóa bộ lọc' });
  expect(clear()).toBeNull();
  const search = screen.getByRole('searchbox', { name: 'Tìm đơn vị' });
  fireEvent.change(search, { target: { value: 'XN' } });
  fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
  expect(search).toHaveValue('');
  expect(clear()).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: /Bộ lọc nâng cao/ }));
  expect(clear()).toBeNull();
  fireEvent.click(screen.getByLabelText('Lọc thiết lập cơ giới'));
  fireEvent.click(await screen.findByText('Chưa có hồ sơ cơ giới'));
  expect(screen.queryByText(row.name)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
  expect(screen.getByText(row.name)).toBeVisible();
  expect(clear()).toBeNull();
});

it('shows the same sections in view and edit while keeping view read only', async () => {
  openUnits(); await within(screen.getByRole('table')).findByText(row.name);
  const table = screen.getByRole('table', { name: 'Phạm vi quản lý cơ giới' });
  const actions = within(table.querySelector('td[data-column="actions"]') as HTMLElement);
  expect(actions.getAllByRole('button')).toHaveLength(2);
  fireEvent.click(actions.getByRole('button', { name: 'Xem chi tiết' }));
  const view = within(screen.getByRole('dialog'));
  expect(view.getByText('Trưởng cơ giới một')).toBeVisible();
  expect(view.getByText('Bãi (Bãi chính)')).toBeVisible();
  expect(view.getByText('Lịch sử phân công')).toBeVisible();
  expect(await view.findByText('Chưa có lịch sử phân công.')).toBeVisible();
  expect(view.queryByRole('textbox')).toBeNull();
  expect(view.queryByRole('button', { name: /Lưu/ })).toBeNull();
  fireEvent.click(view.getByRole('button', { name: /^Đóng$/ }));
  fireEvent.click(actions.getByRole('button', { name: 'Chỉnh sửa' }));
  const edit = within(screen.getByRole('dialog'));
  expect(edit.getByRole('region', { name: 'Thông tin cơ giới' })).toBeVisible();
  expect(edit.getByRole('region', { name: 'Nhân sự phụ trách' })).toBeVisible();
  expect(edit.getByLabelText('Trưởng cơ giới phân công')).toBeVisible();
  expect(edit.getByLabelText('Bãi giữ xe thiết lập')).toBeVisible();
  expect(edit.getByText('Lịch sử phân công')).toBeVisible();
  expect(await edit.findByText('Chưa có lịch sử phân công.')).toBeVisible();
});

it('opens the existing table row in a popup and saves data scope for its manager account', async () => {
  const snapshot = { person: { fullName: 'Trưởng cơ giới một' }, account: { id: 31, username: 'manager' }, selectedIds: [], message: '',
    unlinked: [{ id: 'CAT_DP', code: 'CAT_DP', name: 'Cây ăn trái', regionId: 'DP', regionName: 'Daun Penh', locked: true, granted: false }],
    units: [{ id: 22, code: 'BE01', name: 'Xí nghiệp Chuối DP1', regionId: 'DP', regionName: 'Daun Penh', locked: false, granted: false }] };
  vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: { data: snapshot } }).mockResolvedValueOnce({ data: { data: snapshot } }).mockResolvedValueOnce({ data: { data: { ...snapshot, selectedIds: [22] } } });
  const save = vi.spyOn(apiClient, 'patch').mockResolvedValue({ data: {} });
  render(<MemoryRouter><MechanicalUnitDirectory {...base} canGrant /></MemoryRouter>);
  const table = screen.getByRole('table');
  expect(screen.queryByRole('region', { name: 'Cây khu vực và xí nghiệp' })).toBeNull();
  fireEvent.click(await within(table).findByText(row.name));
  const view = within(screen.getByRole('dialog'));
  expect(await view.findByText('Trưởng cơ giới một · manager')).toBeVisible();
  expect(view.queryByRole('checkbox')).toBeNull();
  expect(view.queryByRole('button', { name: 'Lưu phạm vi dữ liệu' })).toBeNull();
  fireEvent.click(view.getByRole('button', { name: /^Đóng$/ }));
  fireEvent.click(within(table).getByRole('button', { name: 'Chỉnh sửa' }));
  const dialog = within(screen.getByRole('dialog'));
  await dialog.findByText('Trưởng cơ giới một · manager');
  fireEvent.click(dialog.getByText('Daun Penh'));
  expect(dialog.getByRole('checkbox', { name: 'Xí nghiệp Chuối DP1 BE01' })).toBeVisible();
  expect(dialog.getByRole('checkbox', { name: 'Cây ăn trái CAT_DP' })).toBeDisabled();
  fireEvent.click(dialog.getByRole('checkbox', { name: 'Chọn xí nghiệp trong Daun Penh' }));
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu phạm vi dữ liệu' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith('/permission-groups/units/10/region-scope', {
    accountId: 31, expectedUnitIds: [], managementUnitIds: [22],
  }));
  expect(await dialog.findByText('Đã lưu phạm vi dữ liệu.')).toBeVisible();
  expect(driverManagementApi.configureEnterprise).not.toHaveBeenCalled();
  expect(driverManagementApi.updateUnit).not.toHaveBeenCalled();
});

it('offers Khác and omits the retired Đội classification', async () => {
  openUnits();
  fireEvent.click(await screen.findByRole('button', { name: 'Chỉnh sửa' }));
  fireEvent.click(screen.getByLabelText('Loại đơn vị'));
  expect(await screen.findByRole('option', { name: 'Khác' })).toBeVisible();
  expect(screen.queryByRole('option', { name: 'Đội' })).toBeNull();
});

it('selects a main depot only when there are multiple depots and clears it when removed', async () => {
  const depots = [7, 8, 9].map(id => ({ id, name: `Bãi ${id}`, type: 'DEPOT' as const, complexCode: 'KM', active: true }));
  render(<MemoryRouter><MechanicalUnitDirectory {...base} depots={depots as any} /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Chỉnh sửa' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.queryByLabelText('Bãi chính thiết lập')).toBeNull();
  const picker = dialog.getByLabelText('Bãi giữ xe thiết lập');
  fireEvent.click(picker);
  fireEvent.click(await screen.findByRole('option', { name: 'Bãi 8' }));
  fireEvent.click(await screen.findByRole('option', { name: 'Bãi 9' }));
  const main = dialog.getByRole('combobox', { name: 'Bãi chính thiết lập' });
  chooseSelect(main, '8');
  expect(main).toHaveValue('Bãi 8');
  fireEvent.click(picker);
  fireEvent.click(await screen.findByRole('option', { name: 'Bãi 8' }));
  expect(main).not.toHaveValue('Bãi 8');
  fireEvent.click(await screen.findByRole('option', { name: 'Bãi 9' }));
  expect(dialog.queryByLabelText('Bãi chính thiết lập')).toBeNull();
  expect(dialog.getByRole('button', { name: 'Lưu thông tin cơ giới' })).toBeEnabled();
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu thông tin cơ giới' }));
  await waitFor(() => expect(driverManagementApi.updateUnit).toHaveBeenCalledWith(10, { depotIds: [7], mainDepotId: 7 }));
});

it('lists profiles by title without requiring an account or assignment and deduplicates employees', async () => {
  render(<MemoryRouter><MechanicalPersonnelTable employees={[...employees, employees[0]] as any} complexes={[]} complex="KM" loading={false} /></MemoryRouter>);
  expect(screen.getAllByText('Trưởng cơ giới một')).toHaveLength(1);
  expect(screen.getByText('Kế hoạch một')).toBeVisible(); expect(screen.getByText('Kế hoạch hai')).toBeVisible();
  expect(screen.queryByText('Tài xế')).toBeNull(); expect(screen.queryByText('Khác KLH')).toBeNull();
  expect(screen.queryByRole('columnheader', { name: 'Phạm vi phụ trách' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Phân công/ })).toBeNull();
  fireEvent.click(screen.getAllByRole('button', { name: 'Xem chi tiết' })[0]);
  expect(within(screen.getByRole('dialog')).getByText('Chưa có tài khoản')).toBeVisible();
});
it('shows the canonical HRM identity and software role without the old name-review button', () => {
  const hrm = { ...employees[0], id: 99, empCode: 'HRM-001', softwareRole: 'A04', position: 'Trưởng phòng cơ giới', hrmSourceId: 'source' };
  render(<MemoryRouter><MechanicalPersonnelTable employees={[hrm] as any} complexes={[]} complex="KM" loading={false} /></MemoryRouter>);
  expect(screen.getByText('HRM-001')).toBeVisible();
  expect(screen.getByText('Trưởng phòng cơ giới')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Đối chiếu tên HRM' })).toBeNull();
  expect(driverManagementApi.updateUnit).not.toHaveBeenCalled();
});
it('includes every A01–A06 role and separates designated drivers from ordinary employees', () => {
  const roles = ['A01', 'A02', 'A03', 'A04', 'A05', 'A06'].map((softwareRole, index) => ({
    id: 100 + index, empCode: softwareRole, fullName: `Nhân sự ${softwareRole}`, softwareRole, position: 'Chức danh HRM', status: 'Đang làm việc', complex: 'KM',
  }));
  const driver = { id: 200, empCode: 'TX200', fullName: 'Tài xế được chỉ định', softwareRole: 'EMPLOYEE', isFleetDriver: true, position: 'Công nhân cơ khí', licenseNumber: 'GPLX200', status: 'Đang làm việc', complex: 'KM' };
  const ordinary = { ...driver, id: 201, empCode: 'NV201', fullName: 'Nhân viên bình thường', isFleetDriver: false };
  const view = render(<MemoryRouter><MechanicalPersonnelTable employees={[...roles, driver, ordinary]} complexes={[]} complex="KM" loading={false} /></MemoryRouter>);
  for (const person of roles) expect(screen.getByText(person.fullName)).toBeVisible();
  expect(screen.queryByText(driver.fullName)).toBeNull(); expect(screen.queryByText(ordinary.fullName)).toBeNull();
  view.rerender(<MemoryRouter><MechanicalPersonnelTable mode="drivers" employees={[...roles, driver, ordinary]} complexes={[]} complex="KM" loading={false} /></MemoryRouter>);
  expect(screen.getByText(driver.fullName)).toBeVisible(); expect(screen.getByText('GPLX200')).toBeVisible();
  expect(screen.queryByText(roles[0].fullName)).toBeNull(); expect(screen.queryByText(ordinary.fullName)).toBeNull();
});
it('only assigns team leaders through the driver list and ignores HRM titles', async () => {
  useAppStore.setState({ currentUser: { id: 1, application: 'FLEET', role: 'SUPER_ADMIN' } as any });
  const driver = { ...employees[3], team: 'XN', isFleetDriver: true, updatedAt: '2026-12-11T00:00:00.000Z' };
  const hrmLeader = { ...employees[0], id: 6, fullName: 'Đội trưởng từ HRM', position: 'Đội trưởng thi công' };
  const patch = vi.spyOn(apiClient, 'patch').mockResolvedValue({ data: {} });
  const onChanged = vi.fn().mockResolvedValue(undefined);
  const table = (assigned: boolean) => <MemoryRouter><MechanicalPersonnelTable mode="drivers"
    employees={[hrmLeader, { ...driver, isTeamLeader: assigned }]} units={[{ id:10, complexCode:'KM', code:'XN', name:'XN' }]}
    complexes={[]} complex="KM" loading={false} onChanged={onChanged} /></MemoryRouter>;
  const view = render(table(false));
  expect(screen.queryByText(hrmLeader.fullName)).toBeNull();
  for (const assigned of [false,true]) {
    view.rerender(table(assigned));
    fireEvent.click(screen.getByRole('button', { name: 'Sửa tài xế' }));
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Gán tài xế làm Đội trưởng' }));
    fireEvent.click(dialog.getByRole('button', { name: 'Lưu tài xế' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(assigned ? 2 : 1));
    expect(patch).toHaveBeenLastCalledWith('/catalogs/unit-drivers/4', { managementUnitId: 10, isTeamLeader: !assigned, expectedUpdatedAt: driver.updatedAt });
  }
});
it('shows an enterprise with no operational unit without creating one on read', async () => {
  vi.mocked(driverManagementApi.unitDirectory).mockResolvedValue([{ ...row, unit: null, configurationStatus: 'UNCONFIGURED' }]);
  render(<MemoryRouter><MechanicalUnitDirectory {...base} canCreate /></MemoryRouter>);
  const table = within(screen.getByRole('table'));
  await table.findByText('Xí nghiệp một');
  expect(table.getByText('Phạm vi xí nghiệp')).toBeVisible();
  expect(table.getByText('Còn hoạt động')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Phân công nhân sự' })).toBeNull();
  expect(driverManagementApi.configureEnterprise).not.toHaveBeenCalled();
  fireEvent.click(table.getByRole('button', { name: 'Chỉnh sửa' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.queryByLabelText('Hồ sơ cơ giới liên kết')).toBeNull();
  fireEvent.click(dialog.getByLabelText('Bãi giữ xe thiết lập'));
  fireEvent.click(await screen.findByRole('option', { name: 'Bãi' }));
  vi.mocked(driverManagementApi.configureEnterprise).mockResolvedValueOnce(unit);
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu thông tin cơ giới' }));
  await waitFor(() => expect(driverManagementApi.configureEnterprise).toHaveBeenCalledWith('xn', {
    managementUnitId: undefined, regionCatalogId: undefined, depotIds: [7], mainDepotId: 7,
  }));
});
it('saves one head and multiple planners by ID separately from the personnel profile', async () => {
  openUnits(); fireEvent.click(await screen.findByRole('button', { name: 'Chỉnh sửa' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByLabelText('Trưởng cơ giới phân công')).toHaveValue('Trưởng cơ giới một');
  const planners = dialog.getByRole('combobox', { name: 'Nhân sự kế hoạch phân công' });
  fireEvent.click(planners);
  fireEvent.click(await screen.findByText('Kế hoạch hai', { exact: true }));
  expect(dialog.getByRole('button', { name: 'Bỏ Kế hoạch một' })).toBeVisible();
  fireEvent.click(dialog.getByRole('button', { name: 'Bỏ Kế hoạch hai' }));
  expect(dialog.queryByRole('button', { name: 'Bỏ Kế hoạch hai' })).toBeNull();
  fireEvent.change(planners, { target: { value: 'PLAN2' } });
  fireEvent.click(await screen.findByRole('option', { name: /Kế hoạch hai/ }));
  fireEvent.keyDown(planners, { key: 'Escape' });
  fireEvent.change(dialog.getByLabelText('Lý do phân công'), { target: { value: 'Bổ sung kế hoạch' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu phân công' }));
  await waitFor(() => expect(driverManagementApi.updateUnit).toHaveBeenCalledWith(10, expect.objectContaining({ plannerEmployeeIds: [2, 3], expectedPlannerEmployeeIds: [2], reason: 'Bổ sung kế hoạch' })));
});
it('keeps the form and conflict message when another operator changed assignments', async () => {
  vi.mocked(driverManagementApi.updateUnit).mockRejectedValue({ isAxiosError: true, response: { status: 409, data: { message: 'Người phụ trách vừa thay đổi' } } });
  openUnits(); fireEvent.click(await screen.findByRole('button', { name: 'Chỉnh sửa' }));
  const planners = screen.getByLabelText('Nhân sự kế hoạch phân công');
  fireEvent.click(planners);
  fireEvent.click(await screen.findByText('Kế hoạch hai', { exact: true }));
  fireEvent.keyDown(planners, { key: 'Escape' });
  fireEvent.change(screen.getByLabelText('Lý do phân công'), { target: { value: 'Điều chỉnh' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu phân công' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('vừa thay đổi');
  expect(screen.getByRole('dialog')).toBeVisible();
});
it('shows a planner already assigned elsewhere as a disabled option with the unit name', async () => {
  vi.mocked(driverManagementApi.unitDirectory).mockResolvedValue([row, {
    ...row, id: 'unit:11', enterpriseId: null, name: 'XN Chuối DP1', configurationStatus: 'UNLINKED',
    unit: { ...unit, id: 11, name: 'XN Chuối DP1', planningPersonnel: [employees[2]] },
  }]);
  openUnits();
  const target = (await screen.findByText(row.name)).closest('tr')!;
  fireEvent.click(within(target).getByRole('button', { name: 'Chỉnh sửa' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.click(dialog.getByRole('combobox', { name: 'Nhân sự kế hoạch phân công' }));
  const assigned = await screen.findByRole('option', { name: /Kế hoạch hai.*XN Chuối DP1/ });
  expect(assigned).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(assigned);
  expect(dialog.queryByRole('button', { name: 'Bỏ Kế hoạch hai' })).toBeNull();
  expect(dialog.getByRole('button', { name: 'Bỏ Kế hoạch một' })).toBeVisible();
});
it('allows Admin to edit company scopes and delete independent scopes', async () => {
  const onCreate = vi.fn(), onDeleteLegacy = vi.fn().mockResolvedValue(undefined);
  const independent = { ...unit, id: 11, code: 'RIENG', name: 'Đơn vị riêng', enterpriseCatalogId: null };
  const legacy = { ...unit, id: 12, code: 'XN2', name: 'Xí nghiệp cũ', enterpriseCatalogId: null };
  vi.mocked(driverManagementApi.unitDirectory).mockResolvedValue([
    row,
    { ...row, id: 'enterprise:xn2', enterpriseId: 'xn2', code: legacy.code, name: legacy.name, configurationStatus: 'MATCHED', unit: legacy },
    { ...row, id: 'unit:11', enterpriseId: null, code: independent.code, name: independent.name, configurationStatus: 'UNLINKED', unit: independent },
  ]);
  render(<MemoryRouter><MechanicalUnitDirectory {...base} canCreate onCreate={onCreate} onDeleteLegacy={onDeleteLegacy} /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Thêm phạm vi' })); expect(onCreate).toHaveBeenCalledOnce();
  const company = within((await screen.findByText(row.name)).closest('tr')!);
  const matched = within(screen.getByText(legacy.name).closest('tr')!);
  expect(company.queryByRole('button', { name: 'Xóa' })).toBeNull();
  expect(matched.queryByRole('button', { name: 'Xóa' })).toBeNull();
  fireEvent.click(company.getByRole('button', { name: 'Chỉnh sửa' }));
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Chỉnh sửa · Xí nghiệp một');
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Đóng$/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Xóa' })); await waitFor(() => expect(onDeleteLegacy).toHaveBeenCalledWith(independent));
});
it('explains when there are no active A05 employees in the unit complex', async () => {
  vi.mocked(driverManagementApi.unitDirectory).mockResolvedValue([{ ...row, unit: { ...unit, planningPersonnel: [] } }]);
  render(<MemoryRouter><MechanicalUnitDirectory {...base} employees={[employees[0], { ...employees[1], status: 'LUU_TRU_MAU' }, { ...employees[2], complex: 'OTHER' }]} /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Chỉnh sửa' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByLabelText('Nhân sự kế hoạch phân công')).toBeDisabled();
  expect(dialog.getByText('Chưa có nhân sự Kế hoạch XN (A05) đang làm việc trong cùng Khu liên hợp.')).toBeVisible();
  expect(dialog.getByRole('link', { name: 'Mở Nhân sự phụ trách' })).toHaveAttribute('href', expect.stringContaining('?tab=managers'));
  await dialog.findByText('Chưa có lịch sử phân công.');
});
it('closes open assignments after the geographic scope changes', async () => {
  const view = openUnits(); fireEvent.click(await screen.findByRole('button', { name: 'Chỉnh sửa' }));
  view.rerender(<MemoryRouter><MechanicalUnitDirectory {...base} complex="OTHER" /></MemoryRouter>);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
