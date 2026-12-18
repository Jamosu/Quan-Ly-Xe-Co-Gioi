import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { it, expect, vi } from 'vitest';
import { GpsOverviewMetric } from './GpsOverviewMetric';
import { gpsApi } from '../../api/gpsApi';
vi.mock('../../api/gpsApi', () => ({ gpsApi: { live: vi.fn() } }));
const permission = vi.hoisted(() => ({ allowed: true }));
vi.mock('../../store/usePermissions', () => ({ usePermissions: () => null, canUsePath: () => permission.allowed }));
it('shows GPS counts only for vehicles in the selected inventory scope', async () => {
 vi.mocked(gpsApi.live).mockResolvedValue({ vehicles: [{ id: 1, gpsImei: 'test-device-1', connectionState: 'ONLINE' }, { id: 2, gpsImei: 'test-device-2', connectionState: 'OFFLINE' }, { id: 3, gpsImei: 'test-device-3', connectionState: 'ONLINE' }] } as any);
 const { container } = render(<MemoryRouter><GpsOverviewMetric vehicleIds={[1,2]} /></MemoryRouter>);
 await waitFor(() => expect(container.querySelector('b')).toHaveTextContent('1 / 1 / 0 / 2'));
});
it('reports failures without inventing zero connections', async () => {
 vi.mocked(gpsApi.live).mockRejectedValue(new Error('offline'));
 const { container } = render(<MemoryRouter><GpsOverviewMetric vehicleIds={[1]} /></MemoryRouter>);
 expect(await screen.findByText('Không tải được GPS')).toBeVisible();
 expect(screen.queryByText('0 / 0 / 0')).toBeNull();
 expect(container.querySelector('b')).toHaveTextContent('—');
});
it('counts the shared long-offline flag within scope, including expired devices without inferring from old positions', async () => {
 vi.mocked(gpsApi.live).mockResolvedValue({ vehicles: [
  { id: 1, gpsImei: 'test-device-1', connectionState: 'OFFLINE', offlineOver7Days: true },
  { id: 2, gpsImei: 'test-device-2', connectionState: 'EXPIRED', offlineOver7Days: true },
  { id: 3, gpsImei: 'test-device-3', connectionState: 'OFFLINE', offlineOver7Days: true },
  { id: 4, gpsImei: 'test-device-4', connectionState: 'ONLINE', lastGpsUpdate: '2020-01-01', offlineOver7Days: false },
  { id: 5, gpsImei: 'test-device-5', connectionState: 'OFFLINE', lastGpsUpdate: null, offlineOver7Days: false },
 ] } as any);
 const { container } = render(<MemoryRouter><GpsOverviewMetric vehicleIds={[1,2,4,5]} /></MemoryRouter>);
 await waitFor(() => expect(container.querySelector('b')).toHaveTextContent('1 / 1 / 2 / 4'));
 expect(container.querySelector('b strong')).toHaveClass('text-rose-700');
});
it('does not report a zero long-offline count when the GPS source is unavailable', async () => {
 vi.mocked(gpsApi.live).mockResolvedValue({ error: 'Nguồn GPS không khả dụng', vehicles: [] } as any);
 const { container } = render(<MemoryRouter><GpsOverviewMetric vehicleIds={[1]} /></MemoryRouter>);
 expect(await screen.findByText('Nguồn GPS không khả dụng')).toBeVisible();
 expect(container.querySelector('b')).toHaveTextContent('0 / 0 / — / 0');
});
it('does not fetch or render GPS without permission', () => {
 permission.allowed = false;
 const before = vi.mocked(gpsApi.live).mock.calls.length;
 const { container } = render(<MemoryRouter><GpsOverviewMetric vehicleIds={[1]} /></MemoryRouter>);
 expect(container).toBeEmptyDOMElement();
 expect(vi.mocked(gpsApi.live).mock.calls).toHaveLength(before);
 permission.allowed = true;
});
