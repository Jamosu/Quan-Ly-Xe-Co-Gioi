import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiClient, apiService } from '../../api/client';
import { EditVehicleModal } from './EditVehicleModal';
import { EditEquipmentModal } from './EditEquipmentModal';
import { FleetProfileCatalogFields } from './FleetProfileCatalogFields';
import { useAppStore } from '../../store/useAppStore';

const complex = vi.hoisted(() => ({ id: 'koun-mom', code: 'KOUN_MOM', name: 'Koun Mom', type: 'COMPLEX', status: 'HOAT_DONG' }));

vi.mock('../../api/client', () => ({
  apiClient: { get: vi.fn().mockResolvedValue({ data: { data: [complex] } }) },
  apiService: {
    getVehicleTypes: vi.fn().mockResolvedValue([]), getManufacturers: vi.fn().mockResolvedValue([]), getModels: vi.fn().mockResolvedValue([]),
    getNextVehicleCode: vi.fn().mockResolvedValue({ code: 'TEST-WORK-NEW' }),
    createVehicle: vi.fn(), updateVehicle: vi.fn(), createImplement: vi.fn(), updateImplement: vi.fn(),
  },
}));
vi.mock('../../api/driverManagementApi', () => ({ driverManagementApi: { getUnits: vi.fn().mockResolvedValue([]) } }));
vi.mock('../../api/catalogsApi', () => ({ catalogsApi: { getCatalogs: vi.fn().mockResolvedValue([]), getScopeCatalog: vi.fn().mockImplementation(async type => type === 'COMPLEX' ? [complex] : []) } }));

beforeEach(() => useAppStore.setState({ selectedKLH: 'KOUN_MOM' }));
afterEach(() => { cleanup(); useAppStore.setState({ selectedKLH: 'ALL' }); vi.clearAllMocks(); });
const type = { id: 6, code: 'MAY_DAO', name: 'Máy đào', category: 'MAY_DAO', active: true, assetGroup: 'MAY_CONG_TRINH' } as any;
const description = 'Đào đất, đào và vét mương phục vụ thi công.';
const showVehicle = (vehicle: any = null, ownership = 'KLH') => render(<MemoryRouter><EditVehicleModal isOpen isCreate={!vehicle} defaultOwnership={ownership} initialType={type} vehicle={vehicle} filterOptions={{} as any} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);

it('shows only the selected type work suggestions and retains a legacy description', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 20, y: 20, top: 20, left: 20, right: 340, bottom: 56, width: 320, height: 36, toJSON: () => ({}) });
  const value = { work: 'Mô tả hiện có' };
  const onChange = vi.fn();
  const { rerender } = render(<FleetProfileCatalogFields items={[]} value={value} onChange={onChange} workItems={[{ id: 'dig', code: 'CT01', name: 'Đào đất', status: 'HOAT_DONG' }]} />);
  const field = screen.getByRole('combobox', { name: 'Công việc của xe' });
  expect(field).toHaveValue(value.work);
  fireEvent.click(field);
  expect(await screen.findByText('Đào đất', { exact: true })).toBeVisible();
  expect(screen.queryByText('Phát điện', { exact: true })).not.toBeInTheDocument();
  rerender(<FleetProfileCatalogFields items={[]} value={value} onChange={onChange} workItems={[{ id: 'power', code: 'SX01', name: 'Phát điện', status: 'HOAT_DONG' }]} />);
  fireEvent.click(field);
  expect(await screen.findByText('Phát điện', { exact: true })).toBeVisible();
  expect(screen.queryByText('Đào đất', { exact: true })).not.toBeInTheDocument();
});

it('creates a vehicle with a work description and reads the saved value when editing again', async () => {
  vi.mocked(apiService.createVehicle).mockImplementation(async payload => ({ id: 90001, ...payload, internalCode: payload.code }) as any);
  showVehicle();
  await screen.findByDisplayValue('TEST-WORK-NEW');
  expect(screen.getByRole('textbox', { name: 'Sở hữu' })).toHaveValue('KLH');
  expect(screen.getByRole('textbox', { name: 'Sở hữu' })).toHaveAttribute('readonly');
  expect(screen.queryByRole('textbox', { name: 'Tình trạng hồ sơ' })).toBeNull();
  fireEvent.change(screen.getByPlaceholderText('VD: Máy đào KOBELCO SK200-08 gàu 0.9m3'), { target: { value: 'Xe kiểm thử' } });
  fireEvent.change(screen.getByRole('combobox', { name: 'Công việc của xe' }), { target: { value: description } });
  fireEvent.click(screen.getByRole('button', { name: 'Thêm mới phương tiện' }));
  await waitFor(() => expect(apiService.createVehicle).toHaveBeenCalledWith(expect.objectContaining({ catalogAttributes: { ownership: 'KLH', work: description } })));
  const saved = await vi.mocked(apiService.createVehicle).mock.results[0].value;
  cleanup(); showVehicle(saved);
  expect(screen.getByRole('combobox', { name: 'Công việc của xe' })).toHaveValue(description);
});

it.each(['vehicle', 'implement'])('keeps the %s form and its work on a failed save, retries and can clear only work', async kind => {
  const attributes = { ownership: 'KLH', work: 'Mô tả cũ', fuelType: 'Dầu', classificationReview: 'Chờ đối chiếu' };
  const item = { id: 90002, code: 'TEST-WORK-EDIT', internalCode: 'TEST-WORK-EDIT', name: 'Hồ sơ kiểm thử', complexCode: 'KOUN_MOM', unit: 'KOUN_MOM', category: 'DAN_CAY', catalogAttributes: attributes } as any;
  const save = kind === 'vehicle' ? vi.mocked(apiService.updateVehicle) : vi.mocked(apiService.updateImplement);
  save.mockRejectedValueOnce(new Error('Lỗi lưu kiểm thử')).mockImplementation(async (_id, payload) => ({ ...item, ...payload }) as any);
  if (kind === 'vehicle') showVehicle(item);
  else render(<MemoryRouter><EditEquipmentModal isOpen equipment={item} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  const work = screen.getByRole('combobox', { name: 'Công việc của xe' });
  const button = screen.getByRole('button', { name: kind === 'vehicle' ? 'Lưu thay đổi' : 'Lưu thông tin' });
  expect(work).toHaveValue(attributes.work);
  fireEvent.change(work, { target: { value: description } });
  fireEvent.click(button);
  await screen.findByText(kind === 'vehicle' ? 'Lỗi lưu kiểm thử' : 'Không lưu được hồ sơ MMTB.');
  expect(work).toHaveValue(description);
  expect(button).toBeEnabled();
  fireEvent.change(work, { target: { value: '' } });
  fireEvent.click(button);
  await waitFor(() => expect(save).toHaveBeenLastCalledWith(item.id, expect.objectContaining({ catalogAttributes: { ...attributes, work: '' } })));
});

it.each(['vehicle', 'implement'])('saves rental reception condition and first service year and reads them back for %s', async kind => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 20, y: 20, top: 20, left: 20, right: 340, bottom: 56, width: 320, height: 36, toJSON: () => ({}) });
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/catalogs' ? [complex, { id: 'used', code: 'used', name: 'ĐQSD', type: 'PURCHASE_CONDITION', status: 'HOAT_DONG' }] : [] } }));
  const save = kind === 'vehicle' ? vi.mocked(apiService.createVehicle) : vi.mocked(apiService.createImplement);
  save.mockImplementation(async payload => ({ id: 90010, ...payload, internalCode: payload.code }) as any);
  if (kind === 'vehicle') {
    showVehicle(null, 'THUÊ');
    await screen.findByDisplayValue('TEST-WORK-NEW');
    fireEvent.change(screen.getByPlaceholderText('VD: Máy đào KOBELCO SK200-08 gàu 0.9m3'), { target: { value: 'Xe thuê kiểm thử' } });
  } else {
    render(<MemoryRouter><EditEquipmentModal isOpen isCreate defaultOwnership="THUÊ" equipment={null} initialType={{ ...type, implementCategory: 'DAN_CAY' }} initialCategory={{ code: 'DAN_CAY', metadataJson: { assetGroup: 'THIET_BI_PHU_TRO' } } as any} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
    fireEvent.change(screen.getByLabelText(/Mã MMTB/), { target: { value: 'TEST-RECEPTION-NEW' } });
    fireEvent.change(screen.getByLabelText(/Tên Xe\/MMTB/), { target: { value: 'Thiết bị thuê kiểm thử' } });
  }
  const condition = screen.getByRole('textbox', { name: 'Tình trạng khi tiếp nhận' });
  expect(screen.getByRole('textbox', { name: 'Sở hữu' })).toHaveValue('THUÊ');
  expect(screen.getByRole('textbox', { name: 'Sở hữu' })).toHaveAttribute('readonly');
  expect(screen.queryByRole('textbox', { name: 'Tình trạng hồ sơ' })).toBeNull();
  fireEvent.click(condition);
  fireEvent.click(await screen.findByText('Đã qua sử dụng', { exact: true }));
  expect(screen.queryByText('Nhà cung cấp mua sắm', { exact: true })).toBeNull();
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Năm nhập' }), { target: { value: '2025' } });
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Số năm đã sử dụng khi nhập' }), { target: { value: '1' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Mã tài sản (Bravo)' }), { target: { value: 'TEST-BRAVO-01' } });
  fireEvent.change(screen.getByLabelText('Số hợp đồng thuê *'), { target: { value: 'TEST-HD-01' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Đơn vị cho thuê xe' }), { target: { value: 'Bên cho thuê thử' } });
  fireEvent.change(screen.getByLabelText('Ngày bắt đầu thuê *'), { target: { value: '2026-10-01' } });
  fireEvent.change(screen.getByLabelText('Ngày kết thúc thuê *'), { target: { value: '2026-12-31' } });
  fireEvent.click(screen.getByRole('button', { name: kind === 'vehicle' ? 'Thêm mới phương tiện' : 'Tạo hồ sơ MMTB' }));
  await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ catalogAttributes: { ownership: 'THUÊ', receivedYear: '2025', usedYearsAtReception: '1' }, rentalContractNumber: 'TEST-HD-01' })));
  const saved = await save.mock.results[0].value;
  if (kind === 'vehicle') expect(saved).toMatchObject({ purchaseCondition: 'ĐQSD', bravoCode: 'TEST-BRAVO-01', assetCode: 'TEST-BRAVO-01' });
  else expect(saved.standardPurpose).toContain('Tình trạng mua: ĐQSD');
  cleanup();
  if (kind === 'vehicle') showVehicle(saved);
  else render(<MemoryRouter><EditEquipmentModal isOpen equipment={saved} onClose={vi.fn()} onSuccess={vi.fn()} /></MemoryRouter>);
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Tình trạng khi tiếp nhận' })).toHaveValue('Đã qua sử dụng'));
  expect(screen.getByRole('spinbutton', { name: 'Năm nhập' })).toHaveValue(2025);
  expect(screen.getByRole('textbox', { name: 'Mã tài sản (Bravo)' })).toHaveValue('TEST-BRAVO-01');
});

it('preserves conflicting legacy asset codes on an unrelated save and validates service year before submitting', async () => {
  const item = { id: 'V90011', internalCode: 'TEST-CODE-CONFLICT', brandModel: 'Xe kiểm thử', categoryCode: 'MAY_DAO', bravoCode: 'A', assetCode: 'B', yearManufactured: '2021', purchaseCondition: 'Mua mới 100%', catalogAttributes: { ownership: 'KLH', receivedYear: '2022' } } as any;
  vi.mocked(apiService.updateVehicle).mockResolvedValue(item);
  showVehicle(item);
  expect(screen.getByRole('textbox', { name: 'Mã tài sản (Bravo)' })).toHaveValue('A / B (cần đối chiếu)');
  expect(screen.getByRole('textbox', { name: 'Mã tài sản (Bravo)' })).toHaveAttribute('readonly');
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Năm nhập' }), { target: { value: '2020' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
  expect(apiService.updateVehicle).not.toHaveBeenCalled();
  fireEvent.change(screen.getByRole('spinbutton', { name: 'Năm nhập' }), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
  await waitFor(() => expect(apiService.updateVehicle).toHaveBeenCalled());
  const payload = vi.mocked(apiService.updateVehicle).mock.calls[0][1];
  expect(payload).not.toHaveProperty('bravoCode'); expect(payload).not.toHaveProperty('assetCode');
  expect(payload.catalogAttributes).toEqual({ ownership: 'KLH', receivedYear: '' });
});
