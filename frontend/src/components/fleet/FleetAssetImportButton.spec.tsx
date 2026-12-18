import { loadDriveFile } from '../../api/driveFileApi';
vi.mock('../../api/driveFileApi', () => ({ loadDriveFile: vi.fn() }));
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FleetAssetImportButton } from './FleetAssetImportButton';
import { AssetImportRow, previewFleetAssetImport, saveFleetAssetRows } from '../../utils/fleetAssetPreview';
import { driverManagementApi } from '../../api/driverManagementApi';
import { useAppStore } from '../../store/useAppStore';

vi.mock('../../utils/fleetAssetPreview', async importOriginal => ({ ...await importOriginal<any>(), previewFleetAssetImport: vi.fn(), saveFleetAssetRows: vi.fn() }));
vi.mock('../../api/driverManagementApi', () => ({ driverManagementApi: { getUnits: vi.fn() } }));
const readSource = (name: string, filename: string) => {
  vi.mocked(loadDriveFile).mockResolvedValueOnce(new File([], filename));
  fireEvent.click(screen.getByRole('button', { name }));
  fireEvent.change(screen.getByLabelText('Liên kết Google Drive'), { target: { value: 'https://drive.google.com/file/d/test/view' } });
  fireEvent.click(screen.getByRole('button', { name: 'Đọc từ Drive' }));
};
const row: AssetImportRow = { id: 2, kind: 'VEHICLE', code: '00001', name: 'Xe mới', state: 'ready', message: 'Hợp lệ', source: { code: '00001', name: 'Xe mới', totalMachineHours: 0 }, payload: { code: '00001', name: 'Xe mới', totalMachineHours: 0, status: 'CHO_PHAN_CONG', complexCode: 'KOUN_MOM' } };
afterEach(() => cleanup());
beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ currentUser: { id: 1, role: 'SUPER_ADMIN', application: 'FLEET' } as any });
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([{ id: 10, code: 'DV10', name: 'Đơn vị 10', level: 'TEAM', status: 'ACTIVE', complexCode: 'KOUN_MOM' }] as any);
  vi.mocked(previewFleetAssetImport).mockResolvedValue([row, { ...row, id: 3, code: 'DUP', state: 'duplicate' }]);
});
it('previews without writing, saves only selected rows and shows per-row results', async () => {
  const reload = vi.fn().mockResolvedValue(undefined);
  vi.mocked(saveFleetAssetRows).mockImplementation(async (rows, selected, progress) => { rows.filter(r => selected.has(r.id)).forEach(r => progress({ ...r, state: 'created', message: 'Đã tạo hồ sơ mới' })); });
  render(<FleetAssetImportButton kind="VEHICLE" complex="KOUN_MOM" types={[]} categories={[]} disabled={false} onSaved={reload} />);
  readSource('Nhập xe/máy từ Drive', 'input.xlsx');
  await screen.findByText('Hợp lệ: 1');
  expect(saveFleetAssetRows).not.toHaveBeenCalled(); expect(screen.getByLabelText('Chọn dòng 3')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Lưu 1 hồ sơ mới' })).toBeEnabled();
  fireEvent.click(screen.getByLabelText('Chọn dòng 2')); expect(screen.getByRole('button', { name: 'Lưu 0 hồ sơ mới' })).toBeDisabled();
  fireEvent.click(screen.getByLabelText('Chọn dòng 2')); fireEvent.click(screen.getByRole('button', { name: 'Lưu 1 hồ sơ mới' }));
  await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  expect(saveFleetAssetRows).toHaveBeenCalledWith(expect.any(Array), new Set([2]), expect.any(Function), expect.any(Function));
  expect(screen.getByText('Đã tạo: 1')).toBeTruthy(); expect(screen.getByLabelText('Chọn dòng 2')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Tải kết quả nhập' })).toBeEnabled();
});
it('uses per-row Excel allocation without asking for a unit or receiver in the modal', async () => {
  vi.mocked(previewFleetAssetImport).mockResolvedValue([{ ...row, allocation: {toUnitId:10,unitName:'Đơn vị 10', requestedDate:'2026-10-29', receiverPerson:'Người nhận',reason:'Import Excel'} }]);
  render(<FleetAssetImportButton kind="VEHICLE" ownership="THUÊ" complex="KOUN_MOM" types={[]} categories={[]} disabled={false} onSaved={vi.fn()} />);
  readSource('Nhập xe/máy từ Drive', 'rent.xlsx');
  await screen.findByText('Hợp lệ: 1');
  expect(screen.queryByLabelText('Đơn vị tiếp nhận khi nhập')).toBeNull();
  expect(screen.queryByLabelText('Người tiếp nhận khi nhập')).toBeNull();
  expect(screen.getByText('Đơn vị 10')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', {name:'Lưu 1 hồ sơ mới'}));
  await waitFor(() => expect(saveFleetAssetRows).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({allocation: expect.objectContaining({toUnitId:10})})]), new Set([2]), expect.any(Function), expect.any(Function)));
});
it('keeps import available without offering allocation to a dispatcher', async () => {
  useAppStore.setState({ currentUser: { id: 1, role: 'DISPATCHER' } as any });
  render(<FleetAssetImportButton kind="VEHICLE" complex="KOUN_MOM" types={[]} categories={[]} disabled={false} onSaved={vi.fn()} />);
  readSource('Nhập xe/máy từ Drive', 'input.xlsx');
  await screen.findByText('Hợp lệ: 1');
  expect(screen.queryByLabelText('Đơn vị tiếp nhận khi nhập')).toBeNull();
  expect(driverManagementApi.getUnits).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Lưu 1 hồ sơ mới' })).toBeEnabled();
});
it('shows upload errors and disables save while loading or without permission', async () => {
  vi.mocked(previewFleetAssetImport).mockRejectedValue(new Error('Sai cấu trúc file'));
  const { rerender } = render(<FleetAssetImportButton kind="IMPLEMENT" complex="KOUN_MOM" types={[]} categories={[]} disabled={false} onSaved={vi.fn()} />);
  readSource('Nhập MMTB từ Drive', 'input.xlsx');
  expect(await screen.findByRole('alert')).toHaveTextContent('Sai cấu trúc');
  expect(screen.getByRole('button', { name: 'Lưu 0 hồ sơ mới' })).toBeDisabled();
  rerender(<FleetAssetImportButton kind="IMPLEMENT" complex="KOUN_MOM" types={[]} categories={[]} disabled onSaved={vi.fn()} />);
  expect(screen.getByRole('button', { name: 'Nhập MMTB từ Drive' })).toBeDisabled(); expect(saveFleetAssetRows).not.toHaveBeenCalled();
});
