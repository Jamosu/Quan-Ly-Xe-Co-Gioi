import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FleetReferenceCatalogPage } from './FleetReferenceCatalogPage';
import { apiClient } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), post: vi.fn().mockResolvedValue({}), put: vi.fn().mockResolvedValue({}) } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const source = [
  { id: 'o', code: 'O', type: 'ASSET_OWNERSHIP', name: 'KLH', status: 'HOAT_DONG' },
  { id: 'c', code: 'C', type: 'CONTRACT_STATUS', name: 'Loại biên', status: 'HOAT_DONG' },
  { id: 'r', code: 'R', type: 'ASSET_OWNERSHIP', name: 'THUÊ', status: 'HOAT_DONG' },
  { id: 'unknown', code: 'U', type: 'CONTRACT_STATUS', name: 'Không dùng', status: 'HOAT_DONG' },
  { id: 'bad', code: 'B', type: 'PURCHASE_CONDITION', name: 'ATT-A23-0034', status: 'HOAT_DONG' },
];
const show = () => { useAppStore.setState({ currentUser: { id: 1, role: 'SUPER_ADMIN', code: 'ADMIN', username: 'admin' } as any }); return render(<MemoryRouter><FleetReferenceCatalogPage type="ASSET_OWNERSHIP" /></MemoryRouter>); };

it('shows exactly three ownership values without querying purchase conditions or displaying garbage', async () => {
  vi.mocked(apiClient.get).mockImplementation(async (_url, config: { params?: { type?: string } }) => ({ data: { data: source.filter(row => row.type === config?.params?.type) } }));
  show();
  await screen.findByRole('cell', { name: 'THUÊ' });
  expect(screen.getByRole('heading', { name: 'Sở hữu & tình trạng', level: 1 })).toBeVisible();
  expect(screen.getAllByRole('row')).toHaveLength(4);
  expect(screen.queryByText('ATT-A23-0034')).toBeNull();
  expect(screen.queryByText('Không dùng')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Thêm danh mục' })).toBeNull();
  expect(vi.mocked(apiClient.get).mock.calls.some(([, config]) => (config?.params as { type?: string })?.type === 'PURCHASE_CONDITION')).toBe(false);
  fireEvent.click(within(screen.getByRole('row', { name: /KLH/ })).getByTitle('Chỉnh sửa'));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByLabelText('Tên *')).toBeDisabled();
  fireEvent.change(dialog.getByLabelText('Mô tả'), { target: { value: 'Thông tin sở hữu' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu danh mục' }));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/catalogs/o', expect.objectContaining({ id: 'o', type: 'ASSET_OWNERSHIP', name: 'KLH' })));
});

it('reports a failed reception source instead of displaying a misleading partial catalog', async () => {
  vi.mocked(apiClient.get).mockImplementation(async (_url, config: { params?: { type?: string } }) => {
    if (config?.params?.type === 'CONTRACT_STATUS') throw new Error('unavailable');
    return { data: { data: source.filter(row => row.type === config?.params?.type) } };
  });
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được danh mục');
  expect(screen.queryByRole('cell', { name: 'KLH' })).toBeNull();
});
