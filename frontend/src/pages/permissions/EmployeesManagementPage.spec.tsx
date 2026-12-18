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
vi.mock('../../api/employeeHrmApi', () => ({ employeeHrmApi: { directory: vi.fn(), preview: vi.fn(), apply: vi.fn(), titleEmployees: vi.fn(), setTitle: vi.fn(), setCompany: vi.fn(), setDepartment: vi.fn(), setEmployee: vi.fn() } }));
const employees = [
  { id: 1, empCode: 'NV-01', fullName: 'Nhân viên quản lý', position: 'Trưởng cơ giới XN', team: 'Đơn vị A', complex: 'KOUN_MOM', status: 'Đang làm việc' },
  { id: 2, empCode: 'TX-02', fullName: 'Nhân viên tài xế', position: 'Tài xế', team: 'Đơn vị B', complex: 'KOUN_MOM', status: 'Đang làm việc' },
];
const show = () => render(<MemoryRouter initialEntries={['/danh-muc/nhan-vien']}><EmployeesManagementPage /></MemoryRouter>);
beforeEach(() => { vi.spyOn(window, 'confirm').mockReturnValue(true); vi.mocked(catalogsApi.getCatalogs).mockResolvedValue([{ code: 'KOUN_MOM', name: 'KLH Koun Mom', status: 'HOAT_DONG' }, { code: 'SNOUL', name: 'KLH Snoul', status: 'HOAT_DONG' }] as any); vi.mocked(driverManagementApi.getUnits).mockResolvedValue([{ id: 10, name: 'Đơn vị A', code: 'A', status: 'ACTIVE', complexCode: 'KOUN_MOM', responsibleEmployeeId: 1, depots: [{ depotId: 3, depot: { active: true } }] }, { id: 11, name: 'Đơn vị B', code: 'B', status: 'ACTIVE', complexCode: 'KOUN_MOM', responsibleEmployeeId: 2, depots: [{ depotId: 3, depot: { active: true } }] }, { id: 12, name: 'Đơn vị Snoul', code: 'S', status: 'ACTIVE', complexCode: 'SNOUL', depots: [{ depotId: 4, depot: { active: true } }] }] as any); vi.mocked(apiService.getEmployees).mockResolvedValue(employees as any); useAppStore.setState({ currentUser: { id: 1, username: 'admin', role: 'SUPER_ADMIN', code: 'USR-001' } as any }); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });
beforeEach(() => {
  vi.mocked(employeeHrmApi.directory).mockResolvedValue({ companies: [], departments: [], links: [] });
});

it('shows existing managers and drivers with human positions including driver and no column filters', async () => {
  const view = show();
  expect(await screen.findByText('Nhân viên tài xế')).toBeVisible();
  expect(screen.getByText('Nhân viên quản lý')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Quản lý nhân viên' })).toBeVisible();
  const navigation = within(screen.getByRole('navigation', { name: 'Danh mục nhân sự' }));
  expect(navigation.getAllByRole('button').map(button => button.textContent)).toEqual(['Pháp nhân', 'Phòng ban', 'Chức danh', 'Nhân sự']);
  expect(screen.getByRole('tab', { name: 'Hiện tất cả', selected: true })).toBeVisible();
  expect(screen.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual([
    'STT', 'Mã NV & Họ tên', 'Vai trò phần mềm', 'Chức danh HRM', 'Pháp nhân', 'Phòng ban', 'Đơn vị', 'SĐT', 'Email', 'CCCD', 'GPLX', 'Hạn GPLX',
    'Trạng thái', 'User', 'Tác vụ',
  ]);
  expect(view.container.querySelector('thead input, thead select')).toBeNull();
  expect(screen.queryByPlaceholderText('Lọc tên/mã...')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Bộ lọc nâng cao/ }));
  const position = screen.getByRole('combobox', { name: 'Chức danh HRM lọc' });
  expect(openSelect(position).getAllByRole('option').map(option => option.dataset.value).filter(Boolean)).toEqual(['Tài xế', 'Trưởng cơ giới XN', 'team-leader']);
  expect(POSITION_OPTIONS).toEqual(['Ban lãnh đạo KLH', 'Giám đốc Ban Cơ giới', 'Chuyên viên Ban Cơ giới', 'Trưởng cơ giới XN', 'Kế hoạch XN', 'Quản trị hệ thống', 'Tài xế', 'Đội trưởng']);
  chooseSelect(screen.getByRole('combobox', { name: 'Đơn vị công tác' }), 'Đơn vị A');
  expect(screen.queryByText('Nhân viên tài xế')).toBeNull();
  expect(screen.getByText('Nhân viên quản lý')).toBeVisible();
  chooseSelect(screen.getByRole('combobox', { name: 'Đơn vị công tác' }), '');
  chooseSelect(position, 'Trưởng cơ giới XN');
  expect(screen.getByText('Nhân viên quản lý')).toBeVisible();
  expect(screen.queryByText('Nhân viên tài xế')).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Cột chính' }));
  expect(screen.queryByRole('columnheader', { name: 'Email' })).not.toBeInTheDocument();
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
    { ...employees[0], id: 4, empCode: 'NV-04', fullName: 'Nhân viên có hai liên kết', accounts: [{ id: 12, application: 'FLEET' }, { id: 13, application: 'UNIT_DISPATCH' }] },
    { ...employees[0], id: 5, empCode: 'NV-05', fullName: 'Nhân viên có tên đăng nhập cũ', username: 'nhansu-cu' },
  ] as any);
  show();
  await screen.findByText('Nhân viên Snoul');
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  chooseSelect(screen.getByRole('combobox', { name: 'Lọc KLH nhân viên' }), 'KOUN_MOM');
  fireEvent.change(screen.getByLabelText('Tìm email nhân viên'), { target: { value: 'MANAGER@' } });
  chooseSelect(screen.getByRole('combobox', { name: 'Lọc tài khoản nhân viên' }), 'HAS_ACCOUNT');
  expect(screen.getByText('Danh sách nhân viên · 1 nhân viên')).toBeVisible();
  expect(screen.getByText('Nhân viên quản lý')).toBeVisible();
  expect(screen.queryByText('Nhân viên Snoul')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' }));
  expect(screen.getByText('Danh sách nhân viên · 5 nhân viên')).toBeVisible();
  const account = screen.getByRole('combobox', { name: 'Lọc tài khoản nhân viên' });
  expect(openSelect(account).getAllByRole('option').map(option => option.dataset.value)).toEqual(['', 'HAS_ACCOUNT', 'NO_ACCOUNT']);
  chooseSelect(account, 'HAS_ACCOUNT');
  expect(screen.getByText('Danh sách nhân viên · 4 nhân viên')).toBeVisible();
  expect(screen.getByText('Nhân viên quản lý')).toBeVisible();
  expect(screen.getByText('Nhân viên Snoul')).toBeVisible();
  expect(screen.getByText('Nhân viên có hai liên kết')).toBeVisible();
  expect(screen.getByText('Nhân viên có tên đăng nhập cũ')).toBeVisible();
  expect(screen.queryByText('Nhân viên tài xế')).toBeNull();
  chooseSelect(account, 'NO_ACCOUNT');
  expect(screen.getByText('Nhân viên tài xế')).toBeVisible();
  expect(screen.queryByText('Nhân viên quản lý')).toBeNull();
});

it('only counts explicitly assigned drivers as team leaders', async () => {
  vi.mocked(apiService.getEmployees).mockResolvedValue([
    ...employees,
    { ...employees[1], id: 3, empCode: 'TX-03', fullName: 'Tài xế có chức danh chi tiết', position: 'Tài xế (dữ liệu mẫu)' },
    { ...employees[1], id: 4, empCode: 'TX-04', fullName: 'Nhân viên lái xe', position: 'Lái xe tải', isFleetDriver: true, isTeamLeader: true },
    { ...employees[1], id: 5, empCode: 'NV-05', fullName: 'Nhân viên cơ giới', position: 'Đội trưởng Cơ giới thi công' },
  ] as any);
  show();
  await screen.findByText('Nhân viên quản lý');
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  chooseSelect(screen.getByRole('combobox', { name: 'Chức danh HRM lọc' }), 'Tài xế');
  expect(screen.getByText('Danh sách nhân viên · 3 nhân viên')).toBeVisible();
  expect(screen.getByText('Nhân viên tài xế')).toBeVisible();
  expect(screen.getByText('Tài xế có chức danh chi tiết')).toBeVisible();
  expect(screen.getByText('Nhân viên lái xe')).toBeVisible();
  expect(screen.queryByText('Nhân viên quản lý')).toBeNull();
  chooseSelect(screen.getByRole('combobox', { name: 'Chức danh HRM lọc' }), 'team-leader');
  expect(screen.getByText('Danh sách nhân viên · 1 nhân viên')).toBeVisible();
  expect(screen.queryByText('Nhân viên cơ giới')).toBeNull();
  const leaderRow = within(screen.getByText('Nhân viên lái xe').closest('tr')!);
  expect(leaderRow.getByText('Đội trưởng')).toBeVisible();
  expect(screen.queryByText('Nhân viên tài xế')).toBeNull();
});

it('retains the existing detailed position when opening an old record', async () => {
  vi.mocked(apiService.getEmployees).mockResolvedValue([{ ...employees[0], position: 'Đội trưởng cơ giới thi công cũ' }] as any);
  show(); await screen.findByText('Nhân viên quản lý');
  fireEvent.click(screen.getAllByTitle('Sửa thông tin')[0]);
  expect(screen.getByLabelText('Chức danh HRM')).toHaveValue('Đội trưởng cơ giới thi công cũ');
  expect(screen.getByLabelText('Vai trò phần mềm')).toBeVisible();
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
  expect(Array.from(dialog.querySelectorAll('form label')).map(label => label.firstChild instanceof HTMLInputElement ? label.firstChild.getAttribute('aria-label') : label.firstChild?.textContent)).toEqual(['Họ tên', 'Mã nhân viên', 'Vai trò phần mềm', 'Chức danh HRM', 'Khu liên hợp', 'Đơn vị công tác', 'Trạng thái', 'SĐT', 'Email', 'CCCD']);
  expect(within(dialog).queryByText('Khai báo nhân sự mới')).toBeNull();
  expect(within(dialog).queryByLabelText('Hạn GPLX')).toBeNull();
  expect(within(dialog).getByLabelText('Mã nhân viên')).toHaveValue('');
  expect(openSelect(within(dialog).getByLabelText('Vai trò phần mềm')).getAllByRole('option').map(option => option.dataset.value).filter(Boolean)).toEqual(['EMPLOYEE', 'DRIVER', 'A01', 'A02', 'A03', 'A04', 'A05', 'A06', 'REPAIR_STAFF']);
  expect(openSelect(within(dialog).getByLabelText('Vai trò phần mềm')).queryByRole('option', { name: /A07/ })).toBeNull();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy bỏ' }));
  fireEvent.click(screen.getAllByTitle('Sửa thông tin')[1]);
  const driverDialog = within(screen.getByRole('dialog'));
  expect(driverDialog.getByLabelText('Chức danh HRM')).toHaveValue('Tài xế');
  expect(driverDialog.getByLabelText('GPLX')).toBeVisible();
  expect(driverDialog.getByLabelText('Hạn GPLX')).toBeVisible();
});

it('creates an employee with only explicit fields and the unit selected from the real structure API', async () => {
  show(); await screen.findByText('Nhân viên tài xế');
  fireEvent.click(screen.getByRole('button', { name: 'Thêm mới nhân viên' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Họ tên'), { target: { value: 'Nhân viên thử' } });
  fireEvent.change(dialog.getByLabelText('Mã nhân viên'), { target: { value: 'NV-03' } });
  chooseSelect(dialog.getByLabelText('Vai trò phần mềm'), 'A03');
  chooseSelect(dialog.getByRole('combobox', { name: 'Khu liên hợp nhân viên' }), 'KOUN_MOM');
  chooseSelect(dialog.getByRole('combobox', { name: 'Đơn vị nhân viên' }), '10');
  fireEvent.submit(document.getElementById('employee-form')!);
  await waitFor(() => expect(apiService.createEmployee).toHaveBeenCalledWith({ empCode: 'NV-03', fullName: 'Nhân viên thử', softwareRole: 'A03', position: '', team: 'Đơn vị A', enterprise: 'Đơn vị A', complex: 'KOUN_MOM', status: 'Đang làm việc', phone: '', email: '', idCardNumber: '' }));
});

it('preserves hidden legacy license, unit and salary data on unrelated edits', async () => {
  const legacy = { ...employees[0], updatedAt: '2026-12-02T01:00:00.000Z', position: 'Tài xế', baseSalary: 0, coefficients: 0, licenseNumber: 'OLD', licenseExpiryDate: '2027-01-01', healthCheckExpiryDate: '2028-02-02', username: 'driver.old' };
  vi.mocked(apiService.getEmployees).mockResolvedValue([legacy] as any);
  show(); await screen.findByText('Nhân viên quản lý');
  fireEvent.click(screen.getAllByTitle('Sửa thông tin')[0]);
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

it('keeps employment information separate from responsibility scopes on unrelated edits', async () => {
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([
    { id: 10, name: 'Phạm vi A', code: 'A', status: 'ACTIVE', complexCode: 'KOUN_MOM', responsibleEmployeeId: 1 },
    { id: 11, name: 'Phạm vi B', code: 'B', status: 'ACTIVE', complexCode: 'KOUN_MOM', responsibleEmployeeId: 1 },
  ] as any);
  show(); await screen.findByText('Nhân viên quản lý');
  expect(screen.getAllByText('Đơn vị A').length).toBeGreaterThan(0);
  expect(screen.queryByText('Phạm vi A')).toBeNull();
  fireEvent.click(screen.getAllByTitle('Sửa thông tin')[0]);
  fireEvent.change(screen.getByLabelText('SĐT'), { target: { value: '0900000000' } });
  fireEvent.submit(document.getElementById('employee-form')!);
  await waitFor(() => expect(apiService.updateEmployee).toHaveBeenCalledWith(1, expect.objectContaining({ phone: '0900000000' })));
  const payload = vi.mocked(apiService.updateEmployee).mock.calls[0][1];
  expect(payload).not.toHaveProperty('managementUnitId');
  expect(payload).not.toHaveProperty('team');
});

it('saves a new mechanical head profile without assigning an occupied scope or requiring depots', async () => {
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([{ id: 20, name: 'Đơn vị công tác mới', code: 'A', status: 'ACTIVE', complexCode: 'KOUN_MOM', responsibleEmployeeId: 1, depots: [] }] as any);
  show(); await screen.findByText('Nhân viên tài xế');
  fireEvent.click(screen.getByRole('button', { name: 'Thêm mới nhân viên' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Họ tên'), { target: { value: 'Nhân viên mới' } });
  fireEvent.change(dialog.getByLabelText('Mã nhân viên'), { target: { value: 'NV-NEW' } });
  chooseSelect(dialog.getByLabelText('Vai trò phần mềm'), 'A04');
  chooseSelect(dialog.getByLabelText('Khu liên hợp nhân viên'), 'KOUN_MOM');
  chooseSelect(dialog.getByLabelText('Đơn vị nhân viên'), '20');
  fireEvent.submit(document.getElementById('employee-form')!);
  await waitFor(() => expect(apiService.createEmployee).toHaveBeenCalledWith(expect.objectContaining({ softwareRole: 'A04', position: '', team: 'Đơn vị công tác mới' })));
  expect(vi.mocked(apiService.createEmployee).mock.calls[0][0]).not.toHaveProperty('managementUnitId');
});

it('saves a Fleet driver designation and license while preserving the HRM title', async () => {
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([{ id: 20, name: 'XN Chuối LP1', code: 'LP1', status: 'ACTIVE', complexCode: 'KOUN_MOM', depots: [{ depotId: 3, depot: { active: true } }] }] as any);
  show(); await screen.findByText('Nhân viên tài xế');
  fireEvent.click(screen.getByRole('button', { name: 'Thêm mới nhân viên' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Họ tên'), { target: { value: 'Tài xế vận hành' } });
  fireEvent.change(dialog.getByLabelText('Mã nhân viên'), { target: { value: 'TX-NEW' } });
  expect(dialog.queryByLabelText('Là đội trưởng quản lý')).toBeNull();
  fireEvent.change(dialog.getByLabelText('Chức danh HRM'), { target: { value: 'Công nhân vận hành' } });
  chooseSelect(dialog.getByLabelText('Vai trò phần mềm'), 'DRIVER');
  chooseSelect(dialog.getByLabelText('Khu liên hợp nhân viên'), 'KOUN_MOM');
  chooseSelect(dialog.getByLabelText('Đơn vị nhân viên'), '20');
  fireEvent.submit(document.getElementById('employee-form')!);
  expect(dialog.getByRole('alert')).toHaveTextContent('Tài xế cần có số GPLX và hạn GPLX');
  fireEvent.change(dialog.getByLabelText('GPLX'), { target: { value: 'GPLX-TEST' } });
  fireEvent.change(dialog.getByLabelText('Hạn GPLX'), { target: { value: '2028-12-31' } });
  fireEvent.submit(document.getElementById('employee-form')!);
  await waitFor(() => expect(apiService.createEmployee).toHaveBeenCalledWith(expect.objectContaining({ position: 'Công nhân vận hành', softwareRole: 'EMPLOYEE', isFleetDriver: true, licenseNumber: 'GPLX-TEST', licenseExpiryDate: '2028-12-31' })));
  expect(vi.mocked(apiService.createEmployee).mock.calls[0][0]).not.toHaveProperty('isTeamLeader');
  expect(vi.mocked(apiService.createEmployee).mock.calls[0][0]).not.toHaveProperty('role');
  expect(vi.mocked(apiService.createEmployee).mock.calls[0][0]).not.toHaveProperty('managementUnitId');
  expect(vi.mocked(apiService.createEmployee).mock.calls[0][0]).not.toHaveProperty('mainDepotId');
});
it('filters designated drivers, links to the mechanical directory and leaves team leader changes out of employee editing', async () => {
  vi.mocked(apiService.getEmployees).mockResolvedValue([employees[0], { ...employees[1], position: 'Công nhân vận hành', isFleetDriver: true, isTeamLeader: true, licenseNumber: 'GPLX-OLD', licenseExpiryDate: '2028-12-31' }] as any);
  show(); await screen.findByText('Nhân viên tài xế');
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  chooseSelect(screen.getByLabelText('Vai trò phần mềm lọc'), 'DRIVER');
  expect(screen.queryByText('Nhân viên quản lý')).toBeNull();
  fireEvent.click(screen.getByTitle('Xem hồ sơ'));
  const detail = within(screen.getByRole('dialog'));
  expect(detail.getByRole('link', { name: 'Mở danh sách tài xế trong Cơ cấu cơ giới' })).toHaveAttribute('href', '/danh-muc/co-cau-don-vi?tab=drivers');
  fireEvent.click(detail.getAllByRole('button', { name: 'Đóng' }).at(-1)!);
  expect(screen.getByText('Đội trưởng')).toBeVisible();
  fireEvent.click(screen.getAllByTitle('Sửa thông tin')[0]);
  expect(selectedValue(within(screen.getByRole('dialog')).getByLabelText('Vai trò phần mềm'))).toBe('DRIVER');
  expect(screen.getByLabelText('GPLX')).toHaveValue('GPLX-OLD');
  expect(screen.queryByLabelText('Là đội trưởng quản lý')).toBeNull();
  fireEvent.change(screen.getByLabelText('SĐT'), { target: { value: '0900000000' } });
  fireEvent.submit(document.getElementById('employee-form')!);
  await waitFor(() => expect(apiService.updateEmployee).toHaveBeenCalledWith(2, { phone: '0900000000', expectedUpdatedAt: undefined }));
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
    excludedPersonnel: 2, reviews: [], counts: { employees: counts, companies: counts, departments: counts } };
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
  expect(screen.getByText(/Tìm thấy 1 hồ sơ trong phạm vi đang bật.*2 hồ sơ ngoài/)).toBeVisible();
  expect(employeeHrmApi.apply).not.toHaveBeenCalled();
  fireEvent.click(confirm);
  await waitFor(() => expect(employeeHrmApi.apply).toHaveBeenCalledWith('test-id'));
  await waitFor(() => expect(employeeHrmApi.directory).toHaveBeenCalledTimes(2));
});

it('shows all HRM employees for a re-enabled title and restores linked employees in the directory', async () => {
  let enabled = false;
  const title = { id: 'tài xế', name: 'Tài xế', total: 2 };
  vi.mocked(employeeHrmApi.directory).mockImplementation(async () => ({
    companies: [], departments: [], titles: [{ ...title, enabled, visible: enabled ? 2 : 0 }], links: [
    { employeeId: 2, companyId: null, departmentId: null, positionEnabled: enabled },
  ] }));
  vi.mocked(employeeHrmApi.setTitle).mockImplementation(async (_, next) => ({ enabled: enabled = next }));
  vi.mocked(employeeHrmApi.titleEmployees).mockResolvedValue([
    { id: '1', code: 'TX-02', fullName: 'Nhân viên tài xế', position: title.name, status: 'Đang làm việc' },
    { id: '2', code: 'TX-03', fullName: 'Tài xế chưa đồng bộ', position: title.name, status: 'Đang làm việc' },
  ]);
  show();
  await screen.findByText('Nhân viên quản lý');
  expect(screen.queryByText('Nhân viên tài xế')).toBeNull();
  for (const name of ['Chức danh', 'Pháp nhân', 'Phòng ban', 'Nhân sự', 'Chức danh']) {
    fireEvent.click(screen.getByRole('button', { name }));
  }
  expect(employeeHrmApi.directory).toHaveBeenCalledTimes(1);
  expect(employeeHrmApi.preview).not.toHaveBeenCalled();
  const titleSwitch = await screen.findByRole('switch', { name: 'Hoạt động chức danh Tài xế' });
  const titleRow = within(titleSwitch.closest('tr')!);
  expect(titleRow.getAllByRole('button')).toHaveLength(1);
  expect(titleRow.getByRole('button', { name: 'Xem nhân sự Tài xế' })).toBeDisabled();
  fireEvent.click(titleSwitch);
  const dialog = await screen.findByRole('dialog', { name: title.name });
  expect(await within(dialog).findByText('Tài xế chưa đồng bộ')).toBeVisible();
  expect(within(dialog).getByText('Nhân viên tài xế')).toBeVisible();
  fireEvent.click(within(dialog).getAllByRole('button', { name: 'Đóng' })[0]);
  fireEvent.click(screen.getByRole('button', { name: 'Nhân sự' }));
  expect(await screen.findByText('Nhân viên tài xế')).toBeVisible();
  expect(apiService.getEmployees).toHaveBeenCalledTimes(1);
  expect(employeeHrmApi.preview).not.toHaveBeenCalled();
});

it('persists department and employee switches and keeps the HRM employment status visible', async () => {
  let departmentEnabled = true;
  let employeeEnabled = true;
  vi.mocked(employeeHrmApi.directory).mockImplementation(async () => ({
    companies: [], departments: [{ id: 'dept1', name: 'Phòng Cơ giới', code: 'CG', enabled: departmentEnabled, createdAt: '', updatedAt: '' }],
    links: [{ employeeId: 1, companyId: null, departmentId: 'dept1', departmentEnabled }],
    employeeSettings: [{ employeeId: 1, enabled: employeeEnabled }],
  }));
  vi.mocked(employeeHrmApi.setDepartment).mockImplementation(async (_, next) => ({ enabled: departmentEnabled = next }));
  vi.mocked(employeeHrmApi.setEmployee).mockImplementation(async (_, next) => ({ enabled: employeeEnabled = next }));
  show();
  const employeeSwitch = await screen.findByRole('switch', { name: 'Hoạt động nhân sự Nhân viên quản lý' });
  await waitFor(() => expect(employeeSwitch).toBeEnabled());
  fireEvent.click(employeeSwitch);
  await waitFor(() => expect(employeeSwitch).not.toBeChecked());
  expect(within(employeeSwitch.closest('tr')!).getByText('Đang làm việc')).toBeVisible();
  expect(employeeHrmApi.setEmployee).toHaveBeenCalledWith(1, false);
  fireEvent.click(screen.getByRole('button', { name: 'Phòng ban' }));
  const departmentSwitch = await screen.findByRole('switch', { name: 'Hoạt động phòng ban Phòng Cơ giới' });
  fireEvent.click(departmentSwitch);
  await waitFor(() => expect(screen.getByRole('switch', { name: 'Hoạt động phòng ban Phòng Cơ giới' })).not.toBeChecked());
  expect(employeeHrmApi.setDepartment).toHaveBeenCalledWith('dept1', false);
  fireEvent.click(screen.getByRole('button', { name: 'Nhân sự' }));
  await screen.findByText('Nhân viên tài xế');
  expect(screen.queryByText('Nhân viên quản lý')).toBeNull();
});

it('shows saved and HRM-only companies and filters linked employees when an Admin turns a company off', async () => {
  let enabled = true;
  vi.mocked(employeeHrmApi.directory).mockImplementation(async () => ({
    companies: [{ id: 3, code: 'FLEET-COMPANY', name: 'Pháp nhân Fleet', enabled, hrmConnected: true },
      { id: 'hrm:HRM-COMPANY', code: 'HRM-COMPANY', name: 'Pháp nhân nguồn HRM', hrmConnected: false }],
    departments: [], links: [{ employeeId: 1, companyId: 3, departmentId: null, companyEnabled: enabled }],
  }));
  vi.mocked(employeeHrmApi.setCompany).mockImplementation(async (_, next) => ({ enabled: enabled = next }));
  show();
  expect(await screen.findByText('Nhân viên quản lý')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Pháp nhân' }));
  expect(await screen.findByText('Pháp nhân nguồn HRM')).toBeVisible();
  const switchName = 'Hoạt động pháp nhân Pháp nhân Fleet';
  fireEvent.click(screen.getByRole('switch', { name: switchName }));
  await waitFor(() => expect(screen.getByRole('switch', { name: switchName })).not.toBeChecked());
  expect(employeeHrmApi.setCompany).toHaveBeenCalledWith('FLEET-COMPANY', false);
  fireEvent.click(screen.getByRole('button', { name: 'Nhân sự' }));
  expect(screen.queryByText('Nhân viên quản lý')).toBeNull();
  expect(screen.getByText('Nhân viên tài xế')).toBeVisible();
});

it('keeps the edited phone in view and blocks a second save after a stale profile conflict', async () => {
  const updatedAt = '2026-12-02T01:00:00.000Z';
  vi.mocked(apiService.getEmployees).mockResolvedValue([{ ...employees[1], updatedAt }] as any);
  vi.mocked(apiService.updateEmployee).mockRejectedValueOnce({ response: { status: 409 } });
  show();
  await screen.findByText('Nhân viên tài xế');
  fireEvent.click(screen.getAllByTitle('Sửa thông tin')[0]);
  const dialog = within(screen.getByRole('dialog'));
  const phone = dialog.getByLabelText('SĐT');
  fireEvent.change(phone, { target: { value: '0900000000' } });
  fireEvent.submit(document.getElementById('employee-form')!);
  expect(await dialog.findByRole('alert')).toHaveTextContent('Hồ sơ đã thay đổi');
  expect(phone).toHaveValue('0900000000');
  expect(dialog.getByRole('button', { name: 'Lưu nhân viên' })).toBeDisabled();
  expect(apiService.updateEmployee).toHaveBeenCalledWith(2, { phone: '0900000000', expectedUpdatedAt: updatedAt });
});

it('edits a single software role independently of the locked HRM title and code', async () => {
  vi.mocked(apiService.getEmployees).mockResolvedValue([{ ...employees[0], softwareRole: 'A04', hrmSourceId: 'hrm-source', position: 'Trưởng phòng Cơ khí', updatedAt: '2026-12-01T00:00:00.000Z' }] as any);
  show(); await screen.findByText(employees[0].fullName);
  expect(employeeHrmApi.preview).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Đối chiếu tên HRM' })).toBeNull();
  fireEvent.click(screen.getAllByTitle('Sửa thông tin')[0]);
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByLabelText('Mã nhân viên')).toHaveAttribute('readonly');
  expect(dialog.getByLabelText('Chức danh HRM')).toHaveAttribute('readonly');
  chooseSelect(dialog.getByLabelText('Vai trò phần mềm'), 'A03');
  fireEvent.submit(document.getElementById('employee-form')!);
  await waitFor(() => expect(apiService.updateEmployee).toHaveBeenCalledWith(1, { softwareRole: 'A03', expectedUpdatedAt: '2026-12-01T00:00:00.000Z' }));
});
