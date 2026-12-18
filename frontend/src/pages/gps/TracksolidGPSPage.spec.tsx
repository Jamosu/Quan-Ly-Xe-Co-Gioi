import { chooseSelect, openSelect, selectedValue } from '../../test/selectText';
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TracksolidGPSPage } from './TracksolidGPSPage';
import { GpsConnectionModal } from '../../components/fleet/GpsConnectionModal';
import { gpsApi, GpsVehicle } from '../../api/gpsApi';
import { useAppStore } from '../../store/useAppStore';
import { GPSSensorsPage } from '../fleet/GPSSensorsPage';

vi.mock('../../api/gpsApi', async () => ({ ...await vi.importActual('../../api/gpsApi'), gpsApi: { connectionHistory: vi.fn().mockResolvedValue([]), savePolling: vi.fn(), live: vi.fn(), address: vi.fn(), fences: vi.fn(), speedAlert: vi.fn(), devices: vi.fn(), connect: vi.fn(), updateVehicle: vi.fn(), vehicleProfile: vi.fn() } }));
vi.mock('../../components/maps/FleetGpsMap', () => ({ FleetGpsMap: ({ markers, regions, selectedRegionId, selectedId, focusRegion, requireGoogleMap }: any) => <div aria-label="Bản đồ GPS đường phố và vệ tinh" data-testid="gps-map">{JSON.stringify({ markers, regions, selectedRegionId, selectedId, focusRegion, requireGoogleMap })}</div> }));
vi.mock('../../components/common/SearchableSelect', async importOriginal => {
  const { SearchableSelect } = await importOriginal<typeof import('../../components/common/SearchableSelect')>();
  return { SearchableSelect: (props: any) => {
    if (props.appearance === 'form') return <SearchableSelect {...props} />;
    const { ariaLabel, value, options, onChange, multiple } = props;
    return <select aria-label={ariaLabel} multiple={multiple} value={value} onChange={event => onChange(multiple ? [...event.target.selectedOptions].map(option => option.value) : event.target.value)}>{!multiple && <option value="">Chọn xe</option>}{options.map((option: any) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>;
  } };
});
const vehicle: GpsVehicle = { id: 143, code: 'XD1-TCD-001', plate: '2A-0490', name: 'Xe tải chuyên dụng', complexCode: 'KOUN_MOM', gpsImei: '351510093667296', currentLat: 13.1, currentLng: 106.2, currentSpeedKmH: 0, lastGpsUpdate: '2026-01-22T06:00:00Z', currentLocationName: null, heartbeatTime: null, accOn: false, satellites: null, connectionState: 'ONLINE' };
it('uses the vehicle code first and shows a framed record for each job with its assigned driver', async () => {
  const details = { workLocation: 'Lô 17 & đường nội bộ', startAt: '2026-11-08T00:30:00Z', endAt: '2026-11-08T02:30:00Z', driverName: 'Tài xế phân công' };
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [{ ...vehicle,
    defaultDriver: { id: 10, fullName: 'Tài xế mặc định' },
    assignmentsTomorrow: [{ ...details, id: 4, title: 'Phục vụ di chuyển', plannedQuantity: 20, outputUnit: 'km',
      startAt: '2026-11-09T00:00:00Z', endAt: '2026-11-09T02:00:00Z', driverName: 'Tài xế mẫu DP1' }],
    assignmentsToday: [
      { ...details, id: 1, title: 'San đường <lô 17>', plannedQuantity: 1.25, outputUnit: 'km' },
      { ...details, driverName: 'Tài xế ca sau', id: 2, title: 'Vận chuyển', plannedQuantity: 0, outputUnit: 'tấn' },
      { ...details, id: 3, title: 'Kiểm tra đường', plannedQuantity: null, outputUnit: null },
    ],
  }] });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);

  await waitFor(() => expect(screen.getByTestId('gps-map')).toHaveTextContent('Công việc hôm nay'));
  const card = screen.getByRole('button', { name: new RegExp(vehicle.code + ' Biển số: ' + vehicle.plate) });
  expect(card.querySelector('b')?.textContent?.trim()).toBe(vehicle.code);
  expect(within(card).getByText('Biển số: ' + vehicle.plate)).toBeInTheDocument();
  expect(gpsApi.live).toHaveBeenCalledWith(expect.any(String), expect.any(String), undefined, true);
  const { markers } = JSON.parse(screen.getByTestId('gps-map').textContent!);
  expect(markers[0].label).toBe(vehicle.code);
  const popup = new DOMParser().parseFromString(markers[0].popupHtml, 'text/html');
  expect(popup.body.textContent).toContain(vehicle.code);
  expect(popup.body.textContent).not.toContain(vehicle.plate);
  expect(popup.body.textContent).not.toContain('Tài xế mặc định');
  expect(popup.querySelector('table')?.textContent).not.toContain('Tài xế');
  const items = [...popup.querySelectorAll('section li')];
  expect(items).toHaveLength(4);
  expect(items[3].querySelector('dt')?.textContent).toBe('Công việc ngày mai:');
  const values = (index: number) => [...items[index].querySelectorAll('dd')].map(node => node.textContent);
  expect(values(0)).toEqual(['San đường <lô 17>', '1,25 km', 'Lô 17 & đường nội bộ', '07:30 – 09:30', 'Tài xế phân công']);
  expect(values(1)).toEqual(['Vận chuyển', '0 tấn', 'Lô 17 & đường nội bộ', '07:30 – 09:30', 'Tài xế ca sau']);
  expect(values(2)[1]).toBe('Chưa xác định');
  expect(values(3)).toEqual(['Phục vụ di chuyển', '20 km', 'Lô 17 & đường nội bộ', '07:00 – 09:00', 'Tài xế mẫu DP1']);
});

const device = { imei: '351510093667296', deviceName: 'QTVP_2A-0490_XN-DP1', model: 'Wetrack Lite', sim: null, expiration: null, detectedPlates: ['2A0490'], linkedVehicle: null, suggestedVehicleId: 143, ambiguous: false };
const iconCatalog = [{code:'truck' as const,name:'Ảnh tải từ DB',enabled:true,imageDataUrl:null},{code:'boat' as const,name:'Ảnh đường thủy từ DB',enabled:true,imageDataUrl:null}];
beforeEach(() => { vi.mocked(gpsApi.address).mockResolvedValue({ vehicleId: vehicle.id, imei: vehicle.gpsImei, lat: vehicle.currentLat, lng: vehicle.currentLng, gpsTime: vehicle.lastGpsUpdate, address: null, source: null }); vi.mocked(gpsApi.fences).mockResolvedValue([]); vi.mocked(gpsApi.vehicleProfile).mockResolvedValue({frameNumber:'KHUNG-DB',engineNumber:'MAY-DB',notes:'Ghi chú từ database', manufactureYear:2021}); });
const initialUser = useAppStore.getState().currentUser;
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); useAppStore.setState({ currentUser: initialUser }); });

it('starts without a selected vehicle and shows all active zones even with a focused zone URL', async () => {
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [vehicle] });
  const zone = { id: 'office94', name: 'Văn phòng 94', type: 'polygon', points: [{ lat: 13.44, lng: 106.93 }, { lat: 13.44, lng: 106.94 }, { lat: 13.43, lng: 106.94 }], radius: null, description: '', alerts: [], vehicles: [], canDelete: true, active: true };
  vi.mocked(gpsApi.fences).mockResolvedValue([zone, { ...zone, id: 'dp2', name: 'DP2' }, { ...zone, id: 'paused', name: 'Vùng tạm ngưng', active: false }]);
  render(<MemoryRouter initialEntries={['/gps/realtime?fenceId=office94']}><TracksolidGPSPage /></MemoryRouter>);
  await waitFor(() => expect(JSON.parse(screen.getByTestId('gps-map').textContent!).regions).toHaveLength(2));
  expect(JSON.parse(screen.getByTestId('gps-map').textContent!).selectedId).toBeUndefined();
  expect(gpsApi.address).not.toHaveBeenCalled();
  expect(screen.queryByText(/0 xe được gán/)).not.toBeInTheDocument();
  expect(screen.queryByText('Vùng tạm ngưng')).not.toBeInTheDocument();
});

it('shows an unassigned local boundary on the realtime map without vehicles or alerts', async () => {
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [] });
  vi.mocked(gpsApi.fences).mockResolvedValue([{ id: 'office94', name: 'Văn phòng 94', type: 'polygon', points: [{ lat: 13.44, lng: 106.93 }, { lat: 13.44, lng: 106.94 }, { lat: 13.43, lng: 106.94 }], radius: null, description: '', alerts: [], vehicles: [], canDelete: true, source: 'LOCAL' }]);
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  await waitFor(() => expect(screen.getByTestId('gps-map')).toHaveTextContent('Văn phòng 94'));
  expect(JSON.parse(screen.getByTestId('gps-map').textContent!).regions).toEqual([expect.objectContaining({ id: 'office94' })]);
});

it('offers the four backend intervals, defaults to sixty seconds, and retains the value after a failed save', async () => {
  useAppStore.setState({ currentUser: { role: 'SUPER_ADMIN' } as any });
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [vehicle] });
  vi.mocked(gpsApi.savePolling).mockResolvedValue({ pollIntervalMs: 45000, nextPollDelayMs: 45000 });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  const select = await screen.findByRole('combobox', { name: 'Chu kỳ cập nhật GPS' });
  await waitFor(() => expect(select).toBeEnabled());
  expect(select).toHaveValue('60 giây');
  expect(openSelect(select).getAllByRole('option').map(option => option.title)).toEqual(['30 giây', '45 giây', '60 giây', '120 giây']);
  chooseSelect(select, '45');
  await waitFor(() => expect(select).toHaveValue('45 giây'));
  expect(gpsApi.savePolling).toHaveBeenCalledWith(45);
  vi.mocked(gpsApi.savePolling).mockRejectedValueOnce(new Error('network'));
  chooseSelect(select, '120');
  expect(await screen.findByText('Không lưu được chu kỳ GPS. Cấu hình hiện tại được giữ nguyên.')).toBeInTheDocument();
  expect(select).toHaveValue('45 giây');
});

it('polls linked vehicles every sixty seconds without overlap and retains unlinked pairing candidates', async () => {
  vi.useFakeTimers();
  useAppStore.setState({ currentUser: { role: 'SUPER_ADMIN' } as any, selectedKLH: 'KOUN_MOM' });
  vi.mocked(gpsApi.devices).mockResolvedValue([]);
  const candidate = { ...vehicle, id: 144, gpsImei: null, name: 'Xe chưa ghép' };
  vi.mocked(gpsApi.live).mockResolvedValueOnce({ configured: true, lastSyncedAt: null, error: null, vehicles: [vehicle, candidate] });
  let complete: (value: any) => void = () => {};
  vi.mocked(gpsApi.live).mockImplementationOnce(() => new Promise(resolve => { complete = resolve; }));
  const view = render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  await act(async () => { await vi.advanceTimersByTimeAsync(59999); });
  expect(gpsApi.live).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(gpsApi.live).toHaveBeenCalledTimes(2);
  expect(vi.mocked(gpsApi.live).mock.calls[1][2]).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
  expect(gpsApi.live).toHaveBeenCalledTimes(2);
  await act(async () => { complete({ configured: true, lastSyncedAt: null, error: null, vehicles: [vehicle] }); });
  fireEvent.click(screen.getByRole('button', { name: 'Kết nối xe mới' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(screen.getByRole('option', { name: /Xe chưa ghép/ })).toBeInTheDocument();
  vi.mocked(gpsApi.savePolling).mockResolvedValueOnce({ pollIntervalMs: 45000, nextPollDelayMs: 45000 });
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, pollIntervalMs: 45000, vehicles: [vehicle] });
  chooseSelect(screen.getByRole('combobox', { name: 'Chu kỳ cập nhật GPS' }), '45');
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  await act(async () => { await vi.advanceTimersByTimeAsync(44999); });
  expect(gpsApi.live).toHaveBeenCalledTimes(2);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(gpsApi.live).toHaveBeenCalledTimes(3);
  view.unmount();
  await act(async () => { await vi.advanceTimersByTimeAsync(60000); });
  expect(gpsApi.live).toHaveBeenCalledTimes(3);
});

it('shows actual coordinates and zero speed, refreshes from the shared header, and respects read-only roles', async () => {
  useAppStore.setState({ currentUser: { role: 'FARM_MANAGER' } as any, selectedKLH: 'KOUN_MOM' });
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: vehicle.lastGpsUpdate, error: null, vehicles: [vehicle] });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  await waitFor(() => expect(screen.getByTestId('gps-map')).toHaveTextContent('"lat":13.1,"lng":106.2'));
  expect(screen.getByText('0 km/h')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Kết nối xe mới' })).not.toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: 'Chu kỳ cập nhật GPS' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Làm mới' })).not.toBeInTheDocument();
  act(() => window.dispatchEvent(new Event('thaco_refresh_current_page')));
  await waitFor(() => expect(vi.mocked(gpsApi.live).mock.calls.filter(call => !call[2])).toHaveLength(2));
});

it('labels saved GPS positions during provider cooldown and still reports other failures', async () => {
  const live = { configured: true, lastSyncedAt: vehicle.lastGpsUpdate, vehicles: [vehicle] };
  vi.mocked(gpsApi.live).mockResolvedValue({ ...live, rateLimited: true, error: 'Tracksolid 1006', nextPollDelayMs: 120000 });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  expect(await screen.findByText('Đang hiển thị vị trí GPS gần nhất.')).toHaveAttribute('role', 'status');
  expect(screen.getByTestId('gps-map')).toHaveTextContent('"lat":13.1,"lng":106.2');
  expect(screen.queryByText('Tracksolid 1006')).not.toBeInTheDocument();
  vi.mocked(gpsApi.live).mockResolvedValue({ ...live, error: 'Không tải được nguồn GPS.' });
  act(() => window.dispatchEvent(new Event('thaco_refresh_current_page')));
  expect(await screen.findByText('Không tải được nguồn GPS.')).toHaveAttribute('role', 'alert');
});

it('shows the source address in details and escapes it in the popup, retaining the GPS sample time offline', async () => {
  const address = 'Đường số 1 <Khu A> & xã';
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: vehicle.lastGpsUpdate, error: null, vehicles: [{ ...vehicle, connectionState: 'OFFLINE', currentLocationName: address }] });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  expect(await screen.findByText(address)).toBeInTheDocument();
  const map = JSON.parse(screen.getByTestId('gps-map').textContent!);
  expect(map.markers[0].popupHtml).toContain('Đường số 1 &lt;Khu A&gt; &amp; xã');
  expect(map.markers[0].popupHtml).toContain('GPS gần nhất');
  expect(screen.getByText('Địa chỉ tại mẫu GPS')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Mở vị trí trên Google Maps ↗' })).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=13.1%2C106.2');
});

it('does not invent an address when the GPS provider has none', async () => {
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: vehicle.lastGpsUpdate, error: null, vehicles: [vehicle] });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  expect(await screen.findByText('Chưa có địa chỉ')).toBeInTheDocument();
});

it('shows missing lookup configuration locally and never geocodes schema default coordinates', async () => {
  const live = { configured: true, lastSyncedAt: vehicle.lastGpsUpdate, error: null, vehicles: [vehicle] };
  vi.mocked(gpsApi.live).mockResolvedValue(live);
  vi.mocked(gpsApi.address).mockResolvedValue({ vehicleId: vehicle.id, imei: vehicle.gpsImei, lat: vehicle.currentLat, lng: vehicle.currentLng, gpsTime: vehicle.lastGpsUpdate, address: null, source: null, error: 'Chưa kết nối dịch vụ tra cứu địa chỉ.' });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  expect(await screen.findByText('Chưa kết nối dịch vụ tra cứu địa chỉ.')).toBeInTheDocument();
  vi.mocked(gpsApi.live).mockResolvedValue({ ...live, vehicles: [{ ...vehicle, lastGpsUpdate: null, currentLocationName: 'Tên mặc định không phải địa chỉ GPS' }] });
  act(() => window.dispatchEvent(new Event('operational-data-updated')));
  expect(await screen.findByText('Chưa có vị trí GPS')).toBeInTheDocument();
  expect(screen.queryByText('Tên mặc định không phải địa chỉ GPS')).not.toBeInTheDocument();
  expect(gpsApi.address).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('link', { name: 'Mở vị trí trên Google Maps ↗' })).not.toBeInTheDocument();
});

it('looks up only the selected position, keeps a stationary address and drops replies for an old position', async () => {
  const live = { configured: true, lastSyncedAt: vehicle.lastGpsUpdate, error: null, vehicles: [vehicle] };
  vi.mocked(gpsApi.live).mockResolvedValue(live);
  vi.mocked(gpsApi.address).mockResolvedValue({ vehicleId: vehicle.id, imei: vehicle.gpsImei, lat: vehicle.currentLat, lng: vehicle.currentLng, gpsTime: vehicle.lastGpsUpdate, address: 'Địa chỉ Google', source: 'GOOGLE', parts: { road: 'Đường A', commune: 'Xã B', district: 'Huyện C', province: 'Tỉnh D', country: 'Nước E' } });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  expect(await screen.findByText('Địa chỉ Google')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Google Maps' })).toBeInTheDocument();
  for (const part of ['Đường A', 'Xã B', 'Huyện C', 'Tỉnh D', 'Nước E']) expect(screen.getByText(part)).toBeInTheDocument();
  expect(JSON.parse(screen.getByTestId('gps-map').textContent!).requireGoogleMap).toBe(true);
  let resolveOld: (value: any) => void;
  vi.mocked(gpsApi.address).mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
  act(() => window.dispatchEvent(new Event('thaco_refresh_current_page')));
  await waitFor(() => expect(gpsApi.address).toHaveBeenCalledTimes(2));
  vi.mocked(gpsApi.live).mockResolvedValue({ ...live, vehicles: [{ ...vehicle, currentLat: 14 }] });
  vi.mocked(gpsApi.address).mockResolvedValue({ vehicleId: vehicle.id, imei: vehicle.gpsImei, lat: 14, lng: vehicle.currentLng, gpsTime: vehicle.lastGpsUpdate, address: 'Địa chỉ mới', source: 'GOOGLE' });
  act(() => window.dispatchEvent(new Event('operational-data-updated')));
  expect(await screen.findByText('Địa chỉ mới')).toBeInTheDocument();
  await act(async () => resolveOld!({ vehicleId: vehicle.id, imei: vehicle.gpsImei, lat: vehicle.currentLat, lng: vehicle.currentLng, gpsTime: vehicle.lastGpsUpdate, address: 'Địa chỉ cũ', source: 'GOOGLE' }));
  expect(screen.queryByText('Địa chỉ cũ')).not.toBeInTheDocument();
  act(() => window.dispatchEvent(new Event('operational-data-updated')));
  await waitFor(() => expect(vi.mocked(gpsApi.live).mock.calls.filter(call => !call[2])).toHaveLength(4));
  expect(gpsApi.address).toHaveBeenCalledTimes(3);
});

it('overlays multiple independent zones, focuses one without hiding others and retains legacy speed settings', async () => {
  useAppStore.setState({ currentUser: { role: 'SUPER_ADMIN' } as any });
  const fence = { id: 'zone-1', name: 'Vùng kiểm thử', type: 'circle', points: [{ lat: 13.1, lng: 106.2 }], radius: 200, description: '', alerts: ['out'], vehicles: [{ id: vehicle.id, code: vehicle.code, plate: vehicle.plate }], canDelete: true, minSpeedKmH: 10, maxSpeedKmH: 30 };
  vi.mocked(gpsApi.fences).mockResolvedValue([fence, { ...fence, id: 'other', name: 'Vùng xe khác', vehicles: [{ id: 999, code: 'OTHER', plate: null }] }]);
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, error: null, lastSyncedAt: null, vehicles: [vehicle] });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'Vùng kiểm thử' });
  expect(screen.getByTestId('gps-map')).toHaveTextContent('"id":"zone-1"');
  expect(screen.queryByLabelText('Chỉ vùng của xe đang chọn')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Vùng xe khác' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Vùng kiểm thử' }));
  expect(JSON.parse(screen.getByTestId('gps-map').textContent!).regions).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Xem toàn vùng' }));
  expect(screen.getByTestId('gps-map')).toHaveTextContent('"focusRegion":{"id":"zone-1"');
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  expect(screen.getByLabelText('Ghim theo dõi xe đang chọn')).not.toBeChecked();
  expect(screen.queryByRole('button', { name: 'Giới hạn tốc độ' })).not.toBeInTheDocument();
});

it('focuses the source event coordinates separately from a vehicle current position', async () => {
  const alert = { id: 71, vehicleId: vehicle.id, sourceId: 'zone', title: 'Vượt tốc độ tối đa trong vùng', message: 'Xe 2A-0490: 40 km/h, giới hạn 30 km/h', metricValue: 40, thresholdValue: 30, occurredAt: '2026-10-21T08:00:00Z', targetUrl: '', metadataJson: { fenceId: 'zone', fenceName: 'Vùng 1', lat: 13.2, lng: 106.3, sampleTime: '2026-10-21T08:00:00Z', violation: 'HIGH' } };
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, error: null, lastSyncedAt: null, vehicles: [vehicle] });
  vi.mocked(gpsApi.speedAlert).mockResolvedValue(alert);
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143&alertId=71']}><TracksolidGPSPage /></MemoryRouter>);
  await waitFor(() => expect(screen.getByTestId('gps-map')).toHaveTextContent('"id":-71,"lat":13.2,"lng":106.3'));
  expect(screen.queryByText(/Thông báo tốc độ theo vùng/)).not.toBeInTheDocument();
  expect(screen.getByTestId('gps-map')).toHaveTextContent('"selectedId":-71');
  expect(screen.getByTestId('gps-map')).toHaveTextContent('Vị trí sự kiện tốc độ');
});

it('does not render default coordinates without a received fix', async () => {
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [{ ...vehicle, lastGpsUpdate: null, gpsImei: null, connectionState: 'UNLINKED' }] });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  await screen.findByText('Ghép thiết bị GPS để xem vị trí thật của xe.');
  expect(screen.queryByTitle('Bản đồ GPS 2A-0490')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /2A-0490 Xe tải chuyên dụng/ })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Tìm xe GPS'), { target: { value: '2A-0490' } });
  expect(screen.queryByRole('button', { name: /2A-0490 Xe tải chuyên dụng/ })).not.toBeInTheDocument();
});

it('starts new pairing empty, offers only unlinked vehicles and shows unpaired devices immediately and preserves the device when selecting a vehicle', async () => {
  vi.mocked(gpsApi.devices).mockResolvedValue([device]);
  vi.mocked(gpsApi.connect).mockResolvedValue({ id: 143, gpsImei: device.imei, warning: null });
  const unlinked = { ...vehicle, gpsImei: null };
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><GpsConnectionModal vehicles={[unlinked, { ...vehicle, id: 999, plate: 'LINKED' }]} onClose={vi.fn()} onConnected={vi.fn()} /></MemoryRouter>);
  await screen.findByLabelText('Tìm thiết bị / IMEI');
  expect(screen.getByLabelText('Xe cần kết nối')).toHaveValue('');
  expect(screen.getByLabelText('Tìm thiết bị / IMEI')).toHaveValue('');
  expect(screen.getByRole('radio')).not.toBeChecked();
  expect(screen.queryByRole('option', { name: /LINKED/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio'));
  expect(screen.getByRole('button', { name: 'Xác nhận ghép GPS' })).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Xe cần kết nối'), { target: { value: '143' } });
  expect(screen.getByLabelText('Tìm thiết bị / IMEI')).toHaveValue('');
  expect(screen.getByRole('radio')).toBeChecked();
  expect(gpsApi.connect).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Xác nhận ghép GPS' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận ghép GPS' }));
  await waitFor(() => expect(gpsApi.connect).toHaveBeenCalledWith(unlinked, device.imei));
});

it('hides devices already linked to another vehicle in new pairing searches', async () => {
  vi.mocked(gpsApi.devices).mockResolvedValue([{ ...device, suggestedVehicleId: null, ambiguous: true, linkedVehicle: { id: 999, code: 'OTHER', plate: '2A-1111' } }]);
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><GpsConnectionModal vehicles={[{ ...vehicle, gpsImei: null }]} initialVehicleId={143} onClose={vi.fn()} onConnected={vi.fn()} /></MemoryRouter>);
  fireEvent.change(await screen.findByLabelText('Tìm thiết bị / IMEI'), { target: { value: device.imei } });
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  expect(screen.getByText('Không tìm thấy thiết bị chưa ghép phù hợp.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Xác nhận ghép GPS' })).toBeDisabled();
});

it('keeps existing connection management available and confirms a replacement before saving', async () => {
  const replacement = { ...device, imei: '351510093667297', deviceName: 'Thiết bị thay thế' };
  vi.mocked(gpsApi.devices).mockResolvedValue([{ ...device, linkedVehicle: { id: vehicle.id, code: vehicle.code, plate: vehicle.plate } }, replacement]);
  vi.mocked(gpsApi.connect).mockResolvedValue({ id: vehicle.id, gpsImei: replacement.imei, warning: null });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><GpsConnectionModal vehicles={[vehicle]} initialVehicleId={vehicle.id} onClose={vi.fn()} onConnected={vi.fn()} /></MemoryRouter>);
  fireEvent.change(await screen.findByLabelText('Tìm thiết bị / IMEI'), { target: { value: replacement.imei } });
  fireEvent.click(screen.getByRole('radio'));
  expect(screen.getByRole('button', { name: 'Xác nhận ghép GPS' })).toBeDisabled();
  fireEvent.click(screen.getByLabelText('Xác nhận thay thiết bị đang ghép trên xe này'));
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận ghép GPS' }));
  await waitFor(() => expect(gpsApi.connect).toHaveBeenCalledWith(vehicle, replacement.imei));
});

it('builds filters only from GPS vehicles and opens new pairing without preselecting the monitored vehicle', async () => {
  useAppStore.setState({ currentUser: { role: 'SUPER_ADMIN' } as any });
  const linked = { ...vehicle, vehicleTypeId: 7, vehicleType: { id: 7, code: 'TRUCK', name: 'Loại có GPS' }, managementUnit: { id: 1, code: 'GPS', name: 'Đơn vị có GPS' } };
  const unlinked = { ...vehicle, id: 999, code: 'NO-GPS', plate: 'NO-GPS', gpsImei: null, vehicleTypeId: 8, vehicleType: { id: 8, code: 'OTHER', name: 'Loại chưa có GPS' }, managementUnit: { id: 2, code: 'OTHER', name: 'Đơn vị chưa có GPS' } };
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [linked, unlinked], vehicleTypes: [{ id: 7, name: 'Loại có GPS' }, { id: 8, name: 'Loại chưa có GPS' }] });
  vi.mocked(gpsApi.devices).mockResolvedValue([device]);
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  const unitFilter = await screen.findByLabelText('Lọc đơn vị GPS');
  await waitFor(() => expect(openSelect(unitFilter).getByRole('option', { name: 'Đơn vị có GPS' })).toBeVisible());
  expect(within(screen.getByRole('button', { name: /Tổng số thiết bị/ })).getByText('1')).toBeInTheDocument();
  expect(openSelect(unitFilter).queryByRole('option', { name: 'Đơn vị chưa có GPS' })).not.toBeInTheDocument();
  const typeOptions = openSelect(screen.getByLabelText('Lọc loại xe GPS'));
  expect(typeOptions.queryByRole('option', { name: /Loại chưa có GPS/ })).not.toBeInTheDocument();
  expect(typeOptions.getByRole('option', { name: 'Loại có GPS (1)' })).toBeInTheDocument();
  expect(openSelect(screen.getByLabelText('Lọc trạng thái GPS')).queryByRole('option', { name: 'Chưa ghép GPS' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Kết nối xe mới' }));
  await screen.findByLabelText('Tìm thiết bị / IMEI');
  expect(screen.getByLabelText('Xe cần kết nối')).toHaveValue('');
  expect(screen.getByLabelText('Tìm thiết bị / IMEI')).toHaveValue('');
  expect(within(screen.getByLabelText('Xe cần kết nối')).queryByRole('option', { name: /2A-0490/ })).not.toBeInTheDocument();
  expect(within(screen.getByLabelText('Xe cần kết nối')).getByRole('option', { name: /NO-GPS/ })).toBeInTheDocument();
});

it('marks long offline vehicles in both the list and map popup without changing the GPS state color', async () => {
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [{ ...vehicle, connectionState: 'OFFLINE', offlineOver7Days: true }] });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  await screen.findByText('⚠ Mất kết nối GPS quá 7 ngày');
  expect(screen.getByTestId('gps-map')).toHaveTextContent('Mất kết nối GPS quá 7 ngày');
  expect(screen.getByTestId('gps-map')).toHaveTextContent('"color":"#64748b"');
});

it('includes long offline devices when filtering Offline', async () => {
  const recent = { ...vehicle, connectionState: 'OFFLINE' as const };
  const old = { ...vehicle, id: 999, code: 'OLD', plate: 'OLD', gpsImei: '351510093667297', connectionState: 'OFFLINE' as const, offlineOver7Days: true };
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [recent, old] });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  await waitFor(() => expect(within(screen.getByRole('button', { name: /Tổng số thiết bị/ })).getByText('2')).toBeInTheDocument());
  const offlineCard = screen.getByRole('button', { name: /Mất kết nối 2/ });
  fireEvent.click(offlineCard);
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  expect(selectedValue(screen.getByLabelText('Lọc trạng thái GPS'))).toBe('OFFLINE');
  expect(screen.getByTestId('gps-map')).toHaveTextContent('"id":143');
  expect(screen.getByTestId('gps-map')).toHaveTextContent('"id":999');
  fireEvent.click(screen.getByRole('button', { name: /Tổng số thiết bị/ }));
  expect(selectedValue(screen.getByLabelText('Lọc trạng thái GPS'))).toBe('ALL');
});

it('keeps expired devices out of offline warnings inside existing device columns', async () => {
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [{ ...vehicle, connectionState: 'EXPIRED', offlineOver7Days: true }] });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><GPSSensorsPage /></MemoryRouter>);
  expect((await screen.findAllByText('Hết hạn dịch vụ')).length).toBeGreaterThan(0);
  const headers = screen.getAllByRole('columnheader').map(header => header.textContent);
  expect(headers.slice(-3)).toEqual(['TRẠNG THÁI', 'User', 'Tác vụ']);
});

it('keeps a previously received fix separate from the current offline state in the device table', async () => {
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: vehicle.lastGpsUpdate, error: null, vehicles: [{ ...vehicle, connectionState: 'OFFLINE', deviceModel: 'Wetrack Lite' }] });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><GPSSensorsPage /></MemoryRouter>);
  await screen.findByText('IMEI: 351510093667296');
  expect(screen.getByText('Model: Wetrack Lite')).toBeInTheDocument();
  expect(screen.queryByText('Online', { exact: true })).not.toBeInTheDocument();
  expect(screen.getAllByText('Mất kết nối').length).toBeGreaterThan(0);
  const headers = screen.getAllByRole('columnheader').map(header => header.textContent?.toLowerCase());
  expect(headers.slice(-3)).toEqual(['trạng thái', 'user', 'tác vụ']);
});

it('displays enterprise and unit from catalog, separates driver and manager, and toggles popupSide', async () => {
  const vehicleWithUnits: GpsVehicle = {
    ...vehicle,
    managementUnit: {
      id: 138,
      code: 'CG-KM-XN-CHUOI-DP1',
      name: 'XN Chuối DP1',
      managerName: 'Thái Cao Lưu',
      managerPhone: '0387783316',
      parent: {
        id: 64,
        code: 'XN-KM-DP',
        name: 'Khu vực Daun Penh (DP)',
      },
    },
    defaultDriver: null,
    managerName: 'Thái Cao Lưu',
    managerPhone: '0387783316',
  };

  vi.mocked(gpsApi.live).mockResolvedValue({
    configured: true,
    lastSyncedAt: vehicle.lastGpsUpdate,
    error: null,
    vehicles: [vehicleWithUnits],
  });

  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);

  await screen.findByText(vehicleWithUnits.managementUnit!.parent!.name);
  expect(screen.getAllByText(vehicleWithUnits.managementUnit!.name).length).toBeGreaterThan(0);
  expect(screen.getByText('— (Để trống / Chưa phân công)')).toBeInTheDocument();
  expect(screen.getByText(`${vehicleWithUnits.managerName} (${vehicleWithUnits.managerPhone})`)).toBeInTheDocument();

  // Test Left / Right toggle buttons
  const leftBtn = screen.getByRole('button', { name: '◧ Bên trái' });
  const rightBtn = screen.getByRole('button', { name: '◨ Bên phải' });
  expect(leftBtn).toBeInTheDocument();
  expect(rightBtn).toBeInTheDocument();
  fireEvent.click(leftBtn);
  expect(localStorage.getItem('thaco_gps_popup_side')).toBe('left');
  fireEvent.click(rightBtn);
  expect(localStorage.getItem('thaco_gps_popup_side')).toBe('right');
});

it.each(['thaco_refresh_current_page', 'operational-data-updated', 'gps-vehicle-icons-updated'])('updates API fields in the list, popup and open profile on %s without losing the icon selection', async eventName => {
  useAppStore.setState({ currentUser: { role: 'SUPER_ADMIN' } as any });
  const initial: GpsVehicle = {
    ...vehicle, gpsIcon: 'truck', managerName: 'Quản lý trước cập nhật', managerPhone: '0900000001',
    managementUnit: { id: 138, code: 'UNIT', name: 'Đơn vị trước cập nhật', parent: { id: 64, code: 'REGION', name: 'Cấp trên trước cập nhật' } },
  };
  const updated: GpsVehicle = {
    ...initial, name: 'Tên xe sau cập nhật', plate: 'API-UPDATED', complexName: 'KLH sau cập nhật',
    managerName: 'Quản lý sau cập nhật', managerPhone: '0900000002',
    managementUnit: { ...initial.managementUnit!, name: 'Đơn vị sau cập nhật', parent: { ...initial.managementUnit!.parent!, name: 'Cấp trên sau cập nhật' } },
    defaultDriver: { id: 42, fullName: 'Người lái từ API', phone: '0900000003' },
    vehicleTypeId: 9, vehicleType: { id: 9, code: 'API-TYPE', name: 'Chủng loại sau cập nhật' },
    fuelQuotaRate: 0, fuelQuotaUnit: 'L_PER_KM',
  };
  const profile = { ...initial, frameNumber: 'KHUNG-TRUOC' };
  const updatedProfile = { ...profile, frameNumber: 'KHUNG-SAU', managerName: updated.managerName };
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [initial], icons: iconCatalog });
  vi.mocked(gpsApi.vehicleProfile).mockResolvedValue(profile);
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: `Điều chỉnh ${initial.plate}` }));
  await screen.findByText(profile.frameNumber);
  fireEvent.click(screen.getByRole('button', { name: `Biểu tượng ${iconCatalog[1].name}` }));

  const updatedIcons = iconCatalog.map(icon => ({ ...icon, name: `${icon.name} đã sửa` }));
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [updated], icons: updatedIcons, vehicleTypes: [{ id: updated.vehicleTypeId!, name: updated.vehicleType!.name }] });
  vi.mocked(gpsApi.vehicleProfile).mockResolvedValue(updatedProfile);
  act(() => window.dispatchEvent(new Event(eventName)));

  await waitFor(() => expect(vi.mocked(gpsApi.live).mock.calls.filter(call => !call[2])).toHaveLength(2));
  await screen.findByText(updatedProfile.frameNumber);
  expect(screen.queryByText(profile.frameNumber)).not.toBeInTheDocument();
  expect(screen.queryByText(initial.managementUnit!.name)).not.toBeInTheDocument();
  expect(screen.queryByText(initial.managementUnit!.parent!.name)).not.toBeInTheDocument();
  expect(screen.queryByText(initial.managerName!)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: `Điều chỉnh ${updated.plate}` })).toBeInTheDocument();
  const map = screen.getByTestId('gps-map');
  for (const value of [updated.name, updated.managementUnit!.name, updated.managementUnit!.parent!.name, updated.complexName!, updated.vehicleType!.name, updated.managerName!, updated.managerPhone!, updated.defaultDriver!.fullName]) {
    expect(map).toHaveTextContent(value);
    expect(screen.getAllByText(value, { exact: false }).length).toBeGreaterThan(0);
  }
  expect(screen.getByText(/0 L\/100km/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  expect(openSelect(screen.getByLabelText('Lọc đơn vị GPS')).getByRole('option', { name: updated.managementUnit!.name })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: `Biểu tượng ${updatedIcons[1].name}` })).toHaveAttribute('aria-pressed', 'true');
  expect(gpsApi.updateVehicle).not.toHaveBeenCalled();
});

it('follows API icon changes until the user makes a selection, including clearing an icon', async () => {
  useAppStore.setState({ currentUser: { role: 'SUPER_ADMIN' } as any });
  const response = { configured: true, lastSyncedAt: null, error: null, vehicles: [{ ...vehicle, gpsIcon: iconCatalog[0].code }], icons: iconCatalog };
  vi.mocked(gpsApi.live).mockResolvedValue(response);
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: `Điều chỉnh ${vehicle.plate}` }));
  expect(screen.getByRole('button', { name: `Biểu tượng ${iconCatalog[0].name}` })).toHaveAttribute('aria-pressed', 'true');

  vi.mocked(gpsApi.live).mockResolvedValue({ ...response, vehicles: [{ ...vehicle, gpsIcon: iconCatalog[1].code }] });
  act(() => window.dispatchEvent(new Event('thaco_refresh_current_page')));
  await waitFor(() => expect(screen.getByRole('button', { name: `Biểu tượng ${iconCatalog[1].name}` })).toHaveAttribute('aria-pressed', 'true'));
  expect(screen.getByRole('button', { name: 'Lưu biểu tượng' })).toBeDisabled();

  vi.mocked(gpsApi.live).mockResolvedValue({ ...response, vehicles: [{ ...vehicle, gpsIcon: null }] });
  act(() => window.dispatchEvent(new Event('thaco_refresh_current_page')));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Chưa chọn' })).toHaveAttribute('aria-pressed', 'true'));
  expect(screen.getByRole('button', { name: 'Lưu biểu tượng' })).toBeDisabled();
});


it.each(['KLH', 'THUÊ'])('changes only the icon, keeps full profile read-only and links to the %s source page', async ownership => {
  useAppStore.setState({ currentUser: { role: 'SUPER_ADMIN' } as any });
  const saved = { ...vehicle, ownership, name: 'Tên mới từ DB', gpsIcon: 'boat', complexName: 'KLH đổi tên trong danh mục', fuelQuotaRate: 0, fuelQuotaUnit: 'L_PER_KM' as const };
  vi.mocked(gpsApi.live).mockResolvedValueOnce({ configured: true, lastSyncedAt: null, error: null, vehicles: [{ ...vehicle, ownership }], icons:iconCatalog }).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [saved], icons:iconCatalog });
  vi.mocked(gpsApi.updateVehicle).mockResolvedValue();
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Điều chỉnh 2A-0490' }));
  fireEvent.click(screen.getByRole('button', { name: 'Biểu tượng Ảnh đường thủy từ DB' }));
  await screen.findByText('KHUNG-DB');
  expect(screen.getByText('2021')).toBeInTheDocument();
  expect(screen.getAllByRole('textbox').map(input => input.getAttribute('aria-label')).sort()).toEqual(['Tìm vùng trên bản đồ', 'Tìm xe GPS'].sort());
  expect(screen.getByRole('link',{name:'Hồ sơ xe →'})).toHaveAttribute('href', ownership === 'THUÊ' ? '/doi-xe/xe-thue?assetId=143' : '/doi-xe/ho-so-xe?assetId=143');
  expect(screen.getByRole('link',{name:'Danh sách GPS →'})).toHaveAttribute('href','/doi-xe/gps-cam-bien?vehicleId=143');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu biểu tượng' }));
  await waitFor(() => expect(gpsApi.updateVehicle).toHaveBeenCalledWith(143, { gpsIcon: 'boat' }));
  await waitFor(() => expect(screen.getByTestId('gps-map')).toHaveTextContent('"iconType":"boat"'));
  expect(screen.getByTestId('gps-map')).toHaveTextContent('"color":"#dc2626"');
  expect(screen.getByText('KLH đổi tên trong danh mục')).toBeInTheDocument();
  expect(screen.getByText(/0 L\/100km/)).toBeInTheDocument();
});

it('shows an inherited fuel quota while keeping the vehicle override empty', async () => {
  useAppStore.setState({ currentUser: { role: 'SUPER_ADMIN' } as any });
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [{ ...vehicle,
    fuelQuotaRate: null, effectiveFuelQuotaRate: 17, effectiveFuelQuotaUnit: 'L_PER_HOUR' }], icons: iconCatalog });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Điều chỉnh 2A-0490' }));
  expect(await screen.findByText(/17 L\/h/)).toBeInTheDocument();
});

it('shows missing values, escapes database text in popups, and hides editing for viewers', async () => {
  useAppStore.setState({ currentUser: { role: 'VIEWER' } as any });
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [{ ...vehicle, name: '<img src=x onerror=alert(1)>', currentSpeedKmH: null, fuelQuotaRate: null }] });
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  await waitFor(() => expect(screen.getByTestId('gps-map')).toHaveTextContent('&lt;img src=x onerror=alert(1)&gt;'));
  fireEvent.click(screen.getByRole('button', { name: /Điều chỉnh 2A-0490/ }));
  await screen.findByText('KHUNG-DB');
  expect(screen.queryByRole('button',{name:'Lưu biểu tượng'})).not.toBeInTheDocument();
  expect(screen.queryByText('12.5 L/h')).not.toBeInTheDocument();
  expect(screen.queryByText('0 km/h')).not.toBeInTheDocument();
});

it('keeps failed icon saves open and clears only the selected icon', async () => {
  useAppStore.setState({ currentUser: { role: 'DISPATCHER' } as any });
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles: [{ ...vehicle, gpsIcon: 'car' }] });
  vi.mocked(gpsApi.updateVehicle).mockRejectedValue(new Error('offline'));
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Điều chỉnh 2A-0490' }));
  fireEvent.click(screen.getByRole('button', { name: 'Chưa chọn' }));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu biểu tượng' }));
  await screen.findByText('Không lưu được biểu tượng xe.');
  expect(gpsApi.updateVehicle).toHaveBeenCalledWith(143, { gpsIcon: null });
  expect(screen.getByRole('button', { name: 'Lưu biểu tượng' })).toBeEnabled();
});

it('opens the linked GPS device profile once and keeps it closed after dismissal', async () => {
  vi.mocked(gpsApi.live).mockResolvedValue({configured:true,lastSyncedAt:null,error:null,vehicles:[{...vehicle,deviceModel:'Thiết bị DB'}]});
  render(<MemoryRouter initialEntries={['/doi-xe/gps-cam-bien?vehicleId=143']}><GPSSensorsPage/></MemoryRouter>);
  await screen.findByText('Chi Tiết Thiết Bị: IMEI 351510093667296');
  fireEvent.click(screen.getByTitle('Đóng biểu mẫu'));
  const beforeRefresh = vi.mocked(gpsApi.live).mock.calls.length;
  act(()=>window.dispatchEvent(new Event('thaco_refresh_current_page')));
  await waitFor(()=>expect(vi.mocked(gpsApi.live).mock.calls.length).toBeGreaterThan(beforeRefresh));
  expect(screen.queryByText('Chi Tiết Thiết Bị: IMEI 351510093667296')).not.toBeInTheDocument();
});

it('selects and renders a newly added database icon instead of falling back to a built-in type',async()=>{
  useAppStore.setState({currentUser:{role:'SUPER_ADMIN'} as any});
  const custom={code:'icon-custom',name:'Icon mới từ DB',enabled:true,imageDataUrl:'data:image/png;base64,cG5n'};
  vi.mocked(gpsApi.live).mockResolvedValueOnce({configured:true,lastSyncedAt:null,error:null,vehicles:[vehicle],icons:[custom]}).mockResolvedValue({configured:true,lastSyncedAt:null,error:null,vehicles:[{...vehicle,gpsIcon:custom.code}],icons:[custom]});
  vi.mocked(gpsApi.updateVehicle).mockResolvedValue();
  render(<MemoryRouter initialEntries={['/gps/realtime?vehicleId=143']}><TracksolidGPSPage/></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button',{name:'Điều chỉnh 2A-0490'}));
  fireEvent.click(screen.getByRole('button',{name:'Biểu tượng Icon mới từ DB'}));fireEvent.click(screen.getByRole('button',{name:'Lưu biểu tượng'}));
  await waitFor(()=>expect(gpsApi.updateVehicle).toHaveBeenCalledWith(143,{gpsIcon:'icon-custom'}));
  await waitFor(()=>expect(screen.getByTestId('gps-map')).toHaveTextContent('"iconType":"icon-custom"'));
  expect(screen.getByTestId('gps-map')).toHaveTextContent(custom.imageDataUrl);
});

it('shows five Tracksolid filters without the supplemental warning bar or unlinked vehicles', async () => {
  const variants: Partial<GpsVehicle>[] = [
    { currentSpeedKmH: 7 }, { accOn: true }, { accOn: false },
    { connectionState: 'OFFLINE', offlineOver7Days: true },
    { connectionState: 'INACTIVE', offlineOver7Days: true },
    { connectionState: 'EXPIRED', offlineOver7Days: true },
    { accOn: null }, { gpsImei: null, connectionState: 'UNLINKED' },
  ];
  const vehicles = variants.map((item, index) => ({
    ...vehicle, id: index + 1, code: 'GPS-' + index, plate: 'TEST-' + index, gpsImei: 'imei-' + index, ...item,
  }));
  vi.mocked(gpsApi.live).mockResolvedValue({ configured: true, lastSyncedAt: null, error: null, vehicles });
  render(<MemoryRouter><TracksolidGPSPage /></MemoryRouter>);
  await screen.findByRole('button', { name: /Tổng số thiết bị 7/ });
  expect(screen.queryByText('Cảnh báo bổ sung')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Chưa ghép GPS/ })).not.toBeInTheDocument();
  expect(screen.queryByText('Biển số: TEST-7')).not.toBeInTheDocument();
  for (const label of ['Đang di chuyển', 'Dừng bật ACC', 'Dừng xe', 'Mất kết nối', 'Chưa kích hoạt']) {
    const card = screen.getByRole('button', { name: label + ' 1' });
    fireEvent.click(card);
    expect(screen.getByText('1 xe phù hợp bộ lọc')).toBeInTheDocument();
  }
  expect(screen.getByTestId('gps-map')).not.toHaveTextContent('TEST-7');
});

it('combines device status cards with search and clears both filters', async () => {
  const offline = { ...vehicle, id: 144, code: 'GPS-002', gpsImei: '222', connectionState: 'OFFLINE' as const };
  vi.mocked(gpsApi.live).mockResolvedValue({ vehicles: [vehicle, offline], configured: true, error: null, lastSyncedAt: null });
  render(<MemoryRouter><GPSSensorsPage /></MemoryRouter>);
  const summary = within(screen.getByLabelText('Tình trạng GPS hiện tại'));
  const all = await summary.findByRole('button', { name: /Tổng số thiết bị 2/ });
  expect(summary.getAllByRole('button')).toHaveLength(6);
  fireEvent.click(summary.getByRole('button', { name: /Mất kết nối 1/ }));
  expect(screen.queryByText('IMEI: 351510093667296')).toBeNull();
  expect(screen.getByText('IMEI: 222')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Tìm thiết bị GPS'), { target: { value: 'XD1' } });
  expect(screen.queryByText('IMEI: 222')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
  expect(all).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('IMEI: 351510093667296')).toBeVisible();
  expect(screen.getByText('IMEI: 222')).toBeVisible();
});
