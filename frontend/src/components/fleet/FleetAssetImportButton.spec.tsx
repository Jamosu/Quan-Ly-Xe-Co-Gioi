import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FleetAssetImportButton } from './FleetAssetImportButton';
import { AssetImportRow, previewUnifiedFleetAssetImport, previewFleetAssetImport, saveFleetAssetRows } from '../../utils/fleetAssetPreview';
import { driverManagementApi } from '../../api/driverManagementApi';
import { useAppStore } from '../../store/useAppStore';

vi.mock('../../utils/fleetAssetPreview', async importOriginal => ({ ...await importOriginal<any>(), previewUnifiedFleetAssetImport: vi.fn(), previewFleetAssetImport: vi.fn(), saveFleetAssetRows: vi.fn() }));
vi.mock('../../api/driverManagementApi', () => ({ driverManagementApi: { getUnits: vi.fn() } }));
const readSource = (name: string, filename: string) => {
  fireEvent.click(screen.getByRole('button', { name }));
  fireEvent.change(screen.getByLabelText(name), { target: { files: [new File(['data'], filename)] } });
};
const row: AssetImportRow = { id: 2, kind: 'VEHICLE', code: '00001', name: 'Xe mới', state: 'ready', message: 'Hợp lệ', source: { code: '00001', name: 'Xe mới', totalMachineHours: 0 }, payload: { code: '00001', name: 'Xe mới', totalMachineHours: 0, status: 'CHO_PHAN_CONG', complexCode: 'KOUN_MOM' } };
afterEach(() => cleanup());
beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ currentUser: { id: 1, role: 'SUPER_ADMIN', application: 'FLEET' } as any });
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([{ id: 10, code: 'DV10', name: 'Đơn vị 10', level: 'TEAM', status: 'ACTIVE', complexCode: 'KOUN_MOM' }] as any);
  vi.mocked(previewFleetAssetImport).mockResolvedValue([row, { ...row, id: 3, code: 'DUP', state: 'duplicate' }]);
});
it('shows only the errors and does not save a file with duplicate codes', async () => {
  const reload = vi.fn().mockResolvedValue(undefined);
  render(<FleetAssetImportButton kind="VEHICLE" complex="KOUN_MOM" types={[]} categories={[]} disabled={false} onSaved={reload} />);
  readSource('Nhập xe/máy từ Excel', 'input.xlsx');
  expect(await screen.findByRole('button', { name: 'Tải kết quả kiểm tra' })).toBeEnabled();
  expect(saveFleetAssetRows).not.toHaveBeenCalled();
  expect(reload).not.toHaveBeenCalled();
});
it('uses per-row Excel allocation without asking for a unit or receiver in the modal', async () => {
  vi.mocked(previewFleetAssetImport).mockResolvedValue([{ ...row, allocation: {toUnitId:10,unitName:'Đơn vị 10', requestedDate:'2026-10-29', receiverPerson:'Người nhận',reason:'Import Excel'} }]);
  vi.mocked(saveFleetAssetRows).mockImplementationOnce(async (rows, _selected, progress) => {
    progress({ ...rows[0], state: 'created' });
  });
  render(<FleetAssetImportButton kind="VEHICLE" ownership="THUÊ" complex="KOUN_MOM" types={[]} categories={[]} disabled={false} onSaved={vi.fn()} />);
  readSource('Nhập xe/máy từ Excel', 'rent.xlsx');
  expect(await screen.findByText('Đã tạo 1 hồ sơ Xe/MMTB.')).toBeVisible();
  expect(screen.queryByLabelText('Đơn vị tiếp nhận khi nhập')).toBeNull();
  expect(screen.queryByLabelText('Người tiếp nhận khi nhập')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Tải kết quả kiểm tra' })).toBeNull();
  await waitFor(() => expect(saveFleetAssetRows).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({allocation: expect.objectContaining({toUnitId:10})})]), new Set([2]), expect.any(Function), expect.any(Function)));
});
it('keeps import available without offering allocation to a dispatcher', async () => {
  useAppStore.setState({ currentUser: { id: 1, role: 'DISPATCHER' } as any });
  render(<FleetAssetImportButton kind="VEHICLE" complex="KOUN_MOM" types={[]} categories={[]} disabled={false} onSaved={vi.fn()} />);
  readSource('Nhập xe/máy từ Excel', 'input.xlsx');
  await screen.findByText('1 dòng cần kiểm tra. Tải tệp để xem ghi chú tại ô lỗi.');
  expect(screen.queryByLabelText('Đơn vị tiếp nhận khi nhập')).toBeNull();
  expect(driverManagementApi.getUnits).not.toHaveBeenCalled();
});
it('shows upload errors and disables save while loading or without permission', async () => {
  vi.mocked(previewFleetAssetImport).mockRejectedValue(new Error('Sai cấu trúc file'));
  const { rerender } = render(<FleetAssetImportButton kind="IMPLEMENT" complex="KOUN_MOM" types={[]} categories={[]} disabled={false} onSaved={vi.fn()} />);
  readSource('Nhập MMTB từ Excel', 'input.xlsx');
  expect(await screen.findByRole('alert')).toHaveTextContent('Sai cấu trúc');
  expect(screen.queryByRole('button', { name: 'Tải kết quả kiểm tra' })).toBeNull();
  rerender(<FleetAssetImportButton kind="IMPLEMENT" complex="KOUN_MOM" types={[]} categories={[]} disabled onSaved={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Nhập MMTB từ Excel' })).toBeDisabled(); expect(saveFleetAssetRows).not.toHaveBeenCalled();
});

it('opens a local Xe/MMTB picker and rejects oversized files before parsing', async () => {
  render(<FleetAssetImportButton kind="ALL" complex="KOUN_MOM" types={[]} categories={[]} disabled={false} onSaved={vi.fn()} />);
  const name = 'Nhập Xe/MMTB từ Excel';
  const input = screen.getByLabelText(name);
  expect(input).toHaveAttribute('type', 'file');
  const click = vi.spyOn(input, 'click');
  fireEvent.click(screen.getByRole('button', { name }));
  expect(click).toHaveBeenCalledOnce();
  expect(screen.queryByText(/Google Drive/)).toBeNull();
  const popup = vi.fn();
  window.addEventListener('fleet-excel-import-error', popup, { once: true });
  const large = new File(['test'], 'xe.xlsx');
  Object.defineProperty(large, 'size', { value: 10 * 1024 * 1024 + 1 });
  fireEvent.change(input, { target: { files: [large] } });
  expect(popup.mock.calls[0][0].detail).toMatch(/xe.xlsx.*10 MB/);
  expect(previewUnifiedFleetAssetImport).not.toHaveBeenCalled();
  vi.mocked(previewUnifiedFleetAssetImport).mockResolvedValueOnce([]);
  readSource(name, 'xe.xlsx');
  await screen.findByText('Tệp chưa có dòng Xe/MMTB.');
  expect(vi.mocked(previewUnifiedFleetAssetImport).mock.calls[0][0].name).toBe('xe.xlsx');
});
