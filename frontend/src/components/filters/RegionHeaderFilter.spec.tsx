import React from 'react';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { RegionHeaderFilter } from './RegionHeaderFilter';
import { driverManagementApi } from '../../api/driverManagementApi';
import { catalogsApi } from '../../api/catalogsApi';
import { useAppStore } from '../../store/useAppStore';
vi.mock('../../api/driverManagementApi', async original => ({ ...await original<typeof import('../../api/driverManagementApi')>(), driverManagementApi: { getUnits: vi.fn() } }));
vi.mock('../../api/catalogsApi', () => ({ catalogsApi: { getScopeCatalog: vi.fn() } }));
afterEach(() => { cleanup(); useAppStore.getState().resetHeaderScope(); });
const regions = [{ id: 'AD', code: 'AD', name: 'Khu vực AD', type: 'REGION', parentCode: 'KOUN_MOM', parentName: 'Koun Mom', status: 'HOAT_DONG' }] as const;
const units: Awaited<ReturnType<typeof driverManagementApi.getUnits>> = [
  { id: 1, name: 'Khu vực AD', code: 'XN-KM-AD', unitType: 'XI_NGHIEP', complexCode: 'KOUN_MOM', status: 'ACTIVE', level: 'OWNER', managementRegion: { code: 'AD', name: 'AD' } },
  { id: 2, name: 'XN Chuối AD', code: 'XN-AD', parentId: 1, unitType: 'DOI', complexCode: 'KOUN_MOM', status: 'ACTIVE', level: 'TEAM', managementRegion: { code: 'AD', name: 'AD' } },
  { id: 3, name: 'Đội trực thuộc', code: 'TEAM-AD', parentId: 2, unitType: 'DOI', complexCode: 'KOUN_MOM', status: 'ACTIVE', level: 'TEAM', managementRegion: { code: 'AD', name: 'AD' } },
  { id: 4, name: 'CGTC AD', code: 'CGTC', parentId: 1, unitType: 'DOI', complexCode: 'KOUN_MOM', status: 'ACTIVE', level: 'TEAM', managementRegion: { code: 'AD', name: 'AD' } },
  { id: 5, name: '[MẪU UC] Xí nghiệp yêu cầu', code: 'DEMO-XN', unitType: 'XI_NGHIEP', complexCode: 'KOUN_MOM', status: 'ACTIVE', level: 'OWNER' },
  { id: 6, name: 'Tổng kho', code: 'TONG-KHO', unitType: 'KHAC', complexCode: 'KOUN_MOM', status: 'ACTIVE', level: 'OWNER' },
];
it('shows operating units including ones stored as TEAM, and excludes subordinate teams and samples', async () => {
  vi.mocked(catalogsApi.getScopeCatalog).mockResolvedValue([...regions]);
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue(units);
  render(<RegionHeaderFilter />);
  fireEvent.click(screen.getByRole('button', { name: /^Khu vực \/ Xí nghiệp/ }));
  await screen.findByRole('option', { name: 'XN Chuối AD' });
  expect(screen.getAllByRole('option', { name: 'Khu vực AD' })).toHaveLength(1);
  expect(screen.getByRole('option', { name: 'CGTC AD' })).toBeVisible();
  expect(screen.getByRole('option', { name: 'Tổng kho' })).toBeVisible();
  expect(screen.queryByRole('option', { name: 'Đội trực thuộc' })).toBeNull();
  expect(screen.queryByRole('option', { name: /\[MẪU/ })).toBeNull();
  const search = screen.getByRole('searchbox', { name: 'Tìm khu vực, xí nghiệp, đơn vị' });
  fireEvent.change(search, { target: { value: 'nothing-found' } });
  fireEvent.submit(search.closest('form')!);
  expect(screen.getByRole('status')).toHaveTextContent('Không tìm thấy');
  fireEvent.change(search, { target: { value: 'doi truc thuoc' } });
  fireEvent.submit(search.closest('form')!);
  expect(screen.getByRole('status')).toHaveTextContent('Không tìm thấy');
  fireEvent.change(search, { target: { value: 'xn chuoi ad' } });
  fireEvent.submit(search.closest('form')!);
  expect(screen.queryByRole('option', { name: 'CGTC AD' })).toBeNull();
  fireEvent.click(screen.getByRole('option', { name: 'XN Chuối AD' }));
  expect(useAppStore.getState()).toMatchObject({ selectedKLH: 'KOUN_MOM', selectedRegion: 'AD', selectedManagementUnit: '2' });
  fireEvent.click(screen.getByRole('button', { name: /^Khu vực \/ Xí nghiệp/ }));
  fireEvent.click(screen.getByRole('option', { name: 'Khu vực AD' }));
  expect(useAppStore.getState().selectedManagementUnit).toBe('ALL');
  expect(driverManagementApi.getUnits).toHaveBeenCalledWith({ headerScope: 'reference', status: 'ACTIVE' });
});
it.each([['3', '2'], ['5', 'ALL']])('restores saved choice %s to permitted unit scope %s', async (saved, expected) => {
  useAppStore.setState({ selectedKLH: 'KOUN_MOM', selectedRegion: 'AD', selectedManagementUnit: saved });
  vi.mocked(catalogsApi.getScopeCatalog).mockResolvedValue([...regions]);
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue(units);
  render(<RegionHeaderFilter />);
  await waitFor(() => expect(useAppStore.getState().selectedManagementUnit).toBe(expected));
  expect(useAppStore.getState().selectedRegion).toBe('AD');
  expect(localStorage.getItem('thaco_selected_management_unit')).toBe(expected);
});
it('keeps a scoped unit selectable when the list omits its regional parent', async () => {
  vi.mocked(catalogsApi.getScopeCatalog).mockResolvedValue([...regions]);
  const [region, unit] = units;
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([{ ...unit, parent: { id: region.id, name: region.name, code: region.code } }]);
  render(<RegionHeaderFilter />);
  fireEvent.click(screen.getByRole('button', { name: /^Khu vực \/ Xí nghiệp/ }));
  expect(await screen.findByRole('option', { name: 'XN Chuối AD' })).toBeVisible();
});
it('keeps regions selectable and displays a retry message when units cannot load', async () => {
  vi.mocked(catalogsApi.getScopeCatalog).mockResolvedValue([]);
  vi.mocked(driverManagementApi.getUnits).mockRejectedValue(new Error('offline'));
  render(<RegionHeaderFilter />);
  fireEvent.click(screen.getByRole('button', { name: /^Khu vực \/ Xí nghiệp/ }));
  await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Không tải được đơn vị'));
  expect(screen.getByRole('option', { name: 'Tất cả Khu vực' })).toBeEnabled();
});
