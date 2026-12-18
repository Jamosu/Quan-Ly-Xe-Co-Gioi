import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

it('loads shared work items and preserves the mandatory ending columns in both table views', async () => {
  show();
  await screen.findByText('CV01');
  expect(apiClient.get).toHaveBeenCalledWith('/catalogs/work');
  for (const view of ['Cột chính', 'Hiện tất cả']) {
    fireEvent.click(screen.getByRole('tab', { name: view }));
    const headers = screen.getAllByRole('columnheader').map(h => h.textContent || '');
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

