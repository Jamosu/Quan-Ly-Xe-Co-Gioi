vi.mock('../../components/fleet/AllocationWorkspace', () => ({ AllocationWorkspace: vi.fn(() => null) }));
import { AllocationWorkspace } from '../../components/fleet/AllocationWorkspace';
import { driverManagementApi } from '../../api/driverManagementApi';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { UnitAssignmentPage } from './UnitAssignmentPage';
import { useAppStore } from '../../store/useAppStore';
import { fleetBorrowingsApi } from '../../api/fleetBorrowingsApi';
import { fleetTransfersApi } from '../../api/fleetTransfersApi';
import { apiClient, apiService } from '../../api/client';
import { chooseSelect } from '../../test/selectText';

const fixtures = vi.hoisted(() => {
  const common = { name: 'Tài sản kiểm tra', managementUnitId: 1, assignedUnitCode: 'DV1', managerName: 'Người giao', location: 'Bãi 1', complexCode: 'KOUN_MOM', updatedAt: '2026-10-09T08:00:00Z', status: 'HOAT_DONG' };
  return {
    groups: [
      { code: 'MAY_CONG_TRINH', name: 'Máy công trình & ĐTXD' },
      { code: 'MAY_NONG_NGHIEP', name: 'Máy nông nghiệp & Làm đất' },
      { code: 'XE_VAN_TAI_CONG_VU', name: 'Phương tiện vận tải & Chuyên dùng' },
      { code: 'THIET_BI_PHU_TRO', name: 'Nông cụ, Rơ-moóc & Cơ điện nước' },
    ],
    assets: [
      { ...common, id: 7, key: 'VEHICLE:7', assetType: 'VEHICLE', code: 'XE-07', ownership: 'KLH', typeCode: 'MAY_DAO', typeName: 'Máy đào', group: 'MAY_CONG_TRINH', inspectionExpiry: '2020-01-01T00:00:00Z' },
      { ...common, id: 8, key: 'VEHICLE:8', assetType: 'VEHICLE', code: 'MAY-08', typeCode: 'MAY_PHAT', typeName: 'Máy phát điện', isAssignable: false, group: 'THIET_BI_PHU_TRO' },
      { ...common, id: 10, key: 'VEHICLE:10', assetType: 'VEHICLE', code: 'XE-10', typeCode: 'MAY_CAY', typeName: 'Máy cày', group: 'MAY_NONG_NGHIEP', status: 'TAM_DUNG' },
      { ...common, id: 11, key: 'VEHICLE:11', assetType: 'VEHICLE', code: 'XE-11', ownership: 'THUÊ', typeCode: 'XE_TAI', typeName: 'Xe tải', group: 'XE_VAN_TAI_CONG_VU', status: 'CHO_PHAN_CONG', assignedUnitCode: null, managementUnitId: null },
      { ...common, id: 12, key: 'VEHICLE:12', assetType: 'VEHICLE', code: 'XE-12', typeCode: '', typeName: 'Chưa xác định loại', group: '' },
      { ...common, id: 8, key: 'IMPLEMENT:8', assetType: 'IMPLEMENT', code: 'NC-08', name: 'Dàn cày', typeCode: 'DAN_CAY', typeName: 'Dàn cày', group: 'THIET_BI_PHU_TRO', assignedUnitCode: null, managementUnitId: 1, status: 'IN_DEPOT', technicalCondition: 'NEED_REPAIR' },
      { ...common, id: 9, key: 'IMPLEMENT:9', assetType: 'IMPLEMENT', code: 'NC-09', name: 'Dàn bừa', typeCode: 'DAN_BUA', typeName: 'Dàn bừa', group: 'THIET_BI_PHU_TRO', assignedUnitCode: null, managementUnitId: null, status: 'IN_DEPOT', technicalCondition: 'NEED_REPAIR' },
    ],
  };
});
vi.mock('xlsx', async (original) => ({ ...await original<any>(), writeFile: vi.fn() }));
vi.mock('../../api/client', () => ({
  apiClient: { get: vi.fn().mockImplementation(async () => ({ data: { data: fixtures.groups } })) },
  apiService: {
    getVehicleFilterOptions: vi.fn().mockResolvedValue({ vehicleTypes: [{ code: 'MAY_PHAT', name: 'Máy phát điện' }] }),
    getImplementFilterOptions: vi.fn().mockResolvedValue({ categories: [{ code: 'DAN_CAY', count: 1 }, { code: 'DAN_BUA', count: 1 }] }),
  },
}));
vi.mock('../../api/driverManagementApi', () => ({ driverManagementApi: { getUnits: vi.fn().mockResolvedValue([{ id: 1, code: 'DV1', name: 'Đơn vị 1', complexCode: 'KOUN_MOM' }, { id: 2, code: 'DV2', name: 'Đơn vị nhận', complexCode: 'KOUN_MOM' }]) } }));
vi.mock('../../api/scheduling', () => ({ schedulingApi: { locations: vi.fn().mockResolvedValue([]) } }));
vi.mock('../../api/fleetTransfersApi', async (original) => ({ ...await original<any>(), fleetTransfersApi: { assets: vi.fn().mockResolvedValue(fixtures.assets), list: vi.fn().mockResolvedValue([]), create: vi.fn().mockResolvedValue({ kind: 'TRANSFER' }) } }));
vi.mock('../../api/fleetBorrowingsApi', async original => ({ ...await original<typeof import('../../api/fleetBorrowingsApi')>(), fleetBorrowingsApi: { list: vi.fn().mockResolvedValue([]), repeatCheck: vi.fn().mockResolvedValue({ assetKeys: [] }), context: vi.fn(async (complexCode?: string) => ({ assets: await fleetTransfersApi.assets(complexCode), units: await driverManagementApi.getUnits({}), manageableUnitIds: null, canApproveCg: true })) } }));
const LocationProbe = () => { const location = useLocation(); return <output data-testid="allocation-location">{location.pathname}{location.search}</output>; };
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockRestore?.(); });

const openPage = async (role = 'SUPER_ADMIN', fleetAdmin = false) => {
  useAppStore.setState({ currentUser: { id: 1, username: 'operator', code: fleetAdmin ? 'ADMIN-01' : 'QLTH-01', application: fleetAdmin ? 'FLEET' : undefined, fullName: 'Operator', role }, selectedKLH: 'ALL' });
  render(<MemoryRouter><UnitAssignmentPage /><LocationProbe /></MemoryRouter>);
  await screen.findByText('XE-07');
};
const auxiliary = () => screen.getByRole('button', { name: /Nông cụ, Rơ-moóc & Cơ điện nước 3/ });
const rowFor = (code: string) => within(screen.getByText(code).closest('tr')!);

it.each([['Mượn xe', null], ['Điều chuyển', 'TRANSFER'], ['Thu hồi', 'RECALL'], ['Phân xe', 'INITIAL_ALLOCATION']])('chooses %s after clicking the generic create button', async (choice, kind) => {
  await openPage('SUPER_ADMIN', true);
  fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu' }));
  const chooser = screen.getByRole('dialog', { name: 'Chọn nghiệp vụ Xe/MMTB' });
  expect(within(chooser).getByRole('button', { name: 'Mượn xe' })).toBeEnabled();
  expect(within(chooser).getByRole('button', { name: 'Điều chuyển' })).toBeEnabled();
  expect(screen.queryByRole('dialog', { name: 'Lập phiếu mượn Xe/MMTB' })).not.toBeInTheDocument();
  fireEvent.click(within(chooser).getByRole('button', { name: choice }));
  if (choice === 'Mượn xe') expect(screen.getByRole('dialog', { name: 'Lập phiếu mượn Xe/MMTB' })).toBeVisible();
  else expect(vi.mocked(AllocationWorkspace).mock.calls.at(-1)?.[0].selection).toEqual({ kind, assetKeys: [] });
});

it('keeps direct recall out of the chooser for a non-Fleet administrator', async () => {
  await openPage();
  fireEvent.click(screen.getByRole('button', { name: 'Lập phiếu' }));
  const dialog = screen.getByRole('dialog', { name: 'Chọn nghiệp vụ Xe/MMTB' });
  expect(within(dialog).queryByRole('button', { name: 'Thu hồi' })).toBeNull();
});

it('places select-all in the selection header and limits it to the active page size', async () => {
  const assets = Array.from({ length: 65 }, (_, index) => ({ ...fixtures.assets[0], id: index + 1, key: `VEHICLE:${index + 1}`, code: `XE-${String(index + 1).padStart(2, '0')}` }));
  vi.mocked(fleetTransfersApi.assets).mockResolvedValueOnce(assets as any);
  await openPage();
  fireEvent.click(screen.getByRole('switch', { name: 'Chọn nhiều xe' }));
  const selectAll = screen.getByRole('checkbox', { name: 'Chọn tất cả trên trang' });
  expect(selectAll.closest('th')).toHaveAttribute('data-column', 'selection');
  fireEvent.click(selectAll);
  expect(screen.getByText(/Đã chọn 30 xe\/MMTB/)).toBeInTheDocument();
  fireEvent.click(screen.getByTitle('Trang sau'));
  expect(screen.queryByRole('button', { name: 'Lập phiếu cho xe đã chọn' })).not.toBeInTheDocument();
  fireEvent.click(selectAll);
  expect(screen.getByText(/Đã chọn 30 xe\/MMTB/)).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: 'Chọn XE-31' })).toBeChecked();
  chooseSelect(screen.getByRole('combobox', { name: 'Số dòng/trang' }), '15');
  expect(screen.queryByRole('button', { name: 'Lập phiếu cho xe đã chọn' })).not.toBeInTheDocument();
  fireEvent.click(selectAll);
  expect(screen.getByText(/Đã chọn 15 xe\/MMTB/)).toBeInTheDocument();
});

it('hides selection by default in both views and clears selected assets when switched off', async () => {
  await openPage();
  const toggle = screen.getByRole('switch', { name: 'Chọn nhiều xe' });
  expect(screen.getByRole('tab', { name: 'Cột chính' })).toHaveAttribute('aria-selected', 'true');
  expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(screen.queryByRole('checkbox', { name: 'Chọn XE-07' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(screen.queryByRole('checkbox', { name: 'Chọn XE-07' })).not.toBeInTheDocument();
  fireEvent.click(toggle);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn XE-07' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn XE-12' }));
  fireEvent.click(toggle);
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Lập phiếu cho xe đã chọn' })).not.toBeInTheDocument();
  fireEvent.click(toggle);
  expect(screen.getByRole('checkbox', { name: 'Chọn XE-07' })).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Chọn XE-12' })).not.toBeChecked();
});

it('selects multiple assets without opening details and keeps both types in a borrowing', async () => {
  await openPage();
  fireEvent.click(screen.getByRole('switch', { name: 'Chọn nhiều xe' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn MAY-08' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn NC-08' }));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.click(rowFor('MAY-08').getByRole('button', { name: 'Chọn nghiệp vụ phương tiện này' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mượn xe' }));
  const dialog = screen.getByRole('dialog', { name: 'Lập phiếu mượn Xe/MMTB' });
  const selected = within(within(dialog).getByRole('table', { name: 'Xe/MMTB đã chọn' }));
  expect(selected.getByRole('cell', { name: 'MAY-08' })).toBeVisible();
  expect(selected.getByRole('cell', { name: 'NC-08' })).toBeVisible();
});

it('keeps selection in both table views and passes all selected assets to transfer', async () => {
  await openPage();
  fireEvent.click(screen.getByRole('switch', { name: 'Chọn nhiều xe' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn XE-07' }));
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(screen.getByRole('checkbox', { name: 'Chọn XE-07' })).toBeChecked();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn XE-12' }));
  fireEvent.click(rowFor('XE-07').getByRole('button', { name: 'Chọn nghiệp vụ phương tiện này' }));
  fireEvent.click(screen.getByRole('button', { name: 'Điều chuyển' }));
  expect(vi.mocked(AllocationWorkspace).mock.calls.at(-1)?.[0].selection).toEqual({ kind: 'TRANSFER', assetKeys: ['VEHICLE:7', 'VEHICLE:12'] });
});

it('selects all filtered results, blocks mixed allocation states and clears selection', async () => {
  await openPage();
  fireEvent.click(screen.getByRole('switch', { name: 'Chọn nhiều xe' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn tất cả trên trang' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Chọn riêng xe chưa phân bổ');
  expect(screen.getByRole('button', { name: 'Lập phiếu cho xe đã chọn' })).toBeDisabled();
  expect(rowFor('XE-07').getByRole('button', { name: 'Chọn nghiệp vụ phương tiện này' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ chọn tất cả' }));
  expect(screen.getByRole('checkbox', { name: 'Chọn XE-07' })).not.toBeChecked();
  expect(screen.queryByRole('button', { name: 'Lập phiếu cho xe đã chọn' })).not.toBeInTheDocument();
});

it('groups unassigned assets with either blank or legacy unassigned labels', async () => {
  const assets = fixtures.assets.map(asset => asset.key === 'IMPLEMENT:9' ? { ...asset, assignedUnitCode: 'Chưa phân bổ' } : asset);
  vi.mocked(fleetBorrowingsApi.context).mockResolvedValueOnce({ assets, units: await driverManagementApi.getUnits({}), manageableUnitIds: null, canApproveCg: true } as any);
  await openPage();
  fireEvent.click(screen.getByRole('switch', { name: 'Chọn nhiều xe' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn XE-11' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Chọn NC-09' }));
  expect(screen.getByRole('button', { name: 'Lập phiếu cho xe đã chọn' })).toBeEnabled();
  fireEvent.click(rowFor('XE-11').getByRole('button', { name: 'Chọn nghiệp vụ phương tiện này' }));
  expect(vi.mocked(AllocationWorkspace).mock.calls.at(-1)?.[0].selection).toEqual({ kind: 'INITIAL_ALLOCATION', assetKeys: ['VEHICLE:11', 'IMPLEMENT:9'] });
});

it('opens allocation directly for an unassigned asset', async () => {
  await openPage();
  fireEvent.click(auxiliary());
  fireEvent.click(rowFor('NC-09').getByRole('button', { name: 'Chọn nghiệp vụ thiết bị này' }));
  expect(vi.mocked(AllocationWorkspace).mock.calls.at(-1)?.[0].selection).toEqual({ kind: 'INITIAL_ALLOCATION', assetKeys: ['IMPLEMENT:9'] });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(fleetTransfersApi.create).not.toHaveBeenCalled();
});

it('opens the operation chooser for an assigned asset and keeps it for transfer', async () => {
  await openPage();
  fireEvent.click(auxiliary());
  fireEvent.click(rowFor('NC-08').getByRole('button', { name: 'Chọn nghiệp vụ thiết bị này' }));
  const dialog = screen.getByRole('dialog', { name: 'Chọn nghiệp vụ Xe/MMTB' });
  expect(within(dialog).getByRole('button', { name: 'Điều chuyển' })).toBeEnabled();
  expect(within(dialog).queryByRole('button', { name: 'Phân bổ' })).not.toBeInTheDocument();
  expect(within(dialog).getByRole('button', { name: 'Mượn xe' })).toBeEnabled();
  expect(screen.queryByRole('dialog', { name: 'Lập phiếu mượn Xe/MMTB' })).not.toBeInTheDocument();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Điều chuyển' }));
  expect(vi.mocked(AllocationWorkspace).mock.calls.at(-1)?.[0].selection).toEqual({ kind: 'TRANSFER', assetKeys: ['IMPLEMENT:8'] });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(fleetTransfersApi.create).not.toHaveBeenCalled();
});

it('filters purchased and rented assets independently of allocation, exports the selection and resets ownership', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, top: 0, bottom: 36, left: 0, right: 300, width: 300, height: 36, toJSON: () => ({}) });
  await openPage();
  expect(screen.queryByLabelText('Nguồn sở hữu')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Bộ lọc nâng cao/ }));
  const filter = screen.getByLabelText('Nguồn sở hữu');
  const choose = async (label: string) => {
    fireEvent.change(filter, { target: { value: label } });
    fireEvent.keyDown(filter, { key: 'ArrowDown' });
    fireEvent.click(await screen.findByTitle(label));
  };
  await choose('Xe thuê');
  expect(screen.queryByText('XE-07')).toBeNull();
  expect(rowFor('XE-11').getByText('Chưa phân bổ')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(rowFor('XE-11').getByRole('button', { name: 'Xem chi tiết phân bổ & lịch sử' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel (1 hồ sơ)' }));
  await waitFor(() => expect(XLSX.writeFile).toHaveBeenCalled());
  const workbook = vi.mocked(XLSX.writeFile).mock.calls[0][0];
  expect(XLSX.utils.sheet_to_json(workbook.Sheets.Phan_xe)).toEqual([expect.objectContaining({ 'Mã xe / MMTB': 'XE-11', 'Thuộc': 'THUÊ' })]);
  await choose('Xe mua (KLH)');
  expect(screen.getByText('XE-07')).toBeTruthy();
  expect(screen.queryByText('XE-11')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' }));
  expect(screen.getByText('XE-11')).toBeTruthy();
  expect(screen.getByText('XE-12')).toBeTruthy();
});

it('shows an empty custom group and its new type before the first allocation exists', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, top: 0, bottom: 36, left: 0, right: 300, width: 300, height: 36, toJSON: () => ({}) });
  vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { data: [...fixtures.groups, { code: 'NEW_GROUP', name: 'Nhóm mới' }] } } as any);
  vi.mocked(apiService.getVehicleFilterOptions).mockResolvedValueOnce({ vehicleTypes: [{ code: 'NEW_TYPE', name: 'Loại mới', assetGroup: 'NEW_GROUP', vehicleCount: 0 }] } as any);
  await openPage();
  fireEvent.click(screen.getByRole('button', { name: /Nhóm mới 0/ }));
  expect(screen.queryByText('XE-07')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Bộ lọc nâng cao/ }));
  const typeFilter = screen.getByPlaceholderText('Tất cả chủng loại');
  fireEvent.change(typeFilter, { target: { value: 'Loại mới' } });
  fireEvent.keyDown(typeFilter, { key: 'ArrowDown' });
  expect(within(await screen.findByTitle('Loại mới')).getByText('0 hồ sơ')).toBeTruthy();
});

it('groups all sources by the four catalog groups and keeps active missing groups in the total', async () => {
  vi.mocked(fleetTransfersApi.assets).mockResolvedValueOnce([
    ...fixtures.assets,
    { ...fixtures.assets[0], id: 13, key: 'VEHICLE:13', code: 'XE-LOAI-BIEN', group: '', liquidated: true },
  ] as Awaited<ReturnType<typeof fleetTransfersApi.assets>>);
  await openPage();
  expect(within(screen.getByLabelText('Nhóm Xe/MMTB')).getAllByRole('button')).toHaveLength(4);
  expect(screen.getByText(/1 hồ sơ chưa có nhóm danh mục/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Xem hồ sơ chưa có nhóm' }));
  expect(screen.getByDisplayValue('Chưa có nhóm danh mục')).toBeInTheDocument();
  expect(screen.getByText('XE-12')).toBeInTheDocument();
  expect(screen.queryByText('XE-LOAI-BIEN')).not.toBeInTheDocument();
  expect(screen.queryByText('XE-07')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' }));
  expect(screen.getByText('XE-07')).toBeInTheDocument();
  expect(screen.getAllByRole('columnheader').slice(-3).map((cell) => cell.textContent)).toEqual(['TRẠNG THÁI', 'User', 'Tác vụ']);
  const overview = within(screen.getByLabelText('Thống kê phân bổ'));
  const total = overview.getByRole('button', { name: 'Tổng Xe & MMTB đang quản lý 6' });
  expect(total).toHaveTextContent('8 hồ sơ − 2 đã loại biên');
  fireEvent.click(within(screen.getByLabelText('Chỉ số vận hành')).getByRole('button', { name: 'Xe 2' }));
  expect(screen.getByText('XE-07')).toBeVisible();
  expect(screen.getByText('XE-11')).toBeVisible();
  expect(screen.queryByText('MAY-08')).not.toBeInTheDocument();
  expect(screen.queryByText('XE-10')).not.toBeInTheDocument();
  fireEvent.click(overview.getByRole('button', { name: 'Đã phân bổ 4' }));
  expect(screen.queryByText('XE-11')).not.toBeInTheDocument();
  expect(screen.getByText('XE-07')).toBeVisible();
  fireEvent.click(overview.getByRole('button', { name: 'Đã loại biên 2' }));
  expect(rowFor('XE-10').getByText('Đã loại biên')).toBeVisible();
  expect(rowFor('XE-LOAI-BIEN').getByRole('button', { name: 'Xem chi tiết phân bổ & lịch sử' })).toBeEnabled();
  expect(rowFor('XE-10').queryByRole('button', { name: 'Chọn nghiệp vụ phương tiện này' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Lập phiếu' })).toBeDisabled();
  fireEvent.click(total);
  expect(screen.queryByText('XE-10')).not.toBeInTheDocument();
  fireEvent.click(auxiliary());
  expect(screen.queryByText('XE-07')).toBeNull();
  expect(screen.queryByText('XE-12')).toBeNull();
  expect(screen.getByText('MAY-08')).toBeTruthy();
  expect(screen.getByText('NC-08')).toBeTruthy();
  expect(screen.getByText('NC-09')).toBeTruthy();
  expect(rowFor('NC-08').queryByText('Chưa phân bổ')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Chưa phân bổ 1/ }));
  expect(screen.queryByText('NC-08')).toBeNull();
  expect(screen.getByText('NC-09')).toBeTruthy();
  fireEvent.click(auxiliary());
  expect(screen.getByText('XE-12')).toBeTruthy();
});

it('exports only the filtered result with its catalog group and current technical status', async () => {
  await openPage();
  fireEvent.click(auxiliary());
  fireEvent.change(screen.getByPlaceholderText('Nhập tên xe, máy móc thiết bị, biển số, mã tài sản...'), { target: { value: 'NC-09' } });
  fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel (1 hồ sơ)' }));
  await waitFor(() => expect(XLSX.writeFile).toHaveBeenCalled());
  const workbook = vi.mocked(XLSX.writeFile).mock.calls[0][0];
  const rows = XLSX.utils.sheet_to_json(workbook.Sheets.Phan_xe);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ 'Mã xe / MMTB': 'NC-09', 'Nhóm Xe/MMTB': fixtures.groups[3].name, 'Trạng thái': 'Sửa chữa · Chưa phân bổ' });
});

it('uses the same search scope for the cards and the rows they open', async () => {
  await openPage();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Tìm hồ sơ phân bổ' }), { target: { value: 'NC-09' } });
  const summary = within(screen.getByLabelText('Thống kê phân bổ'));
  expect(summary.getByRole('button', { name: 'Tổng Xe & MMTB đang quản lý 1' })).toBeVisible();
  expect(screen.getByRole('button', { name: /Nông cụ, Rơ-moóc & Cơ điện nước 1 tài sản/ })).toBeVisible();
  fireEvent.click(summary.getByRole('button', { name: 'Chưa phân bổ 1' }));
  expect(rowFor('NC-09').getByText('Chưa phân bổ')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Xuất Excel (1 hồ sơ)' })).toBeVisible();
  fireEvent.click(within(screen.getByRole('region', { name: 'Sửa chữa / bảo dưỡng' })).getByRole('button', { name: 'Đang sửa chữa / bảo dưỡng 0' }));
  expect(screen.queryByText('NC-09')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Xuất Excel (0 hồ sơ)' })).toBeVisible();
});

it('shows five operating cards and filters working and waiting assets separately', async () => {
  await openPage();
  const operating = within(screen.getByLabelText('Chỉ số vận hành'));
  expect(operating.getAllByRole('button')).toHaveLength(5);
  expect(operating.queryByRole('button', { name: /^(Bảo dưỡng|Hư hỏng|Đang sửa chữa)/i })).not.toBeInTheDocument();
  const working = operating.getByRole('button', { name: 'Đang làm việc 3' });
  const waiting = operating.getByRole('button', { name: 'Đang chờ vận hành 1' });
  expect(working).toHaveTextContent('1 xe · 1 nông cụ & MMTB · 1 ngoài năm nhóm chuẩn');
  expect(waiting).toHaveTextContent('1 xe · 0 nông cụ & MMTB');
  fireEvent.click(working);
  expect(working).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('XE-07')).toBeVisible();
  expect(screen.queryByText('XE-11')).toBeNull();
  fireEvent.click(waiting);
  expect(waiting).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('XE-11')).toBeVisible();
  expect(screen.queryByText('XE-07')).toBeNull();
});

it('uses only the three profile technical statuses for the workshop cards and their filters', async () => {
  vi.mocked(fleetTransfersApi.assets).mockResolvedValueOnce([
    ...fixtures.assets,
    { ...fixtures.assets[0], id: 30, key: 'VEHICLE:30', code: 'XE-XUONG', status: 'DANG_XU_LY_XUONG',
      workshop: { activeWorkshopTypes: ['REPAIR', 'MAINTENANCE'], maintenanceHourStandardId: 1, maintenanceAlertTier: 'AMBER' } },
    { ...fixtures.assets[0], id: 31, key: 'VEHICLE:31', code: 'XE-HONG', status: 'SUA_CHUA',
      workshop: { activeWorkshopTypes: ['REPAIR'], maintenanceKmStandardId: 2, maintenanceAlertTier: 'RED' } },
    { ...fixtures.assets[0], id: 32, key: 'VEHICLE:32', code: 'XE-BAO-DUONG', status: 'BAO_DUONG' },
  ] as any);
  await openPage();
  expect(fleetBorrowingsApi.context).toHaveBeenCalledWith(undefined);
  const panel = within(screen.getByRole('region', { name: 'Sửa chữa / bảo dưỡng' }));
  const cards = within(panel.getByLabelText('Thống kê sửa chữa và bảo dưỡng'));
  expect(cards.getAllByRole('button')).toHaveLength(3);
  const ongoing = cards.getByRole('button', { name: 'Đang sửa chữa / bảo dưỡng 1' });
  const repair = cards.getByRole('button', { name: 'Sửa chữa 3' });
  const maintenance = cards.getByRole('button', { name: 'Bảo dưỡng 1' });
  fireEvent.click(ongoing);
  expect(rowFor('XE-XUONG').getByText('Đang sửa chữa / bảo dưỡng')).toBeVisible();
  expect(screen.queryByText('XE-HONG')).not.toBeInTheDocument();
  const collapse = panel.getByRole('button', { name: 'Ẩn Sửa chữa / bảo dưỡng' });
  fireEvent.click(collapse);
  expect(ongoing).not.toBeVisible();
  fireEvent.click(panel.getByRole('button', { name: 'Hiện Sửa chữa / bảo dưỡng' }));
  expect(ongoing).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(repair);
  expect(screen.getByText('XE-HONG')).toBeVisible();
  expect(rowFor('NC-09').getByText('Sửa chữa')).toBeVisible();
  expect(screen.queryByText('XE-XUONG')).not.toBeInTheDocument();
  fireEvent.click(maintenance);
  expect(rowFor('XE-BAO-DUONG').getByText('Bảo dưỡng')).toBeVisible();
  expect(screen.queryByText('XE-HONG')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ lọc thống kê' }));
  expect(screen.getByText('XE-XUONG')).toBeVisible();
});

it('filters dated vehicles from the inspection section without counting equipment', async () => {
  await openPage();
  expect(within(screen.getByLabelText('Chỉ số vận hành')).queryByRole('button', { name: /Xe có hạn kiểm định/ })).toBeNull();
  const cards = within(screen.getByRole('region', { name: 'Hạn đăng kiểm / Kiểm định' }));
  const dated = cards.getByRole('button', { name: 'Xe có hạn kiểm định 1' });
  fireEvent.click(dated);
  expect(dated).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('XE-07')).toBeVisible();
  expect(screen.queryByText('MAY-08')).toBeNull();
  expect(screen.queryByText('NC-08')).toBeNull();
  fireEvent.click(dated);
  expect(dated).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByText('MAY-08')).toBeVisible();
  expect(cards.getByRole('button', { name: 'Chưa có thời hạn 1' })).toBeTruthy();
  fireEvent.click(cards.getByRole('button', { name: 'Tới hạn / Quá hạn 1' }));
  expect(screen.getByText('XE-07')).toBeTruthy();
  expect(screen.queryByText('NC-08')).toBeNull();
  expect(screen.queryByText('MAY-08')).toBeNull();
  expect(rowFor('XE-07').getAllByText('—').length).toBeGreaterThan(0);
  fireEvent.click(cards.getByRole('button', { name: 'Chưa có thời hạn 1' }));
  expect(screen.getByText('XE-11')).toBeTruthy();
  expect(screen.queryByText('MAY-08')).toBeNull();
  expect(screen.queryByText('XE-12')).toBeNull();
  expect(screen.queryByText('XE-07')).toBeNull();
  expect(screen.queryByText('NC-09')).toBeNull();
});

it('composes a borrowing request with the correct asset type when numeric IDs coincide', async () => {
  await openPage(); fireEvent.click(auxiliary());
  fireEvent.click(rowFor('MAY-08').getByRole('button', { name: 'Chọn nghiệp vụ phương tiện này' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mượn xe' }));
  await waitFor(() => expect(screen.getByRole('table', { name: 'Xe/MMTB đã chọn' })).toHaveTextContent('MAY-08'));
  expect(screen.getByRole('table', { name: 'Xe/MMTB đã chọn' })).toHaveTextContent('Tài sản kiểm tra');
  expect(screen.getByRole('button', { name: 'Xe mượn' }).textContent).toBe('');
  expect(screen.getByRole('button', { name: 'Đơn vị cho mượn' })).toHaveTextContent('Đơn vị 1');
  expect(screen.getByTestId('allocation-location')).toHaveTextContent(/^\/$/);
  fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
  fireEvent.click(rowFor('NC-08').getByRole('button', { name: 'Chọn nghiệp vụ thiết bị này' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mượn xe' }));
  await waitFor(() => expect(screen.getByRole('table', { name: 'Xe/MMTB đã chọn' })).toHaveTextContent('NC-08'));
  expect(screen.getByRole('table', { name: 'Xe/MMTB đã chọn' })).toHaveTextContent('Dàn cày');
  expect(screen.getByRole('button', { name: 'Xe mượn' }).textContent).toBe('');
  expect(screen.getByRole('button', { name: 'Đơn vị cho mượn' })).toHaveTextContent('Đơn vị 1');
  expect(fleetTransfersApi.create).not.toHaveBeenCalled();
});

it('disables allocation writes for a reader while keeping profile viewing', async () => {
  await openPage('DISPATCHER');
  expect(screen.getByRole('button', { name: 'Lập phiếu' })).toBeDisabled();
  expect(rowFor('XE-07').getByRole('button', { name: 'Chọn nghiệp vụ phương tiện này' })).toBeDisabled();
  fireEvent.click(rowFor('XE-07').getByRole('button', { name: 'Xem chi tiết phân bổ & lịch sử' }));
  expect(screen.getByText('Hồ Sơ & Lịch Sử Phân Bổ: XE-07')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Lập phiếu' })).toBeDisabled();
  expect(fleetTransfersApi.create).not.toHaveBeenCalled();
});

it('keeps one borrowing action and profile viewing in both table views', async () => {
  await openPage();
  expect(within(rowFor('XE-07').getAllByRole('cell').at(-1)!).getAllByRole('button')).toHaveLength(2);
  expect(rowFor('XE-07').getByRole('button', { name: 'Chọn nghiệp vụ phương tiện này' })).toBeEnabled();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(within(rowFor('XE-07').getAllByRole('cell').at(-1)!).getAllByRole('button')).toHaveLength(2);
  expect(rowFor('XE-07').getByRole('button', { name: 'Xem chi tiết phân bổ & lịch sử' })).toBeEnabled();
});

it('keeps Excel export while removing template, import and catalog shortcuts', async () => {
  await openPage();
  expect(screen.queryByRole('button', { name: 'Import Excel' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Tải file mẫu' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Danh mục Xe/MMTB' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Xuất Excel/ })).toBeEnabled();
});

it('opens the row request with the vehicle, lender and own borrowing unit already filled', async () => {
  vi.mocked(fleetBorrowingsApi.context).mockResolvedValueOnce({ units: await driverManagementApi.getUnits({}), assets: fixtures.assets as any, manageableUnitIds: [2], canApproveCg: false });
  await openPage('FARM_MANAGER');
  fireEvent.click(rowFor('XE-07').getByRole('button', { name: 'Chọn nghiệp vụ phương tiện này' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mượn xe' }));
  await waitFor(() => expect(screen.getByRole('table', { name: 'Xe/MMTB đã chọn' })).toHaveTextContent('XE-07'));
  expect(screen.getByRole('table', { name: 'Xe/MMTB đã chọn' })).toHaveTextContent('Tài sản kiểm tra');
  expect(screen.getByRole('button', { name: 'Xe mượn' }).textContent).toBe('');
  expect(screen.getByRole('button', { name: 'Đơn vị cho mượn' })).toHaveTextContent('Đơn vị 1');
  expect(screen.getByLabelText('Đơn vị mượn')).toHaveValue('Đơn vị nhận');
  expect(screen.getByLabelText('Đơn vị mượn')).toHaveAttribute('readonly');
});

it('keeps allocation filters and rows with collapsed panels', async () => {
  useAppStore.setState({ currentUser: { id: 1, username: 'operator', fullName: 'Operator', role: 'SUPER_ADMIN' }, selectedKLH: 'ALL' });
  render(<MemoryRouter initialEntries={['/doi-xe/phan-xe']}><UnitAssignmentPage defaultCollapsed /></MemoryRouter>);
  await screen.findByText('XE-07');
  expect(screen.getByRole('region', { name: 'Bộ lọc và thao tác phân bổ' })).toBeVisible();
  const overview = within(screen.getByRole('region', { name: 'Tổng quan phân bổ' }));
  const toggles = overview.getAllByRole('button', { name: /^Hiện / });
  expect(toggles).toHaveLength(4);
  for (const toggle of toggles) {
    expect(toggle).toBeVisible();
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)).not.toBeVisible();
  }
  const first = overview.getByRole('button', { name: 'Hiện Tình trạng phân bổ' });
  const content = document.getElementById(first.getAttribute('aria-controls')!);
  fireEvent.click(first);
  expect(content).toBeVisible();
  expect(overview.getAllByRole('button', { name: /^Ẩn / })).toHaveLength(1);
  fireEvent.click(first);
  expect(content).not.toBeVisible();
});
