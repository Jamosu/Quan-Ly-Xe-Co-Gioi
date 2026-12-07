import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { GpsVehicleIconsPage } from './GpsVehicleIconsPage';
import { loadDriveFile } from '../../api/driveFileApi';
import { gpsApi, GpsVehicleIcon } from '../../api/gpsApi';
import { useAppStore } from '../../store/useAppStore';
vi.mock('../../api/gpsApi', async () => ({ ...await vi.importActual('../../api/gpsApi'), gpsApi: { vehicleIcons: vi.fn(), saveVehicleIcon: vi.fn(), createVehicleIcon: vi.fn(), deleteVehicleIcon: vi.fn() } }));
vi.mock('../../api/driveFileApi', () => ({ loadDriveFile: vi.fn() }));
const drive = 'https://drive.google.com/file/d/demo-icon/view';
const readIcon = (file: File) => {
  vi.mocked(loadDriveFile).mockResolvedValueOnce(file);
  fireEvent.change(screen.getByPlaceholderText('https://drive.google.com/...'), { target: { value: drive } });
  fireEvent.click(screen.getByRole('button', { name: 'Đọc từ Drive' }));
};
const icon: GpsVehicleIcon = { code:'truck',name:'Tên icon từ DB',enabled:true,imageDataUrl:null,createdUser:'Người tạo',createdAt:null,updatedUser:'Người sửa',updatedAt:null };
const original=useAppStore.getState().currentUser;
afterEach(()=>{vi.restoreAllMocks();vi.clearAllMocks();useAppStore.setState({currentUser:original});});
it('reads catalog names, edits a name only on explicit save and preserves ending columns in both views',async()=>{
  useAppStore.setState({currentUser:{role:'SUPER_ADMIN'} as any});vi.mocked(gpsApi.vehicleIcons).mockResolvedValue([icon]);vi.mocked(gpsApi.saveVehicleIcon).mockResolvedValue([{...icon,name:'Icon đổi tên'}]);
  render(<MemoryRouter><GpsVehicleIconsPage/></MemoryRouter>);
  await screen.findByText(icon.name);
  expect(screen.getAllByRole('columnheader').map(x=>x.textContent?.toLowerCase()).slice(-3)).toEqual(['trạng thái','user','tác vụ']);
  fireEvent.click(screen.getByRole('tab',{name:'Hiện tất cả'}));
  expect(screen.getAllByRole('columnheader').map(x=>x.textContent?.toLowerCase()).slice(-3)).toEqual(['trạng thái','user','tác vụ']);
  fireEvent.click(screen.getByTitle('Chỉnh sửa'));
  fireEvent.change(screen.getByLabelText('Tên biểu tượng'),{target:{value:'Icon đổi tên'}});
  expect(gpsApi.saveVehicleIcon).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Lưu biểu tượng'}));
  await waitFor(()=>expect(gpsApi.saveVehicleIcon).toHaveBeenCalledWith('truck',{name:'Icon đổi tên',enabled:true,imageDataUrl:null}));
  expect(await screen.findByText('Đã lưu danh mục. Các xe dùng biểu tượng này sẽ nhận hình mới.')).toBeInTheDocument();
});
it('limits non-admins to viewing and keeps all errors visible',async()=>{
  useAppStore.setState({currentUser:{role:'FARM_MANAGER'} as any});vi.mocked(gpsApi.vehicleIcons).mockResolvedValue([icon]);
  render(<MemoryRouter><GpsVehicleIconsPage/></MemoryRouter>);await screen.findByText(icon.name);
  expect(screen.queryByTitle('Chỉnh sửa')).not.toBeInTheDocument();expect(screen.queryByTitle('Xóa biểu tượng')).not.toBeInTheDocument();
  fireEvent.click(screen.getByTitle('Xem chi tiết'));expect(screen.queryByRole('button', { name: 'Đọc từ Drive' })).not.toBeInTheDocument();
});
it.each(['SVG', 'PNG quá 64 KB'])('rejects the invalid Drive image %s before save', async kind => {
  const file = kind === 'SVG' ? new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' })
    : new File([new Uint8Array(65537)], 'oversize.png', { type: 'image/png' });
  useAppStore.setState({currentUser:{role:'SUPER_ADMIN'} as any});vi.mocked(gpsApi.vehicleIcons).mockResolvedValue([icon]);
  render(<MemoryRouter><GpsVehicleIconsPage/></MemoryRouter>);await screen.findByText(icon.name);fireEvent.click(screen.getByTitle('Chỉnh sửa'));
  readIcon(file);
  expect((await screen.findAllByText('Chọn ảnh PNG hoặc WebP không vượt 64 KB.')).length).toBeGreaterThan(0);expect(gpsApi.saveVehicleIcon).not.toHaveBeenCalled();
});

it('uploads a PNG into the draft, saves its data to the catalog API and supports restoring the original',async()=>{
  useAppStore.setState({currentUser:{role:'SUPER_ADMIN'} as any});vi.mocked(gpsApi.vehicleIcons).mockResolvedValue([icon]);vi.mocked(gpsApi.saveVehicleIcon).mockResolvedValue([icon]);
  render(<MemoryRouter><GpsVehicleIconsPage/></MemoryRouter>);await screen.findByText(icon.name);fireEvent.click(screen.getByTitle('Chỉnh sửa'));
  const raw='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvlkAAAAASUVORK5CYII=';
  const file=new File([Uint8Array.from(atob(raw),c=>c.charCodeAt(0))],'icon.png',{type:'image/png'});
  readIcon(file);
  expect(loadDriveFile).toHaveBeenCalledWith(drive, 'icon');
  await waitFor(()=>expect(screen.getByRole('button',{name:'Khôi phục hình gốc'})).toBeEnabled());
  expect(gpsApi.saveVehicleIcon).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Lưu biểu tượng'}));
  await waitFor(()=>expect(gpsApi.saveVehicleIcon).toHaveBeenCalledWith('truck',{name:icon.name,enabled:true,imageDataUrl:'data:image/png;base64,'+raw}));
});

it('creates an uploaded icon from the Add form and does not save before confirmation',async()=>{
  useAppStore.setState({currentUser:{role:'SUPER_ADMIN'} as any});vi.mocked(gpsApi.vehicleIcons).mockResolvedValue([icon]);vi.mocked(gpsApi.createVehicleIcon).mockResolvedValue([icon,{...icon,code:'icon-test',name:'Icon mới'}]);
  render(<MemoryRouter><GpsVehicleIconsPage/></MemoryRouter>);await screen.findByText(icon.name);
  fireEvent.click(screen.getByRole('button',{name:'Thêm biểu tượng'}));
  fireEvent.change(screen.getByLabelText('Tên biểu tượng'),{target:{value:'Icon mới'}});
  expect(screen.getByRole('button',{name:'Lưu biểu tượng'})).toBeDisabled();
  readIcon(new File(['png'],'icon.png',{type:'image/png'}));
  await waitFor(()=>expect(screen.getByRole('button',{name:'Lưu biểu tượng'})).toBeEnabled());
  expect(gpsApi.createVehicleIcon).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Lưu biểu tượng'}));
  await waitFor(()=>expect(gpsApi.createVehicleIcon).toHaveBeenCalledWith({name:'Icon mới',enabled:true,imageDataUrl:'data:image/png;base64,cG5n'}));
  expect(await screen.findByText('Đã thêm biểu tượng mới. Có thể chọn cho xe trên bản đồ.')).toBeInTheDocument();
});
it('deletes only after confirmation and shows a conflict when the icon is assigned to a vehicle',async()=>{
  useAppStore.setState({currentUser:{role:'SUPER_ADMIN'} as any});vi.mocked(gpsApi.vehicleIcons).mockResolvedValue([icon]);vi.mocked(gpsApi.deleteVehicleIcon).mockResolvedValue([]);
  const confirm=vi.spyOn(window,'confirm').mockReturnValueOnce(false).mockReturnValue(true);
  render(<MemoryRouter><GpsVehicleIconsPage/></MemoryRouter>);await screen.findByText(icon.name);
  fireEvent.click(screen.getByTitle('Xóa biểu tượng'));expect(gpsApi.deleteVehicleIcon).not.toHaveBeenCalled();
  vi.mocked(gpsApi.deleteVehicleIcon).mockRejectedValueOnce({response:{data:{message:'Biểu tượng đang được xe sử dụng.'}}});
  fireEvent.click(screen.getByTitle('Xóa biểu tượng'));await screen.findByText('Biểu tượng đang được xe sử dụng.');expect(screen.getByText(icon.name)).toBeInTheDocument();
  fireEvent.click(screen.getByTitle('Xóa biểu tượng'));await screen.findByText('Đã xóa biểu tượng khỏi danh mục.');expect(screen.queryByText(icon.name)).not.toBeInTheDocument();expect(confirm).toHaveBeenCalledTimes(3);
});
