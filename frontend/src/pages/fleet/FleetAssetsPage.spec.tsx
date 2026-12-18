import React from 'react';
import { FleetStatusModal } from '../../components/fleet/FleetStatusModal';
import { mergeFleetAssets } from '../../utils/fleetAssets';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { FleetAssetsPage } from './FleetAssetsPage';
import { apiClient, apiService } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';

vi.mock('../../api/client', () => ({
  apiClient: { get: vi.fn(async (_url, config) => ({ data: { data: config?.params?.type === 'VEHICLE_GROUP' ? [
    { code: 'MAY_CONG_TRINH', name: 'Công trình chuẩn' }, { code: 'MAY_NONG_NGHIEP', name: 'Nông nghiệp chuẩn' },
    { code: 'XE_VAN_TAI_CONG_VU', name: 'Vận tải chuẩn' }, { code: 'THIET_BI_PHU_TRO', name: 'MMTB chuẩn' },
  ] : [{ code: 'DAN_CAY', name: 'Dàn cày', metadataJson: { assetGroup: 'THIET_BI_PHU_TRO' } }] } })), delete: vi.fn(), patch: vi.fn() },
  apiService: {
    getVehicleFilterOptions: vi.fn().mockResolvedValue({}), getManufacturers: vi.fn().mockResolvedValue([]), getModels: vi.fn().mockResolvedValue([]),
    getVehicles: vi.fn().mockImplementation(async (params) => [
      { id: 'V1', internalCode: 'XE-01', brandModel: 'Máy đào', vehicleCategory: 'Máy đào', vehicleTypeCode: 'MDA', assetGroup: 'MAY_CONG_TRINH', status: 'idle', teamUnit: 'Đội 1', managementUnitId: 1, manufacturer: 'KOBELCO', inspectionExpiryDate: '2020-01-01T00:00:00Z' },
      { id: 'V2', internalCode: 'MAY-02', brandModel: 'Máy độc lập', vehicleCategory: 'Máy phát điện', vehicleTypeCode: 'MPD', assetGroup: 'THIET_BI_PHU_TRO', isAssignable: false, status: 'idle', teamUnit: 'Chưa phân bổ' },
    ].map(item => ({ ...item, catalogAttributes: { ownership: params?.ownership || 'KLH' } }))),
    getAllImplements: vi.fn().mockImplementation(async (params) => ({ items: [{ id: 1, code: 'NC-01', name: 'Nông cụ 1', category: 'DAN_CAY', unit: 'KOUN_MOM', technicalCondition: 'NEED_REPAIR', status: 'ATTACHED', currentVehicleId: 1, catalogAttributes: { ownership: params?.ownership || 'KLH' } }] })),
    getVehicleTypes: vi.fn().mockResolvedValue([{ id: 1, active: true, code: 'MDA', name: 'Máy đào', assetGroup: 'MAY_CONG_TRINH' }, { id: 2, active: true, code: 'MPD', name: 'Máy phát điện', assetGroup: 'THIET_BI_PHU_TRO' }]),
  },
}));
vi.mock('./VehiclesPage', () => ({ VehiclesPage: ({ profileId, assetScope, onProfileClose }: any) => <div role="dialog" aria-label={`Xe ${profileId} ${assetScope}`}><button onClick={onProfileClose}>Đóng hồ sơ</button></div> }));
vi.mock('./EquipmentPage', () => ({ EquipmentPage: ({ profileId, onProfileClose }: any) => <div role="dialog" aria-label={`MMTB ${profileId}`}><button onClick={onProfileClose}>Đóng hồ sơ</button></div> }));
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.useRealTimers(); usePermissions.setState({ userId: '', access: null }); window.history.replaceState({}, '', '/'); });
const user = { id: 1, username: 'operator', code: 'QLTH-01', fullName: 'Operator', role: 'SUPER_ADMIN' };

it.each(['/doi-xe', '/doi-xe/xe-thue'])('uses saved archive rights and sends a reason for either asset on %s', async path => {
  window.history.replaceState({}, '', path);
  useAppStore.setState({ currentUser: { ...user, id: 99, role: 'FARM_MANAGER', permissionGroupId: 15 } as any, selectedKLH: 'ALL' });
  const permissions = { fleet: ['view', 'delete'], rental: ['view', 'delete'] };
  usePermissions.setState({ userId: '99', access: { groupId: 15, isActive: true, permissions, screens: [
    { key: 'fleet', group: 'Xe', name: 'Mua', paths: ['^/doi-xe$'], actions: ['view', 'delete'] },
    { key: 'rental', group: 'Xe', name: 'Thuê', paths: ['^/doi-xe/xe-thue$'], actions: ['view', 'delete'] },
  ], actions: {} } });
  const prompt = vi.spyOn(window, 'prompt').mockReturnValue('Lưu trữ theo biên bản');
  vi.mocked(apiClient.delete).mockResolvedValue({ data: {} } as any);
  const { unmount } = render(<MemoryRouter initialEntries={[path]}><FleetAssetsPage /></MemoryRouter>);
  const row = await screen.findByRole('row', { name: /XE-01 Máy đào/ });
  fireEvent.click(within(row).getByRole('button', { name: 'Loại biên' }));
  await waitFor(() => expect(apiClient.delete).toHaveBeenCalledWith('/vehicles/1', { data: { reason: 'Lưu trữ theo biên bản' } }));
  const implement = await screen.findByRole('row', { name: /NC-01 Nông cụ 1/ });
  fireEvent.click(within(implement).getByRole('button', { name: 'Loại biên' }));
  await waitFor(() => expect(apiClient.delete).toHaveBeenCalledWith('/implements/1', { data: { reason: 'Lưu trữ theo biên bản' } }));
  prompt.mockRestore();
  unmount();
  permissions.fleet = ['view']; permissions.rental = ['view'];
  render(<MemoryRouter initialEntries={[path]}><FleetAssetsPage /></MemoryRouter>);
  await screen.findByRole('row', { name: /XE-01 Máy đào/ });
  expect(screen.queryByRole('button', { name: 'Loại biên' })).toBeNull();
});

it.each(['/doi-xe', '/doi-xe/xe-thue'])('clears review filters when switching ownership from %s', async path => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL', selectedRegion: 'ALL' });
  vi.mocked(apiService.getVehicles).mockResolvedValueOnce([{
    id: 'V1', internalCode: 'REVIEW-01', brandModel: 'Xe cần đối chiếu', status: 'idle',
    catalogAttributes: { ownership: path.endsWith('xe-thue') ? 'THUÊ' : 'KLH', classificationReview: 'Cần kiểm tra' },
  }] as any);
  const target = path.endsWith('xe-thue') ? '/doi-xe' : '/doi-xe/xe-thue';
  render(<MemoryRouter initialEntries={[path]}><Link to={target}>Đổi nguồn</Link><FleetAssetsPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Chờ đối chiếu (1)' }));
  expect(screen.queryByRole('button', { name: 'NC-01' })).toBeNull();
  fireEvent.click(screen.getByRole('link', { name: 'Đổi nguồn' }));
  await screen.findByRole('button', { name: 'NC-01' });
  expect(screen.getByText('3 / 3 hồ sơ')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Chờ đối chiếu (1)' })).toBeNull();
});

it('counts the review filter and lets the user reset it', async () => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL', selectedRegion: 'ALL' });
  vi.mocked(apiService.getVehicles).mockResolvedValueOnce([{
    id: 'V1', internalCode: 'REVIEW-01', brandModel: 'Xe cần đối chiếu', status: 'idle',
    catalogAttributes: { ownership: 'KLH', classificationReview: 'Cần kiểm tra' },
  }] as any);
  render(<MemoryRouter initialEntries={['/doi-xe']}><FleetAssetsPage /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Chờ đối chiếu (1)' }));
  expect(screen.getByRole('button', { name: /Bộ lọc nâng cao/ })).toHaveTextContent('1');
  fireEvent.click(screen.getByRole('button', { name: /^Đặt lại$/ }));
  expect(screen.getByRole('button', { name: 'NC-01' })).toBeVisible();
});

it.each(['/doi-xe', '/doi-xe/xe-thue'])('orders the overview sections and hides each independently without clearing filters on %s', async path => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL' });
  render(<MemoryRouter initialEntries={[path]}><FleetAssetsPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'NC-01' });
  const titles = path.endsWith('xe-thue')
    ? ['Nhóm danh mục Xe & MMTB', 'Tình trạng vận hành', 'Tình trạng hợp đồng thuê', 'Hạn đăng kiểm / Kiểm định', 'Sửa chữa / bảo dưỡng']
    : ['Nhóm danh mục Xe & MMTB', 'Tình trạng vận hành', 'Hạn đăng kiểm / Kiểm định', 'Sửa chữa / bảo dưỡng'];
  const overview = screen.getByRole('region', { name: 'Tổng quan Xe/MMTB' });
  expect(screen.queryByText(/Hồ sơ định danh, thông số kỹ thuật và đơn vị sử dụng/)).not.toBeInTheDocument();
  expect(within(overview).queryByRole('link', { name: 'Phân bổ & Điều chuyển' })).not.toBeInTheDocument();
  expect(within(overview).getAllByRole('heading', { level: 2 }).map(item => item.textContent?.trim())).toEqual(titles);
  fireEvent.click(screen.getByRole('button', { name: 'Đang làm việc / Đang chờ vận hành 2' }));
  expect(screen.queryByRole('button', { name: 'NC-01' })).toBeNull();
  for (const title of titles) {
    const toggle = screen.getByRole('button', { name: `Ẩn ${title}` });
    const content = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    fireEvent.click(toggle);
    expect(content).not.toBeVisible();
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Hiện ' + title })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'NC-01' })).toBeNull();
    for (const other of titles.filter(item => item !== title)) expect(screen.getByRole('button', { name: `Ẩn ${other}` })).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(toggle);
    expect(content).toBeVisible();
  }
  expect(screen.getByRole('button', { name: 'Đang làm việc / Đang chờ vận hành 2' })).toHaveAttribute('aria-pressed', 'true');
  if (path.endsWith('xe-thue')) {
    const rental = screen.getByRole('region', { name: 'Tình trạng hợp đồng thuê' });
    fireEvent.click(within(rental).getByRole('button', { name: 'Còn hạn 0' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn Tình trạng hợp đồng thuê' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hiện Tình trạng hợp đồng thuê' }));
    expect(within(rental).getByRole('button', { name: 'Còn hạn 0' })).toHaveAttribute('aria-pressed', 'true');
  } else {
    expect(screen.queryByRole('region', { name: 'Tình trạng hợp đồng thuê' })).toBeNull();
    expect(screen.queryByText(/Không áp dụng hợp đồng thuê cho hồ sơ/)).toBeNull();
  }
  expect(apiClient.delete).not.toHaveBeenCalled();
});

it('shows four rental cards, filters by one at a time and shows all again on the second click', async () => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-11-06T01:00:00Z'));
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL' });
  const row = { id: 'V1', internalCode: 'CONTRACT-VALID', brandModel: 'Xe thuê', assetGroup: 'MAY_CONG_TRINH', status: 'idle', catalogAttributes: { ownership: 'THUÊ' }, rentalStartDate: '2026-01-01', rentalEndDate: '2026-12-07' };
  vi.mocked(apiService.getVehicles).mockResolvedValueOnce([
    row, { ...row, id: 'V2', internalCode: 'CONTRACT-SOON', rentalEndDate: '2026-12-06' },
    { ...row, id: 'V3', internalCode: 'CONTRACT-EXPIRED', rentalEndDate: '2026-11-05' },
    { ...row, id: 'V4', internalCode: 'CONTRACT-RETIRED', rentalEndDate: '2026-11-05', catalogAttributes: { ownership: 'THUÊ', contractStatus: 'Loại biên' } },
    { ...row, id: 'V5', internalCode: 'CONTRACT-MISSING', rentalEndDate: undefined },
    { ...row, id: 'V6', internalCode: 'CONTRACT-PAUSED', rentalEndDate: '2026-11-05', rentalState: 'PAUSED' },
  ] as any);
  vi.mocked(apiService.getAllImplements).mockResolvedValueOnce({ items: [{ id: 7, code: 'TOOL-RETIRED', name: 'Thiết bị thuê loại biên', category: 'DAN_CAY', unit: 'KOUN_MOM', status: 'IN_DEPOT', catalogAttributes: { ownership: 'THUÊ', contractStatus: 'Loại biên' } }] } as any);
  render(<MemoryRouter initialEntries={['/doi-xe/xe-thue']}><FleetAssetsPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'CONTRACT-VALID' });
  const cards = within(screen.getByRole('region', { name: 'Tình trạng hợp đồng thuê' }));
  expect(cards.getAllByRole('button', { pressed: false })).toHaveLength(4);
  expect(screen.queryByText('Tình trạng vận hành & kiểm định')).toBeNull();
  const operation = within(screen.getByRole('region', { name: 'Tình trạng vận hành' }));
  expect(operation.getByRole('heading', { name: 'Tình trạng vận hành' })).toBeVisible();
  expect(operation.getByLabelText('Thống kê và lọc nhanh')).toBeVisible();
  const inspections = within(screen.getByRole('region', { name: 'Hạn đăng kiểm / Kiểm định' }));
  expect(inspections.getByRole('heading', { name: 'Hạn đăng kiểm / Kiểm định' })).toBeVisible();
  expect(inspections.getByLabelText('Thống kê kiểm định')).toBeVisible();
  expect(operation.queryByRole('heading', { name: 'Tình trạng hợp đồng thuê' })).toBeNull();
  expect(cards.queryByRole('heading', { name: 'Tình trạng vận hành' })).toBeNull();
  const states = [['Còn hạn 1', ['CONTRACT-VALID']], ['Sắp hết hạn 1', ['CONTRACT-SOON']], ['Quá hạn 1', ['CONTRACT-EXPIRED']], ['Đã loại biên 2', ['CONTRACT-RETIRED', 'TOOL-RETIRED']]] as const;
  for (const [name, codes] of states) {
    const card = cards.getByRole('button', { name }); fireEvent.click(card);
    expect(card).toHaveAttribute('aria-pressed', 'true');
    for (const code of ['CONTRACT-VALID', 'CONTRACT-SOON', 'CONTRACT-EXPIRED', 'CONTRACT-RETIRED', 'CONTRACT-MISSING', 'CONTRACT-PAUSED', 'TOOL-RETIRED']) expect(!!screen.queryByRole('button', { name: code })).toBe(codes.some(expected => expected === code));
    fireEvent.click(card); expect(card).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'CONTRACT-MISSING' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'CONTRACT-PAUSED' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'TOOL-RETIRED' })).not.toBeInTheDocument();
  }
  fireEvent.click(cards.getByRole('button', { name: 'Còn hạn 1' }));
  fireEvent.click(cards.getByRole('button', { name: 'Quá hạn 1' }));
  expect(screen.queryByRole('button', { name: 'CONTRACT-VALID' })).toBeNull();
  expect(screen.getByRole('button', { name: 'CONTRACT-EXPIRED' })).toBeVisible();
  expect(cards.getByText(/1 hồ sơ chưa đủ thông tin thời hạn/)).toBeVisible();
  expect(cards.queryByRole('button', { name: /Tạm dừng/ })).toBeNull();
  fireEvent.click(within(screen.getByLabelText('Nhóm Xe/MMTB', { selector: 'div' })).getByRole('button', { name: /MMTB chuẩn/ }));
  expect(cards.getByRole('button', { name: 'Đã loại biên 1' })).toBeVisible();
  fireEvent.click(cards.getByRole('button', { name: 'Đã loại biên 1' }));
  expect(screen.getByRole('button', { name: 'TOOL-RETIRED' })).toBeVisible();
  fireEvent.click(cards.getByRole('button', { name: 'Đã loại biên 1' }));
  expect(screen.queryByRole('button', { name: 'TOOL-RETIRED' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'CONTRACT-VALID' })).toBeNull();
  expect(apiClient.delete).not.toHaveBeenCalled();
});

it('updates the rental countdown after Vietnam midnight without reloading fleet data', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-10-28T16:59:40Z'));
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL' });
  vi.mocked(apiService.getVehicles).mockResolvedValueOnce([{ id: 'V8', internalCode: 'THUE-DEM', brandModel: 'Xe thuê', status: 'idle', catalogAttributes: { ownership: 'THUÊ' }, rentalStartDate: '2026-10-01', rentalEndDate: '2026-11-27', inspectionExpiryDate: '2099-01-01' }] as any);
  vi.mocked(apiService.getAllImplements).mockResolvedValueOnce({ items: [] } as any);
  render(<MemoryRouter initialEntries={['/doi-xe/xe-thue']}><FleetAssetsPage /></MemoryRouter>);
  expect(await screen.findByText('Hợp đồng thuê: Còn 30 ngày')).toBeVisible();
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(screen.getByText('Hợp đồng thuê: Còn 29 ngày')).toBeVisible();
  expect(apiService.getVehicles).toHaveBeenCalledOnce();
});

it('moves an expiring contract into overdue after Vietnam midnight and keeps its selected filter consistent', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-11-06T16:59:40Z'));
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL' });
  vi.mocked(apiService.getVehicles).mockResolvedValueOnce([{ id: 'V8', internalCode: 'RENTAL-MIDNIGHT', brandModel: 'Xe thuê', assetGroup: 'MAY_CONG_TRINH', status: 'idle', catalogAttributes: { ownership: 'THUÊ' }, rentalStartDate: '2026-01-01', rentalEndDate: '2026-11-06' }] as any);
  vi.mocked(apiService.getAllImplements).mockResolvedValueOnce({ items: [] } as any);
  render(<MemoryRouter initialEntries={['/doi-xe/xe-thue']}><FleetAssetsPage /></MemoryRouter>);
  const cards = within(await screen.findByRole('region', { name: 'Tình trạng hợp đồng thuê' }));
  await screen.findByRole('button', { name: 'Sắp hết hạn 1' });
  fireEvent.click(cards.getByRole('button', { name: 'Sắp hết hạn 1' }));
  expect(screen.getByRole('button', { name: 'RENTAL-MIDNIGHT' })).toBeVisible();
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
  expect(cards.getByRole('button', { name: 'Sắp hết hạn 0' })).toHaveAttribute('aria-pressed', 'true');
  expect(cards.getByRole('button', { name: 'Quá hạn 1' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'RENTAL-MIDNIGHT' })).toBeNull();
  fireEvent.click(cards.getByRole('button', { name: 'Sắp hết hạn 0' }));
  expect(screen.getByRole('button', { name: 'RENTAL-MIDNIGHT' })).toBeVisible();
  expect(apiService.getVehicles).toHaveBeenCalledOnce();
});

it.each(['/doi-xe', '/doi-xe/xe-thue'])('filters the manual maintenance status and hides due information on %s', async path => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL', selectedRegion: 'ALL' });
  const rented = path.endsWith('/xe-thue');
  vi.mocked(apiService.getVehicles).mockResolvedValueOnce([
    { internalCode: 'BD-DO', status: 'maintenance', maintenanceHourStandardId: 1, maintenanceKmStandardId: 2, maintenanceAlertTier: 'RED' },
    { internalCode: 'BD-VANG', maintenanceKmStandardId: 2, maintenanceAlertTier: 'AMBER' },
    { internalCode: 'BD-XANH', maintenanceHourStandardId: 1, maintenanceAlertTier: 'GREEN' },
    { internalCode: 'BD-THIEU', maintenanceHourStandardId: null, maintenanceKmStandardId: null, maintenanceAlertTier: 'GREEN' },
    { internalCode: 'BD-LOAI-BIEN', maintenanceHourStandardId: 1, maintenanceAlertTier: 'RED', isLiquidated: true },
    { internalCode: 'BD-KHAC-NGUON', maintenanceHourStandardId: 1, maintenanceAlertTier: 'RED', catalogAttributes: { ownership: rented ? 'KLH' : 'THUÊ' } },
  ].map((asset, index) => ({
    id: 'V' + (index + 1), brandModel: 'Máy đào', assetGroup: 'MAY_CONG_TRINH', status: 'idle',
    catalogAttributes: { ownership: rented ? 'THUÊ' : 'KLH' }, ...asset,
  })) as any);
  render(<MemoryRouter initialEntries={[path]}><FleetAssetsPage /></MemoryRouter>);
  const panel = within(screen.getByRole('region', { name: 'Sửa chữa / bảo dưỡng' }));
  const maintenance = await panel.findByRole('button', { name: 'Bảo dưỡng 1' });
  expect(within(panel.getByLabelText('Thống kê sửa chữa và bảo dưỡng')).getAllByRole('button')).toHaveLength(3);
  expect(panel.queryByText('Xe có hạn bảo dưỡng')).toBeNull();
  expect(screen.queryByText(/^Bảo dưỡng: (Đến hạn|Sắp đến hạn)$/)).toBeNull();
  fireEvent.click(maintenance);
  expect(maintenance).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'BD-DO' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'BD-VANG' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'NC-01' })).not.toBeInTheDocument();
  expect(screen.getByText('1 / 5 hồ sơ')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /^Đặt lại$/ }));
  expect(maintenance).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('button', { name: 'NC-01' })).toBeVisible();
});

it.each(['/doi-xe', '/doi-xe/xe-thue'])('uses the shared workshop card without separate tabs, and counts each vehicle once on %s', async path => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL', selectedRegion: 'ALL' });
  const ownership = path.endsWith('/xe-thue') ? 'THUÊ' : 'KLH';
  vi.mocked(apiService.getVehicles).mockResolvedValueOnce([
    { internalCode: 'SC-CAN', status: 'repair' },
    { internalCode: 'SC-DANG', status: 'workshop', activeWorkshopTypes: ['REPAIR'] },
    { internalCode: 'BD-DANG', status: 'workshop', activeWorkshopTypes: ['MAINTENANCE'] },
    { internalCode: 'SC-BD-DANG', status: 'workshop', activeWorkshopTypes: ['REPAIR', 'MAINTENANCE'] },
    { internalCode: 'BD-DEN-HAN', status: 'idle', maintenanceHourStandardId: 1, maintenanceAlertTier: 'RED' },
    { internalCode: 'BD-TAY', status: 'maintenance', maintenanceHourStandardId: 1, maintenanceAlertTier: 'RED' },
    { internalCode: 'SC-HOAN-TAT', status: 'idle', activeWorkshopTypes: [] },
    { internalCode: 'SC-LOAI-BIEN', status: 'workshop', activeWorkshopTypes: ['REPAIR'], isLiquidated: true },
    { internalCode: 'SC-KHAC-NGUON', status: 'workshop', activeWorkshopTypes: ['REPAIR'], catalogAttributes: { ownership: ownership === 'KLH' ? 'THUÊ' : 'KLH' } },
  ].map((row, index) => ({
    id: 'V' + (index + 1), brandModel: 'Máy đào', assetGroup: 'MAY_CONG_TRINH', catalogAttributes: { ownership }, ...row,
  })) as any);
  render(<MemoryRouter initialEntries={[path]}><FleetAssetsPage /></MemoryRouter>);
  const panel = within(screen.getByRole('region', { name: 'Sửa chữa / bảo dưỡng' }));
  const active = await panel.findByRole('button', { name: 'Đang sửa chữa / bảo dưỡng 3' });
  const waiting = panel.getByRole('button', { name: 'Sửa chữa 2' });
  expect(screen.queryByRole('tab', { name: 'Xe đi sửa chữa / bảo dưỡng' })).not.toBeInTheDocument();
  expect(screen.queryByRole('tab', { name: 'Danh sách Xe/MMTB' })).not.toBeInTheDocument();

  fireEvent.click(waiting);
  expect(screen.getByRole('button', { name: 'SC-CAN' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'NC-01' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'SC-DANG' })).not.toBeInTheDocument();

  fireEvent.click(active);
  expect(active).toHaveAttribute('aria-pressed', 'true');
  expect(waiting).toHaveAttribute('aria-pressed', 'false');
  for (const code of ['SC-DANG', 'BD-DANG', 'SC-BD-DANG']) {
    const row = within(screen.getByRole('button', { name: code }).closest('tr')!);
    expect(row.getByText('Đang sửa chữa / bảo dưỡng', { exact: true })).toBeVisible();
  }
  ['SC-CAN', 'SC-HOAN-TAT', 'BD-DEN-HAN', 'SC-LOAI-BIEN', 'SC-KHAC-NGUON', 'NC-01'].forEach(code =>
    expect(screen.queryByRole('button', { name: code })).not.toBeInTheDocument());

  fireEvent.click(panel.getByRole('button', { name: 'Bảo dưỡng 1' }));
  expect(active).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('button', { name: 'BD-TAY' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'SC-DANG' })).not.toBeInTheDocument();

  fireEvent.click(active);
  fireEvent.click(screen.getByRole('button', { name: /^Đặt lại$/ }));
  expect(active).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('button', { name: 'SC-CAN' })).toBeVisible();
  expect(apiService.getVehicles).toHaveBeenCalled();
});

it.each(['/doi-xe', '/doi-xe/xe-thue'])('separates operating statuses from independent GPS, inspection and allocation filters on %s', async path => {
  const bounds = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 20, y: 20, top: 20, left: 20, right: 340, bottom: 56, width: 320, height: 36, toJSON: () => ({}) });
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL' });
  vi.mocked(apiService.getVehicles).mockResolvedValueOnce([
    { id: 'V1', internalCode: 'CHO-GPS', brandModel: 'Xe chờ có GPS', assetGroup: 'MAY_CONG_TRINH', status: 'idle', managementUnitId: 1, teamUnit: 'Đội 1', gpsImei: 'GPS-1', inspectionExpiryDate: '2000-01-01', maintenanceAlertTier: 'AMBER', conditionStatus: 'Hỏng bơm thủy lực' },
    { id: 'V2', internalCode: 'CHO-THIEU', brandModel: 'Xe chờ chưa bổ sung', assetGroup: 'MAY_NONG_NGHIEP', status: 'idle', teamUnit: 'Chưa phân bổ' },
    { id: 'V3', internalCode: 'DANG-CHAY', brandModel: 'Xe đang chạy', assetGroup: 'XE_VAN_TAI_CONG_VU', status: 'active', dailyWorkUntil: new Date(Date.now() + 3600000).toISOString(), managementUnitId: 1, teamUnit: 'Đội 1', gpsImei: 'GPS-3', inspectionExpiryDate: '2099-01-01' },
    { id: 'V4', internalCode: 'MMTB-CO-HAN', brandModel: 'Máy phát điện', assetGroup: 'TAI_SAN_KHAC', status: 'idle', inspectionExpiryDate: '2000-01-01' },
  ].map(item => ({ ...item, catalogAttributes: { ownership: path.endsWith('/xe-thue') ? 'THUÊ' : 'KLH' } })) as any);
  vi.mocked(apiService.getAllImplements).mockResolvedValueOnce({ items: [] } as any);
  render(<MemoryRouter initialEntries={[path]}><FleetAssetsPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'CHO-GPS' });
  const operating = within(screen.getByRole('region', { name: 'Tình trạng vận hành' }));
  expect(operating.queryByRole('button', { name: /Xe có hạn kiểm định/ })).toBeNull();
  const inspections = within(screen.getByRole('region', { name: 'Hạn đăng kiểm / Kiểm định' }));
  const dated = inspections.getByRole('button', { name: 'Xe có hạn kiểm định 2' });
  fireEvent.click(dated);
  expect(dated).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'CHO-GPS' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'DANG-CHAY' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'CHO-THIEU' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'MMTB-CO-HAN' })).toBeNull();
  fireEvent.click(dated);
  expect(dated).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('button', { name: 'CHO-THIEU' })).toBeVisible();
  expect(screen.getByRole('columnheader', { name: 'CẢNH BÁO HẠN' })).toBeVisible();
  const row = within(screen.getByRole('row', { name: /CHO-GPS/ }));
  expect(row.queryByText('Bảo dưỡng: Sắp đến hạn')).toBeNull();
  expect(row.getByText('Kiểm định: Đến / Quá hạn')).toBeVisible();
  expect(row.queryByText('Kỹ thuật: Hỏng bơm thủy lực')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Bộ lọc nâng cao/ }));
  const choose = async (label: string, value: string) => {
    fireEvent.click(screen.getByRole('textbox', { name: label }));
    const empty = { GPS: 'Tất cả GPS', 'Kiểm định': 'Tất cả kiểm định', 'Phân bổ': 'Tất cả phân bổ' }[label]!;
    const options = (await screen.findByText(empty, { exact: true })).parentElement!.parentElement!;
    fireEvent.click(within(options).getByText(value, { exact: true }));
  };
  fireEvent.click(screen.getByRole('textbox', { name: 'Trạng thái Xe/MMTB' }));
  const menu = (await screen.findByText('Tất cả trạng thái', { exact: true })).parentElement!.parentElement!;
  expect(Array.from(menu.children).map(item => item.textContent?.replace('✓', '').trim())).toEqual(['Tất cả trạng thái', 'Đang làm việc', 'Đang chờ vận hành', 'Bảo dưỡng', 'Sửa chữa', 'Đang sửa chữa / bảo dưỡng', 'Đã loại biên']);
  fireEvent.click(within(menu).getByText('Đang chờ vận hành', { exact: true }));
  expect(screen.queryByRole('button', { name: 'DANG-CHAY' })).toBeNull();
  await choose('GPS', 'Đã gắn GPS');
  await choose('Kiểm định', 'Quá hạn kiểm định');
  await choose('Phân bổ', 'Đã phân bổ đơn vị');
  expect(screen.getByRole('button', { name: 'CHO-GPS' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'CHO-THIEU' })).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Trạng thái Xe/MMTB' })).toHaveValue('Đang chờ vận hành');
  fireEvent.click(screen.getByTitle('Đặt lại tất cả bộ lọc'));
  await choose('GPS', 'Chưa gắn GPS');
  await choose('Kiểm định', 'Chưa có hạn kiểm định');
  await choose('Phân bổ', 'Chưa phân bổ đơn vị');
  expect(screen.getByRole('button', { name: 'CHO-THIEU' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'CHO-GPS' })).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Trạng thái Xe/MMTB' })).toHaveValue('');
  bounds.mockRestore();
});

it('has one add button and opens the creation form with inline group selection for the selected group', async () => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL' });
  vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { data: [{ code: 'TAI_SAN_KHAC', name: 'Tài sản khác', status: 'HOAT_DONG' }] } } as any);
  render(<MemoryRouter initialEntries={['/doi-xe?group=TAI_SAN_KHAC']}><FleetAssetsPage /></MemoryRouter>);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Thêm Xe/MMTB' })).toBeEnabled());
  expect(screen.getAllByRole('button', { name: /^Thêm/ })).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Thêm Xe/MMTB' }));
  expect(screen.getByRole('dialog', { name: 'Thêm Xe/MMTB' })).toBeTruthy();
  expect(screen.getByRole('textbox', { name: 'Nhóm Xe/MMTB' })).toHaveValue('Tài sản khác');
  expect(screen.queryByRole('button', { name: 'Thêm MMTB/nông cụ' })).toBeNull();
});

it('renders a newly created empty group from the shared catalog', async () => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL' });
  vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { data: [{ code: 'CUSTOM_GROUP', name: 'Nhóm mới', status: 'HOAT_DONG' }] } } as any);
  render(<MemoryRouter initialEntries={['/doi-xe']}><FleetAssetsPage /></MemoryRouter>);
  const group = await screen.findByRole('button', { name: /Nhóm mới 0/ });
  fireEvent.click(group);
  expect(screen.queryByRole('button', { name: 'XE-01' })).toBeNull();
  expect(apiService.getVehicles).toHaveBeenCalledWith(expect.not.objectContaining({ ownership: expect.anything() }));
});

it.each([
  ['repair', 'Sửa chữa'],
  ['maintenance', 'Bảo dưỡng'],
  ['workshop', 'Đang sửa chữa / bảo dưỡng'],
  ['standby', 'Tạm dừng'],
  ['idle', 'Đang chờ vận hành'],
])('preselects the current vehicle status %s without submitting it again', async (status, label) => {
  useAppStore.setState({ currentUser: { ...user, application: 'FLEET', code: 'ADMIN' } });
  const [vehicle] = await apiService.getVehicles();
  const [asset] = mergeFleetAssets([{ ...vehicle, status: status as typeof vehicle.status }], [], []);
  render(<FleetStatusModal asset={asset} onClose={vi.fn()} onSaved={vi.fn()} />);
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByRole('radio', { checked: true })).toHaveAccessibleName(label);
  fireEvent.change(dialog.getByRole('textbox'), { target: { value: 'Kiểm tra' } });
  expect(dialog.getByRole('button', { name: 'Lưu trạng thái' })).toBeDisabled();
  expect(apiClient.patch).not.toHaveBeenCalled();
});

it.each(['A02', 'A03', 'A04', 'A05'])('limits pause choices for %s on vehicles and implements', async groupCode => {
  useAppStore.setState({ currentUser: { ...user, application: 'FLEET', role: 'FARM_MANAGER', code: 'TEST', permissionGroupId: 2 } });
  usePermissions.setState({ userId: '1', access: { groupId: 2, groupCode, isActive: true, permissions: {}, screens: [], actions: {} } });
  const [vehicle] = await apiService.getVehicles();
  const [asset] = mergeFleetAssets([{ ...vehicle, status: 'standby' }], [], []);
  for (const assetType of ['VEHICLE', 'IMPLEMENT'] as const) {
    const view = render(<FleetStatusModal asset={{ ...asset, assetType }} onClose={vi.fn()} onSaved={vi.fn()} />);
    const choices = screen.getAllByRole('radio').map(input => (input as HTMLInputElement).value);
    expect(choices).toEqual(['CHO_PHAN_CONG', ...(['A02','A03'].includes(groupCode) ? ['TAM_DUNG'] : []), 'BAO_DUONG', 'SUA_CHUA', 'DANG_XU_LY_XUONG']);
    view.unmount();
  }
});

it('opens the four vehicle actions and saves a selected status with a reason', async () => {
  useAppStore.setState({ currentUser: { ...user, application: 'FLEET', code: 'ADMIN' }, selectedKLH: 'ALL' });
  vi.mocked(apiClient.patch).mockResolvedValueOnce({ data: {} } as any);
  render(<MemoryRouter initialEntries={['/doi-xe/ho-so-xe']}><FleetAssetsPage /></MemoryRouter>);
  const row = await screen.findByRole('row', { name: /XE-01 Máy đào/ });
  const cell = row.querySelector<HTMLElement>('td.fleet-asset-actions')!;
  expect(within(cell).getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual([
    'Xem chi tiết', 'Chỉnh sửa', 'Loại biên', 'Đổi trạng thái',
  ]);
  fireEvent.click(within(cell).getByRole('button', { name: 'Đổi trạng thái' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Đổi trạng thái · XE-01' }));
  expect(dialog.getAllByRole('radio')).toHaveLength(5);
  expect(dialog.getByRole('radio', { name: 'Đang chờ vận hành' })).toBeChecked();
  const save = dialog.getByRole('button', { name: 'Lưu trạng thái' });
  expect(save).toBeDisabled();
  fireEvent.click(dialog.getByRole('radio', { name: 'Bảo dưỡng' }));
  const reason = dialog.getByRole('textbox', { name: 'Lý do thay đổi' });
  fireEvent.change(reason, { target: { value: '   ' } });
  expect(save).toBeDisabled();
  fireEvent.change(reason, { target: { value: 'Bảo dưỡng định kỳ' } });
  fireEvent.click(save);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(apiClient.patch).toHaveBeenCalledWith('/vehicles/1/status', {
    status: 'BAO_DUONG', statusChangeReason: 'Bảo dưỡng định kỳ',
  });
});

it('shows separate rental columns and the six ordered rental actions in both views', async () => {
  useAppStore.setState({ currentUser: { ...user, code: 'ADMIN' }, selectedKLH: 'ALL' });
  vi.mocked(apiService.getVehicles).mockResolvedValueOnce([{ id:'V9', internalCode:'THUE-009', name:'Máy thuê', assetGroup:'TAI_SAN_KHAC', status:'idle', updatedAt:'2026-10-16T00:00:00Z', catalogAttributes:{ownership:'THUÊ'}, rentalContractor:'Nhà thầu A', rentalContractNumber:'HD-009', rentalStartDate:'2020-01-01', rentalEndDate:'2020-01-31', rentalState:'ACTIVE' }] as any);
  vi.mocked(apiService.getAllImplements).mockResolvedValueOnce({items:[]} as any);
  render(<MemoryRouter initialEntries={['/doi-xe/xe-thue']}><FleetAssetsPage /></MemoryRouter>);
  await screen.findByRole('button', { name:'THUE-009' });
  expect(apiService.getVehicles).toHaveBeenCalledWith(expect.objectContaining({ownership:'THUÊ'}));
  expect(apiService.getAllImplements).toHaveBeenCalledWith(expect.objectContaining({ownership:'THUÊ'}));
  expect(screen.getByText('Nhà thầu A')).toBeTruthy();
  for (const name of ['ĐƠN VỊ CHO THUÊ XE', 'SỐ HỢP ĐỒNG THUÊ', 'THỜI HẠN THUÊ']) expect(screen.getByRole('columnheader', { name })).toBeVisible();
  expect(screen.getByText('HD-009')).toBeVisible();
  expect(screen.getByText('Hợp đồng thuê: Hết hạn')).toBeVisible();
  expect(screen.getByText(/2020-01-31/)).toBeVisible();
  const actionCell = () => within(screen.getByRole('button', { name: 'THUE-009' }).closest('tr')!).getByRole('cell', { name: /Gia hạn/ });
  const expectRentalActions = () => {
    const line = actionCell().querySelectorAll('.table-action-line');
    expect(line).toHaveLength(1);
    expect(actionCell()).toHaveClass('fleet-asset-actions');
    expect(within(line[0] as HTMLElement).getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual([
      'Xem chi tiết', 'Chỉnh sửa', 'Loại biên', 'Đổi trạng thái', 'Gia hạn', 'Tạm dừng thuê',
    ]);
    const statusButton = within(actionCell()).getByRole('button', { name: 'Đổi trạng thái' });
    expect(statusButton).toBeEnabled();
    expect(statusButton.querySelector('.lucide-arrow-right-left')).toBeInTheDocument();
  };
  expectRentalActions();
  fireEvent.click(within(actionCell()).getByRole('button', { name: 'Đổi trạng thái' }));
  expect(screen.getByRole('dialog', { name: 'Đổi trạng thái · THUE-009' })).toBeVisible();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /^Đóng$/ }));
  fireEvent.click(screen.getByRole('tab', {name:'Hiện tất cả'}));
  expect(screen.getByText(/2020-01-31/)).toBeVisible();
  expect(screen.getByText('Nhà thầu A')).toBeTruthy();
  expect(screen.getAllByRole('columnheader').slice(-3).map(cell=>cell.textContent)).toEqual(['TRẠNG THÁI','USER','Tác vụ']);
  expectRentalActions();
  fireEvent.click(within(actionCell()).getByRole('button', { name: 'Gia hạn' }));
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect(screen.getByRole('textbox', { name: 'Đơn vị cho thuê xe' })).toHaveValue('Nhà thầu A');
});

it('shows both record sources, four catalog groups, filters and the correct original profile', async () => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL' });
  render(<MemoryRouter initialEntries={['/doi-xe']}><FleetAssetsPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'NC-01' });
  expect(screen.getAllByRole('columnheader').slice(-3).map((cell) => cell.textContent)).toEqual(['TRẠNG THÁI', 'USER', 'Tác vụ']);
  const cards = screen.getByLabelText('Nhóm Xe/MMTB', { selector: 'div' });
  expect(within(cards).getAllByRole('button')).toHaveLength(4);
  fireEvent.click(within(cards).getByRole('button', { name: /MMTB chuẩn 2/ }));
  expect(screen.queryByRole('button', { name: 'XE-01' })).toBeNull();
  expect(screen.getByRole('button', { name: 'MAY-02' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'NC-01' }));
  expect(screen.getByRole('dialog', { name: 'MMTB 1' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Đóng hồ sơ' }));
  fireEvent.click(screen.getByRole('button', { name: 'MAY-02' }));
  expect(screen.getByRole('dialog', { name: 'Xe 2 OTHER' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Đóng hồ sơ' }));
  fireEvent.change(screen.getByPlaceholderText('Tìm tên, mã xe/MMTB, biển số, đơn vị...'), { target: { value: 'NC-01' } });
  expect(screen.queryByRole('button', { name: 'MAY-02' })).toBeNull();
});

it('finds missing catalog groups across ownership sources from the management page', async () => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL' });
  vi.mocked(apiService.getVehicles).mockResolvedValueOnce([
    { id: 'V1', internalCode: 'XE-CHUAN', assetGroup: 'MAY_CONG_TRINH', catalogAttributes: { ownership: 'KLH' } },
    { id: 'V2', internalCode: 'XE-NHOM-CU', assetGroup: 'LEGACY', catalogAttributes: { ownership: 'KLH' } },
    { id: 'V3', internalCode: 'XE-CHUA-RO', assetGroup: '' },
    { id: 'V4', internalCode: 'XE-THUE', catalogAttributes: { ownership: 'THUÊ' } },
    { id: 'V5', internalCode: 'XE-LOAI-BIEN', isLiquidated: true, catalogAttributes: { ownership: 'KLH' } },
  ] as any);
  render(<MemoryRouter initialEntries={['/doi-xe']}><FleetAssetsPage /></MemoryRouter>);
  expect(await screen.findByText('3 hồ sơ chưa có nhóm danh mục')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'XE-CHUAN' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'XE-CHUA-RO' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Xem hồ sơ chưa có nhóm' }));
  expect(screen.getByRole('textbox', { name: 'Nhóm Xe/MMTB' })).toHaveValue('Chưa có nhóm danh mục');
  for (const code of ['XE-NHOM-CU', 'XE-CHUA-RO', 'XE-THUE']) expect(screen.getByRole('button', { name: code })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'XE-CHUAN' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'XE-LOAI-BIEN' })).not.toBeInTheDocument();
});

it('keeps summary counts scoped to the group and lets status filters toggle or clear', async () => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL' });
  render(<MemoryRouter initialEntries={['/doi-xe']}><FleetAssetsPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'NC-01' });
  const summary = within(screen.getByLabelText('Thống kê và lọc nhanh'));
  expect(screen.queryByRole('region', { name: 'Tình trạng hợp đồng thuê' })).toBeNull();
  expect(screen.getByLabelText('Thống kê kiểm định')).toBeVisible();
  expect(summary.getByRole('button', { name: 'Tổng Xe/MMTB 3' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(summary.getByRole('button', { name: 'Đang làm việc / Đang chờ vận hành 2' }));
  expect(screen.queryByRole('button', { name: 'NC-01' })).toBeNull();
  expect(summary.getByRole('button', { name: 'Đang làm việc / Đang chờ vận hành 2' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ lọc trạng thái' }));
  expect(screen.getByRole('button', { name: 'NC-01' })).toBeTruthy();
  fireEvent.click(within(screen.getByLabelText('Nhóm Xe/MMTB', { selector: 'div' })).getByRole('button', { name: /MMTB chuẩn 2/ }));
  expect(summary.getByRole('button', { name: 'Tổng Xe/MMTB 2' })).toBeTruthy();
  const readyInGroup = summary.getByRole('button', { name: 'Đang làm việc / Đang chờ vận hành 1' });
  fireEvent.click(readyInGroup);
  expect(screen.getByRole('button', { name: 'MAY-02' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'NC-01' })).toBeNull();
  fireEvent.click(readyInGroup);
  expect(screen.getByRole('button', { name: 'NC-01' })).toBeVisible();
});

it.each(['/doi-xe', '/doi-xe/xe-thue'])('counts by catalog groups and combines group and operating filters on %s', async path => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL', selectedRegion: 'ALL' });
  render(<MemoryRouter initialEntries={[path]}><FleetAssetsPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'NC-01' });

  const summary = within(screen.getByLabelText('Thống kê và lọc nhanh'));
  const vehicles = summary.getByRole('button', { name: 'Xe 1' });
  const equipment = summary.getByRole('button', { name: 'Nông cụ & MMTB 2' });
  const ready = summary.getByRole('button', { name: 'Đang làm việc / Đang chờ vận hành 2' });
  expect(ready).toHaveTextContent('1 xe · 1 nông cụ & MMTB');
  expect(summary.getByRole('button', { name: 'Đã loại biên 0' })).toBeVisible();
  expect(summary.getAllByRole('button')).toHaveLength(7);
  expect(summary.queryByRole('button', { name: /^(Bảo dưỡng|Hư hỏng|Đang sửa chữa)/ })).not.toBeInTheDocument();
  const workshop = within(screen.getByRole('region', { name: 'Sửa chữa / bảo dưỡng' }));
  expect(workshop.getByRole('button', { name: /^Đang sửa chữa \/ bảo dưỡng / })).toBeVisible();

  fireEvent.click(equipment);
  expect(screen.getByRole('button', { name: 'NC-01' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'MAY-02' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'XE-01' })).toBeNull();
  fireEvent.click(ready);
  expect(equipment).toHaveAttribute('aria-pressed', 'true');
  expect(ready).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('button', { name: 'NC-01' })).toBeNull();
  expect(screen.getByRole('button', { name: 'MAY-02' })).toBeVisible();

  fireEvent.click(vehicles);
  expect(screen.getByRole('button', { name: 'XE-01' })).toBeVisible();
  fireEvent.click(summary.getByRole('button', { name: 'Tổng Xe/MMTB 3' }));
  expect(screen.getByText('3 / 3 hồ sơ')).toBeVisible();
});

it.each(['/doi-xe', '/doi-xe/xe-thue'])('excludes paused and retired profiles from current totals and opens both in the archive on %s', async path => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL', selectedRegion: 'ALL' });
  const ownership = path.endsWith('xe-thue') ? 'THUÊ' : 'KLH';
  const row = { id: 'V1', internalCode: 'ACTIVE-01', brandModel: 'Xe đang quản lý', assetGroup: 'MAY_CONG_TRINH', status: 'idle', catalogAttributes: { ownership } };
  vi.mocked(apiService.getVehicles).mockResolvedValueOnce([
    row,
    { ...row, id: 'V2', internalCode: 'PAUSED-02', status: 'standby', rawStatus: 'TAM_DUNG' },
    { ...row, id: 'V3', internalCode: 'RETIRED-03', isLiquidated: true },
  ] as any);
  vi.mocked(apiService.getAllImplements).mockResolvedValueOnce({
    items: [{ id: 1, code: 'RETIRED-TOOL', name: 'Nông cụ loại biên', category: 'DAN_CAY', unit: 'KOUN_MOM', status: 'TAM_DUNG', assignedUnitCode: 'Loại biên', catalogAttributes: { ownership } }],
  } as any);
  render(<MemoryRouter initialEntries={[path]}><FleetAssetsPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'ACTIVE-01' });
  const summary = within(screen.getByLabelText('Thống kê và lọc nhanh'));
  expect(summary.getByRole('button', { name: 'Xe 1' })).toBeVisible();
  expect(summary.getByRole('button', { name: 'Nông cụ & MMTB 0' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Công trình chuẩn 1 tài sản' })).toBeVisible();
  expect(screen.getByText('1 / 1 hồ sơ')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'PAUSED-02' })).not.toBeInTheDocument();

  fireEvent.click(summary.getByRole('button', { name: 'Đã loại biên 3' }));
  expect(screen.getByText('3 / 3 hồ sơ')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'ACTIVE-01' })).not.toBeInTheDocument();
  for (const code of ['PAUSED-02', 'RETIRED-03', 'RETIRED-TOOL']) {
    const archived = screen.getByRole('row', { name: new RegExp(code) });
    expect(within(archived).getAllByText('Đã loại biên').length).toBeGreaterThan(0);
  }
  fireEvent.click(summary.getByRole('button', { name: 'Tổng Xe/MMTB 1' }));
  expect(screen.getByRole('button', { name: 'ACTIVE-01' })).toBeVisible();
  expect(apiClient.delete).not.toHaveBeenCalled();
});

it('uses the shared inspection cards and excludes equipment from missing vehicle deadlines', async () => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL' });
  const base = { status: 'idle', catalogAttributes: { ownership: 'KLH' } };
  vi.mocked(apiService.getVehicles).mockResolvedValueOnce([
    { ...base, id: 'V1', internalCode: 'XE-01', assetGroup: 'MAY_CONG_TRINH', inspectionExpiryDate: '2000-01-01' },
    { ...base, id: 'V2', internalCode: 'MAY-02', assetGroup: 'THIET_BI_PHU_TRO' },
    { ...base, id: 'V3', internalCode: 'XE-THIEU-HAN', assetGroup: 'MAY_NONG_NGHIEP' },
  ] as any);
  render(<MemoryRouter><FleetAssetsPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'NC-01' });
  const cards = within(screen.getByLabelText('Thống kê kiểm định'));
  expect(cards.getByRole('button', { name: 'Chưa có thời hạn 1' })).toBeTruthy();
  expect(cards.getByRole('button', { name: 'Sắp hết hạn (30 ngày) 0' })).toBeTruthy();
  fireEvent.click(cards.getByRole('button', { name: 'Tới hạn / Quá hạn 1' }));
  expect(screen.getByRole('button', { name: 'XE-01' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'MAY-02' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'NC-01' })).toBeNull();
  fireEvent.click(cards.getByRole('button', { name: 'Chưa có thời hạn 1' }));
  expect(screen.getByRole('button', { name: 'XE-THIEU-HAN' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'MAY-02' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'XE-01' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'NC-01' })).toBeNull();
});

it('shows key fields and allowed actions first, and profile fields only in the full view', async () => {
  useAppStore.setState({ currentUser: { ...user, code: 'ADMIN' }, selectedKLH: 'ALL' });
  vi.mocked(apiService.getVehicles).mockResolvedValueOnce([{ id: 'V1', internalCode: 'XE-01', name: 'Xe kiểm tra', catalogAttributes: { ownership: 'KLH' }, brandModel: 'Xe kiểm tra', vehicleCategory: 'Máy đào', assetGroup: 'MAY_CONG_TRINH', status: 'idle', teamUnit: 'Đội 1', oldCode: 'CU-01', bravoCode: 'BR-01', assetCode: 'TS-01', manufacturer: 'Hãng 1', modelName: 'MODEL-1', yearManufactured: 2020, frameNumber: 'KHUNG-01', engineNumber: 'MAY-01', currentEngineHours: 123, currentOdoKm: 456, inspectionExpiry: '01/12/2026', currentLocationName: 'Bãi 1', managerName: 'Phụ trách 1', managerPhone: '0901234567' }] as any);
  render(<MemoryRouter><FleetAssetsPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'XE-01' });
  const row = within(screen.getByRole('row', { name: /XE-01.*Xe kiểm tra/ }));
  const details = ['CU-01', 'BR-01 / TS-01 (cần đối chiếu)', 'Hãng 1', 'MODEL-1', '2020', 'KHUNG-01', 'MAY-01', '123', '456', '01/12/2026', 'Bãi 1', 'Phụ trách 1', '0901234567'];
  for (const value of details) expect(row.getByText(value)).not.toBeVisible();
  expect(row.getByTitle('Xem chi tiết')).toBeTruthy(); expect(row.getByTitle('Chỉnh sửa')).toBeTruthy(); expect(row.getByTitle('Loại biên')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  for (const value of details) expect(row.getByText(value)).toBeVisible();
  expect(screen.getByRole('columnheader', { name: 'SỐ KHUNG' })).toBeTruthy();
});

it('uses the selected complex and backend write permissions for each source', async () => {
  useAppStore.setState({ currentUser: { ...user, role: 'WORKSHOP_MANAGER' }, selectedKLH: 'SNOUL' });
  render(<MemoryRouter initialEntries={['/doi-xe/mmtb?assetId=1&view=equipment']}><FleetAssetsPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'NC-01' });
  expect(apiService.getVehicles).toHaveBeenCalledWith(expect.objectContaining({ complexCode: 'SNOUL', ownership: 'KLH' }));
  expect(apiService.getAllImplements).toHaveBeenCalledWith({ unit: 'SNOUL', ownership: 'KLH' });
  expect(screen.getByRole('dialog', { name: 'MMTB 1' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Thêm Xe/MMTB' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Thêm MMTB/nông cụ' })).toBeNull();
  expect(within(screen.getByRole('row', { name: /NC-01.*Nông cụ 1/ })).getByTitle('Chỉnh sửa').hasAttribute('disabled')).toBe(true);
  expect(within(screen.getByRole('row', { name: /XE-01.*Máy đào/ })).getByTitle('Chỉnh sửa').hasAttribute('disabled')).toBe(false);
  expect(apiClient.delete).not.toHaveBeenCalled();
});

it.each([
  ['/doi-xe/ho-so-xe?manufacturer=KOBELCO', 'XE-01', 'NC-01'],
  ['/doi-xe/thiet-bi?tab=attached&vehicleId=1', 'NC-01', 'XE-01'],
])('preserves linked filters for %s and lets the user clear them', async (path, visible, hidden) => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL' });
  render(<MemoryRouter initialEntries={[path]}><FleetAssetsPage /></MemoryRouter>);
  await screen.findByRole('button', { name: visible });
  expect(screen.queryByRole('button', { name: hidden })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc liên kết' }));
  expect(screen.getByRole('button', { name: hidden })).toBeTruthy();
});

it('keeps an empty database roster empty without generating sample assets', async () => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'KOUN_MOM' });
  vi.mocked(apiService.getVehicles).mockResolvedValueOnce([]);
  vi.mocked(apiService.getAllImplements).mockResolvedValueOnce({ items: [], total: 0 });
  render(<MemoryRouter><FleetAssetsPage /></MemoryRouter>);
  await waitFor(() => expect(apiService.getVehicles).toHaveBeenCalled());
  await waitFor(() => expect(screen.queryByRole('button', { name: 'XE-01' })).toBeNull());
  expect(screen.queryByRole('button', { name: /^MAU-KM-/ })).toBeNull();
});

it('uses the actual creation permission for vehicle Excel imports for real records', async () => {
  useAppStore.setState({ currentUser: { ...user, role: 'FARM_MANAGER' } as any, selectedKLH: 'ALL' });
  const { unmount } = render(<MemoryRouter><FleetAssetsPage /></MemoryRouter>);
  await screen.findByRole('button', { name: 'NC-01' });
  expect(screen.queryByRole('button', { name: 'Nhập xe/máy' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Nhập Xe/MMTB từ Excel' })).toBeEnabled();
  unmount();

});

it.each(['/doi-xe', '/doi-xe/xe-thue'])('keeps the list and filters with collapsed panels on %s', async path => {
  useAppStore.setState({ currentUser: user, selectedKLH: 'ALL' });
  render(<MemoryRouter initialEntries={[path]}><FleetAssetsPage defaultCollapsed /></MemoryRouter>);
  await screen.findByRole('button', { name: 'NC-01' });
  expect(screen.getByRole('region', { name: 'Bộ lọc Xe/MMTB' })).toBeVisible();
  const overview = within(screen.getByRole('region', { name: 'Tổng quan Xe/MMTB' }));
  const toggles = overview.getAllByRole('button', { name: /^Hiện / });
  expect(toggles).toHaveLength(path.endsWith('xe-thue') ? 5 : 4);
  for (const toggle of toggles) {
    expect(toggle).toBeVisible();
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)).not.toBeVisible();
  }
  const first = overview.getByRole('button', { name: 'Hiện Nhóm danh mục Xe & MMTB' });
  const content = document.getElementById(first.getAttribute('aria-controls')!);
  fireEvent.click(first);
  expect(content).toBeVisible();
  expect(overview.getAllByRole('button', { name: /^Ẩn / })).toHaveLength(1);
  fireEvent.click(first);
  expect(content).not.toBeVisible();
});
