import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FleetWorkCatalogPage } from './FleetWorkCatalogPage';
import { apiClient } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
const job = { id: 'cv1', code: 'CV01', name: 'Cày đất', type: 'DISPATCH_JOB_ITEM', parentCode: 'NN', parentName: 'Nông nghiệp', description: 'Cày đất phục vụ sản xuất', status: 'HOAT_DONG', metadataJson: { usage: 'WORK', targetUnit: 'ha', sourceName: 'internal-source.xlsx', sourceRow: 7, nameEn: 'Tilling', nameEnSource: 'GOOGLE_TRANSLATE' } };
beforeEach(() => {
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN' } });
  usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens: [], actions: {} } });
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { groups: [{ id: 'nn', code: 'NN', name: 'Nông nghiệp', status: 'HOAT_DONG' }], jobs: [job] } } });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const show = () => render(<MemoryRouter initialEntries={['/danh-muc/cong-viec']}><FleetWorkCatalogPage /></MemoryRouter>);

it('exposes a separate rest tab with default duration, audit columns and focused editing of each work item', async () => {
  show(); await screen.findByText('CV01');
  fireEvent.click(screen.getByRole('button', { name: 'Giờ không làm việc' }));
  expect(screen.getByText(/Thời gian không làm việc mặc định: nghỉ trưa 2 tiếng/)).toBeVisible();
  expect(screen.getByRole('cell', { name: '11:00' })).toBeVisible();
  expect(screen.getByRole('cell', { name: '13:00' })).toBeVisible();
  expect(screen.getByRole('cell', { name: '2 giờ' })).toBeVisible();
  expect(screen.getAllByRole('columnheader').slice(-3).map(item => item.textContent)).toEqual(['Trạng thái', 'User', 'Tác vụ']);
  expect(screen.queryByTitle('Xóa')).toBeNull();
  fireEvent.click(screen.getByTitle('Chỉnh sửa'));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.queryByLabelText('Tên *')).toBeNull();
  fireEvent.change(dialog.getByLabelText('Giờ nghỉ kết thúc'), { target: { value: '12:30' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu giờ nghỉ' }));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/catalogs/work/cv1', expect.objectContaining({ code: 'CV01', name: job.name, restStartTime: '11:00', restEndTime: '12:30' })));
});

it('defaults each job to a two-hour lunch window and saves a changed window through the existing catalog API', async () => {
  show(); await screen.findByText('CV01');
  fireEvent.click(screen.getByTitle('Chỉnh sửa'));
  expect(screen.getByLabelText('Giờ nghỉ bắt đầu')).toHaveValue('11:00');
  expect(screen.getByLabelText('Giờ nghỉ kết thúc')).toHaveValue('13:00');
  fireEvent.change(screen.getByLabelText('Giờ nghỉ bắt đầu'), { target: { value: '11:30' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/catalogs/work/cv1', expect.objectContaining({ restStartTime: '11:30', restEndTime: '13:00' })));
});

it('loads shared work items and preserves the mandatory ending columns in both table views', async () => {
  show();
  await screen.findByText('CV01');
  expect(apiClient.get).toHaveBeenCalledWith('/catalogs/work');
  for (const view of ['Cột chính', 'Hiện tất cả']) {
    fireEvent.click(screen.getByRole('tab', { name: view }));
    const headers = screen.getAllByRole('columnheader').map(h => h.textContent || '');
    expect(headers).toContain('ĐVT');
    expect(headers.at(-3)).toContain('Trạng thái');
    expect(headers.at(-2)).toContain('User');
    expect(headers.at(-1)).toContain('Tác vụ');
    expect(screen.getByTitle('Xem chi tiết')).toBeInTheDocument();
    expect(screen.getByTitle('Chỉnh sửa')).toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /Thông tin bổ sung/i }) !== null).toBe(view === 'Hiện tất cả');
    expect(screen.queryByText(/Nguồn:|internal-source.xlsx|MCV dòng/)).toBeNull();
  }
  expect(screen.getByText('Ghi chú: Cày đất phục vụ sản xuất')).toBeInTheDocument();
  fireEvent.click(screen.getByTitle('Xem chi tiết'));
  expect(screen.getByLabelText('Mã *')).toHaveValue('CV01');
  expect(screen.getByLabelText('Tên *')).toHaveValue('Cày đất');
  expect(screen.getByLabelText('Tên tiếng Anh', { exact: true })).toHaveValue('Tilling');
  expect(screen.getAllByText('Google Dịch · Nháp').length).toBeGreaterThan(0);
  expect(screen.getByLabelText('Ghi chú')).toHaveValue(job.description);
  expect(screen.queryByText(/Nguồn:|internal-source.xlsx|MCV dòng/)).toBeNull();
});

it('creates production work through the shared API and retains its unit of measurement', async () => {
  show(); await screen.findByText('CV01');
  fireEvent.click(screen.getByRole('button', { name: 'Thêm danh mục' }));
  fireEvent.change(screen.getByLabelText('Mã *'), { target: { value: 'CV02' } });
  fireEvent.change(screen.getByLabelText('Tên *'), { target: { value: 'Xới đất' } });
  fireEvent.change(screen.getByLabelText('ĐVT'), { target: { value: 'ha' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/catalogs/work', expect.objectContaining({ code: 'CV02', name: 'Xới đất', usage: 'WORK', targetUnit: 'ha' })));
});

it('saves English and Khmer names without changing the work code, ID or usage', async () => {
  show(); await screen.findByText('CV01');
  fireEvent.click(screen.getByTitle('Chỉnh sửa'));
  fireEvent.change(screen.getByLabelText('Tên tiếng Anh', { exact: true }), { target: { value: 'Plough the field' } });
  fireEvent.change(screen.getByLabelText('Tên tiếng Khmer', { exact: true }), { target: { value: 'ភ្ជួរដី' } });
  expect(screen.getByLabelText('Mã *')).toHaveAttribute('readonly');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/catalogs/work/cv1', expect.objectContaining({
    code: 'CV01', name: 'Cày đất', usage: 'WORK', targetUnit: 'ha', nameEn: 'Plough the field', nameKm: 'ភ្ជួរដី',
  })));
});

it('keeps failed saves open and read-only accounts cannot create or edit', async () => {
  vi.mocked(apiClient.put).mockRejectedValue(new Error('Unavailable'));
  show(); await screen.findByText('CV01'); fireEvent.click(screen.getByTitle('Chỉnh sửa'));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await screen.findByRole('alert');
  expect(screen.getByRole('button', { name: 'Lưu danh mục' })).toBeInTheDocument();
  cleanup();
  useAppStore.setState({ currentUser: { id: 2, username: 'viewer', fullName: 'Viewer', role: 'FARM_MANAGER', permissionGroupId: 3 } });
  usePermissions.setState({ userId: '2', access: { groupId: 3, isActive: true, permissions: { catalogs: ['view'] }, screens: [], actions: {} } });
  show(); await screen.findByText('CV01');
  expect(screen.queryByRole('button', { name: 'Thêm danh mục' })).toBeNull();
  expect(screen.queryByTitle('Chỉnh sửa')).toBeNull();
});

it('shows a load failure rather than a successful empty catalog', async () => {
  vi.mocked(apiClient.get).mockRejectedValue(new Error('Unavailable'));
  show(); await screen.findByRole('alert');
  expect(screen.queryByRole('table')).toBeNull();
});



it('liệt kê đơn vị tính đang dùng trong công việc', async () => {
  show(); await screen.findByText('CV01');
  fireEvent.click(screen.getByRole('button', { name: 'Đơn vị tính' }));
  expect(screen.getByRole('columnheader', { name: 'Đơn vị tính' })).toBeInTheDocument();
  expect(screen.getByText('Ha')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Thêm danh mục' })).toBeNull();
});
it('creates a unit before any work uses it and reloads the saved catalog', async () => {
  const unit = { id: 'unit', type: 'WORK_UNIT', name: 'Bao', status: 'HOAT_DONG' };
  vi.mocked(apiClient.post).mockResolvedValueOnce({ data: { data: unit } });
  show(); await screen.findByText('CV01'); fireEvent.click(screen.getByRole('button', { name: 'Đơn vị tính' }));
  fireEvent.click(screen.getByRole('button', { name: 'Tạo đơn vị tính' }));
  fireEvent.change(screen.getByLabelText('Tên đơn vị tính'), { target: { value: 'bao' } });
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { groups: [], jobs: [job], units: [unit] } } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu đơn vị tính' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/catalogs/work/units', { unit: 'bao' }));
  const row = await screen.findByRole('row', { name: /Bao.*0/ });
  expect(within(row).getByTitle('Chỉnh sửa')).toBeEnabled();
  expect(apiClient.put).not.toHaveBeenCalled();
});
it('allows unit creation with create permission only and retains a rejected name for correction', async () => {
  useAppStore.setState({ currentUser: { id: 2, username: 'creator', role: 'FARM_MANAGER', permissionGroupId: 3 } as any });
  usePermissions.setState({ userId: '2', access: { groupId: 3, isActive: true, permissions: { catalogs: ['view', 'create'], menuCatalogJobs: ['view'] }, screens: [], actions: {} } });
  vi.mocked(apiClient.post).mockRejectedValueOnce(new Error('Đơn vị tính đã tồn tại.'));
  show(); await screen.findByText('CV01'); fireEvent.click(screen.getByRole('button', { name: 'Đơn vị tính' }));
  fireEvent.click(screen.getByRole('button', { name: 'Tạo đơn vị tính' }));
  fireEvent.change(screen.getByLabelText('Tên đơn vị tính'), { target: { value: 'Ha' } });
  expect(screen.getByRole('button', { name: 'Lưu đơn vị tính' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu đơn vị tính' }));
  await screen.findByRole('alert'); expect(screen.getByLabelText('Tên đơn vị tính')).toHaveValue('Ha');
});

it('groups approved case aliases and keeps status/user/actions in both unit views', async () => {
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { groups: [], jobs: [job, { ...job, id: 'cv2', code: 'CV02', metadataJson: { ...job.metadataJson, targetUnit: 'Ha' } }] } } });
  show(); await screen.findByText('CV01'); fireEvent.click(screen.getByRole('button', { name: 'Đơn vị tính' }));
  expect(screen.getAllByText('Ha')).toHaveLength(1);
  const row = screen.getByRole('row', { name: /Ha.*2/ });
  expect(within(row).getByTitle('Chỉnh sửa')).toBeEnabled();
  expect(within(row).getByTitle('Xóa')).toBeEnabled();
  for (const view of ['Cột chính', 'Hiện tất cả']) {
    fireEvent.click(screen.getByRole('tab', { name: view }));
    expect(screen.getAllByRole('columnheader').slice(-3).map(el => el.textContent?.trim())).toEqual(['Trạng thái', 'User', 'Tác vụ']);
  }
});
it('renames a unit through the bulk API and keeps a failed edit open', async () => {
  vi.mocked(apiClient.put).mockRejectedValueOnce(new Error('Công việc vừa thay đổi.'));
  show(); await screen.findByText('CV01'); fireEvent.click(screen.getByRole('button', { name: 'Đơn vị tính' }));
  fireEvent.click(screen.getByTitle('Chỉnh sửa'));
  fireEvent.change(screen.getByLabelText('Tên đơn vị tính mới'), { target: { value: 'km' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu đơn vị tính' }));
  await screen.findByRole('alert');
  expect(apiClient.put).toHaveBeenCalledWith('/catalogs/work/units', { unit: 'Ha', targetUnit: 'km' });
  expect(screen.getByRole('dialog', { name: 'Sửa đơn vị tính' })).toBeVisible();
  vi.mocked(apiClient.put).mockResolvedValueOnce({ data: { data: { updatedCount: 1 } } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu đơn vị tính' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
it('requires a concrete confirmation before removing a unit from jobs', async () => {
  vi.mocked(apiClient.delete).mockResolvedValueOnce({ data: { data: { updatedCount: 1 } } });
  show(); await screen.findByText('CV01'); fireEvent.click(screen.getByRole('button', { name: 'Đơn vị tính' }));
  fireEvent.click(screen.getByTitle('Xóa'));
  expect(apiClient.delete).not.toHaveBeenCalled();
  expect(screen.getByText(/Ô ĐVT của các công việc này sẽ để trống/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận xóa đơn vị tính' }));
  await waitFor(() => expect(apiClient.delete).toHaveBeenCalledWith('/catalogs/work/units', { data: { unit: 'Ha' } }));
});
it('does not allow a viewer to edit or remove units', async () => {
  useAppStore.setState({ currentUser: { id: 2, username: 'viewer', fullName: 'Viewer', role: 'FARM_MANAGER', permissionGroupId: 3 } });
  usePermissions.setState({ userId: '2', access: { groupId: 3, isActive: true, permissions: { catalogs: ['view'], menuCatalogJobs: ['view'] }, screens: [], actions: {} } });
  show(); await screen.findByText('CV01'); fireEvent.click(screen.getByRole('button', { name: 'Đơn vị tính' }));
  expect(screen.queryByTitle('Chỉnh sửa')).toBeNull();
  expect(screen.queryByTitle('Xóa')).toBeNull();
  expect(screen.getByTitle('Xem chi tiết')).toBeEnabled();
});
