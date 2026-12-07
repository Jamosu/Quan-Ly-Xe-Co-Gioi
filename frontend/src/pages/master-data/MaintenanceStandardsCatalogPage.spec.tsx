import { chooseSelect } from '../../test/selectText';
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import { MaintenanceStandardsCatalogPage } from './MaintenanceStandardsCatalogPage';
import { apiClient } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { POLICY_HOURS, POLICY_KM, policyChecklist } from '../../data/maintenancePolicy';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 20, y: 20, top: 20, left: 20, right: 340, bottom: 56, width: 320, height: 36, toJSON: () => ({}) });
  useAppStore.setState({ currentUser: { id: 1, role: 'SUPER_ADMIN', username: 'admin', fullName: 'Admin' } });
  vi.mocked(apiClient.get).mockImplementation(async (url) => ({ data: { data: url === '/vehicle-types' ? [{ id: 3, name: 'Xe tải' }] : [] } }));
  vi.mocked(apiClient.post).mockResolvedValue({ data: {} });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.restoreAllMocks(); useAppStore.setState({ currentUser: null }); });
const openNew = async () => {
  render(<MemoryRouter><MaintenanceStandardsCatalogPage /></MemoryRouter>);
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/maintenance/standards'));
  fireEvent.click(screen.getByRole('button', { name: 'Thêm định mức' }));
};

it('shows actual coverage and equipment still waiting for readings when both defaults are active', async () => {
  vi.mocked(apiClient.get).mockImplementation(async (url) => ({ data: { data: url === '/maintenance/policy-coverage' ? { defaults: [{ metric: 'ENGINE_HOUR' }, { metric: 'ODOMETER_KM' }], vehicles: 3250, implements: 1006, pendingMeters: 1006, hourVehicles: 3250, kmVehicles: 3250 } : [] } }));
  render(<MemoryRouter><MaintenanceStandardsCatalogPage /></MemoryRouter>);
  expect(await screen.findByText(/Đã gắn bộ giờ cho 3.250 xe; bộ km cho 3.250 xe/)).toBeTruthy();
});

it('loads reference standards for a non-admin without requesting global policy coverage', async () => {
  useAppStore.setState({ currentUser: { id: 209, role: 'FARM_MANAGER', username: 'demo.a03', fullName: 'Chuyên viên' } });
  render(<MemoryRouter><MaintenanceStandardsCatalogPage /></MemoryRouter>);
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/maintenance/standards'));
  expect(apiClient.get).not.toHaveBeenCalledWith('/maintenance/policy-coverage');
});

it('shows both source units and fills hour milestones and tasks without creating a record', async () => {
  await openNew();
  expect(screen.getByRole('heading', { name: 'MMTB · Giờ máy (h)' })).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Phương tiện vận chuyển · Kilômét (km)' })).toBeTruthy();
  expect((screen.getByLabelText('Các mốc bảo dưỡng *') as HTMLTextAreaElement).value).toBe(POLICY_HOURS.join(', '));
  const tasks = screen.getAllByLabelText('Hạng mục BDC2 (mỗi dòng một công việc)') as HTMLTextAreaElement[];
  expect(tasks).toHaveLength(9);
  expect(tasks[0].value).toBe(Object.keys(policyChecklist(0)).join('\n'));
  expect(apiClient.post).not.toHaveBeenCalled();
});

it('loads km defaults on unit selection and saves the matching checklist as a draft', async () => {
  await openNew();
  fireEvent.change(screen.getByLabelText('Mã định mức *'), { target: { value: 'BD-XE-TAI' } });
  fireEvent.change(screen.getByLabelText('Tên định mức *'), { target: { value: 'Bảo dưỡng xe tải' } });
  expect(screen.queryByLabelText('Loại Xe/MMTB *')).toBeNull();
  chooseSelect(screen.getByLabelText('Bộ đo'), 'ODOMETER_KM');
  expect((screen.getByLabelText('Các mốc bảo dưỡng *') as HTMLTextAreaElement).value).toBe(POLICY_KM.join(', '));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/maintenance/standards', expect.objectContaining({
    code: 'BD-XE-TAI', name: 'Bảo dưỡng xe tải', metric: 'ODOMETER_KM', explanationPercent: 110,
    milestones: POLICY_KM.map((meterValue, index) => ({ meterValue, label: `BDC2 · ${meterValue} km`, checklistTemplateJson: policyChecklist(index) })),
  })));
  expect(apiClient.post).toHaveBeenCalledTimes(1);
});

it('preserves an existing draft instead of replacing it with the policy defaults', async () => {
  const standard = { id: 7, code: 'CUSTOM', name: 'Định mức đã lưu', vehicleTypeId: 3, vehicleType: { id: 3, name: 'Xe tải' },
    metric: 'ODOMETER_KM', warningPercent: 85, explanationPercent: 115, repeatAfterMax: false, status: 'DRAFT', version: 1,
    milestones: [{ meterValue: 1234, label: 'Mốc riêng', checklistTemplateJson: { 'Công việc riêng': false } }], bdc1ChecklistJson: { 'Hằng ngày riêng': false }, updatedAt: '2026-10-08' };
  vi.mocked(apiClient.get).mockImplementation(async (url) => ({ data: { data: url === '/maintenance/standards' ? [standard] : [{ id: 3, name: 'Xe tải' }] } }));
  render(<MemoryRouter><MaintenanceStandardsCatalogPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Chỉnh sửa bản nháp' }));
  expect((screen.getByLabelText('Các mốc bảo dưỡng *') as HTMLTextAreaElement).value).toBe('1234');
  expect((screen.getByLabelText('Hạng mục BDC2 (mỗi dòng một công việc)') as HTMLTextAreaElement).value).toBe('Công việc riêng');
  expect((screen.getByLabelText('Ngưỡng giải trình (%)') as HTMLInputElement).value).toBe('115');
});

it('shows the two policy units without allowing a user without edit permission to create standards', async () => {
  useAppStore.setState({ currentUser: { id: 2, role: 'FARM_MANAGER', username: 'manager', fullName: 'Manager' } });
  render(<MemoryRouter><MaintenanceStandardsCatalogPage /></MemoryRouter>);
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/maintenance/standards'));
  expect(screen.getByRole('region', { name: 'Định mức mặc định từ file bảo dưỡng' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Thêm định mức' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Làm mới' })).toBeNull();
});

it('saves a shared draft once with no type binding or bulk request', async () => {
  await openNew();
  fireEvent.change(screen.getByLabelText('Mã định mức *'), { target: { value: 'BD-MAY' } });
  fireEvent.change(screen.getByLabelText('Tên định mức *'), { target: { value: 'Bảo dưỡng máy' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/maintenance/standards', expect.objectContaining({ code: 'BD-MAY' })));
  expect(apiClient.post).toHaveBeenCalledTimes(1);
  expect(vi.mocked(apiClient.post).mock.calls[0][1]).not.toHaveProperty('vehicleTypeId');
});
it('keeps entered values after a failed save', async () => {
  vi.mocked(apiClient.post).mockRejectedValue(new Error('Duplicate code'));
  await openNew();
  fireEvent.change(screen.getByLabelText('Mã định mức *'), { target: { value: 'BD-MAY' } });
  fireEvent.change(screen.getByLabelText('Tên định mức *'), { target: { value: 'Bảo dưỡng máy' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu bản nháp' }));
  await waitFor(() => expect(screen.getAllByText('Không lưu được định mức. Kiểm tra mã trùng và quyền truy cập.').length).toBeGreaterThan(0));
  expect((screen.getByLabelText('Mã định mức *') as HTMLInputElement).value).toBe('BD-MAY');
  expect(screen.getByRole('button', { name: 'Lưu bản nháp' })).toBeTruthy();
});
