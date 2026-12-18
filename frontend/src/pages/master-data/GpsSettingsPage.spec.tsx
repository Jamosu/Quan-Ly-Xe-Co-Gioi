import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { GpsSettingsPage } from './GpsSettingsPage';
import { FLEET_CATALOGS } from '../../config/fleetCatalogs';
vi.mock('../alerts/AlertThresholdsPage', () => ({ AlertThresholdsPage: () => <p>Rules panel</p> }));
vi.mock('./GpsVehicleIconsPage', () => ({ GpsVehicleIconsPage: () => <p>Icons panel</p> }));
vi.mock('./GpsMapSettingsPage', () => ({ GpsMapSettingsPage: () => { const [value, setValue] = useState(''); return <input aria-label="Map draft" value={value} onChange={e => setValue(e.target.value)} />; } }));
vi.mock('./GpsOverlaySettings', () => ({ GpsOverlaySettings: () => <p>KMZ panel</p> }));
afterEach(cleanup);
it('shows one catalog menu and switches the GPS panels while retaining a map draft', () => {
  expect(FLEET_CATALOGS.filter(item => item.path.includes('gps'))).toHaveLength(1);
  render(<MemoryRouter initialEntries={['/danh-muc/cau-hinh-gps?tab=map']}><GpsSettingsPage /></MemoryRouter>);
  expect(screen.queryByRole('link', { name: 'Mở bản đồ xe' })).toBeNull();
  expect(screen.queryByText('Quản lý cảnh báo, biểu tượng xe và bản đồ trong cùng một danh mục.')).toBeNull();
  expect(screen.getByRole('tab', { name: /Bản đồ/ })).toHaveAttribute('aria-selected', 'true');
  fireEvent.change(screen.getByLabelText('Map draft'), { target: { value: 'unsaved' } });
  fireEvent.click(screen.getByRole('tab', { name: /Cảnh báo/ }));
  expect(screen.getByText('Rules panel')).toBeVisible(); expect(screen.getByLabelText('Map draft')).not.toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: /Biểu tượng xe/ })); expect(screen.getByText('Icons panel')).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'Lớp phủ KMZ' })); expect(screen.getByText('KMZ panel')).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: /Bản đồ/ })); expect(screen.getByLabelText('Map draft')).toHaveValue('unsaved');
});
it('defaults invalid tabs to alerts without rendering other panels', () => {
  render(<MemoryRouter initialEntries={['/danh-muc/cau-hinh-gps?tab=invalid']}><GpsSettingsPage /></MemoryRouter>);
  expect(screen.getByRole('tab', { name: /Cảnh báo/ })).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByLabelText('Map draft')).toBeNull();
});
