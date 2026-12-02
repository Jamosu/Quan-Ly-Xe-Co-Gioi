import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { EditEquipmentModal } from './EditEquipmentModal';
import { apiService } from '../../api/client';
import { fleetOperationsApi } from '../../api/fleetOperationsApi';
import { usePermissions } from '../../store/usePermissions';
import { useAppStore } from '../../store/useAppStore';
const originalUser = useAppStore.getState().currentUser;
const originalAccess = usePermissions.getState();
vi.mock('../../api/fleetOperationsApi', () => ({ fleetOperationsApi: { dayContext: vi.fn().mockResolvedValue({ units: [{ id: 1, name: 'XN' }], assets: [{ assetKey: 'IMPLEMENT:7', code: 'TB-07', name: 'Dàn cày', managementUnitId: 1 }], windows: [], reports: [] }), meters: vi.fn().mockResolvedValue([]), changeMeter: vi.fn().mockResolvedValue({ id: 1 }) } }));

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(async (url: string) => ({ data: { data: url.includes('history') ? [] : [
  { id: 'KM', code: 'KOUN_MOM', name: 'Khu liên hợp Koun Mom', type: 'COMPLEX', status: 'HOAT_DONG' },
  { code: 'THIET_BI_PHU_TRO', name: 'Thiết bị gắn/kéo theo xe', type: 'VEHICLE_GROUP', status: 'HOAT_DONG' },
  { code: 'DAN_CAY', name: 'Dàn cày', type: 'VEHICLE_CATEGORY', status: 'HOAT_DONG' },
  { code: 'FUEL', name: 'Dầu', type: 'FUEL_TYPE', status: 'HOAT_DONG' },
] } })) }, apiService: { getVehicleTypes: vi.fn().mockResolvedValue([{ id: 7, code: 'DAN_CAY', name: 'Dàn cày', active: true, implementCategory: 'DAN_CAY', assetGroup: 'THIET_BI_PHU_TRO' }]), getManufacturers: vi.fn().mockResolvedValue([]), getModels: vi.fn().mockResolvedValue([]), updateImplement: vi.fn().mockResolvedValue({ id: 7, unit: 'SNOUL' }), createImplement: vi.fn().mockResolvedValue({ id: 8 }) } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); useAppStore.setState({ currentUser: originalUser }); usePermissions.setState(originalAccess); });
it('preserves an existing non-Koun Mom assignment and unknown technical details when saving catalog information', async () => {
  const item: any = { id: 7, code: 'TB-07', name: 'Dàn cày', category: 'DAN_CAY', unit: 'SNOUL', assignedUnitCode: 'DV-SN', status: 'CHO_PHAN_CONG', standardPurpose: 'Kích thước: 350x200x400 · Số khung: ABC · Hãng: KUBOTA', catalogAttributes: { fuelType: 'Dầu' } };
  render(<MemoryRouter><EditEquipmentModal isOpen equipment={item} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  await waitFor(() => expect((screen.getByRole('textbox', { name: 'Loại nhiên liệu' }) as HTMLInputElement).value).toBe('Dầu'));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thông tin' }));
  await waitFor(() => expect(apiService.updateImplement).toHaveBeenCalled());
  const payload = vi.mocked(apiService.updateImplement).mock.calls[0][1];
  expect(payload.unit).toBeUndefined(); expect(payload.assignedUnitCode).toBeUndefined();
  expect(payload.catalogAttributes).toEqual({ fuelType: 'Dầu' });
  expect(payload.standardPurpose).toContain('Kích thước: 350x200x400'); expect(payload.standardPurpose).toContain('Số khung: ABC');
  expect(payload.managerName).toBe('');
});

it('requires a contract for new rentals and fixes ownership from the rental menu', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 20, y: 20, top: 20, left: 20, right: 340, bottom: 56, width: 320, height: 36, toJSON: () => ({}) });
  useAppStore.setState({ selectedKLH: 'KOUN_MOM' });
  render(<MemoryRouter><EditEquipmentModal isOpen equipment={null} isCreate defaultOwnership="THUÊ" onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  expect(screen.queryByRole('button', { name: /Phân bổ & Nơi tập kết/ })).toBeNull();
  expect(screen.queryByLabelText('Nơi tập kết')).toBeNull();
  fireEvent.change(screen.getByLabelText(/Mã MMTB/), { target: { value: 'NC-NEW' } });
  fireEvent.change(screen.getByLabelText(/Tên Xe\/MMTB/), { target: { value: 'Nông cụ mới' } });
  fireEvent.click(await screen.findByRole('textbox', { name: 'Nhóm Xe/MMTB' }));
  fireEvent.click(await screen.findByText('Thiết bị gắn/kéo theo xe'));
  fireEvent.click(screen.getByRole('textbox', { name: 'Loại Xe/MMTB' }));
  fireEvent.click(await screen.findByText('Dàn cày'));
  expect(screen.queryByRole('textbox', { name: 'Thuộc / Sở hữu' })).toBeNull();
  expect(screen.queryByText('Phân loại (Excel)')).toBeNull();
  expect(screen.queryByText('Phân loại mới (Excel)')).toBeNull();
  const button = screen.getByRole('button', { name: 'Tạo hồ sơ MMTB' });
  fireEvent.submit(button.closest('form')!);
  expect(await screen.findByRole('alert')).toHaveTextContent('số hợp đồng');
  expect(apiService.createImplement).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Số hợp đồng thuê *')).toBeRequired();
  fireEvent.change(screen.getByLabelText('Số hợp đồng thuê *'), { target: { value: 'HD-01' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Đơn vị cho thuê xe' }), { target: { value: 'Nhà thầu mới' } });
  fireEvent.change(screen.getByLabelText('Ngày bắt đầu thuê *'), { target: { value: '2026-10-01' } });
  fireEvent.change(screen.getByLabelText('Ngày kết thúc thuê *'), { target: { value: '2026-12-31' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Công việc của xe' }), { target: { value: 'Cày đất phục vụ sản xuất nông nghiệp.' } });
  fireEvent.submit(button.closest('form')!);
  await waitFor(() => expect(apiService.createImplement).toHaveBeenCalledWith(expect.objectContaining({ catalogAttributes: { ownership: 'THUÊ', work: 'Cày đất phục vụ sản xuất nông nghiệp.' }, rentalContractNumber: 'HD-01', rentalContractor: 'Nhà thầu mới', rentalStartDate: '2026-10-01', rentalEndDate: '2026-12-31' })));
  for (const key of ['managerName', 'managerPhone', 'gatheringLocation']) expect(vi.mocked(apiService.createImplement).mock.calls[0][0]).not.toHaveProperty(key);
});

it('saves an implement meter with evidence without submitting the enclosing profile form', async () => {
  useAppStore.setState({ currentUser: { id: '72', role: 'FARM_MANAGER', permissionGroupId: 3 } as any });
  usePermissions.setState({ userId: '72', access: { groupId: 3, groupCode: 'A03', isActive: true, permissions: { meterChanges: ['view', 'create'] }, screens: [], actions: {} } });
  const item: any = { id: 7, code: 'TB-07', name: 'Dàn cày', category: 'DAN_CAY', unit: 'KOUN_MOM', managementUnitId: 1, status: 'CHO_PHAN_CONG', updatedAt: '2026-11-14T08:00:00.000Z' };
  const onSuccess = vi.fn();
  render(<MemoryRouter><EditEquipmentModal isOpen equipment={item} onClose={vi.fn()} onSuccess={onSuccess} /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: /Tình trạng kỹ thuật/ }));
  await waitFor(() => expect(fleetOperationsApi.meters).toHaveBeenCalled());
  fireEvent.change(screen.getByLabelText('Chỉ số cũ'), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText('Chỉ số mới'), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Lý do tình trạng xe'), { target: { value: 'Đồng hồ cũ hỏng' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu sự kiện thay đồng hồ' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('minh chứng');
  expect(fleetOperationsApi.changeMeter).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Đường dẫn minh chứng đồng hồ MMTB'), { target: { value: 'https://drive.google.com/file/d/test/view' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu sự kiện thay đồng hồ' }));
  await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  const body = vi.mocked(fleetOperationsApi.changeMeter).mock.calls[0][0];
  expect(body.data).toMatchObject({ assetKey: 'IMPLEMENT:7', newReading: 0 });
  expect(body.documentUrl).toBe('https://drive.google.com/file/d/test/view');
  expect(body.expectedUpdatedAt).toBe(item.updatedAt);
  expect(apiService.updateImplement).not.toHaveBeenCalled();
});
