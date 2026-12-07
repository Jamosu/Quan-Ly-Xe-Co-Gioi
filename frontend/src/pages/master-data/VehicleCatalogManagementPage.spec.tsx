import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { VehicleCatalogManagementPage } from './VehicleCatalogManagementPage';
import { FLEET_CATALOGS, VEHICLE_CATALOG_TITLE } from '../../config/fleetCatalogs';

vi.mock('./FleetReferenceCatalogPage', () => ({ FleetReferenceCatalogPage: ({ type }: { type: string }) => <p>Danh mục {type}</p> }));
vi.mock('./VehicleTypesPage', () => ({ VehicleTypesPage: () => <p>Danh mục chủng loại hiện có</p> }));
const Navigation = () => {
  const location = useLocation(), navigate = useNavigate();
  return <><output aria-label="Đường dẫn">{location.search}</output><button onClick={() => navigate(-1)}>Quay lại</button></>;
};

it('exposes one shared catalog menu entry', () => {
  expect(FLEET_CATALOGS.filter(item => ['/danh-muc/nhom-xe', '/danh-muc/loai-xe'].includes(item.path)))
    .toEqual([expect.objectContaining({ title: VEHICLE_CATALOG_TITLE, path: '/danh-muc/loai-xe' })]);
});

it('opens the existing type catalog by default', () => {
  render(<MemoryRouter><VehicleCatalogManagementPage /></MemoryRouter>);
  expect(screen.getByRole('heading', { level: 1, name: VEHICLE_CATALOG_TITLE })).toBeTruthy();
  expect(screen.getByRole('tab', { name: 'Loại xe' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('Danh mục chủng loại hiện có')).toBeTruthy();
});

it.each(['?tab=work', '?view=groups&tab=work'])('redirects the retired work tab %s to the separate work catalog', async query => {
  render(<MemoryRouter initialEntries={[`/danh-muc/loai-xe${query}`]}><Routes><Route path="/danh-muc/loai-xe" element={<VehicleCatalogManagementPage />} /><Route path="/danh-muc/cong-viec" element={<h1>Công việc riêng</h1>} /></Routes></MemoryRouter>);
  expect(await screen.findByRole('heading', { name: 'Công việc riêng' })).toBeTruthy();
  expect(screen.queryByText('Danh mục VEHICLE_GROUP')).toBeNull();
  expect(screen.queryByText('Danh mục chủng loại hiện có')).toBeNull();
});

it('switches catalogs while preserving filters and supports browser back', () => {
  render(<MemoryRouter initialEntries={['/danh-muc/loai-xe?view=groups&tab=models&group=MAY_CONG_TRINH']}><VehicleCatalogManagementPage /><Navigation /></MemoryRouter>);
  expect(screen.getByText('Danh mục VEHICLE_GROUP')).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: 'Loại xe' }));
  expect(screen.getByText('Danh mục chủng loại hiện có')).toBeTruthy();
  const search = screen.getByLabelText('Đường dẫn').textContent!;
  expect(new URLSearchParams(search).get('tab')).toBe('models');
  expect(new URLSearchParams(search).get('group')).toBe('MAY_CONG_TRINH');
  expect(new URLSearchParams(search).has('view')).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Quay lại' }));
  expect(screen.getByRole('tab', { name: 'Nhóm xe' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('Danh mục VEHICLE_GROUP')).toBeTruthy();
});


