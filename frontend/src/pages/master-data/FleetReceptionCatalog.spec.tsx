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
  fireEvent.change(dialog.getByLabelText('Tên *'), { target: { value: 'Khu liên hợp' } });
  fireEvent.change(dialog.getByLabelText('Mã *'), { target: { value: 'SH01' } });
  fireEvent.change(dialog.getByLabelText('Mô tả'), { target: { value: 'Thông tin sở hữu' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu danh mục' }));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/catalogs/o', expect.objectContaining({ id: 'o', type: 'ASSET_OWNERSHIP', code: 'O', name: 'KLH', metadataJson: { displayCode: 'SH01', displayName: 'Khu liên hợp' } })));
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

it('edits the visible meter code, reloads the saved alias and keeps detail mode read-only', async () => {
  const row = { id: 'meter', type: 'METER_STATUS', name: 'Hư/không có', code: 'METER_STATUS_2B3FBF340B9A', status: 'HOAT_DONG' };
  vi.mocked(apiClient.get).mockResolvedValueOnce({ data: [row] }).mockResolvedValueOnce({ data: [{ ...row, metadataJson: { displayCode: 'DH01' } }] });
  useAppStore.setState({ currentUser: { id: 1, role: 'SUPER_ADMIN', username: 'admin' } as any });
  render(<MemoryRouter><FleetReferenceCatalogPage type="METER_STATUS" /></MemoryRouter>);
  await screen.findByText('DH000001');
  fireEvent.click(screen.getByTitle('Chỉnh sửa'));
  const code = screen.getByLabelText('Mã *');
  expect(code).toBeEnabled();
  fireEvent.change(code, { target: { value: 'DH01' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await screen.findByText('DH01');
  expect(apiClient.put).toHaveBeenCalledWith('/catalogs/meter', expect.objectContaining({ code: row.code, metadataJson: { displayCode: 'DH01' } }));
  fireEvent.click(screen.getByTitle('Xem chi tiết'));
  expect(screen.getByLabelText('Mã *')).toHaveValue('DH01');
  expect(screen.getByLabelText('Mã *')).toBeDisabled();
});
