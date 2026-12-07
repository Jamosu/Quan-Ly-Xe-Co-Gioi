import { chooseSelect, openSelect } from '../../test/selectText';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { WorkshopIntakePage, inspectionIntakeRow, implementIntakeRow } from './WorkshopIntakePage';
import { apiClient } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));
const vehicle = { id: 1, code: 'XE-01', name: 'Xe mẫu', assignedUnitCode: 'XN DP1', unit: 'KOUN_MOM' };
beforeEach(() => {
  useAppStore.setState({ selectedKLH: 'ALL', currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN' } });
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/workshop/candidates' ? { items: [{ type: 'REPAIR', assetType: 'VEHICLE', assetId: 1, asset: vehicle, reason: 'Hư hỏng' }] } : url === '/maintenance/upcoming-schedule' ? { legacy: [{ ...vehicle, hoursSinceLastService: 240, alertTier: 'AMBER' }] } : url === '/implements' ? { items: [] } : { items: [vehicle] } } }));
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });
it.each(['repair', 'maintenance', 'inspection'] as const)('uses the same intake layout and actual unit filter for %s', async domain => {
  render(<MemoryRouter><WorkshopIntakePage domain={domain} /></MemoryRouter>);
  await screen.findByRole('button', { name: 'XE-01' });
  expect(screen.getByRole('region', { name: 'Danh sách tiếp nhận' })).toBeTruthy();
  expect(screen.getByLabelText('Tìm hồ sơ tiếp nhận')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  expect(openSelect(screen.getByLabelText('Đơn vị sử dụng')).getByRole('option', { name: 'XN DP1' })).toBeTruthy();
  expect(screen.getByRole('table').className).toContain('table-fixed');
});
it('separates approaching, due today, expired and missing expiry without fabricating dates', () => {
  const now = new Date('2026-10-09T17:01:00Z');
  expect(inspectionIntakeRow({ ...vehicle, inspectionExpiryDate: '2026-10-17' }, 30, now)).toMatchObject({ tone: 'amber', reference: '17/10/2026 · Còn 7 ngày' });
  expect(inspectionIntakeRow({ ...vehicle, inspectionExpiryDate: '2026-10-10' }, 30, now)).toMatchObject({ tone: 'red', reference: '10/10/2026 · Tới hạn hôm nay' });
  expect(inspectionIntakeRow({ ...vehicle, inspectionExpiryDate: '2026-10-09' }, 30, now).tone).toBe('red');
  expect(inspectionIntakeRow(vehicle, 30, now)).toMatchObject({ tone: 'gray', label: 'Chưa có hạn' });
});
it('uses recorded wear and never infers a percentage or wear from meters', () => {
  expect(implementIntakeRow({ ...vehicle, status: 'BAO_DUONG', totalMachineHours: 9999, odoKm: 9999 })).toMatchObject({ label: 'Bảo dưỡng / Cần bảo dưỡng', content: 'Chưa có số đo hao mòn', tone: 'amber' });
  expect(implementIntakeRow({ ...vehicle, attachmentLogs: [{ endWearMm: 0, detachedAt: '2026-10-09' }] }).content).toBe('Hao mòn ghi nhận: 0 mm');
  expect(implementIntakeRow(vehicle).label).toBe('Chưa xác định');
});
it('requires entered inspection notes, preserves real vehicle id, and shows API duplicate failures', async () => {
  vi.mocked(apiClient.post).mockRejectedValue({ response: { data: { message: 'Xe đã có phiếu kiểm định mở' } } });
  render(<MemoryRouter><WorkshopIntakePage domain="inspection" /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'XE-01' }));
  expect(screen.getByRole('button', { name: 'Ghi nhận & Tạo phiếu' })).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: /Nội dung tiếp nhận/ }), { target: { value: 'Giấy kiểm định sắp hết hạn' } });
  fireEvent.click(screen.getByRole('button', { name: 'Ghi nhận & Tạo phiếu' }));
  await screen.findByText('Xe đã có phiếu kiểm định mở');
  expect(apiClient.post).toHaveBeenCalledWith('/workshop/requests', expect.objectContaining({ type: 'INSPECTION', vehicleId: 1, issueDescription: 'Giấy kiểm định sắp hết hạn' }));
});
it('searches and filters the full data set after subsequent pages load', async () => {
  vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { data: { items: Array.from({ length: 20 }, (_, id) => ({ ...vehicle, id, code: `XE-${id}`, assignedUnitCode: 'XN DP1' })), pagination: { totalPages: 2 } } } }).mockResolvedValueOnce({ data: { data: { items: [{ ...vehicle, id: 21, code: 'LAST', assignedUnitCode: 'XN DP2' }], pagination: { totalPages: 2 } } } });
  render(<MemoryRouter><WorkshopIntakePage domain="inspection" /></MemoryRouter>);
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(2));
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  await waitFor(() => expect(openSelect(screen.getByLabelText('Đơn vị sử dụng')).getByRole('option', { name: 'XN DP2' })).toBeVisible());
  chooseSelect(screen.getByLabelText('Đơn vị sử dụng'), 'XN DP2');
  expect(screen.getByRole('button', { name: 'LAST' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'XE-0' })).toBeNull();
});
