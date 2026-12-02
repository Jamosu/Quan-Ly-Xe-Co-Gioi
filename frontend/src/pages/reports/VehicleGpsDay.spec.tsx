import { fireEvent, render, screen } from '@testing-library/react';
import { gpsApi } from '../../api/gpsApi';
import { VehicleGpsDay } from './VehicleGpsDay';
vi.mock('../../api/gpsApi', () => ({ gpsApi: { history: vi.fn(), alarms: vi.fn() } }));
vi.mock('../../components/maps/FleetGpsMap', () => ({ FleetGpsMap: () => <p>Bản đồ hành trình đã tải</p> }));
vi.mock('../../store/usePermissions', () => ({ canUsePath: () => true, canUseScreen: () => true, usePermissions: () => null }));
const date = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
beforeEach(() => {
  vi.mocked(gpsApi.history).mockReset().mockResolvedValue({ points: [{ lat: 12, lng: 106, time: new Date().toISOString(), speed: null, accOn: null, retransmitted: false, positionType: null }] });
  vi.mocked(gpsApi.alarms).mockReset().mockResolvedValue({ items: [], page: 1, hasMore: false, limitReached: false, sourceCount: 0 });
});
it('keeps valid history visible when alarms are unavailable and does not report a false zero', async () => {
  vi.mocked(gpsApi.alarms).mockRejectedValue(new Error('Nguồn cảnh báo gián đoạn'));
  render(<VehicleGpsDay vehicleId={1} date={date} />);
  fireEvent.click(screen.getByRole('button', { name: 'Tải hành trình ngày' }));
  await screen.findByText('Bản đồ hành trình đã tải');
  expect(screen.getByRole('status')).toHaveTextContent('1 điểm hành trình');
  expect(screen.getByRole('status')).toHaveTextContent('Chưa tải được dữ liệu cảnh báo');
  expect(screen.getByRole('status')).not.toHaveTextContent('0 cảnh báo');
});
it('loads further alarm pages and uses a timezone-qualified day ending before now', async () => {
  vi.mocked(gpsApi.alarms).mockResolvedValueOnce({ items: [], page: 1, hasMore: true, limitReached: false, sourceCount: 100 }).mockResolvedValueOnce({ items: [], page: 2, hasMore: false, limitReached: false, sourceCount: 0 });
  render(<VehicleGpsDay vehicleId={1} date={date} />);
  fireEvent.click(screen.getByRole('button', { name: 'Tải hành trình ngày' }));
  await screen.findByText('Bản đồ hành trình đã tải');
  expect(gpsApi.alarms).toHaveBeenCalledTimes(2);
  const args = vi.mocked(gpsApi.history).mock.calls[0];
  expect(args[1]).toMatch(/Z$/); expect(args[2]).toMatch(/Z$/);
  expect(+new Date(args[2])).toBeLessThan(Date.now());
});
