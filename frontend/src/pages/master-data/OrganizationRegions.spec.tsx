import { chooseSelect } from '../../test/selectText';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { CGManagersManagementPage } from './CGManagersManagementPage';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';
import { catalogsApi } from '../../api/catalogsApi';
import { driverManagementApi } from '../../api/driverManagementApi';
import { apiClient } from '../../api/client';
import { schedulingApi } from '../../api/scheduling';
vi.mock('../../api/catalogsApi', () => ({ catalogsApi: { getCatalogs: vi.fn() } }));
vi.mock('../../api/driverManagementApi', () => ({ driverManagementApi: { getUnits: vi.fn(), unitDirectory: vi.fn().mockResolvedValue([]), getManagers: vi.fn().mockResolvedValue([]), createUnit: vi.fn() } }));
vi.mock('../../api/scheduling', () => ({ schedulingApi: {
  locations: vi.fn().mockResolvedValue([]), worksites: vi.fn().mockResolvedValue([]), worksiteUnits: vi.fn().mockResolvedValue([]),
} }));
vi.mock('../../api/client', () => ({ apiClient: { post: vi.fn().mockResolvedValue({ data: {} }), put: vi.fn().mockResolvedValue({ data: {} }) }, apiService: { getEmployees: vi.fn().mockResolvedValue([]) } }));
vi.mock('../../components/data-display/DataTable', () => ({ DataTable: ({ data, columns, actions }: any) => <>{actions}<table><thead><tr>{columns.map((column: any) => <th key={column.key}>{column.title}</th>)}</tr></thead><tbody>{data.map((item: any) => <tr key={item.id}>{columns.map((column: any) => <td key={column.key}>{column.render ? column.render(item) : item[column.key]}</td>)}</tr>)}</tbody></table></> }));
const region = { id: 'SN_AD', code: 'SN_AD', name: 'Khu vực A (Snoul)', type: 'REGION', parentCode: 'SNOUL', status: 'HOAT_DONG', metadataJson: { vehicleRegionCode: 'AD' } };
const team = { id: 20, code: 'DV-SN-1', name: 'Đội xe số 1', complexCode: 'SNOUL', level: 'TEAM', status: 'ACTIVE', parentId: 10, parent: { id: 10, name: 'Ban cơ giới Snoul' }, regions: [{ code: region.code, name: region.name }] };
beforeEach(() => {
  useAppStore.setState({ currentUser: { id: 133, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'USR-1' }, selectedKLH: 'ALL', selectedRegion: 'ALL' });
  usePermissions.setState({ userId: '133', access: { groupId: null, isActive: true, permissions: null, screens: [], actions: {} } });
  vi.mocked(catalogsApi.getCatalogs).mockImplementation(async type => type === 'COMPLEX' ? [{ id: 'SN', code: 'SNOUL', name: 'KLH Snoul', type: 'COMPLEX', status: 'HOAT_DONG' }] : [region, { ...region, id: 'OLD', code: 'TE', name: 'Khu vực Test TE', metadataJson: { retiredBy: 'FLEET_REGION_CORRECTION_20261010' } }] as any);
  const owner = { id: 10, code: 'OWNER', name: 'Ban cơ giới Snoul', complexCode: 'SNOUL', status: 'ACTIVE' };
  vi.mocked(driverManagementApi.getUnits).mockImplementation(async (params: any) => params.level === 'OWNER' ? [owner, { id: 11, code: 'LOAI-BIEN', name: 'Loại biên', complexCode: 'SNOUL', status: 'ACTIVE' }] as any : [team] as any);
  vi.mocked(driverManagementApi.unitDirectory).mockResolvedValue([owner, team].map(unit => ({ ...unit, id: `unit:${unit.id}`, unit, enterpriseId: null, sourceStatus: 'HOAT_DONG', configurationStatus: 'UNLINKED' })) as any);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const open = (tab: string) => render(<MemoryRouter initialEntries={['/danh-muc/co-cau-don-vi?tab=' + tab]}><CGManagersManagementPage /></MemoryRouter>);
it('keeps regional owners in regions and only lists their units in the single unit table', async () => {
  const owner = { id: 10, code: 'XN-SN-SN_AD', name: region.name, level: 'OWNER', complexCode: 'SNOUL', status: 'ACTIVE', totalEquipmentCount: 8, depots: [{ depot: { active: true } }] };
  const child = { ...team, managementRegion: { code: region.code, name: region.name }, parent: { id: 10, name: region.name }, regions: [{ code: 'KLH', name: 'Văn phòng' }] };
  const nested = { ...child, id: 21, code: 'DOI-21', name: 'Tổ trực thuộc đội xe', parentId: child.id, parent: { id: child.id, name: child.name } };
  vi.mocked(driverManagementApi.getUnits).mockImplementation(async (params: any) => params.level === 'OWNER' ? [owner] as any : [nested, child] as any);
  vi.mocked(driverManagementApi.unitDirectory).mockResolvedValue([child, nested].map(unit => ({ ...unit, id: `unit:${unit.id}`, unit, enterpriseId: null, sourceStatus: 'HOAT_DONG', configurationStatus: 'UNLINKED' })) as any);
  open('units');
  await within(screen.getByRole('table')).findByText(nested.code);
  expect(screen.getAllByRole('table')).toHaveLength(1);
  const table = screen.getByRole('table');
  expect(within(table).getAllByRole('row')).toHaveLength(3);
  for (const unit of [child, nested]) expect(within(table).getByText(unit.code)).toBeInTheDocument();
  expect(within(table).queryByText(owner.code)).not.toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Cơ cấu ' + region.name })).not.toBeInTheDocument();
  expect(within(table).queryByText('Văn phòng', { exact: true })).not.toBeInTheDocument();
  expect(within(table).getAllByRole('columnheader').slice(-3).map(column => column.textContent)).toEqual(['Trạng thái', 'User', 'Tác vụ']);
  expect(within(table).getAllByRole('button', { name: 'Chỉnh sửa' })).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Gán phụ trách toàn khu vực' })).not.toBeInTheDocument();
  cleanup();
  open('regions');
  fireEvent.click(await screen.findByRole('button', { name: 'Gán phụ trách toàn khu vực' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Toàn khu vực');
  expect(screen.getByRole('dialog')).toHaveTextContent('2 đơn vị / xí nghiệp trực thuộc');
  expect(screen.getByRole('button', { name: 'Lưu Phân công' })).toBeEnabled();
});
it('offers setup for a region without an owner and requires a depot before creating its personnel scope', async () => {
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([]);
  vi.mocked(schedulingApi.locations).mockResolvedValueOnce([{ id: 7, code: 'B-SN', name: 'Bãi Snoul', complexCode: 'SNOUL', active: true }] as any);
  open('regions');
  fireEvent.click(await screen.findByRole('button', { name: 'Gán phụ trách toàn khu vực' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText(/Khu vực này chưa có phạm vi quản lý/)).toBeInTheDocument();
  expect(dialog.getByPlaceholderText('VD: CG-KM-01')).toHaveValue('XN-SN-SN_AD');
  fireEvent.change(dialog.getByPlaceholderText('VD: CG-KM-01'), { target: { value: 'CG-SN-AD' } });
  expect(dialog.getByPlaceholderText('VD: Phạm vi cơ giới Koun Mom')).toHaveValue(region.name);
  expect(dialog.getByPlaceholderText('VD: Phạm vi cơ giới Koun Mom')).toBeDisabled();
  expect(driverManagementApi.createUnit).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu phạm vi' }));
  expect(dialog.getByRole('alert')).toHaveTextContent('Gắn ít nhất một bãi');
  expect(driverManagementApi.createUnit).not.toHaveBeenCalled();
  const depots = dialog.getByLabelText('Các bãi giữ xe của phạm vi');
  expect(dialog.queryByLabelText('Bãi chính')).toBeNull();
  const rect = vi.spyOn(depots.closest('.relative')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 240, 40));
  fireEvent.click(depots);
  fireEvent.click(screen.getByRole('option', { name: /Bãi Snoul/ }));
  expect(dialog.queryByLabelText('Bãi chính')).toBeNull();
  rect.mockRestore();
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu phạm vi' }));
  await waitFor(() => expect(driverManagementApi.createUnit).toHaveBeenCalledWith(expect.objectContaining({ complexCode: 'SNOUL', code: 'CG-SN-AD', name: region.name, level: 'OWNER', depotIds: [7], mainDepotId: 7 })));
});
it('uses the region catalog instead of owner units and omits retired or liquidated labels', async () => {
  open('regions');
  await within(screen.getByRole('table')).findByText(region.name);
  const table = screen.getByRole('table');
  expect(within(table).queryByText('Ban cơ giới Snoul')).toBeNull();
  expect(screen.queryByText('Loại biên')).toBeNull();
  expect(screen.queryByText('Khu vực Test TE')).toBeNull();
  expect(within(table).getAllByRole('columnheader').slice(-3).map(column => column.textContent)).toEqual(['Trạng thái', 'User', 'Tác vụ']);
});
it('shows an actual region column in full and compact unit lists while keeping parent units separate', async () => {
  open('units'); await within(screen.getByRole('table')).findByText('Đội xe số 1');
    expect(screen.getByRole('heading', { name: 'Cơ cấu tổ chức cơ giới' })).toBeInTheDocument();
  expect(screen.queryByRole('columnheader', { name: 'Đơn vị cấp trên' })).not.toBeInTheDocument();
  expect(within(screen.getByRole('table')).getByRole('columnheader', { name: 'Khu vực cơ giới' })).toBeTruthy();
  expect(within(screen.getByRole('table')).getByText(region.name)).toBeTruthy();
});
it('shows unknown when no vehicle or canonical region link supports the unit', async () => {
  vi.mocked(driverManagementApi.unitDirectory).mockResolvedValue([{ ...team, id: 'unit:20', unit: { ...team, regions: [] }, enterpriseId: null, sourceStatus: 'HOAT_DONG', configurationStatus: 'UNLINKED' }] as any);
  open('units'); await within(screen.getByRole('table')).findByText('Đội xe số 1');
  expect(within(screen.getByRole('table')).getByText('Chưa gắn khu vực')).toBeTruthy();
});
it('edits the existing KLH code while keeping its catalog ID and unit references', async () => {
  open('complexes');
  fireEvent.click(await screen.findByRole('button', { name: 'Chỉnh sửa' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Mã Khu liên hợp *'), { target: { value: 'SN-01' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu Khu liên hợp' }));
  await waitFor(() => expect(apiClient.put).toHaveBeenCalledWith('/catalogs/SN',
    expect.objectContaining({ code: 'SNOUL', metadataJson: { displayCode: 'SN-01' } })));
});

it('saves a region through the catalog API rather than creating an operational owner unit', async () => {
  open('regions'); await within(screen.getByRole('table')).findByText(region.name);
  fireEvent.click(screen.getByRole('button', { name: /Thêm.*Khu vực/ }));
  chooseSelect(screen.getByLabelText('Khu liên hợp *'), 'SNOUL');
  fireEvent.change(screen.getByLabelText('Mã khu vực *'), { target: { value: 'SN_C' } });
  fireEvent.change(screen.getByLabelText('Tên khu vực *'), { target: { value: 'Khu vực C (Snoul)' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu khu vực' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/catalogs', expect.objectContaining({ type: 'REGION', code: 'SN_C', parentCode: 'SNOUL' })));
  expect(driverManagementApi.createUnit).not.toHaveBeenCalled();
});

it('opens the units tab and follows master-data convention', async () => {
  open('units');
  await within(screen.getByRole('table')).findByText('OWNER', { exact: true });
  const table = screen.getByRole('table');
  expect(within(table).getByText('Ban cơ giới Snoul')).toBeVisible();
  expect(within(table).getAllByRole('columnheader').slice(-3).map(column => column.textContent)).toEqual(['Trạng thái', 'User', 'Tác vụ']);
});

it('creates a mechanical owner independently without writing the corporate enterprise catalog', async () => {
  vi.mocked(schedulingApi.locations).mockResolvedValueOnce([{ id: 7, code: 'B7', name: 'Bãi thử Snoul', complexCode: 'SNOUL', active: true }] as any);
  open('units'); await within(screen.getByRole('table')).findByText('OWNER', { exact: true });
  fireEvent.click(screen.getByRole('button', { name: 'Thêm phạm vi' }));
  expect(screen.queryByText('Phạm vi cấp trên trực thuộc *')).toBeNull();
  fireEvent.change(screen.getByPlaceholderText('VD: CG-KM-01'), { target: { value: 'CG-NEW' } });
  fireEvent.change(screen.getByPlaceholderText('VD: Phạm vi cơ giới Koun Mom'), { target: { value: 'Chủ quản cơ giới mới' } });
  const depots = screen.getByLabelText('Các bãi giữ xe của phạm vi');
  const rect = vi.spyOn(depots.closest('.relative')!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 240, 40));
  fireEvent.click(depots);
  fireEvent.click(screen.getByRole('option', { name: /Bãi thử Snoul/ }));
  rect.mockRestore();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu phạm vi' }));
  await waitFor(() => expect(driverManagementApi.createUnit).toHaveBeenCalledWith(expect.objectContaining({ level: 'OWNER', code: 'CG-NEW', name: 'Chủ quản cơ giới mới' })));
  expect(apiClient.post).not.toHaveBeenCalled();
});

it('saves a complex through the catalog API with type COMPLEX', async () => {
  open('complexes');
  await screen.findByText('KLH Snoul');
  fireEvent.click(screen.getByRole('button', { name: 'Thêm Khu liên hợp' }));
  fireEvent.change(screen.getByPlaceholderText('Nhập mã Khu liên hợp'), { target: { value: 'IA_PUCH' } });
  fireEvent.change(screen.getByPlaceholderText('Nhập tên Khu liên hợp'), { target: { value: 'KLH Ia Puch' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu Khu liên hợp' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/catalogs', expect.objectContaining({ type: 'COMPLEX', code: 'IA_PUCH', name: 'KLH Ia Puch' })));
});

