import { useAppStore } from '../../store/useAppStore';
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { EditVehicleModal } from './EditVehicleModal';
import { apiService } from '../../api/client';
import { driverManagementApi } from '../../api/driverManagementApi';
import { openSelect } from '../../test/selectText';
vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn().mockResolvedValue({ data: { data: [] } }) }, apiService: { getVehicleTypes: vi.fn().mockResolvedValue([]), getNextVehicleCode: vi.fn().mockResolvedValue({ code: 'XE-NEW' }), createVehicle: vi.fn(), updateVehicle: vi.fn().mockResolvedValue({ id: 7 }) } }));
vi.mock('../../api/driverManagementApi', () => ({ driverManagementApi: { getUnits: vi.fn().mockResolvedValue([]) } }));
vi.mock('../../api/catalogsApi', () => ({ catalogsApi: { getScopeCatalog: vi.fn(async type => type === 'COMPLEX' ? ['KOUN_MOM', 'SNOUL', 'NAM_LAO'].map(code => ({ id: code, code, name: code, type: 'COMPLEX', status: 'HOAT_DONG' })) : [
  { id: 'SN_AD', type: 'REGION', code: 'SN_AD', name: 'Khu vực A (Snoul)', parentCode: 'SNOUL', status: 'HOAT_DONG', metadataJson: { vehicleRegionCode: 'AD' } },
  { id: 'OLD_BP', type: 'REGION', code: 'BP', name: 'Vùng BP cũ', parentCode: 'SNOUL', status: 'TAM_DUNG', metadataJson: { retiredBy: 'FLEET_REGION_CORRECTION_20261010' } },
]) } }));
vi.mock('./FleetProfileCatalogFields', () => ({ FleetProfileCatalogFields: () => null, useFleetProfileCatalogs: () => ({ items: [], manufacturers: [], models: [] }), catalogOptions: () => [] }));
vi.mock('../common/SearchableSelect', async importOriginal => {
  const { SearchableSelect } = await importOriginal<typeof import('../common/SearchableSelect')>();
  return { SearchableSelect: (props: any) => {
    if (props.appearance === 'form') return <SearchableSelect {...props} />;
    const { placeholder, value, options, onChange, disabled } = props;
    return <select aria-label={placeholder} disabled={disabled} value={value ?? ''} onChange={event => onChange(event.target.value)}><option value="">Chưa chọn</option>{options.map((option: any) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>;
  } };
});
beforeEach(() => useAppStore.setState({ selectedKLH: 'KOUN_MOM' }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
it('locks assigned personnel and phone, and saves the selected depot without personnel or allocation changes', async () => {
  const vehicle: any = { id: 7, internalCode: 'XE-7', name: 'Máy đào', complexCode: 'KOUN_MOM',
    managementUnitId: 10, assignedUnitCode: 'DV10', regionCode: 'DP', currentLocationName: 'Bãi cũ',
    managerName: 'Tên cũ trên xe', managerPhone: '0900000000' };
  vi.mocked(driverManagementApi.getUnits).mockResolvedValueOnce([{
    id: 10, code: 'DV10', name: 'Đơn vị 10', managerName: 'Người phụ trách', managerPhone: null,
    responsibleEmployee: { id: 11, fullName: 'Người phụ trách', phone: null },
    depots: [{ depot: { id: 20, name: 'Bãi mới', active: true } }],
  }] as any);
  render(<MemoryRouter><EditVehicleModal isOpen vehicle={vehicle} filterOptions={{} as any} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Khu vực & Phân bổ' }));
  await screen.findByDisplayValue('Người phụ trách');
  expect(screen.getByLabelText('Nhân sự quản lý')).toHaveAttribute('readonly');
  expect(screen.getByLabelText('Số liên lạc (Zalo / SĐT)')).toHaveAttribute('readonly');
  expect(screen.getByLabelText('Số liên lạc (Zalo / SĐT)')).toHaveValue('');
  expect(screen.getByLabelText('Chọn khu vực (DP, LP, AD...)')).toBeDisabled();
  expect(screen.getByRole('link', { name: 'Cập nhật tại Nhân sự phụ trách' })).toHaveAttribute('href', '/danh-muc/co-cau-don-vi?tab=managers');
  fireEvent.change(screen.getByLabelText('Chọn hoặc tìm nơi tập kết...'), { target: { value: 'Bãi mới' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
  await waitFor(() => expect(apiService.updateVehicle).toHaveBeenCalled());
  const payload = JSON.parse(JSON.stringify(vi.mocked(apiService.updateVehicle).mock.calls[0][1]));
  expect(payload).toMatchObject({ homeDepotId: 20, currentLocationName: 'Bãi mới' });
  for (const field of ['managerName', 'managerPhone', 'managementUnitId', 'assignedUnitCode', 'regionCode']) expect(payload).not.toHaveProperty(field);
});

it('refreshes personnel and phone on returning to the open form while keeping the vehicle depot selection', async () => {
  const vehicle: any = { id: 7, internalCode: 'XE-7', name: 'Máy đào', complexCode: 'KOUN_MOM',
    managementUnitId: 10, assignedUnitCode: 'DV10', currentLocationName: 'Bãi riêng xe',
    managerName: 'Tên trên xe cũ', managerPhone: '0900000000' };
  const unit = { id: 10, code: 'DV10', name: 'Đơn vị 10', responsibleEmployee: { fullName: 'Phụ trách A', phone: '0900000001' }, depots: [] };
  vi.mocked(driverManagementApi.getUnits)
    .mockResolvedValueOnce([unit] as any)
    .mockResolvedValueOnce([{ ...unit, responsibleEmployee: { fullName: 'Phụ trách B', phone: '0912345678' } }] as any);
  render(<MemoryRouter><EditVehicleModal isOpen vehicle={vehicle} filterOptions={{ locations: ['Bãi riêng xe', 'Bãi đã chọn chưa lưu'] } as any} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Khu vực & Phân bổ' }));
  await screen.findByDisplayValue('Phụ trách A');
  const depot = screen.getByLabelText('Chọn hoặc tìm nơi tập kết...');
  fireEvent.change(depot, { target: { value: 'Bãi đã chọn chưa lưu' } });
  fireEvent(window, new Event('focus'));
  await screen.findByDisplayValue('Phụ trách B');
  expect(screen.getByLabelText('Số liên lạc (Zalo / SĐT)')).toHaveValue('0912345678');
  expect(depot).toHaveValue('Bãi đã chọn chưa lưu');
  expect(apiService.updateVehicle).not.toHaveBeenCalled();
});

it('retains the flat contract field and exact attributes on an ordinary edit of a retired asset', async () => {
  const attributes={ownership:'KLH',fuelType:'Dầu',classificationReview:'Chờ Excel'};
  const vehicle:any={id:7,internalCode:'CHT-MĐA-001',name:'Máy đào',complexCode:'KOUN_MOM',contractStatus:'Loại biên',catalogAttributes:attributes};
  render(<MemoryRouter><EditVehicleModal isOpen vehicle={vehicle} filterOptions={{} as any} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button',{name:'Lưu thay đổi'}));
  await waitFor(()=>expect(apiService.updateVehicle).toHaveBeenCalledWith(7,expect.objectContaining({contractStatus:'Loại biên',catalogAttributes:attributes})));
  expect(vi.mocked(apiService.updateVehicle).mock.calls[0][1].catalogAttributes).not.toHaveProperty('contractStatus');
});
it('shows the Excel fallback while saving an empty vehicle override as null', async () => {
  const vehicle: any = { id: 7, internalCode: 'CHT-MĐA-001', name: 'Máy đào', complexCode: 'KOUN_MOM', fuelQuotaRate: null,
    effectiveFuelQuotaRate: 17, effectiveFuelQuotaUnit: 'L_PER_HOUR', fuelQuotaSource: 'EXCEL',
    fuelQuotaBaseline: { code: 'CHT-MĐA-001', rate: 17, unit: 'L_PER_HOUR', source: 'source.xlsx', sheet: 'DM MMTB TỔNG', row: 3 } };
  render(<MemoryRouter><EditVehicleModal isOpen vehicle={vehicle} filterOptions={{} as any} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Nhiên liệu & Trạng thái' }));
  expect(screen.getByLabelText('Định mức theo giờ (Lít/h)')).toHaveValue('17');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
  await waitFor(() => expect(apiService.updateVehicle).toHaveBeenCalledWith(7, expect.objectContaining({ fuelQuotaRate: null })));
});
it('blocks creating a rented vehicle without contract details before calling the API', async () => {
  const type = { id: 9, code: 'MAY_BOM', name: 'Máy bơm', category: 'MAY_BOM', isAssignable: false, active: true, assetGroup: 'TAI_SAN_KHAC' } as any;
  vi.mocked(apiService.getVehicleTypes).mockResolvedValueOnce([type]);
  render(<MemoryRouter><EditVehicleModal isOpen isCreate initialType={type} isAssignable={false} defaultOwnership="THUÊ" vehicle={null} filterOptions={{} as any} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  await screen.findByDisplayValue('XE-NEW');
  expect(screen.queryByLabelText('Chọn loại xe...')).toBeNull();
  expect(screen.queryByRole('button', { name: /Khu vực & Phân bổ/ })).toBeNull();
  expect(screen.queryByPlaceholderText('VD: Phạm Ngọc Hải')).toBeNull();
  fireEvent.change(screen.getByPlaceholderText('VD: Máy đào KOBELCO SK200-08 gàu 0.9m3'), { target: { value: 'Máy bơm thuê' } });
  fireEvent.click(screen.getByRole('button', { name: 'Thêm mới phương tiện' }));
  expect(await screen.findByText(/Hồ sơ thuê mới cần số hợp đồng/)).toBeTruthy();
  expect(apiService.createVehicle).not.toHaveBeenCalled();
});

it('creates with the chosen catalog type and no allocation fields', async () => {
  const type = { id: 12, code: 'MDA', name: 'Máy đào', category: 'MAY_DAO', active: true, isAssignable: true, assetGroup: 'MAY_CONG_TRINH' } as any;
  vi.mocked(apiService.createVehicle).mockResolvedValueOnce({ id: 12 } as any);
  render(<MemoryRouter><EditVehicleModal isOpen isCreate initialType={type} vehicle={null} filterOptions={{ manufacturers: [], models: [], origins: [] } as any} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  await screen.findByDisplayValue('XE-NEW');
  fireEvent.change(screen.getByPlaceholderText('VD: Máy đào KOBELCO SK200-08 gàu 0.9m3'), { target: { value: 'Máy đào mới' } });
  fireEvent.click(screen.getByRole('button', { name: 'Kỹ thuật & Động cơ' }));
  fireEvent.change(screen.getByLabelText(/Kích thước/), { target: { value: '6 × 2 × 3 m' } });
  fireEvent.change(screen.getByLabelText('Thông số kỹ thuật'), { target: { value: 'Gầu 0,9 m³' } });
  fireEvent.click(screen.getByRole('button', { name: 'Nhiên liệu & Trạng thái' }));
  fireEvent.change(screen.getByLabelText('Số km ban đầu (ODO)'), { target: { value: '123' } });
  fireEvent.click(screen.getByRole('button', { name: 'Thêm mới phương tiện' }));
  await waitFor(() => expect(apiService.createVehicle).toHaveBeenCalled());
  const payload = JSON.parse(JSON.stringify(vi.mocked(apiService.createVehicle).mock.calls[0][0]));
  expect(payload).toMatchObject({ vehicleTypeId: 12, assetGroup: 'MAY_CONG_TRINH', category: 'MAY_DAO', odoKm: 123, technicalSpecs: 'Gầu 0,9 m³', dimensions: '6 × 2 × 3 m' });
  for (const key of ['regionCode', 'assignedUnitCode', 'managementUnitId', 'currentLocationName', 'managerName', 'managerPhone']) expect(payload).not.toHaveProperty(key);
  expect(screen.queryByRole('button', { name: /Phân bổ/ })).toBeNull();
});

it('fixes the initial operating status to waiting and excludes working from manual status choices', async () => {
  useAppStore.setState({ currentUser: { id: 10, role: 'FARM_MANAGER', application: 'FLEET', fullName: 'XN', username: 'xn' } });
  const createView = render(<MemoryRouter><EditVehicleModal isOpen isCreate vehicle={null} filterOptions={{} as any} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Nhiên liệu & Trạng thái' }));
  const status = screen.getByRole('combobox', { name: 'Trạng thái hệ thống' });
  expect(status).toHaveValue('Đang chờ vận hành');
  expect(status).toBeDisabled();
  createView.unmount();
  const vehicle = { id: 7, name: 'Máy đào', rawStatus: 'CHO_PHAN_CONG' } as any;
  render(<MemoryRouter><EditVehicleModal isOpen vehicle={vehicle} filterOptions={{} as any} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Nhiên liệu & Trạng thái' }));
  expect(screen.queryByText('Tình trạng kỹ thuật')).toBeNull();
  const choices = openSelect(screen.getByRole('combobox', { name: 'Trạng thái hệ thống' }));
  expect(choices.getAllByRole('option')).toHaveLength(4);
  expect(choices.queryByRole('option', { name: 'Tạm dừng' })).toBeNull();
  expect(choices.queryByRole('option', { name: 'Đang làm việc' })).toBeNull();
  fireEvent.click(choices.getByRole('option', { name: 'Đang sửa chữa / bảo dưỡng' }));
  expect(screen.getByLabelText('Lý do đổi trạng thái')).toBeRequired();
});
it('saves the manual maintenance status without applying the due indicator', async () => {
  const vehicle = { id: 7, internalCode: 'XE-7', name: 'Máy đào', rawStatus: 'CHO_PHAN_CONG', maintenanceAlertTier: 'RED' } as any;
  render(<MemoryRouter><EditVehicleModal isOpen vehicle={vehicle} filterOptions={{} as any} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Nhiên liệu & Trạng thái' }));
  expect(screen.queryByRole('button', { name: 'Đánh dấu cần bảo dưỡng' })).toBeNull();
  const status = screen.getByRole('combobox', { name: 'Trạng thái hệ thống' });
  fireEvent.click(openSelect(status).getByRole('option', { name: /^Bảo dưỡng$/ }));
  expect(status).toHaveValue('Bảo dưỡng');
  fireEvent.change(screen.getByLabelText('Lý do đổi trạng thái'), { target: { value: 'Bảo dưỡng thực tế' } });
  expect(apiService.updateVehicle).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
  await waitFor(() => expect(apiService.updateVehicle).toHaveBeenCalledWith(7,
    expect.objectContaining({ status: 'BAO_DUONG', statusChangeReason: 'Bảo dưỡng thực tế' })));
});
it('keeps entered details on an inline type change and ignores an old code response', async () => {
  type Code = Awaited<ReturnType<typeof apiService.getNextVehicleCode>>;
  let finishOld!: (value: Code) => void;
  let finishNew!: (value: Code) => void;
  vi.mocked(apiService.getNextVehicleCode)
    .mockImplementationOnce(() => new Promise(resolve => { finishOld = resolve; }))
    .mockImplementationOnce(() => new Promise(resolve => { finishNew = resolve; }));
  const first = { id: 1, category: 'MAY_DAO', assetGroup: 'MAY_CONG_TRINH' } as any;
  const second = { id: 2, category: 'MAY_UI', assetGroup: 'MAY_CONG_TRINH' } as any;
  const form = (type: any) => <MemoryRouter><EditVehicleModal isOpen isCreate initialType={type} vehicle={null} filterOptions={{} as any} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>;
  const view = render(form(first));
  fireEvent.change(screen.getByPlaceholderText('VD: Máy đào KOBELCO SK200-08 gàu 0.9m3'), { target: { value: 'Tên đang nhập' } });
  view.rerender(form(second));
  await act(async () => { finishNew({ code: 'NEW-002', nextNumber: 2, prefix: 'NEW' }); });
  await act(async () => { finishOld({ code: 'OLD-001', nextNumber: 1, prefix: 'OLD' }); });
  expect(screen.getByDisplayValue('Tên đang nhập')).toBeVisible();
  expect(screen.getByDisplayValue('NEW-002')).toBeVisible();
  expect(screen.queryByDisplayValue('OLD-001')).toBeNull();
});
it('shows the corrected region name but saves the existing vehicle region code and clears it when changing complex', async () => {
  const vehicle: any = { id: 7, internalCode: 'XE-7', name: 'Xe tải', plate: '2A-007', complexCode: 'SNOUL', regionCode: 'AD' };
  const filters: any = { complexes: ['SNOUL', 'NAM_LAO'], regions: [], assignedUnits: [], assetGroups: [], vehicleTypes: [], manufacturers: [], models: [], origins: [], manufactureYears: [], statuses: [], alertTiers: [] };
  render(<MemoryRouter><EditVehicleModal isOpen vehicle={vehicle} filterOptions={filters} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Khu vực & Phân bổ' }));
  const option = await screen.findByRole('option', { name: 'AD - Khu vực A (Snoul)' });
  expect((option as HTMLOptionElement).value).toBe('AD');
  expect(screen.queryByRole('option', { name: /Vùng BP cũ/ })).toBeNull();
  fireEvent.change(screen.getByLabelText('Chọn khu vực (DP, LP, AD...)'), { target: { value: 'AD' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
  await waitFor(() => expect(apiService.updateVehicle).toHaveBeenCalledWith(7, expect.objectContaining({ regionCode: 'AD' })));
  fireEvent.change(screen.getByLabelText('Chọn khu liên hợp'), { target: { value: 'NAM_LAO' } });
  expect((screen.getByLabelText('Chọn khu vực (DP, LP, AD...)') as HTMLSelectElement).value).toBe('');
});

it.each([null, 0])('saves a cleared quota as null and preserves zero (%s)', async quota => {
  useAppStore.setState({ currentUser: { id: 1, role: 'SUPER_ADMIN', fullName: 'Admin', username: 'admin' } });
  const vehicle: any = { id: 7, internalCode: 'CHT-MĐA-001', name: 'Máy đào KOBELCO bánh xích gàu 1.2m3', complexCode: 'KOUN_MOM', fuelQuotaRate: 17, fuelQuotaUnit:'L_PER_HOUR', fuelTankCapacity: 340, notes: 'AUDIT-NOTE' };
  const filters: any = { complexes: ['KOUN_MOM'], regions: [], assignedUnits: [], assetGroups: [], vehicleTypes: [], manufacturers: [], models: [], origins: [], manufactureYears: [], statuses: [], alertTiers: [] };
  render(<MemoryRouter><EditVehicleModal isOpen vehicle={vehicle} filterOptions={filters} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Nhiên liệu & Trạng thái' }));
  expect(document.querySelectorAll('input[type=file]')).toHaveLength(0);
  expect(screen.getByLabelText('Đường dẫn minh chứng đồng hồ')).toBeInTheDocument();
  expect(screen.queryByLabelText('Chụp ảnh biên bản định mức')).toBeNull();
  expect(screen.getByLabelText('Đường dẫn minh chứng định mức')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Định mức theo giờ (Lít/h)'), { target: { value: quota === null ? '' : '0' } });
  fireEvent.change(screen.getByLabelText('Lý do thay đổi định mức'), { target: { value: 'Kiểm tra thực tế' } });
  fireEvent.change(screen.getByLabelText('Đường dẫn minh chứng định mức'), { target: { value: 'https://drive.google.com/file/d/test/view' } });
  fireEvent.change(screen.getByDisplayValue('340'), { target: { value: quota === null ? '' : '0' } });
  fireEvent.change(screen.getByDisplayValue('AUDIT-NOTE'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
  await waitFor(() => expect(apiService.updateVehicle).toHaveBeenCalled());
  const payload = JSON.parse(JSON.stringify(vi.mocked(apiService.updateVehicle).mock.calls[0][1]));
  expect(payload).toMatchObject({ catalogAttributes:expect.objectContaining({fuelQuotaHour:quota===null?'':'0'}), fuelQuotaRate:17, fuelTankCapacity: quota === null ? null : 0, notes: null });
});

it.each(['KLH', 'THUÊ'] as const)('unlocks empty quotas and locks the opposite input for %s, including zero', ownership => {
  useAppStore.setState({ currentUser: { id: 1, role: 'SUPER_ADMIN', fullName: 'Admin', username: 'admin' } });
  const vehicle: any = { id: 7, internalCode: 'XE-7', name: 'Máy đào', complexCode: 'KOUN_MOM', fuelQuotaRate: 17, fuelQuotaUnit: 'L_PER_HOUR', catalogAttributes: { ownership } };
  render(<MemoryRouter><EditVehicleModal isOpen vehicle={vehicle} defaultOwnership={ownership} filterOptions={{} as any} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: 'Nhiên liệu & Trạng thái' }));
  const hour = screen.getByLabelText('Định mức theo giờ (Lít/h)');
  const km = screen.getByLabelText('Định mức theo km (Lít/km)');
  expect(hour).toHaveValue('17'); expect(hour).toBeEnabled(); expect(km).toBeDisabled();
  fireEvent.change(hour, { target: { value: '' } });
  expect(hour).toHaveValue(''); expect(hour).toBeEnabled(); expect(km).toBeEnabled();
  fireEvent.change(km, { target: { value: '0,35' } });
  expect(km).toHaveValue('0.35'); expect(km).toBeEnabled(); expect(hour).toBeDisabled();
  fireEvent.change(km, { target: { value: '' } });
  expect(hour).toBeEnabled(); expect(km).toBeEnabled();
  fireEvent.change(hour, { target: { value: '0' } });
  expect(hour).toBeEnabled(); expect(km).toBeDisabled();
  fireEvent.change(hour, { target: { value: '' } });
  expect(hour).toBeEnabled(); expect(km).toBeEnabled();
  fireEvent.change(km, { target: { value: '0' } });
  expect(hour).toBeDisabled(); expect(km).toBeEnabled();
});
