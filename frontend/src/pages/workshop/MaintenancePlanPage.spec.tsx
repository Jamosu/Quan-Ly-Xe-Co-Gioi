import React from 'react';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { MaintenancePlanPage } from './MaintenancePlanPage';
import { apiClient } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
const asset = { id: 20, code: 'NC-20', name: 'Dàn cày', technicalCondition: 'WORN_OUT', totalMachineHours: null, odoKm: null };
const occurrence = { id: 1, implementId: 20, implement: { ...asset, totalMachineHours: 250 }, standard: { metric: 'ENGINE_HOUR' }, milestone: { label: '250 giờ' }, dueMeter: 250, progressPercent: 100, alertTier: 'RED', status: 'DUE' };
beforeEach(() => {
  useAppStore.setState({ selectedKLH: 'ALL', currentUser: { id: 1, role: 'SUPER_ADMIN', username: 'admin', fullName: 'Admin' } });
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/implements' ? { items: [asset] } : { occurrences: [occurrence], pendingMeters: [asset], legacy: [] } } }));
  vi.mocked(apiClient.post).mockResolvedValue({ data: { data: { id: 8 } } });
  vi.mocked(apiClient.patch).mockResolvedValue({ data: {} });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); useAppStore.setState({ currentUser: null }); });
const open = async () => { render(<MemoryRouter><MaintenancePlanPage /></MemoryRouter>); fireEvent.click(await screen.findByRole('button', { name: 'NC-20' })); fireEvent.click(screen.getByText('Chỉ số kỹ thuật / Các kỳ đã cấu hình')); };

it('requires intake notes and retains the configured equipment occurrence when creating a workshop request', async () => {
  await open();
  expect(screen.getByRole('button', { name: 'Tạo phiếu từ kỳ này' })).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: /Nội dung tiếp nhận/ }), { target: { value: 'Kiểm tra chảo bừa hao mòn' } });
  fireEvent.click(screen.getByRole('button', { name: 'Tạo phiếu từ kỳ này' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/maintenance/records', expect.objectContaining({ implementId: 20, occurrenceId: 1, currentHours: 250, issueDescription: 'Kiểm tra chảo bừa hao mòn' })));
});

it('preserves unknown meters instead of writing zero while displaying equipment wear separately', async () => {
  await open();
  expect((screen.getByLabelText('Km') as HTMLInputElement).value).toBe('');
  expect(screen.getAllByText('Chưa có số đo hao mòn').length).toBeGreaterThan(0);
  fireEvent.change(screen.getByLabelText('Giờ máy'), { target: { value: '125.5' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu chỉ số' }));
  await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/maintenance/implements/20/meters', { totalMachineHours: 125.5, odoKm: undefined }));
});

it('keeps meter editing and request creation unavailable to a viewer', async () => {
  useAppStore.setState({ currentUser: { id: 2, role: 'DRIVER', username: 'driver', fullName: 'Driver' } });
  await open();
  expect(screen.queryByRole('button', { name: 'Lưu chỉ số' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Ghi nhận & Tạo phiếu' })).toBeNull();
});

