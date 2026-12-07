import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { GpsMapSettingsPage } from './GpsMapSettingsPage';
import { gpsApi, GpsMapSettings } from '../../api/gpsApi';
import { useAppStore } from '../../store/useAppStore';
vi.mock('../../api/gpsApi', async () => ({ ...await vi.importActual('../../api/gpsApi'), gpsApi: { mapSettings: vi.fn(), saveMapSettings: vi.fn() } }));
const settings: GpsMapSettings = { defaultLayer: 'ARCGIS_SATELLITE', googleApiKey: '', layers: [
  { id: 'ARCGIS_SATELLITE', name: 'ArcGIS (Satellite)', provider: 'ARCGIS', enabled: true, ready: true, createdUser: null, createdAt: null, updatedUser: null, updatedAt: null },
  { id: 'GOOGLE_TRAFFIC', name: 'Google Map (Traffic)', provider: 'GOOGLE', enabled: true, ready: false, createdUser: null, createdAt: null, updatedUser: null, updatedAt: null },
] };
const previous = useAppStore.getState().currentUser;
afterEach(() => { vi.clearAllMocks(); useAppStore.setState({ currentUser: previous }); });
it('prevents typing a new key before the initial settings load can overwrite it', async () => {
  useAppStore.setState({ currentUser: { role: 'SUPER_ADMIN' } as any });
  let finish: (value: GpsMapSettings) => void;
  vi.mocked(gpsApi.mapSettings).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  render(<MemoryRouter><GpsMapSettingsPage /></MemoryRouter>);
  expect(screen.getByLabelText('Google Maps API key mới')).toBeDisabled();
  await act(async () => { finish(settings); });
  expect(screen.getByLabelText('Google Maps API key mới')).toBeEnabled();
});
it('keeps key edits in the form until explicit save and masks the input', async () => {
  useAppStore.setState({ currentUser: { role: 'SUPER_ADMIN' } as any });
  vi.mocked(gpsApi.mapSettings).mockResolvedValue(settings); vi.mocked(gpsApi.saveMapSettings).mockResolvedValue(settings);
  render(<MemoryRouter><GpsMapSettingsPage /></MemoryRouter>);
  await screen.findByText('Chưa có Google Maps API key · 5 lớp Google chờ cấu hình');
  const field = screen.getByLabelText('Google Maps API key mới'); expect(field).toHaveAttribute('type', 'password');
  fireEvent.change(field, { target: { value: 'browser-key-for-test-only' } });
  expect(field).toHaveValue('browser-key-for-test-only'); expect(gpsApi.mapSettings).toHaveBeenCalledTimes(1); expect(gpsApi.saveMapSettings).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình bản đồ' }));
  await waitFor(() => expect(gpsApi.saveMapSettings).toHaveBeenCalledWith(expect.objectContaining({ googleApiKey: 'browser-key-for-test-only', defaultLayer: 'ARCGIS_SATELLITE' })));
});
it('preserves the mandatory table columns and makes the catalog read-only for other roles', async () => {
  useAppStore.setState({ currentUser: { role: 'FARM_MANAGER' } as any }); vi.mocked(gpsApi.mapSettings).mockResolvedValue(settings);
  render(<MemoryRouter><GpsMapSettingsPage /></MemoryRouter>);
  await screen.findByText('Chưa có Google Maps API key · 5 lớp Google chờ cấu hình');
  expect(screen.queryByLabelText('Google Maps API key mới')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Lưu cấu hình bản đồ' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('columnheader').map(header => header.textContent?.toLowerCase()).slice(-3)).toEqual(['trạng thái', 'user', 'tác vụ']);
});
