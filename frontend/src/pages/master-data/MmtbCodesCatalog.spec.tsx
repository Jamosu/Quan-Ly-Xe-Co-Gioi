import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { FleetReferenceCatalogPage } from './FleetReferenceCatalogPage';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

it('manages common codes with zero defaults and keeps the required ending columns in both views', async () => {
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', role: 'SUPER_ADMIN' } as never });
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [{ id: 'prefix', type: 'MMTB_CODE', code: 'CHT-MĐA', name: 'Máy đào', status: 'HOAT_DONG', metadataJson: { defaultFuelQuotaRate: 0, defaultFuelQuotaUnit: 'L_PER_HOUR' } }] } });
  vi.mocked(apiClient.put).mockResolvedValue({});
  render(<MemoryRouter><FleetReferenceCatalogPage type="MMTB_CODE" /></MemoryRouter>);
  await screen.findByText('CHT-MĐA');
  expect(screen.getByText('0 Lít/giờ (L/h)')).toBeVisible();
  for (const view of ['Cột chính', 'Hiện tất cả']) {
    fireEvent.click(screen.getByRole('tab', { name: view }));
    const headers = screen.getAllByRole('columnheader').map(cell => cell.textContent);
    expect(headers.slice(-3)).toEqual(['Trạng thái', 'User', 'Tác vụ']);
    expect(screen.getByTitle('Xóa triệt để danh mục')).toBeVisible();
  }
  fireEvent.click(screen.getByTitle('Chỉnh sửa'));
  expect(screen.getByLabelText('Mã *')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Định mức nhiên liệu chung'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu danh mục' }));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/catalogs/prefix', expect.objectContaining({ id: 'prefix', code: 'CHT-MĐA', metadataJson: { defaultFuelQuotaRate: null, defaultFuelQuotaUnit: 'L_PER_HOUR' } })));
  expect(apiClient.post).not.toHaveBeenCalled();
});

it('shows failed loading and prevents edits without catalog permission', async () => {
  useAppStore.setState({ currentUser: { id: 2, username: 'manager', role: 'FARM_MANAGER' } as never });
  vi.mocked(apiClient.get).mockRejectedValue(new Error('offline'));
  render(<MemoryRouter><FleetReferenceCatalogPage type="MMTB_CODE" /></MemoryRouter>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được danh mục');
  expect(screen.queryByRole('button', { name: 'Thêm danh mục' })).toBeNull();
});
