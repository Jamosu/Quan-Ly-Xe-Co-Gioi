import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { VehiclesPage } from './VehiclesPage';
import { apiClient, apiService } from '../../api/client';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('hiển thị lịch và tiến độ xưởng trên hồ sơ xe, chỉ đọc từ Fleet', async () => {
  vi.spyOn(apiService, 'getVehicleProfile').mockResolvedValue({
    id: 'V1', internalCode: 'XE-01', brandModel: 'Máy đào', vehicleCategory: 'Máy đào', status: 'idle',
  } as any);
  const get = vi.spyOn(apiClient, 'get').mockImplementation(async (url) => ({
    data: { data: url === '/maintenance/vehicles/1/profile' ? {
      alerts: [{ id: 1, alertType: 'QLSC_PLAN', message: 'Hẹn bảo dưỡng tại Xưởng B' }],
      records: [{ id: 2, code: 'QLSC-abc', issueDescription: 'SC-00001 · Xưởng A · Chờ vật tư', createdAt: '2026-12-20T03:00:00Z' }],
    } : [] },
  } as any));
  render(<MemoryRouter><VehiclesPage profileOnly profileId={1} /></MemoryRouter>);
  fireEvent.click(await screen.findByText('Bảo dưỡng & Sửa chữa'));
  expect(await screen.findByText('SC-00001 · Xưởng A · Chờ vật tư')).toBeVisible();
  expect(screen.getByText('Hẹn bảo dưỡng tại Xưởng B')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Tiếp nhận xe' })).toBeNull();
  expect(get).toHaveBeenCalledWith('/maintenance/vehicles/1/profile');
});
