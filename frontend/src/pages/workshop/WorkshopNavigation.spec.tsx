import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Sidebar } from '../../layouts/Sidebar';
import { WorkshopNavigation } from '../../components/workshop/WorkshopNavigation';
import { WorkshopRequestsPage } from './WorkshopRequestsPage';
import { InspectionInsurancePage } from './InspectionInsurancePage';
import { apiClient } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';
import { inspectionDaysRemaining, inspectionStatus } from './inspectionStatus';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), patch: vi.fn(), post: vi.fn() } }));
beforeEach(() => { useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN' }, isSidebarCollapsed: false, selectedKLH: 'ALL' }); });
beforeEach(() => { usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens: [], actions: {} } }); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const assets = [
  { id: 1, code: 'XE-01', plate: '70C-01', name: 'Xe quá hạn', inspectionExpiryDate: '2020-01-01' },
  { id: 2, code: 'XE-02', plate: '70C-02', name: 'Xe còn hạn', inspectionDate: '2026-01-01', inspectionExpiryDate: '2099-01-01' },
  { id: 3, code: 'XE-03', name: 'Xe chưa có hạn' },
];
const openInspection = (path = '/xuong-btsc/dang-kiem?section=expiry') => {
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { items: assets } } });
  return render(<MemoryRouter initialEntries={[path]}><InspectionInsurancePage /></MemoryRouter>);
};

it('shows a single read-only repair and maintenance link next to inspection', () => {
  render(<MemoryRouter initialEntries={['/xuong-btsc/dang-kiem']}><Sidebar /></MemoryRouter>);
  const nav = screen.getByRole('navigation');
  expect(within(nav).getByRole('link', { name: 'Sửa chữa & bảo dưỡng' }).getAttribute('href')).toBe('/xuong-btsc/theo-doi');
  expect(within(nav).queryByRole('link', { name: /^Bảo dưỡng$/ })).toBeNull();
  expect(within(nav).queryByRole('link', { name: /^Sửa chữa$/ })).toBeNull();
  expect(within(nav).getByRole('link', { name: 'Đăng kiểm' }).getAttribute('href')).toBe('/xuong-btsc/dang-kiem');
  expect(screen.queryByRole('button', { name: 'Xe/MMTB hư hỏng' })).toBeNull();
});

it.each([
  ['repair', 'Tiếp nhận báo hỏng', '/xuong-btsc/tai-san-hu-hong'],
  ['maintenance', 'Tiếp nhận bảo dưỡng', '/xuong-btsc/ke-hoach'],
  ['inspection', 'Tiếp nhận kiểm định', '/xuong-btsc/dang-kiem?section=intake'],
] as const)('keeps an intake tab for %s', (domain, label, path) => {
  render(<MemoryRouter><WorkshopNavigation domain={domain} /></MemoryRouter>);
  expect(screen.getByRole('link', { name: label }).getAttribute('href')).toBe(path);
  expect(screen.getByRole('link', { name: 'Theo dõi & lịch sử' })).toBeTruthy();
});


it('opens the expiry table first and preserves inspection status groups when switching to Kanban', async () => {
  openInspection();
  await screen.findByText('70C-01');
  expect(screen.getByRole('button', { name: 'Danh sách' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('table')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Kanban' }));
  expect(within(screen.getByRole('region', { name: 'Tới hạn / Quá hạn' })).getByText('70C-01')).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'Còn hạn' })).getByText('70C-02')).toBeTruthy();
  expect(within(screen.getByRole('region', { name: 'Chưa có thời hạn' })).getByText('XE-03')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Danh sách' }));
  expect(screen.getByRole('table')).toBeTruthy();
});

it('attaches a compatible inspection type and dates from the workshop table', async () => {
  openInspection();
  vi.mocked(apiClient.get).mockImplementation(async (path) => ({ data: { data: path === '/vehicles'
    ? { items: assets }
    : [
        { id: 'type-1', name: 'Kiểm định định kỳ', status: 'HOAT_DONG' },
        { id: 'type-2', name: 'Sai nhóm', status: 'HOAT_DONG', metadataJson: { assetGroups: ['XE_THUONG_MAI'] } },
        { id: 'type-3', name: 'Ngừng sử dụng', status: 'TAM_DUNG' },
      ] } }));
  vi.mocked(apiClient.patch).mockResolvedValue({ data: { data: { id: 3, catalogAttributes: { inspectionTypeId: 'type-1' }, inspectionDate: '2026-12-02', inspectionExpiryDate: '2027-12-02' } } });
  const row = within((await screen.findByText('XE-03')).closest('tr')!);
  fireEvent.click(row.getByRole('button', { name: 'Gắn đăng kiểm' }));
  const dialog = within(screen.getByRole('dialog'));
  await waitFor(() => expect(dialog.getByRole('combobox', { name: 'Loại đăng kiểm / kiểm định' })).toBeEnabled());
  const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, left: 0, top: 0, right: 240, bottom: 32, width: 240, height: 32, toJSON: () => ({}),
  });
  fireEvent.click(dialog.getByRole('combobox', { name: 'Loại đăng kiểm / kiểm định' }));
  expect(screen.queryByRole('option', { name: 'Sai nhóm' })).toBeNull();
  expect(screen.queryByRole('option', { name: 'Ngừng sử dụng' })).toBeNull();
  fireEvent.click(screen.getByRole('option', { name: 'Kiểm định định kỳ' }));
  bounds.mockRestore();
  fireEvent.change(dialog.getByLabelText('Ngày kiểm định'), { target: { value: '2026-12-02' } });
  fireEvent.change(dialog.getByLabelText('Hạn kiểm định'), { target: { value: '2026-12-01' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu đăng kiểm' }));
  expect(dialog.getByRole('alert')).toHaveTextContent('Hạn kiểm định phải sau ngày kiểm định');
  expect(apiClient.patch).not.toHaveBeenCalled();
  fireEvent.change(dialog.getByLabelText('Hạn kiểm định'), { target: { value: '2027-12-02' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu đăng kiểm' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(apiClient.patch).toHaveBeenCalledWith('/vehicles/3/inspection', {
    inspectionTypeId: 'type-1', inspectionDate: '2026-12-02', inspectionExpiryDate: '2027-12-02',
  });
  expect(row.getByRole('button', { name: 'Cập nhật đăng kiểm' })).toBeVisible();
});

it('saves an inspection document as a company link and opens it from the record', async () => {
  const link = 'https://files.company.test/share/inspection-proof?view=1';
  openInspection();
  vi.mocked(apiClient.get).mockImplementation(async (path) => ({ data: { data: path === '/vehicles' ? { items: assets } : [] } }));
  vi.mocked(apiClient.patch).mockResolvedValueOnce({ data: { data: { id: 3, catalogAttributes: { inspectionDocumentUrl: link } } } });
  const row = within((await screen.findByText('XE-03')).closest('tr')!);
  fireEvent.click(row.getByRole('button', { name: 'Gắn đăng kiểm' }));
  const dialogEl = screen.getByRole('dialog');
  const dialog = within(dialogEl);
  const url = dialog.getByLabelText('Liên kết HTTPS của chứng từ');
  const save = dialog.getByRole('button', { name: 'Lưu đăng kiểm' });
  expect(dialogEl.querySelector('input[type="file"]')).toBeNull();
  fireEvent.change(url, { target: { value: 'https://drive.google.com.example.test/document' } });
  fireEvent.click(save);
  expect(dialog.getByRole('alert')).toHaveTextContent('Dán liên kết HTTPS');
  expect(apiClient.patch).not.toHaveBeenCalled();

  fireEvent.change(url, { target: { value: link } });
  expect(dialog.getByRole('link', { name: 'Mở chứng từ' })).toHaveAttribute('href', link);
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(apiClient.patch).toHaveBeenCalledWith('/vehicles/3/inspection', { inspectionDocumentUrl: link });

  fireEvent.click(row.getByRole('button', { name: 'XE-03' }));
  expect(screen.getByRole('link', { name: 'Mở chứng từ' })).toHaveAttribute('href', link);
});

it('shows inspection details without write controls for a group granted view only', async () => {
  useAppStore.setState({ currentUser: { id: 2, username: 'viewer', fullName: 'Viewer', role: 'FARM_MANAGER', permissionGroupId: 4 } });
  usePermissions.setState({ userId: '2', access: { groupId: 4, isActive: true, permissions: { inspection: ['view'] }, screens: [], actions: {} } });
  openInspection();
  fireEvent.click(await screen.findByText('70C-02'));
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(screen.queryByRole('button', { name: /Gắn đăng kiểm|Cập nhật đăng kiểm/ })).toBeNull();
  expect(apiClient.patch).not.toHaveBeenCalled();
});

it('keeps write controls hidden from a viewer and shows load failures', async () => {
  useAppStore.setState({ currentUser: { id: 2, username: 'driver', fullName: 'Driver', role: 'DRIVER' } });
  vi.mocked(apiClient.get).mockRejectedValue(new Error('offline'));
  render(<MemoryRouter initialEntries={['/xuong-btsc/dang-kiem?section=expiry']}><InspectionInsurancePage /></MemoryRouter>);
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Gắn đăng kiểm|Cập nhật đăng kiểm/ })).toBeNull();
});

it('fetches subsequent pages so the board includes all scoped assets', async () => {
  vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { data: { items: [assets[0]], pagination: { totalPages: 2 } } } }).mockResolvedValueOnce({ data: { data: { items: [assets[1]], pagination: { totalPages: 2 } } } });
  render(<MemoryRouter initialEntries={['/xuong-btsc/dang-kiem?section=expiry']}><InspectionInsurancePage /></MemoryRouter>);
  await screen.findByText('70C-02');
  expect(apiClient.get).toHaveBeenCalledTimes(2);
});

it('keeps a large board responsive while searching all loaded records', async () => {
  const many = Array.from({ length: 35 }, (_, id) => ({ id, code: `ASSET-${id}`, name: `Asset ${id}` }));
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { items: many } } });
  render(<MemoryRouter initialEntries={['/xuong-btsc/dang-kiem?section=expiry&view=kanban']}><InspectionInsurancePage /></MemoryRouter>);
  await screen.findByText('ASSET-0');
  expect(screen.queryByText('ASSET-34')).toBeNull();
  fireEvent.change(screen.getByLabelText('Tìm hồ sơ kiểm định'), { target: { value: 'ASSET-34' } });
  expect(screen.getByText('ASSET-34')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Tìm hồ sơ kiểm định'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Hiển thị thêm hồ sơ' }));
  expect(screen.getByText('ASSET-34')).toBeTruthy();
});

it('classifies expiry day boundaries in Vietnam time and respects the selected viewing window', () => {
  const now = new Date('2026-10-08T17:01:00Z');
  expect(inspectionDaysRemaining('2026-10-09', now)).toBe(0);
  expect(inspectionStatus('2026-10-08', 30, now)).toBe('overdue');
  expect(inspectionStatus('2026-10-09', 30, now)).toBe('overdue');
  expect(inspectionStatus('2026-11-08', 30, now)).toBe('expiring');
  expect(inspectionStatus('2026-11-09', 30, now)).toBe('valid');
  expect(inspectionStatus('2026-11-09', 45, now)).toBe('expiring');
  expect(inspectionStatus(undefined, 30, now)).toBe('unknown');
  expect(inspectionStatus('invalid', 30, now)).toBe('unknown');
});

