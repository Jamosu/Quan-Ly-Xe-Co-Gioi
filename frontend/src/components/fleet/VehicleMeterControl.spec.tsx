import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { VehicleMeterControl } from './VehicleMeterControl';
import { apiClient, apiService } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { VehicleProfile } from '../../types';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), patch: vi.fn() }, apiService: { getVehicleProfile: vi.fn() } }));
vi.mock('../../store/usePermissions', () => ({ canUseScreen: () => true, usePermissions: (select: (state: unknown) => unknown) => select({ access: { groupCode: 'A03' } }) }));
const vehicle = { id: 'V31', currentEngineHours: 14970, currentOdoKm: 20000, updatedAt: '2026-11-14T06:00:00Z' } as VehicleProfile;
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [] } });
  vi.mocked(apiClient.patch).mockResolvedValue({ data: {} });
  vi.mocked(apiService.getVehicleProfile).mockResolvedValue(vehicle);
  useAppStore.setState({ currentUser: { id: '1', role: 'FARM_MANAGER' } as never });
});
afterEach(cleanup);
it('uses the real numeric vehicle ID and preserves a new reading of zero with evidence', async () => {
  const saved = vi.fn(); render(<VehicleMeterControl vehicle={vehicle} onSaved={saved} />);
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/vehicles/31/meter-history'));
  fireEvent.change(screen.getByLabelText('Chỉ số đồng hồ cũ'), { target: { value: '14970' } });
  fireEvent.change(screen.getByLabelText('Chỉ số đồng hồ mới'), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Nguyên nhân thay đổi đồng hồ'), { target: { value: 'Đồng hồ hỏng' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu đồng hồ và minh chứng' }));
  expect(apiClient.patch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Đường dẫn minh chứng đồng hồ'), { target: { value: 'https://drive.google.com/file/d/test/view' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu đồng hồ và minh chứng' }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith(vehicle));
  const [url, body] = vi.mocked(apiClient.patch).mock.calls[0];
  expect(url).toBe('/vehicles/31/meter-evidence');
  expect(body).toMatchObject({ data: { oldReading: 14970, newReading: 0 }, documentUrl: 'https://drive.google.com/file/d/test/view' });
  expect(apiService.getVehicleProfile).toHaveBeenCalledWith(31);
});
