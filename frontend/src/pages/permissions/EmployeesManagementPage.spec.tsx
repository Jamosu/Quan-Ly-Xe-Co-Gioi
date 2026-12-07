import { usePermissions } from '../../store/usePermissions';
import { chooseSelect, openSelect, selectedValue } from '../../test/selectText';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EmployeesManagementPage, POSITION_OPTIONS } from './EmployeesManagementPage';
import { apiService } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { driverManagementApi } from '../../api/driverManagementApi';
import { catalogsApi } from '../../api/catalogsApi';
import { employeeHrmApi } from '../../api/employeeHrmApi';

vi.mock('../../api/client', () => ({ apiService: { getEmployees: vi.fn(), createEmployee: vi.fn(), updateEmployee: vi.fn(), deleteEmployee: vi.fn() } }));
vi.mock('../../api/driverManagementApi', () => ({ driverManagementApi: { getUnits: vi.fn() } }));
vi.mock('../../api/catalogsApi', () => ({ catalogsApi: { getCatalogs: vi.fn() } }));
vi.mock('../../api/employeeHrmApi', () => ({ employeeHrmApi: { directory: vi.fn(), preview: vi.fn(), apply: vi.fn() } }));
const employees = [
  { id: 1, empCode: 'NV-01', fullName: 'Nhân viên quản lý', position: 'Trưởng cơ giới XN', team: 'Đơn vị A', complex: 'KOUN_MOM', status: 'Đang làm việc' },
  { id: 2, empCode: 'TX-02', fullName: 'Nhân viên tài xế', position: 'Tài xế', team: 'Đơn vị B', complex: 'KOUN_MOM', status: 'Đang làm việc' },
];
const show = () => render(<MemoryRouter initialEntries={['/danh-muc/nhan-vien']}><EmployeesManagementPage /></MemoryRouter>);
beforeEach(() => { vi.mocked(catalogsApi.getCatalogs).mockResolvedValue([{ code: 'KOUN_MOM', name: 'KLH Koun Mom', status: 'HOAT_DONG' }, { code: 'SNOUL', name: 'KLH Snoul', status: 'HOAT_DONG' }] as any); vi.mocked(driverManagementApi.getUnits).mockResolvedValue([{ id: 10, name: 'Đơn vị A', code: 'A', status: 'ACTIVE', complexCode: 'KOUN_MOM', responsibleEmployeeId: 1, depots: [{ depotId: 3, depot: { active: true } }] }, { id: 11, name: 'Đơn vị B', code: 'B', status: 'ACTIVE', complexCode: 'KOUN_MOM', responsibleEmployeeId: 2, depots: [{ depotId: 3, depot: { active: true } }] }, { id: 12, name: 'Đơn vị Snoul', code: 'S', status: 'ACTIVE', complexCode: 'SNOUL', depots: [{ depotId: 4, depot: { active: true } }] }] as any); vi.mocked(apiService.getEmployees).mockResolvedValue(employees as any); useAppStore.setState({ currentUser: { id: 1, username: 'admin', role: 'SUPER_ADMIN', code: 'USR-001' } as any }); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });
beforeEach(() => {
  vi.mocked(employeeHrmApi.directory).mockResolvedValue({ companies: [], departments: [], links: [] });
});

it('shows existing managers and drivers with human positions including driver and no column filters', async () => {
  const view = show();
  expect(await screen.findByText('Nhân viên tài xế')).toBeVisible();
  expect(screen.getByText('Nhân viên quản lý')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Quản lý nhân viên' })).toBeVisible();
  expect(view.container.querySelector('thead input, thead select')).toBeNull();
  expect(screen.queryByPlaceholderText('Lọc tên/mã...')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Bộ lọc nâng cao/ }));
  const position = screen.getByRole('combobox', { name: 'Vai trò & Chức danh' });
  expect(openSelect(position).getAllByRole('option').map(option => option.dataset.value).filter(Boolean)).toEqual([...POSITION_OPTIONS, 'team-leader']);
  expect(POSITION_OPTIONS).toEqual(['Ban lãnh đạo KLH', 'Giám đốc Ban Cơ giới', 'Chuyên viên Ban Cơ giới', 'Trưởng cơ giới XN', 'Kế hoạch XN', 'Quản trị hệ thống', 'Tài xế', 'Đội trưởng']);
  chooseSelect(screen.getByRole('combobox', { name: 'Đơn vị công tác' }), 'Đơn vị A');
  expect(screen.queryByText('Nhân viên tài xế')).toBeNull();
  expect(screen.getByText('Nhân viên quản lý')).toBeVisible();
  chooseSelect(screen.getByRole('combobox', { name: 'Đơn vị công tác' }), '');
  chooseSelect(position, 'Trưởng cơ giới XN');
  expect(screen.getByText('Nhân viên quản lý')).toBeVisible();
  expect(screen.queryByText('Nhân viên tài xế')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(view.container.querySelector('thead input, thead select')).toBeNull();
  expect(screen.getAllByRole('columnheader').slice(-3).map(cell => cell.textContent)).toEqual(['Trạng thái', 'User', 'Tác vụ']);
  expect(apiService.createEmployee).not.toHaveBeenCalled();
  expect(apiService.updateEmployee).not.toHaveBeenCalled();
});

it('combines the separate KLH, email and linked-account filters and resets them', async () => {
  vi.mocked(apiService.getEmployees).mockResolvedValue([
    { ...employees[0], email: 'manager@example.com', accounts: [{ id: 10, application: 'FLEET' }] },
    { ...employees[1], accounts: [] },
    { ...employees[0], id: 3, empCode: 'SN-03', fullName: 'Nhân viên Snoul', complex: 'SNOUL', accounts: [{ id: 11, application: 'UNIT_DISPATCH' }] },
  ] as any);
  show();
  await screen.findByText('Nhân viên Snoul');
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  chooseSelect(screen.getByRole('combobox', { name: 'Lọc KLH nhân viên' }), 'KOUN_MOM');
  fireEvent.change(screen.getByLabelText('Tìm email nhân viên'), { target: { value: 'MANAGER@' } });
  chooseSelect(screen.getByRole('combobox', { name: 'Lọc tài khoản nhân viên' }), 'FLEET');
  expect(screen.getByText('Danh sách nhân viên · 1 nhân viên')).toBeVisible();
  expect(screen.getByText('Nhân viên quản lý')).toBeVisible();
  expect(screen.queryByText('Nhân viên Snoul')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' }));
  expect(screen.getByText('Danh sách nhân viên · 3 nhân viên')).toBeVisible();
  chooseSelect(screen.getByRole('combobox', { name: 'Lọc tài khoản nhân viên' }), 'NO_ACCOUNT');
  expect(screen.getByText('Nhân viên tài xế')).toBeVisible();
  expect(screen.queryByText('Nhân viên quản lý')).toBeNull();
});

it('filters driver titles and separately identifies assigned and titled team leaders', async () => {
  vi.mocked(apiService.getEmployees).mockResolvedValue([
    ...employees,
    { ...employees[1], id: 3, empCode: 'TX-03', fullName: 'Tài xế có chức danh chi tiết', position: 'Tài xế (dữ liệu mẫu)' },
    { ...employees[1], id: 4, empCode: 'TX-04', fullName: 'Nhân viên lái xe', position: 'Lái xe tải', isTeamLeader: true },
    { ...employees[1], id: 5, empCode: 'NV-05', fullName: 'Nhân viên cơ giới', position: 'Đội trưởng Cơ giới thi công' },
  ] as any);
  show();
  await screen.findByText('Nhân viên quản lý');
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  chooseSelect(screen.getByRole('combobox', { name: 'Vai trò & Chức danh' }), 'Tài xế');
  expect(screen.getByText('Danh sách nhân viên · 3 nhân viên')).toBeVisible();
  expect(screen.getByText('Nhân viên tài xế')).toBeVisible();
  expect(screen.getByText('Tài xế có chức danh chi tiết')).toBeVisible();
  expect(screen.getByText('Nhân viên lái xe')).toBeVisible();
  expect(screen.queryByText('Nhân viên quản lý')).toBeNull();
  chooseSelect(screen.getByRole('combobox', { name: 'Vai trò & Chức danh' }), 'team-leader');
  expect(screen.getByText('Danh sách nhân viên · 2 nhân viên')).toBeVisible();
  expect(screen.getByText('Nhân viên cơ giới')).toBeVisible();
  const leaderRow = within(screen.getByText('Nhân viên lái xe').closest('tr')!);
  expect(leaderRow.getByText('Đội trưởng quản lý')).toBeVisible();
  expect(screen.queryByText('Nhân viên tài xế')).toBeNull();
});

it('retains the existing detailed position when opening an old record', async () => {
  vi.mocked(apiService.getEmployees).mockResolvedValue([{ ...employees[0], position: 'Đội trưởng cơ giới thi công cũ' }] as any);
  show(); await screen.findByText('Nhân viên quản lý');
  fireEvent.click(screen.getByTitle('Sửa thông tin'));
  expect(selectedValue(screen.getByRole('combobox', { name: 'Chức danh nhân viên' }))).toBe('Đội trưởng cơ giới thi công cũ');
  expect(openSelect(screen.getByLabelText('Chức danh nhân viên')).getByRole('option', { name: 'Đội trưởng cơ giới thi công cũ (đang lưu)' })).toBeVisible();
  expect(apiService.updateEmployee).not.toHaveBeenCalled();
});

it('does not expose employee mutation actions to a read-only role', async () => {
  useAppStore.setState({ currentUser: { id: 2, role: 'FARM_MANAGER', code: 'CG-2' } as any });
  show(); await screen.findByText('Nhân viên tài xế');
  expect(screen.queryByRole('button', { name: /Thêm mới nhân viên/ })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Xuất file' })).toBeNull();
  expect(screen.queryByTitle('Sửa thông tin')).toBeNull();
  expect(screen.queryByTitle('Xóa nhân viên')).toBeNull();
});

it('reports API loading failure instead of silently displaying an empty employee catalog', async () => {
  vi.mocked(apiService.getEmployees).mockRejectedValueOnce(new Error('Forbidden'));
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được danh sách nhân viên');
});

it('offers employee, driver and team leader positions for new records, keeps the form plain, and preserves existing driver license fields', async () => {
  show(); await screen.findByText('Nhân viên tài xế');
  fireEvent.click(screen.getByRole('button', { name: 'Thêm mới nhân viên' }));
  const dialog = screen.getByRole('dialog');
  expect(Array.from(dialog.querySelectorAll('form label')).map(label => label.firstChild instanceof HTMLInputElement ? label.firstChild.getAttribute('aria-label') : label.firstChild?.textContent)).toEqual(['Họ tên', 'Mã nhân viên', 'Chức danh', 'Khu liên hợp', 'Đơn vị phụ trách', 'Trạng thái', 'SĐT', 'Email', 'CCCD', 'Là đội trưởng quản lý']);
  expect(within(dialog).queryByText('Khai báo nhân sự mới')).toBeNull();
  expect(within(dialog).queryByLabelText('Hạn GPLX')).toBeNull();
  expect(within(dialog).getByLabelText('Mã nhân viên')).toHaveValue('');
  expect(openSelect(within(dialog).getByLabelText('Chức danh nhân viên')).getAllByRole('option').map(option => option.dataset.value).filter(Boolean)).toEqual(POSITION_OPTIONS);
  expect(openSelect(within(dialog).getByLabelText('Chức danh nhân viên')).queryByRole('option', { name: /A07/ })).toBeNull();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy bỏ' }));
  fireEvent.click(screen.getAllByTitle('Sửa thông tin')[1]);
  const driverDialog = within(screen.getByRole('dialog'));
  expect(openSelect(driverDialog.getByLabelText('Chức danh nhân viên')).getByRole('option', { name: 'Tài xế' })).toBeVisible();
  expect(driverDialog.getByLabelText('GPLX')).toBeVisible();
  expect(driverDialog.getByLabelText('Hạn GPLX')).toBeVisible();
});

it('creates an employee with only explicit fields and the unit selected from the real structure API', async () => {
  show(); await screen.findByText('Nhân viên tài xế');
  fireEvent.click(screen.getByRole('button', { name: 'Thêm mới nhân viên' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Họ tên'), { target: { value: 'Nhân viên thử' } });
  fireEvent.change(dialog.getByLabelText('Mã nhân viên'), { target: { value: 'NV-03' } });
  chooseSelect(dialog.getByRole('combobox', { name: 'Chức danh nhân viên' }), 'Chuyên viên Ban Cơ giới');
  chooseSelect(dialog.getByRole('combobox', { name: 'Khu liên hợp nhân viên' }), 'KOUN_MOM');
  chooseSelect(dialog.getByRole('combobox', { name: 'Đơn vị nhân viên' }), '10');
  fireEvent.submit(document.getElementById('employee-form')!);
  await waitFor(() => expect(apiService.createEmployee).toHaveBeenCalledWith({ isTeamLeader: false, empCode: 'NV-03', fullName: 'Nhân viên thử', position: 'Chuyên viên Ban Cơ giới', team: 'Đơn vị A', enterprise: 'Đơn vị A', complex: 'KOUN_MOM', status: 'Đang làm việc', phone: '', email: '', idCardNumber: '' }));
});

it('preserves hidden legacy license, unit and salary data on unrelated edits', async () => {
  const legacy = { ...employees[0], updatedAt: '2026-12-02T01:00:00.000Z', position: 'Tài xế', baseSalary: 0, coefficients: 0, licenseNumber: 'OLD', licenseExpiryDate: '2027-01-01', healthCheckExpiryDate: '2028-02-02', username: 'driver.old' };
  vi.mocked(apiService.getEmployees).mockResolvedValue([legacy] as any);
  show(); await screen.findByText('Nhân viên quản lý');
  fireEvent.click(screen.getByTitle('Sửa thông tin'));
  fireEvent.change(within(screen.getByRole('dialog')).getByLabelText('SĐT'), { target: { value: '0900000000' } });
  fireEvent.submit(document.getElementById('employee-form')!);
  await waitFor(() => expect(apiService.updateEmployee).toHaveBeenCalledWith(1, { phone: '0900000000', expectedUpdatedAt: legacy.updatedAt }));
  expect(legacy.baseSalary).toBe(0);
});

it('validates partial license changes and saves existing driver license fields without changing their position', async () => {
  show(); await screen.findByText('Nhân viên tài xế');
  fireEvent.click(screen.getAllByTitle('Sửa thông tin')[1]);
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('GPLX'), { target: { value: 'GPLX-TEST-03' } });
  fireEvent.submit(document.getElementById('employee-form')!);
  expect(apiService.updateEmployee).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('Tài xế cần có số GPLX và hạn GPLX');
  fireEvent.change(dialog.getByLabelText('GPLX'), { target: { value: 'GPLX-TEST-03' } });
  fireEvent.change(dialog.getByLabelText('Hạn GPLX'), { target: { value: '2028-11-06' } });
  fireEvent.submit(document.getElementById('employee-form')!);
  await waitFor(() => expect(apiService.updateEmployee).toHaveBeenCalledWith(2, expect.objectContaining({ licenseNumber: 'GPLX-TEST-03', licenseExpiryDate: '2028-11-06' })));
});

it('requires a complex first and resets the unit when switching complexes', async () => {
  show(); await screen.findByText('Nhân viên tài xế');
  fireEvent.click(screen.getByRole('button', { name: 'Thêm mới nhân viên' }));
  const dialog = within(screen.getByRole('dialog'));
  const complex = dialog.getByRole('combobox', { name: 'Khu liên hợp nhân viên' });
  const unit = dialog.getByRole('combobox', { name: 'Đơn vị nhân viên' });
  expect(selectedValue(complex)).toBe('');
  expect(unit).toBeDisabled();
  expect(unit).toHaveAttribute('aria-expanded', 'false');
  chooseSelect(complex, 'KOUN_MOM');
  expect(unit).toBeEnabled();
  expect(openSelect(unit).getByRole('option', { name: 'Đơn vị A' })).toBeVisible();
  expect(openSelect(unit).queryByRole('option', { name: 'Đơn vị Snoul' })).toBeNull();
  chooseSelect(unit, '10');
  chooseSelect(complex, 'SNOUL');
  expect(unit).toHaveValue('Chọn đơn vị phụ trách');
  expect(openSelect(unit).queryByRole('option', { name: 'Đơn vị A' })).toBeNull();
  expect(openSelect(unit).getByRole('option', { name: 'Đơn vị Snoul' })).toBeVisible();
  chooseSelect(complex, '');
  expect(unit).toBeDisabled();
  expect(unit).toHaveValue('Chọn Khu liên hợp trước');
});

it('requires a new unit from the selected complex when editing and saves that complex', async () => {
  show(); await screen.findByText('Nhân viên tài xế');
  fireEvent.click(screen.getAllByTitle('Sửa thông tin')[0]);
  const dialog = within(screen.getByRole('dialog'));
  const complex = dialog.getByRole('combobox', { name: 'Khu liên hợp nhân viên' });
  const unit = dialog.getByRole('combobox', { name: 'Đơn vị nhân viên' });
  expect(selectedValue(complex)).toBe('KOUN_MOM');
  expect(selectedValue(unit)).toBe('10');
  chooseSelect(complex, 'SNOUL');
  expect(unit).toHaveValue('Chọn đơn vị phụ trách');
  fireEvent.submit(document.getElementById('employee-form')!);
  expect(apiService.updateEmployee).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('thuộc Khu liên hợp đã chọn');
  chooseSelect(unit, '12');
  fireEvent.submit(document.getElementById('employee-form')!);
  await waitFor(() => expect(apiService.updateEmployee).toHaveBeenCalledWith(1, expect.objectContaining({ complex: 'SNOUL', team: 'Đơn vị Snoul' })));
});

it('shows the real responsibility scope instead of the old fabricated team label and preserves the stored structure on unrelated edits', async () => {
  const unitName = 'XN Chuối LP1';
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([{ id: 13, name: unitName, code: 'LP1', status: 'ACTIVE', complexCode: 'KOUN_MOM', responsibleEmployeeId: 1, depots: [{ depotId: 3, depot: { active: true } }] }] as any);
  vi.mocked(apiService.getEmployees).mockResolvedValue([{ ...employees[0], team: 'Tổ Quản lý Cơ giới XN Chuối LP1', enterprise: unitName.normalize('NFD') }] as any);
  show(); await screen.findByText(unitName, { exact: true });
  expect(screen.queryByText('Tổ Quản lý Cơ giới XN Chuối LP1')).toBeNull();
  fireEvent.click(screen.getByTitle('Sửa thông tin'));
  const dialog = within(screen.getByRole('dialog'));
  expect(selectedValue(dialog.getByLabelText('Đơn vị nhân viên'))).toBe('13');
  fireEvent.change(dialog.getByLabelText('SĐT'), { target: { value: '0900000000' } });
  fireEvent.submit(document.getElementById('employee-form')!);
  await waitFor(() => expect(apiService.updateEmployee).toHaveBeenCalledWith(1, expect.objectContaining({ phone: '0900000000' })));
  expect(vi.mocked(apiService.updateEmployee).mock.calls[0][1]).not.toHaveProperty('team');
  expect(vi.mocked(apiService.updateEmployee).mock.calls[0][1]).not.toHaveProperty('enterprise');
});

it('keeps multiple existing responsibility scopes visible and filters by each scope', async () => {
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([
    { id: 10, name: 'Đơn vị A', code: 'A', status: 'ACTIVE', complexCode: 'KOUN_MOM', responsibleEmployeeId: 1 },
    { id: 11, name: 'Đơn vị B', code: 'B', status: 'ACTIVE', complexCode: 'KOUN_MOM', responsibleEmployeeId: 1 },
  ] as any);
  vi.mocked(apiService.getEmployees).mockResolvedValue([{ ...employees[0], team: 'Tổ Quản lý Cơ giới cũ', enterprise: 'Đơn vị A · Đơn vị B' }] as any);
  show(); await screen.findByText('Đơn vị A · Đơn vị B', { exact: true });
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  chooseSelect(screen.getByRole('combobox', { name: 'Đơn vị công tác' }), 'Đơn vị B');
  expect(screen.getByText('Nhân viên quản lý')).toBeVisible();
  fireEvent.click(screen.getByTitle('Sửa thông tin'));
  expect(selectedValue(screen.getByLabelText('Đơn vị nhân viên'))).toBe('CURRENT');
  expect(openSelect(screen.getByLabelText('Đơn vị nhân viên')).getByRole('option', { name: 'Đơn vị A · Đơn vị B (đang lưu)' })).toBeVisible();
});

it('sends the selected scope with a new A04 employee so the backend can assign them atomically', async () => {
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([{ id: 20, name: 'XN Chuối LP1', code: 'LP1', status: 'ACTIVE', complexCode: 'KOUN_MOM', responsibleEmployeeId: null, depots: [{ depotId: 3, depot: { active: true } }] }] as any);
  show(); await screen.findByText('Nhân viên tài xế');
  fireEvent.click(screen.getByRole('button', { name: 'Thêm mới nhân viên' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Họ tên'), { target: { value: 'Nhân viên mới' } });
  fireEvent.change(dialog.getByLabelText('Mã nhân viên'), { target: { value: 'NV-NEW' } });
  chooseSelect(dialog.getByRole('combobox', { name: 'Chức danh nhân viên' }), 'Trưởng cơ giới XN');
  chooseSelect(dialog.getByRole('combobox', { name: 'Khu liên hợp nhân viên' }), 'KOUN_MOM');
  chooseSelect(dialog.getByRole('combobox', { name: 'Đơn vị nhân viên' }), '20');
  fireEvent.submit(document.getElementById('employee-form')!);
  await waitFor(() => expect(apiService.createEmployee).toHaveBeenCalledWith(expect.objectContaining({ managementUnitId: 20, position: 'Trưởng cơ giới XN' })));
  expect(vi.mocked(apiService.createEmployee).mock.calls[0][0]).not.toHaveProperty('mainDepotId');
});

it('blocks automatic assignment to an occupied scope or a scope with no active depot', async () => {
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([
    { id: 10, name: 'Đơn vị A', code: 'A', status: 'ACTIVE', complexCode: 'KOUN_MOM', responsibleEmployeeId: 1, depots: [{ depotId: 3, depot: { active: true } }] },
    { id: 20, name: 'Phạm vi chưa có bãi', code: 'EMPTY', status: 'ACTIVE', complexCode: 'KOUN_MOM', depots: [] },
  ] as any);
  show(); await screen.findByText('Nhân viên tài xế');
  fireEvent.click(screen.getByRole('button', { name: 'Thêm mới nhân viên' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Họ tên'), { target: { value: 'Nhân viên mới' } });
  fireEvent.change(dialog.getByLabelText('Mã nhân viên'), { target: { value: 'NV-NEW' } });
  chooseSelect(dialog.getByRole('combobox', { name: 'Chức danh nhân viên' }), 'Trưởng cơ giới XN');
  chooseSelect(dialog.getByRole('combobox', { name: 'Khu liên hợp nhân viên' }), 'KOUN_MOM');
  chooseSelect(dialog.getByRole('combobox', { name: 'Đơn vị nhân viên' }), '10');
  fireEvent.submit(document.getElementById('employee-form')!);
  expect(screen.getByRole('alert')).toHaveTextContent('đã có người phụ trách');
  expect(apiService.createEmployee).not.toHaveBeenCalled();
  chooseSelect(dialog.getByRole('combobox', { name: 'Đơn vị nhân viên' }), '20');
  fireEvent.submit(document.getElementById('employee-form')!);
  expect(screen.getByRole('alert')).toHaveTextContent('chưa có bãi giữ xe');
  expect(apiService.createEmployee).not.toHaveBeenCalled();
});

it('keeps a driver title and license while saving the report leader flag without assigning mechanical responsibility', async () => {
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([{ id: 20, name: 'XN Chuối LP1', code: 'LP1', status: 'ACTIVE', complexCode: 'KOUN_MOM', depots: [{ depotId: 3, depot: { active: true } }] }] as any);
  show(); await screen.findByText('Nhân viên tài xế');
  fireEvent.click(screen.getByRole('button', { name: 'Thêm mới nhân viên' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Họ tên'), { target: { value: 'Tài xế kiêm quản lý' } });
  fireEvent.change(dialog.getByLabelText('Mã nhân viên'), { target: { value: 'TX-NEW' } });
  expect(dialog.getByLabelText('Là đội trưởng quản lý')).not.toBeChecked();
  chooseSelect(dialog.getByLabelText('Chức danh nhân viên'), 'Tài xế');
  fireEvent.click(dialog.getByLabelText('Là đội trưởng quản lý'));
  chooseSelect(dialog.getByLabelText('Khu liên hợp nhân viên'), 'KOUN_MOM');
  chooseSelect(dialog.getByLabelText('Đơn vị nhân viên'), '20');
  fireEvent.change(dialog.getByLabelText('GPLX'), { target: { value: 'GPLX-TEST' } });
  fireEvent.change(dialog.getByLabelText('Hạn GPLX'), { target: { value: '2028-12-31' } });
  fireEvent.submit(document.getElementById('employee-form')!);
  await waitFor(() => expect(apiService.createEmployee).toHaveBeenCalledWith(expect.objectContaining({ position: 'Tài xế', isTeamLeader: true, licenseNumber: 'GPLX-TEST', licenseExpiryDate: '2028-12-31' })));
  expect(vi.mocked(apiService.createEmployee).mock.calls[0][0]).not.toHaveProperty('role');
  expect(vi.mocked(apiService.createEmployee).mock.calls[0][0]).not.toHaveProperty('managementUnitId');
  expect(vi.mocked(apiService.createEmployee).mock.calls[0][0]).not.toHaveProperty('mainDepotId');
});
it('preserves the stored flag in the edit form and sends false explicitly when unchecked', async () => {
  vi.mocked(apiService.getEmployees).mockResolvedValue([{ ...employees[1], isTeamLeader: true, licenseNumber: 'GPLX-OLD', licenseExpiryDate: '2028-12-31' }] as any);
  show(); await screen.findByText('Nhân viên tài xế');
  expect(screen.getByText('Đội trưởng quản lý')).toBeVisible();
  fireEvent.click(screen.getByTitle('Sửa thông tin'));
  expect(screen.getByLabelText('Là đội trưởng quản lý')).toBeChecked();
  expect(screen.getByLabelText('Chức danh nhân viên')).toHaveValue('Tài xế');
  chooseSelect(screen.getByLabelText('Chức danh nhân viên'), 'Kế hoạch XN');
  expect(screen.getByLabelText('Là đội trưởng quản lý')).toBeChecked();
  expect(screen.queryByLabelText('GPLX')).toBeNull();
  fireEvent.click(screen.getByLabelText('Là đội trưởng quản lý'));
  fireEvent.submit(document.getElementById('employee-form')!);
  await waitFor(() => expect(apiService.updateEmployee).toHaveBeenCalledWith(2, expect.objectContaining({ isTeamLeader: false })));
  expect(vi.mocked(apiService.updateEmployee).mock.calls[0][1]).not.toHaveProperty('licenseNumber');
});

it.each(['A03', 'A04'])('keeps the personnel catalog read-only for %s even with operator edit permission', async groupCode => {
 useAppStore.setState({ currentUser: { id: 5, username: 'staff', role: 'FARM_MANAGER', permissionGroupId: 16 } as any });
 usePermissions.setState({ userId: '5', access: { groupId: 16, groupCode, screens: [], actions: {}, isActive: true, permissions: { operators: ['view', 'create', 'edit'] } } as any });
 show(); await screen.findByText('Nhân viên tài xế');
 expect(screen.queryByRole('button', { name: 'Thêm mới nhân viên' })).toBeNull();
 expect(screen.queryByRole('button', { name: 'Đồng bộ HRM' })).toBeNull();
 expect(screen.queryByTitle('Sửa thông tin')).toBeNull();
 expect(screen.queryByTitle('Xóa nhân viên')).toBeNull();
 expect(screen.getAllByTitle('Xem hồ sơ')).toHaveLength(2);
 usePermissions.setState({ access: null });
});

it('shows the three saved directories and only applies HRM changes after Admin confirmation', async () => {
  const entry = { id: 3, code: 'P01', name: 'Pháp nhân mẫu', createdAt: '', updatedAt: '' };
  vi.mocked(employeeHrmApi.directory).mockResolvedValue({
    companies: [entry], departments: [{ ...entry, id: 'dept01', name: 'Phòng ban mẫu', shared: true }],
    links: [{ employeeId: 2, companyId: 3, departmentId: 'dept01' }],
  });
  const counts = { create: 1, fill: 0, unchanged: 0, review: 0 };
  const preview = { previewId: 'test-id', expiresAt: new Date().toISOString(), scanned: 3, matched: 1,
    excludedNationality: 2, reviews: [], counts: { employees: counts, companies: counts, departments: counts } };
  vi.mocked(employeeHrmApi.preview).mockResolvedValue(preview);
  vi.mocked(employeeHrmApi.apply).mockResolvedValue({ counts: preview.counts });
  show();
  expect(await screen.findByText('Phòng ban mẫu')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Pháp nhân' }));
  expect(screen.getByText('Pháp nhân mẫu')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Phòng ban' }));
  expect(screen.getByText('Dùng chung')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Đồng bộ HRM' }));
  const confirm = await screen.findByRole('button', { name: 'Xác nhận đồng bộ' });
  expect(employeeHrmApi.apply).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await waitFor(() => expect(employeeHrmApi.apply).toHaveBeenCalledWith('test-id'));
  await waitFor(() => expect(employeeHrmApi.directory).toHaveBeenCalledTimes(2));
});

it('keeps the edited phone in view and blocks a second save after a stale profile conflict', async () => {
  const updatedAt = '2026-12-02T01:00:00.000Z';
  vi.mocked(apiService.getEmployees).mockResolvedValue([{ ...employees[1], updatedAt }] as any);
  vi.mocked(apiService.updateEmployee).mockRejectedValueOnce({ response: { status: 409 } });
  show();
  await screen.findByText('Nhân viên tài xế');
  fireEvent.click(screen.getByTitle('Sửa thông tin'));
  const dialog = within(screen.getByRole('dialog'));
  const phone = dialog.getByLabelText('SĐT');
  fireEvent.change(phone, { target: { value: '0900000000' } });
  fireEvent.submit(document.getElementById('employee-form')!);
  expect(await dialog.findByRole('alert')).toHaveTextContent('Hồ sơ đã thay đổi');
  expect(phone).toHaveValue('0900000000');
  expect(dialog.getByRole('button', { name: 'Lưu nhân viên' })).toBeDisabled();
  expect(apiService.updateEmployee).toHaveBeenCalledWith(2, { phone: '0900000000', expectedUpdatedAt: updatedAt });
});
