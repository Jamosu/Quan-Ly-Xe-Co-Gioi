import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { apiService } from '../../api/client';
import { CreateFleetAssetModal } from './CreateFleetAssetModal';

vi.mock('../../api/client', () => ({ apiService: { getVehicleFilterOptions: vi.fn().mockResolvedValue({}) } }));
vi.mock('../../utils/fleetAssetExcel', () => ({ IMPLEMENT_CATEGORY_CODES: ['DAN_CAY'] }));
vi.mock('../common/SearchableSelect', () => ({ SearchableSelect: ({ ariaLabel, value, options, onChange, disabled, allowCustomInput }: any) => allowCustomInput ? <input aria-label={ariaLabel} value={value} onChange={e => onChange(e.target.value)} /> : <select aria-label={ariaLabel} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}><option value="">Chưa chọn</option>{options.map((item: any) => <option key={item.value} value={item.value}>{item.label}</option>)}</select> }));
vi.mock('./EditVehicleModal', () => ({ EditVehicleModal: (props: any) => <div role="dialog" aria-label="Chi tiết xe">{props.classification}<p data-testid="creation-code">{props.creationIdentity?.code} {props.creationIdentity?.reason}</p><p>{`${props.initialType?.id || ''} ${props.initialType?.assetGroup || ''} ${props.isAssignable} ${props.defaultOwnership}`}</p><input aria-label="Tên thiết bị" /><button disabled={props.createDisabled} onClick={props.onSuccess}>Lưu xe</button></div> }));
vi.mock('./EditEquipmentModal', () => ({ EditEquipmentModal: (props: any) => <div role="dialog" aria-label="Chi tiết nông cụ">{props.classification}<p data-testid="equipment-code">{props.creationIdentity?.code}</p><p>{`${props.initialCategory.code} ${props.defaultOwnership}`}</p></div> }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const props = {
  groups: [{ code: 'MAY_CONG_TRINH', name: 'Công trình', status: 'HOAT_DONG' }, { code: 'THIET_BI_PHU_TRO', name: 'Thiết bị', status: 'HOAT_DONG' }],
  vehicleTypes: [{ id: 1, code: 'MDA', name: 'Máy đào', assetGroup: 'MAY_CONG_TRINH', active: true, category: 'MAY_DAO', isAssignable: true }, { id: 2, code: 'MB', name: 'Máy bơm', assetGroup: 'THIET_BI_PHU_TRO', active: true, category: 'MAY_BOM', isAssignable: false }, { id: 3, name: 'Đã ngưng', assetGroup: 'MAY_CONG_TRINH', active: false }],
  categories: [{ code: 'DAN_CAY', name: 'Dàn cày', status: 'HOAT_DONG', metadataJson: { assetGroup: 'THIET_BI_PHU_TRO' } }],
  defaultGroup: 'ALL', ownership: 'THUÊ', onClose: vi.fn(), onSaved: vi.fn(),
} as any;

it('requires group first, filters types by the group and clears the old type when group changes', () => {
  render(<CreateFleetAssetModal {...props} />);
  expect(screen.getByLabelText('Loại Xe/MMTB')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Nhóm Xe/MMTB'), { target: { value: 'MAY_CONG_TRINH' } });
  expect(screen.getByRole('option', { name: 'Máy đào' })).toBeVisible();
  expect(screen.queryByRole('option', { name: 'Máy bơm' })).toBeNull();
  expect(screen.queryByRole('option', { name: 'Đã ngưng' })).toBeNull();
  fireEvent.change(screen.getByLabelText('Loại Xe/MMTB'), { target: { value: 'VEHICLE:1' } });
  fireEvent.change(screen.getByLabelText('Nhóm Xe/MMTB'), { target: { value: 'THIET_BI_PHU_TRO' } });
  expect(screen.getByLabelText('Loại Xe/MMTB')).toHaveValue('');
  expect(screen.getByLabelText('Tên thiết bị')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Tiếp tục' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Lưu xe' })).toBeDisabled();
  expect(screen.getByRole('option', { name: 'Máy bơm' })).toBeVisible();
  expect(screen.getByRole('option', { name: 'Dàn cày' })).toBeVisible();
});

it('selects the vehicle type directly inside the creation form', async () => {
  render(<CreateFleetAssetModal {...props} defaultGroup="THIET_BI_PHU_TRO" />);
  fireEvent.change(screen.getByLabelText('Tên Xe/MMTB'), { target: { value: 'Máy bơm mới' } });
  fireEvent.change(screen.getByLabelText('Loại Xe/MMTB'), { target: { value: 'VEHICLE:2' } });
  expect(await screen.findByRole('dialog', { name: 'Chi tiết xe' })).toHaveTextContent('2 THIET_BI_PHU_TRO false THUÊ');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Lưu xe' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Lưu xe' }));
  expect(props.onSaved).toHaveBeenCalledOnce();
  expect(screen.queryByRole('button', { name: 'Chọn lại nhóm / loại' })).toBeNull();
  expect(screen.getByLabelText('Loại Xe/MMTB')).toHaveValue('VEHICLE:2');
});

it('routes agricultural implements to the existing implement form', async () => {
  render(<CreateFleetAssetModal {...props} defaultGroup="THIET_BI_PHU_TRO" />);
  fireEvent.change(screen.getByLabelText('Loại Xe/MMTB'), { target: { value: 'IMPLEMENT:DAN_CAY' } });
  expect(await screen.findByRole('dialog', { name: 'Chi tiết nông cụ' })).toHaveTextContent('DAN_CAY THUÊ');

});

it('keeps the selected type visible when loading the vehicle form fails', async () => {
  vi.mocked(apiService.getVehicleFilterOptions).mockRejectedValueOnce(new Error('offline'));
  render(<CreateFleetAssetModal {...props} defaultGroup="MAY_CONG_TRINH" />);
  fireEvent.change(screen.getByLabelText('Loại Xe/MMTB'), { target: { value: 'VEHICLE:1' } });
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Không tải được danh mục'));
  expect(screen.getByLabelText('Loại Xe/MMTB')).toHaveValue('VEHICLE:1');
  expect(screen.getByRole('button', { name: 'Lưu xe' })).toBeDisabled();
});

it('does not invent a system category for an unconfigured catalog type', () => {
  render(<CreateFleetAssetModal {...props} defaultGroup="MAY_CONG_TRINH" vehicleTypes={[{ ...props.vehicleTypes[0], category: null }]} />);
  fireEvent.change(screen.getByLabelText('Loại Xe/MMTB'), { target: { value: 'VEHICLE:1' } });
  expect(screen.getByRole('alert')).toHaveTextContent('chưa có phân loại hệ thống');

});

it.each(['KLH','THUÊ'])('puts the name first and derives group, type and gap code for %s', async ownership => {
 const assets = [1,2,3,4,6].map((n,i) => ({ assetType: 'VEHICLE', ownership, group: 'MAY_CONG_TRINH', typeCode: 'MDA', name: i === 0 ? 'Máy đào mẫu' : 'Máy khác', code: `XE-${String(n).padStart(3,'0')}` }));
 render(<CreateFleetAssetModal {...props} ownership={ownership} existingAssets={assets as any} />);
 const name = screen.getByLabelText('Tên Xe/MMTB');
 expect(name.compareDocumentPosition(screen.getByLabelText('Nhóm Xe/MMTB')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
 fireEvent.change(name, { target: { value: 'Máy đào mẫu' } });
 expect(screen.getByLabelText('Nhóm Xe/MMTB')).toHaveValue('MAY_CONG_TRINH');
 expect(screen.getByLabelText('Loại Xe/MMTB')).toHaveValue('VEHICLE:1');
 expect(screen.getByTestId('creation-code')).toHaveTextContent('XE-005');
 expect(screen.getByTestId('creation-code')).toHaveTextContent('Máy khác');
 await waitFor(() => expect(screen.getByRole('button', { name: 'Lưu xe' })).toBeEnabled());
});

it('keeps name-based code suggestions for legacy implements whose type code differs from category', async () => {
 const assets = [{ assetType: 'IMPLEMENT', ownership: 'THUÊ', group: 'THIET_BI_PHU_TRO', typeCode: 'LEGACY_TYPE', name: 'Dàn cày mẫu', code: 'NC-001', implement: { category: 'DAN_CAY' } }];
 render(<CreateFleetAssetModal {...props} existingAssets={assets as any} />);
 fireEvent.change(screen.getByLabelText('Tên Xe/MMTB'), { target: { value: 'Dàn cày mẫu' } });
 expect(screen.getByRole('dialog', { name: 'Chi tiết nông cụ' })).toBeVisible();
 expect(screen.getByTestId('equipment-code')).toHaveTextContent('NC-002');
});
