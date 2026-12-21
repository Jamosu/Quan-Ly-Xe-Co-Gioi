import { usePermissions } from '../../store/usePermissions';
import { driverManagementApi } from '../../api/driverManagementApi';
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Sidebar } from '../../layouts/Sidebar';
import { UnitAssignmentPage } from './UnitAssignmentPage';
import { useAppStore } from '../../store/useAppStore';
import { fleetTransfersApi } from '../../api/fleetTransfersApi';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn().mockResolvedValue({ data: { data: [] } }) }, apiService: { getVehicleFilterOptions: vi.fn().mockResolvedValue({}), getImplementFilterOptions: vi.fn().mockResolvedValue({}) } }));
vi.mock('../../api/scheduling', () => ({ schedulingApi: { locations: vi.fn().mockResolvedValue([]) } }));
vi.mock('../../api/driverManagementApi', () => ({ driverManagementApi: { getUnits: vi.fn().mockResolvedValue([{ id: 1, code: 'DV1', name: 'Đơn vị 1', complexCode: 'KOUN_MOM' }]) } }));
vi.mock('../../api/fleetTransfersApi', async (importOriginal) => {
  const original: any = await importOriginal(); return { ...original, fleetTransfersApi: { assets: vi.fn().mockResolvedValue([{ id: 7, key: 'VEHICLE:7', assetType: 'VEHICLE', managementUnitId: 1, code: 'XE-07', name: 'Xe 07', typeName: 'Máy đào', group: 'MAY_CONG_TRINH', complexCode: 'KOUN_MOM', status: 'CHO_PHAN_CONG', profileUrl: '/doi-xe/ho-so-xe?assetId=7' }]), list: vi.fn().mockResolvedValue([]), create: vi.fn(), advance: vi.fn() } };
});
vi.mock('./VehiclesPage', () => ({ VehiclesPage: ({ assetScope }: any) => <p>Hồ sơ máy {assetScope}</p> }));
vi.mock('./EquipmentPage', () => ({ EquipmentPage: () => <p>Hồ sơ nông cụ</p> }));
vi.mock('../../api/fleetBorrowingsApi', async original => ({ ...await original<typeof import('../../api/fleetBorrowingsApi')>(), fleetBorrowingsApi: { repeatCheck: vi.fn().mockResolvedValue({ assetKeys: [] }), context: vi.fn(async (complexCode?: string) => ({ assets: await fleetTransfersApi.assets(complexCode), units: await driverManagementApi.getUnits({}), manageableUnitIds: null, canApproveCg: true })) } }));
const LocationProbe = () => { const location = useLocation(); return <output data-testid="allocation-location">{location.pathname}{location.search}</output>; };
beforeEach(() => { usePermissions.setState({ userId: '1', access: { groupId: null, isActive: true, permissions: null, screens: [], actions: {} } }); });
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const operator = { id: 1, username: 'operator', code: 'QLTH-01', fullName: 'Operator', role: 'SUPER_ADMIN' };

it('merges the asset menus and keeps the allocation module and reception permissions', async () => {
  useAppStore.setState({ currentUser: operator, selectedKLH: 'ALL', isSidebarCollapsed: false });
  render(<MemoryRouter initialEntries={['/doi-xe/phan-xe']}><Sidebar /><UnitAssignmentPage /><LocationProbe /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Quản lý Xe & MMTB' }).getAttribute('href')).toBe('/doi-xe');
  expect(screen.queryByRole('link', { name: 'Danh sách MMTB' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Thiết bị & Nông cụ' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Lịch sử Xe/MMTB' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Mượn xe MMTB' }).getAttribute('href')).toBe('/doi-xe/tiep-nhan');
  expect(screen.queryByRole('link', { name: 'Hồ sơ giao nhận Xe/MMTB' })).toBeNull();
  await screen.findByText('XE-07');
  fireEvent.click(screen.getByRole('button', { name: 'Chọn nghiệp vụ phương tiện này' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mượn xe' }));
  await waitFor(() => expect(screen.getByRole('table', { name: 'Xe/MMTB đã chọn' })).toHaveTextContent('XE-07'));
  expect(screen.getByRole('table', { name: 'Xe/MMTB đã chọn' })).toHaveTextContent('Xe 07');
  expect(screen.getByRole('button', { name: 'Xe mượn' }).textContent).toBe('');
  expect(screen.getByRole('button', { name: 'Đơn vị cho mượn' })).toHaveTextContent('Đơn vị 1');
  expect(screen.getByTestId('allocation-location')).toHaveTextContent(/^\/doi-xe\/phan-xe$/);
  expect(fleetTransfersApi.create).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: /Xóa hồ sơ/ })).toBeNull();
  expect(fleetTransfersApi.assets).toHaveBeenCalled();
});

it.each(['/doi-xe', '/doi-xe/mmtb', '/doi-xe/ho-so-xe', '/doi-xe/thiet-bi', '/doi-xe/tai-san-khac'])('highlights the unified list for %s', (path) => {
  useAppStore.setState({ currentUser: operator, isSidebarCollapsed: false });
  render(<MemoryRouter initialEntries={[path]}><Sidebar /></MemoryRouter>);
  const link = screen.getByRole('link', { name: 'Quản lý Xe & MMTB' });
  expect(link.getAttribute('href')).toBe('/doi-xe');
  expect(link).toHaveClass('font-bold');
  expect(screen.queryByRole('link', { name: 'Danh sách MMTB' })).toBeNull();
});

it('opens and highlights the separate rental page without marking the KLH menu active', () => {
  useAppStore.setState({ currentUser: operator, isSidebarCollapsed: false });
  render(<MemoryRouter initialEntries={['/doi-xe/xe-thue']}><Sidebar /></MemoryRouter>);
  const rental = screen.getByRole('link', { name: 'Quản lý Xe & MMTB thuê' });
  expect(rental).toHaveAttribute('href', '/doi-xe/xe-thue');
  expect(rental).toHaveAttribute('aria-current', 'page');
  expect(rental).toHaveClass('font-bold');
  const klh = screen.getByRole('link', { name: 'Quản lý Xe & MMTB' });
  expect(klh).not.toHaveClass('font-bold');
  expect(klh).not.toHaveAttribute('aria-current');
});

it('keeps rental menu hidden when the user has only the KLH screen permission', () => {
  useAppStore.setState({ currentUser: { ...operator, permissionGroupId: 7 } as any, isSidebarCollapsed: false });
  usePermissions.setState({ userId: '1', access: { groupId: 7, isActive: true, permissions: { fleet: ['view'] }, screens: [{ key: 'fleet', name: 'Fleet', group: 'Fleet', paths: ['^/doi-xe$'], actions: ['view'] }, { key: 'rental', name: 'Rental', group: 'Fleet', paths: ['^/doi-xe/xe-thue$'], actions: ['view'] }], actions: {} } });
  render(<MemoryRouter initialEntries={['/doi-xe']}><Sidebar /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Quản lý Xe & MMTB' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Quản lý Xe & MMTB thuê' })).toBeNull();
});

it('keeps fuel dispensing and driver management out of Fleet navigation', () => {
  useAppStore.setState({ currentUser: operator, isSidebarCollapsed: false });
  render(<MemoryRouter initialEntries={['/gps/realtime']}><Sidebar /></MemoryRouter>);
  const links = screen.getAllByRole('link').map(link => link.getAttribute('href') || '');
  expect(links.some(path => path.startsWith('/nhien-lieu') || path.startsWith('/lai-xe') || path.startsWith('/mobile/driver'))).toBe(false);
  expect(screen.getByRole('link', { name: 'Thiết bị GPS & Cảm biến' })).toBeInTheDocument();
});


it('restores rental navigation separately while retaining allocation, GPS and reporting', () => {
  useAppStore.setState({ currentUser: operator, isSidebarCollapsed: false });
  render(<MemoryRouter initialEntries={['/doi-xe/phan-xe']}><Sidebar /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Quản lý Xe & MMTB thuê' })).toHaveAttribute('href', '/doi-xe/xe-thue');
  expect(screen.queryByRole('link', { name: 'Theo dõi hư hỏng / Sửa chữa' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Danh sách lệnh điều xe' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Mượn xe MMTB' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Mở menu GPS & Giám sát' }));
  expect(screen.getByRole('link', { name: 'Thiết bị GPS & Cảm biến' })).toBeInTheDocument();
});
