import { chooseSelect, openSelect } from '../../test/selectText';
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { gpsApi, GpsVehicle } from '../../api/gpsApi';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';
import { GPSPlaybackPage } from './GPSPlaybackPage';
import { SpeedAlertPage } from './SpeedAlertPage';
import { GeofencePage } from './GeofencePage';

vi.mock('../../api/gpsApi', async () => ({ ...await vi.importActual('../../api/gpsApi'), gpsApi: { live: vi.fn(), history: vi.fn(), alarms: vi.fn(), fences: vi.fn(), createFence: vi.fn(), updateFence: vi.fn(), deleteFence: vi.fn(), overlays: vi.fn(), overlayLayer: vi.fn(), overlayUploadScope: vi.fn(), addOverlay: vi.fn(), deactivateOverlay: vi.fn() } }));
vi.mock('../../hooks/useScopeCatalog', () => ({ useScopeCatalog: () => [] }));
vi.mock('../../components/maps/FleetGpsMap', async () => {
  const { KmzOverlayDetails, KmzOverlaySwitch } = await import('../../components/maps/KmzOverlayPicker');
  const { useKmzOverlays } = await import('../../components/maps/useKmzOverlays');
  return { FleetGpsMap: ({ markers, regions, progressPath, onMapClick, withKmzOverlays, allowKmzUpload, manageKmzOverlays }: any) => {
    const overlays = useKmzOverlays(!!withKmzOverlays);
    return <><div data-testid="map" data-path-color={progressPath?.color} data-progress-count={progressPath?.points.length}>{JSON.stringify({ markers, regions })}{onMapClick && <button onClick={() => onMapClick({ lat: 13, lng: 106 })}>Chọn tâm trên bản đồ</button>}</div>
      {withKmzOverlays && <><KmzOverlaySwitch google={false} overlays={overlays} allowUpload={allowKmzUpload} /><KmzOverlayDetails overlays={overlays} manageFiles={manageKmzOverlays} onLocate={() => {}} /></>}</>;
  } };
});
vi.mock('../../components/common/SearchableSelect', async importOriginal => {
  const { SearchableSelect } = await importOriginal<typeof import('../../components/common/SearchableSelect')>();
  return { SearchableSelect: (props: any) => {
    if (props.appearance === 'form') return <SearchableSelect {...props} />;
    const { ariaLabel, value, options, onChange, multiple } = props;
    return <select aria-label={ariaLabel} multiple={multiple} value={value} onChange={event => onChange(multiple ? [...event.target.selectedOptions].map(option => option.value) : event.target.value)}>{!multiple && <option value="">Chọn</option>}{options.map((option: any) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>;
  } };
});
const vehicle = { id: 143, code: 'V143', plate: '2A-0490', name: 'Xe tải', gpsImei: '351510093667296', connectionState: 'ONLINE' } as GpsVehicle;
const initial = useAppStore.getState().currentUser;
const initialPermissions = usePermissions.getState();
afterEach(() => { vi.clearAllMocks(); useAppStore.setState({ currentUser: initial }); usePermissions.setState(initialPermissions); });
function prepare() {
  useAppStore.setState({ selectedKLH: 'ALL', selectedRegion: 'ALL', currentUser: { role: 'SUPER_ADMIN' } as any });
  vi.mocked(gpsApi.live).mockResolvedValue({ vehicles: [vehicle], configured: true, error: null, lastSyncedAt: null });
  vi.mocked(gpsApi.overlays).mockResolvedValue([]);
  vi.mocked(gpsApi.overlayUploadScope).mockResolvedValue(['KOUN_MOM']);
}
it('uploads KMZ on the map and reloads the list', async () => {
  prepare();
  useAppStore.setState({ currentUser: { id: 72, application: 'FLEET', role: 'FARM_MANAGER', permissionGroupId: 3 } as any });
  usePermissions.setState({ userId: '72', access: { groupId: 3, groupCode: 'A03', isActive: true, permissions: { gpsKmzUpload: ['view', 'create'] }, screens: [], actions: {} } });
  vi.mocked(gpsApi.fences).mockResolvedValue([]);
  const file = new File(['test'], 'ranh-gioi.kmz');
  const overlay = { id: 'new', name: file.name, complexCode: 'KOUN_MOM', layers: [{ id: 'road', name: 'Đường', count: 1 }] } as Awaited<ReturnType<typeof gpsApi.addOverlay>>;
  vi.mocked(gpsApi.addOverlay).mockImplementationOnce(async () => {
    vi.mocked(gpsApi.overlays).mockResolvedValue([overlay]);
    return overlay;
  });
  render(<MemoryRouter><GeofencePage /></MemoryRouter>);
  const details = within(screen.getByRole('region', { name: 'Chi tiết lớp phủ KMZ' }));
  fireEvent.click(screen.getByRole('button', { name: 'Tải tệp KMZ lên' }));
  const input = await screen.findByLabelText<HTMLInputElement>('Tệp KMZ');
  fireEvent.change(input, { target: { files: [file] } });
  expect(screen.getByRole('button', { name: 'Thêm tệp' })).toBeEnabled();
  fireEvent.submit(input.form!);
  await waitFor(() => expect(gpsApi.addOverlay).toHaveBeenCalledWith(file, 'KOUN_MOM'));
  expect(await screen.findByRole('checkbox', { name: file.name })).toBeInTheDocument();
  expect(await details.findByText(file.name, { exact: true })).toBeVisible();
  expect(details.queryByRole('button', { name: /Xóa lớp phủ/ })).not.toBeInTheDocument();
});
it('appends a remote KMZ on focus and keeps the previously selected file', async () => {
  prepare();
  vi.mocked(gpsApi.fences).mockResolvedValue([]);
  const file = { id: 'one', name: 'A.kmz', complexCode: 'KOUN_MOM', layers: [{ id: 'road', name: 'Đường', count: 1 }] } as Awaited<ReturnType<typeof gpsApi.addOverlay>>;
  vi.mocked(gpsApi.overlays).mockResolvedValue([file]);
  vi.mocked(gpsApi.overlayLayer).mockResolvedValue({ points: [], lines: [], polygons: [] });
  render(<MemoryRouter><GeofencePage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('checkbox', { name: 'A.kmz' }));
  vi.mocked(gpsApi.overlays).mockResolvedValue([{ ...file, id: 'two', name: 'B.kmz' }, file]);
  fireEvent.focus(window);
  const second = await screen.findByRole('checkbox', { name: 'B.kmz' });
  const first = screen.getByRole('checkbox', { name: 'A.kmz' });
  expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(first).toBeChecked();
  expect(second).not.toBeChecked();
  fireEvent.click(second);
  expect(second).toBeChecked();
  fireEvent.click(first);
  expect(first).not.toBeChecked();
  expect(second).toBeChecked();
});
it('lets Fleet Admin upload and remove KMZ from the map', async () => {
  prepare();
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', application: 'FLEET', role: 'SUPER_ADMIN' } });
  vi.mocked(gpsApi.fences).mockResolvedValue([]);
  vi.mocked(gpsApi.overlays).mockResolvedValue([{ id: 'kmz', name: 'Ranh giới.kmz', complexCode: 'KOUN_MOM', createdBy: 'Admin', createdAt: '', skipped: 0, layers: [] }]);
  vi.mocked(gpsApi.deactivateOverlay).mockResolvedValue(undefined);
  render(<MemoryRouter><GeofencePage /></MemoryRouter>);
  const details = within(screen.getByRole('region', { name: 'Chi tiết lớp phủ KMZ' }));
  expect(screen.getByRole('button', { name: 'Tải tệp KMZ lên' })).toBeVisible();
  fireEvent.click(await details.findByRole('button', { name: /Xóa lớp phủ KMZ Ranh giới.kmz/ }));
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Xóa khỏi bản đồ' }));
  await waitFor(() => expect(gpsApi.deactivateOverlay).toHaveBeenCalledWith('kmz'));
});
it('shows only valid last positions when playback has no samples', async () => {
  prepare();
  const located = { ...vehicle, currentLat: 13.1, currentLng: 106.1, lastGpsUpdate: '2026-01-02T03:04:05Z' };
  vi.mocked(gpsApi.live).mockResolvedValue({ vehicles: [located, { ...located, id: 144, lastGpsUpdate: null }], configured: true, error: null, lastSyncedAt: null });
  vi.mocked(gpsApi.history).mockResolvedValue({ points: [] });
  render(<MemoryRouter><GPSPlaybackPage /></MemoryRouter>);
  await screen.findByText(/vị trí GPS gần nhất của xe đã chọn/);
  expect(JSON.parse(screen.getByTestId('map').textContent!).markers).toEqual([expect.objectContaining({ id: 143, lat: 13.1, lng: 106.1 })]);
});

it('limits playback to retained GPS dates and 31 days at a time in Vietnam', async () => {
  prepare();
  const calendar = { from: '2026-01-01', through: '2026-03-01', available: ['2026-01-12'], pending: ['2026-03-01'] };
  vi.mocked(gpsApi.history).mockResolvedValue({ points: [], calendar });
  render(<MemoryRouter><GPSPlaybackPage /></MemoryRouter>);
  await screen.findByText(/Có dữ liệu 1 ngày/);
  expect(screen.getByLabelText('Từ ngày')).toHaveValue('2026-01-12');
  expect(screen.getByLabelText('Đến ngày')).toBeVisible();
  expect(screen.queryByLabelText('Từ giờ')).toBeNull();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Bộ lọc bổ sung' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc bổ sung' }));
  const begin = screen.getByLabelText('Từ ngày'), end = screen.getByLabelText('Đến ngày');
  expect(begin).toHaveAttribute('min', '2026-01-01');
  expect(begin).toHaveValue('2026-01-12');
  expect(end).toHaveAttribute('min', '2026-01-12');
  expect(end).toHaveAttribute('max', '2026-02-11');
  expect(end).toHaveValue('2026-01-12');
  expect(gpsApi.history).toHaveBeenLastCalledWith(143, '2026-01-11T17:00:00.000Z', '2026-01-12T16:59:59.999Z');
  fireEvent.change(begin, { target: { value: '2026-01-10' } });
  expect(begin).toHaveValue('2026-01-12');
  expect(screen.getByRole('button', { name: 'Hôm qua' })).toBeDisabled();
  expect(screen.getByLabelText('Từ giờ')).toHaveValue('00:00');
  expect(screen.getByLabelText('Đến giờ')).toHaveValue('24:00');
  fireEvent.change(screen.getByLabelText('Từ giờ'), { target: { value: '07:30' } });
  await waitFor(() => expect(gpsApi.history).toHaveBeenLastCalledWith(143, '2026-01-12T00:30:00.000Z', '2026-01-12T16:59:59.999Z'));
  fireEvent.change(screen.getByLabelText('Đến giờ'), { target: { value: '08:45' } });
  expect(screen.queryByRole('button', { name: 'Xem dữ liệu' })).toBeNull();
  await waitFor(() => expect(gpsApi.history).toHaveBeenLastCalledWith(143, '2026-01-12T00:30:00.000Z', '2026-01-12T01:45:00.000Z'));
});

it('loads each date immediately and keeps the full range when closing advanced filters', async () => {
  prepare();
  const day = (offset: number) => new Date(Date.now() + 7 * 3600000 - offset * 86400000).toISOString().slice(0, 10);
  const calendar = { from: day(60), through: day(0), available: [day(2), day(1), day(0)], pending: [] };
  vi.mocked(gpsApi.history).mockResolvedValue({ points: [], calendar });
  render(<MemoryRouter><GPSPlaybackPage /></MemoryRouter>);
  await screen.findByText(/Có dữ liệu 3 ngày/);
  expect(screen.queryByRole('button', { name: 'Xem dữ liệu' })).toBeNull();
  const at = (offset: number, time: string) => new Date(day(offset) + 'T' + time + '+07:00').toISOString();
  const history = vi.mocked(gpsApi.history);
  history.mockClear();
  fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: day(2) } });
  await waitFor(() => expect(history).toHaveBeenLastCalledWith(143, at(2, '00:00'), at(2, '23:59:59.999')));
  expect(history).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: day(0) } });
  await waitFor(() => expect(history).toHaveBeenLastCalledWith(143, at(2, '00:00'), expect.any(String)));
  expect(new Date(history.mock.calls.at(-1)![2]).getTime()).toBeGreaterThanOrEqual(Date.parse(at(0, '00:00')));
  fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: day(1) } });
  await waitFor(() => expect(history).toHaveBeenLastCalledWith(143, at(2, '00:00'), at(1, '23:59:59.999')));
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc bổ sung' }));
  fireEvent.change(screen.getByLabelText('Đến giờ'), { target: { value: '11:00' } });
  await waitFor(() => expect(history).toHaveBeenLastCalledWith(143, at(2, '00:00'), at(1, '11:00')));
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc bổ sung' }));
  await waitFor(() => expect(history).toHaveBeenLastCalledWith(143, at(2, '00:00'), at(1, '23:59:59.999')));
  fireEvent.click(screen.getByRole('button', { name: 'Hôm qua' }));
  await waitFor(() => expect(history).toHaveBeenLastCalledWith(143, at(1, '00:00'), at(1, '23:59:59.999')));
  fireEvent.click(screen.getByRole('button', { name: 'Hôm nay' }));
  await waitFor(() => expect(history).toHaveBeenLastCalledWith(143, at(0, '00:00'), expect.any(String)));
});

it('keeps the last chosen day on the map when an older response arrives late', async () => {
  prepare();
  const day = (offset: number) => new Date(Date.now() + 7 * 3600000 - offset * 86400000).toISOString().slice(0, 10);
  const calendar = { from: day(60), through: day(0), available: [day(2), day(1), day(0)], pending: [] };
  const data = (lat: number, offset: number) => ({
    calendar, points: [{ lat, lng: 106, time: day(offset) + 'T01:00:00Z', speed: 10, accOn: true, retransmitted: false, positionType: '1' }],
  });
  const history = vi.mocked(gpsApi.history);
  history.mockResolvedValue({ calendar, points: [] });
  render(<MemoryRouter><GPSPlaybackPage /></MemoryRouter>);
  await screen.findByText(/Có dữ liệu 3 ngày/);
  let release!: () => void;
  history.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(data(12, 2)); }));
  history.mockResolvedValueOnce(data(14, 1));
  fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: day(2) } });
  fireEvent.click(screen.getByRole('button', { name: 'Hôm qua' }));
  const map = screen.getByTestId('map');
  await waitFor(() => expect(map).toHaveTextContent('"lat":14'));
  await act(async () => release());
  expect(map).toHaveTextContent('"lat":14');
  expect(screen.getByLabelText('Từ ngày')).toHaveValue(day(1));
});

it('disables date selection and quick filters when there are no GPS points', async () => {
  prepare();
  const calendar = { from: '2026-01-01', through: '2026-03-01', available: [], pending: ['2026-03-01'] };
  vi.mocked(gpsApi.history).mockResolvedValue({ points: [], calendar });
  render(<MemoryRouter><GPSPlaybackPage /></MemoryRouter>);
  await screen.findByText(/Chưa có điểm GPS trong khoảng lưu/);
  expect(screen.getByLabelText('Từ ngày')).toBeDisabled();
  for (const name of ['Bộ lọc bổ sung', 'Hôm nay', 'Hôm qua']) {
    expect(screen.getByRole('button', { name })).toBeDisabled();
  }
});

it('loads real history with timezone-aware dates and scrubs to an actual sample', async () => {
  prepare();
  vi.mocked(gpsApi.live).mockResolvedValue({ vehicles: [vehicle], configured: true, error: 'Tracksolid 1006', rateLimited: true, lastSyncedAt: null });
  const today = new Date(); today.setHours(1, 0, 0, 0);
  const points = [0, 60, 120].map((seconds, index) => ({ lat: 13 + index / 100, lng: 106, time: new Date(today.getTime() + seconds * 1000).toISOString(), speed: index ? 20 : 0, accOn: true, retransmitted: false, positionType: '1' }));
  vi.mocked(gpsApi.history).mockResolvedValue({ points });
  render(<MemoryRouter><GPSPlaybackPage /></MemoryRouter>);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Phát hành trình' })).toBeEnabled(), { timeout: 10000 });
  expect(gpsApi.history).toHaveBeenCalledWith(143, expect.stringMatching(/Z$/), expect.stringMatching(/Z$/));
  const map = screen.getByTestId('map');
  const slider = screen.getByLabelText('Vị trí phát hành trình');
  fireEvent.change(slider, { target: { value: '30' } });
  expect(map).not.toHaveAttribute('data-path-color');
  fireEvent.change(slider, { target: { value: '60' } });
  expect(map).toHaveAttribute('data-path-color', '#f97316');
  expect(map).toHaveAttribute('data-progress-count', '2');
  fireEvent.change(slider, { target: { value: '120' } });
  expect(map).toHaveAttribute('data-progress-count', '3');
  fireEvent.change(slider, { target: { value: '60' } });
  expect(map).toHaveAttribute('data-progress-count', '2');
  expect(screen.getByTestId('map')).toHaveTextContent('"id":"current"');
  expect(screen.getByText(/20 km\/h · ACC bật/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Về đầu' }));
  expect(map).not.toHaveAttribute('data-path-color');
  expect(screen.getByRole('button', { name: 'Xuất KML' })).toBeEnabled();
  expect(screen.queryByText('Tracksolid 1006')).not.toBeInTheDocument();
  vi.mocked(gpsApi.history).mockRejectedValueOnce({ response: { status: 503, data: { error: { code: 'TRACKSOLID_RATE_LIMIT', retryAfterMs: 60000 } } } });
  act(() => window.dispatchEvent(new Event('thaco_refresh_current_page')));
  expect(await screen.findByText('Đang hiển thị hành trình đã tải.')).toHaveAttribute('role', 'status');
  expect(screen.getByRole('button', { name: 'Phát hành trình' })).toBeEnabled();
});
it('filters provider alarms by kind without adding driver explanations or fake speed thresholds', async () => {
  prepare();
  vi.mocked(gpsApi.alarms).mockResolvedValue({ items: [{ id: 's', vehicleId: 143, code: 'V143', plate: '2A-0490', imei: vehicle.gpsImei!, time: new Date().toISOString(), positioningTime: null, kind: 'speed', type: '6', name: 'Vượt tốc độ thiết bị', point: null, speed: 0, fenceId: null }, { id: 'o', vehicleId: 143, code: 'V143', plate: '2A-0490', imei: vehicle.gpsImei!, time: new Date().toISOString(), positioningTime: null, kind: 'offline', type: 'offline', name: 'Offline event', point: null, speed: null, fenceId: null }], page: 1, hasMore: false, limitReached: false, sourceCount: 2 });
  render(<MemoryRouter><SpeedAlertPage /></MemoryRouter>);
  await screen.findByText('Vượt tốc độ thiết bị');
  expect(screen.queryByText('Offline event')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  chooseSelect(screen.getByLabelText('Lọc loại sự kiện GPS'), 'geofence');
  expect(screen.queryByText('Vượt tốc độ thiết bị')).not.toBeInTheDocument();
  expect(screen.queryByText('GIẢI TRÌNH TÀI XẾ')).not.toBeInTheDocument();
  chooseSelect(screen.getByLabelText('Lọc loại sự kiện GPS'), 'ALL_SOURCE');
  expect(screen.getByText('Offline event')).toBeInTheDocument();
  expect(screen.getByText('Vượt tốc độ thiết bị')).toBeInTheDocument();
});
it('saves a drawn boundary only after saving, without vehicle assignment or alerts', async () => {
  prepare(); vi.mocked(gpsApi.fences).mockResolvedValue([]); vi.mocked(gpsApi.createFence).mockResolvedValue({ id: 'new-fence', warning: null });
  render(<MemoryRouter><GeofencePage /></MemoryRouter>);
  await waitFor(() => expect(gpsApi.fences).toHaveBeenCalled());
  fireEvent.click(screen.getByRole('button', { name: 'Vẽ vùng Geofence mới' }));
  expect(gpsApi.live).not.toHaveBeenCalled();
  expect(screen.getByTestId('map')).toHaveTextContent('"markers":[]');
  expect(screen.getByLabelText('Loại vùng cần vẽ')).toHaveValue('Khu vực');
  fireEvent.change(screen.getByLabelText('Tên vùng'), { target: { value: 'Vùng mới' } });
  chooseSelect(screen.getByLabelText('Hình dạng vùng'), 'circle');
  fireEvent.change(screen.getByLabelText('Bán kính vùng'), { target: { value: '300' } });
  expect(screen.queryByLabelText('Xe áp dụng geofence')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Cảnh báo ra vùng')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Chọn tâm trên bản đồ' }));
  expect(gpsApi.createFence).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu vùng' }));
  await waitFor(() => expect(gpsApi.createFence).toHaveBeenCalledWith({ name: 'Vùng mới', type: 'circle', points: [{ lat: 13, lng: 106 }], radius: 300, color: '#7c3aed', active: true, vehicleIds: [], alerts: [] }));
  expect(await screen.findByText('Đã lưu vùng Vùng mới trong hệ thống nội bộ.')).toBeInTheDocument();
});
it('draws and saves an open road with two points and offers area/road filters', async () => {
  prepare(); vi.mocked(gpsApi.fences).mockResolvedValue([]); vi.mocked(gpsApi.createFence).mockResolvedValue({ id: 'road', warning: null });
  render(<MemoryRouter><GeofencePage /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  expect(openSelect(screen.getByLabelText('Lọc loại vùng')).getAllByRole('option').map(option => option.title)).toEqual(['Tất cả', 'Khu vực', 'Đường']);
  fireEvent.click(screen.getByRole('button', { name: 'Vẽ vùng Geofence mới' }));
  chooseSelect(screen.getByLabelText('Loại vùng cần vẽ'), 'ROAD');
  expect(screen.queryByLabelText('Hình dạng vùng')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Tên vùng'), { target: { value: 'Đường văn phòng' } });
  for (const [lat, lng] of [['13', '106'], ['13.01', '106.01']]) {
    fireEvent.change(screen.getByLabelText('Vĩ độ đỉnh vùng'), { target: { value: lat } });
    fireEvent.change(screen.getByLabelText('Kinh độ đỉnh vùng'), { target: { value: lng } });
    fireEvent.click(screen.getByRole('button', { name: 'Thêm điểm' }));
  }
  expect(screen.getByTestId('map')).toHaveTextContent('"type":"polyline"');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu vùng' }));
  await waitFor(() => expect(gpsApi.createFence).toHaveBeenCalledWith({ name: 'Đường văn phòng', type: 'polyline', points: [{ lat: 13, lng: 106 }, { lat: 13.01, lng: 106.01 }], radius: undefined, color: '#7c3aed', active: true, vehicleIds: [], alerts: [] }));
});
it('hides geofence mutations from unit readers', async () => {
  prepare(); useAppStore.setState({ currentUser: { role: 'FARM_MANAGER' } as any }); vi.mocked(gpsApi.fences).mockResolvedValue([]);
  render(<MemoryRouter><GeofencePage /></MemoryRouter>);
  await waitFor(() => expect(gpsApi.fences).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: 'Vẽ vùng Geofence mới' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Tải tệp KMZ lên' })).not.toBeInTheDocument();
});

it('edits saved geometry, toggles activity and filters inactive zones without losing other map regions', async () => {
  prepare();
  const fence = { id: 'office', name: 'Văn phòng 94', type: 'polygon', points: [{ lat: 13, lng: 106 }, { lat: 13, lng: 106.01 }, { lat: 13.01, lng: 106.01 }], radius: null, active: true, vehicles: [], alerts: [], description: '', canDelete: true, updatedAt: '2026-10-22T02:00:00.000Z' };
  const paused = { ...fence, id: 'dp2', name: 'DP2', active: false, canDelete: false };
  vi.mocked(gpsApi.fences).mockResolvedValue([fence, paused]);
  vi.mocked(gpsApi.updateFence).mockResolvedValue({ id: fence.id, warning: null });
  render(<MemoryRouter initialEntries={['/gps/geofence?fenceId=office']}><GeofencePage /></MemoryRouter>);
  await screen.findByText('Văn phòng 94');
  expect(JSON.parse(screen.getByTestId('map').textContent!).regions).toHaveLength(2);
  fireEvent.click(screen.getByTitle('Điều chỉnh hình vẽ'));
  expect(screen.getByLabelText('Vĩ độ điểm 1')).toHaveValue(13);
  expect(screen.getByLabelText('Màu khu vực')).toHaveValue('#7c3aed');
  fireEvent.change(screen.getByLabelText('Màu khu vực'), { target: { value: '#16a34a' } });
  expect(screen.getByTestId('map')).toHaveTextContent('"color":"#16a34a"');
  expect(screen.getByLabelText('Màu R')).toHaveValue(22);
  expect(screen.getByLabelText('Màu G')).toHaveValue(163);
  expect(screen.getByLabelText('Màu B')).toHaveValue(74);
  fireEvent.change(screen.getByLabelText('Màu R'), { target: { value: '256' } });
  expect(screen.getByLabelText('Màu R')).toHaveValue(22);
  fireEvent.change(screen.getByLabelText('Mã màu HEX'), { target: { value: '#ffffff' } });
  for (const channel of ['R', 'G', 'B']) expect(screen.getByLabelText(`Màu ${channel}`)).toHaveValue(255);
  fireEvent.change(screen.getByLabelText('Mã màu HEX'), { target: { value: '#000000' } });
  for (const channel of ['R', 'G', 'B']) expect(screen.getByLabelText(`Màu ${channel}`)).toHaveValue(0);
  fireEvent.change(screen.getByLabelText('Màu R'), { target: { value: '13' } });
  fireEvent.change(screen.getByLabelText('Màu G'), { target: { value: '229' } });
  fireEvent.change(screen.getByLabelText('Màu B'), { target: { value: '178' } });
  expect(screen.getByLabelText('Mã màu HEX')).toHaveValue('#0de5b2');
  expect(screen.getByLabelText('Màu khu vực')).toHaveValue('#0de5b2');
  fireEvent.change(screen.getByLabelText('Mã màu HEX'), { target: { value: '#1a2b3c' } });
  expect(screen.getByLabelText('Màu R')).toHaveValue(26);
  expect(screen.getByLabelText('Màu G')).toHaveValue(43);
  expect(screen.getByLabelText('Màu B')).toHaveValue(60);
  fireEvent.change(screen.getByLabelText('Vĩ độ điểm 1'), { target: { value: '13.001' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu vùng' }));
  await waitFor(() => expect(gpsApi.updateFence).toHaveBeenCalledWith('office', expect.objectContaining({ points: [{ lat: 13.001, lng: 106 }, ...fence.points.slice(1)], active: true, color: '#1a2b3c', expectedUpdatedAt: fence.updatedAt })));
  await waitFor(() => expect(screen.queryByLabelText('Vĩ độ điểm 1')).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'Ngưng hoạt động' }));
  await waitFor(() => expect(gpsApi.updateFence).toHaveBeenLastCalledWith('office', expect.objectContaining({ active: false, expectedUpdatedAt: fence.updatedAt })));
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  chooseSelect(screen.getByLabelText('Lọc trạng thái vùng'), 'INACTIVE');
  expect(screen.queryByText('Văn phòng 94')).not.toBeInTheDocument();
  expect(screen.getByText('DP2')).toBeInTheDocument();
});

it('keeps local-zone actions and audit columns in both table views without loading GPS vehicles', async () => {
  prepare();
  vi.mocked(gpsApi.live).mockResolvedValue({ vehicles: [vehicle], configured: true, error: 'Tracksolid 1006', lastSyncedAt: null });
  vi.mocked(gpsApi.fences).mockResolvedValue([{ id: 'local-zone', name: 'Vùng nội bộ thử', type: 'circle', points: [{lat:13,lng:106}], radius: 300, alerts: [], description: '', vehicles: [{ id: 143, code: 'V143', plate: '2A-0490' }], canDelete: true, minSpeedKmH: 10, maxSpeedKmH: 30, source: 'LOCAL', createdUser: 'User #1', updatedUser: 'User #2', createdAt: '2026-10-21T08:00:00Z', updatedAt: '2026-10-21T09:00:00Z' }]);
  render(<MemoryRouter><GeofencePage /></MemoryRouter>);
  expect(await screen.findByText('Vùng nội bộ thử')).toBeInTheDocument();
  expect(gpsApi.live).not.toHaveBeenCalled();
  expect(screen.queryByText(/giới hạn yêu cầu vùng/)).not.toBeInTheDocument();
  for (const view of ['Cột chính', 'Hiện tất cả']) {
    fireEvent.click(screen.getByRole('tab', { name: view }));
    const headers = [...document.querySelectorAll('thead tr:first-child th')].filter(header => !header.hasAttribute('hidden')).map(header => header.textContent?.trim());
    expect(headers.slice(-3)).toEqual(['Trạng thái', 'User', 'Tác vụ']);
    expect(screen.getByTitle('Điều chỉnh hình vẽ')).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Giới hạn tốc độ' })).not.toBeInTheDocument();
    expect(headers).not.toContain('Cảnh báo');
    expect(headers).not.toContain('Tốc độ theo vùng');
    expect(screen.getByTitle('Xóa')).toBeEnabled();
    expect(screen.getByTitle('Lịch sử cập nhật vùng nội bộ Vùng nội bộ thử')).toBeInTheDocument();
  }
});

it('restores only explicitly saved KMZ choices for this user and complex', async () => {
  prepare();
  const user = { ...useAppStore.getState().currentUser!, id: 'kmz-test' };
  useAppStore.setState({ currentUser: user });
  vi.mocked(gpsApi.fences).mockResolvedValue([]);
  const file = { id: 'one', name: 'A.kmz', complexCode: 'KOUN_MOM', layers: [
    { id: 'road', name: 'Đường', count: 1 }, { id: 'area', name: 'Khu', count: 1 },
  ] } as Awaited<ReturnType<typeof gpsApi.addOverlay>>;
  vi.mocked(gpsApi.overlays).mockResolvedValue([file]);
  vi.mocked(gpsApi.overlayLayer).mockResolvedValue({ points: [], lines: [], polygons: [] });
  const mount = () => render(<MemoryRouter><GeofencePage /></MemoryRouter>);
  const key = 'fleet:geofence:kmz:kmz-test:ALL:ALL';
  localStorage.removeItem(key);
  try {
    const page = mount();
    fireEvent.click(await screen.findByLabelText('Đường'));
    fireEvent.click(screen.getByLabelText('Áp dụng độ mờ cho lớp Đường'));
    fireEvent.change(screen.getByLabelText('Độ mờ lớp phủ KMZ'), { target: { value: '37' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    expect(screen.getByText('Đã lưu cho các trang GPS trên trình duyệt này.')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Khu'));
    page.unmount();
    const playback = render(<MemoryRouter><GPSPlaybackPage /></MemoryRouter>);
    expect(await screen.findByLabelText('Đường')).toBeChecked();
    expect(screen.getByLabelText('Độ mờ lớp phủ KMZ')).toHaveValue('37');
    expect(screen.queryByRole('button', { name: 'Lưu cấu hình' })).toBeNull();
    fireEvent.click(screen.getByLabelText('Đường'));
    playback.unmount();
    const reopened = mount();
    expect(await screen.findByLabelText('Đường')).toBeChecked();
    expect(screen.getByLabelText('Khu')).not.toBeChecked();
    expect(screen.getByLabelText('Áp dụng độ mờ cho lớp Đường')).not.toBeChecked();
    expect(screen.getByLabelText('Độ mờ lớp phủ KMZ')).toHaveValue('37');
    await screen.findByText('Đến lớp');
    fireEvent.click(screen.getByLabelText('Lớp phủ KMZ'));
    fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
    reopened.unmount();
    const hidden = mount();
    expect(await screen.findByLabelText('Đường')).toBeChecked();
    expect(screen.getByLabelText('Lớp phủ KMZ')).not.toBeChecked();
    hidden.unmount();
    useAppStore.setState({ currentUser: { ...user, id: 'other' } });
    mount();
    expect(await screen.findByLabelText('Đường')).not.toBeChecked();
  } finally {
    localStorage.removeItem(key);
  }
});

it('toggles nested KMZ layers from their root without changing other layers', async () => {
  prepare();
  vi.mocked(gpsApi.fences).mockResolvedValue([]);
  const file = { id: 'one', name: 'KM.kmz', complexCode: 'KOUN_MOM', layers: [
    { id: 'a', name: 'KM / Đường', count: 1 }, { id: 'b', name: 'KM / DP / Khu', count: 1 },
    { id: 'c', name: 'Khác', count: 1 },
  ] } as Awaited<ReturnType<typeof gpsApi.addOverlay>>;
  vi.mocked(gpsApi.overlays).mockResolvedValue([file]);
  vi.mocked(gpsApi.overlayLayer).mockResolvedValue({ points: [], lines: [], polygons: [] });
  render(<MemoryRouter><GeofencePage /></MemoryRouter>);
  const root = await screen.findByLabelText('Hiển thị nhóm KM');
  fireEvent.click(root);
  expect(screen.getByLabelText('Khu')).toBeChecked();
  expect(screen.getByLabelText('Đường')).toBeChecked();
  expect(screen.getByLabelText('Khác')).not.toBeChecked();
  fireEvent.click(screen.getByLabelText('Áp dụng độ mờ cho nhóm KM'));
  expect(screen.getByLabelText('Áp dụng độ mờ cho lớp Khu')).not.toBeChecked();
  fireEvent.click(screen.getByLabelText('Khu'));
  expect(root).toBePartiallyChecked();
});

it('shows the current GPS summary on request without changing local geofences', async () => {
  useAppStore.setState({ currentUser: { role: 'SUPER_ADMIN' } as any });
  vi.mocked(gpsApi.fences).mockResolvedValue([]);
  vi.mocked(gpsApi.live).mockResolvedValue({ vehicles: [{ ...vehicle, connectionState: 'INACTIVE' }], configured: true, error: null, lastSyncedAt: null });
  render(<MemoryRouter><GeofencePage /></MemoryRouter>);
  fireEvent.click(await screen.findByText('Trạng thái GPS hiện tại trong phạm vi quản lý'));
  const summary = await screen.findByLabelText('Tình trạng GPS hiện tại');
  await waitFor(() => expect(summary).toHaveTextContent('Chưa kích hoạt1'));
  expect(summary).not.toHaveTextContent('Cảnh báo bổ sung');
  expect(summary).not.toHaveTextContent('Mất kết nối quá 7 ngày');
  expect(summary.querySelectorAll('b')).toHaveLength(5);
});

it('filters playback vehicles by current GPS state and keeps date fields visible', async () => {
  prepare();
  const offline = { ...vehicle, id: 144, gpsImei: '222', connectionState: 'OFFLINE' as const };
  vi.mocked(gpsApi.live).mockResolvedValue({ vehicles: [vehicle, offline], configured: true, error: null, lastSyncedAt: null });
  vi.mocked(gpsApi.history).mockResolvedValue({ points: [] });
  render(<MemoryRouter><GPSPlaybackPage /></MemoryRouter>);
  const summary = within(screen.getByLabelText('Tình trạng GPS hiện tại'));
  const all = await summary.findByRole('button', { name: /Tổng số thiết bị 2/ });
  expect(summary.getAllByRole('button')).toHaveLength(6);
  expect(screen.getByLabelText('Từ ngày')).toBeVisible();
  expect(screen.getByLabelText('Đến ngày')).toBeVisible();
  fireEvent.click(summary.getByRole('button', { name: /Mất kết nối 1/ }));
  await waitFor(() => expect(gpsApi.history).toHaveBeenLastCalledWith(144, expect.any(String), expect.any(String)));
  fireEvent.click(summary.getByRole('button', { name: /Dừng xe 0/ }));
  expect(screen.queryByRole('button', { name: 'Xem dữ liệu' })).toBeNull();
  expect(screen.getByText(/Không có xe ở trạng thái này/)).toBeVisible();
  fireEvent.click(all);
  await waitFor(() => expect(gpsApi.history).toHaveBeenLastCalledWith(143, expect.any(String), expect.any(String)));
});

it('distinguishes incomplete local history from a confirmed empty route', async () => {
  prepare();
  vi.mocked(gpsApi.history).mockResolvedValue({ points: [], partial: true });
  render(<MemoryRouter><GPSPlaybackPage /></MemoryRouter>);
  expect(await screen.findByText(/Hành trình chưa đồng bộ đủ/)).toHaveAttribute('role', 'status');
  expect(screen.queryByText(/Không có mẫu định vị trong khoảng/)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Phát hành trình' })).toBeDisabled();
  vi.mocked(gpsApi.history).mockResolvedValue({ points: [], partial: false });
  act(() => window.dispatchEvent(new Event('thaco_refresh_current_page')));
  expect(await screen.findByText(/Không có mẫu định vị trong khoảng/)).toBeVisible();
  expect(screen.queryByText(/Hành trình chưa đồng bộ đủ/)).not.toBeInTheDocument();
});
