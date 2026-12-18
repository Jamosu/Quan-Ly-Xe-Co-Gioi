import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { VehicleMaintenanceProfile, VehicleMaintenanceStandards } from './VehicleMaintenanceStandards';
import { apiClient } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), patch: vi.fn() } }));
vi.mock('../common/SearchableSelect', () => ({ SearchableSelect: ({ ariaLabel, value, onChange, options, disabled }: any) => <select aria-label={ariaLabel} value={value} onChange={event => onChange(event.target.value)} disabled={disabled}><option value="">Không áp dụng</option>{options.map((option: any) => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}</select> }));
const hour = { id: 1, code: 'H1', name: 'Bộ giờ A', metric: 'ENGINE_HOUR' as const, version: 1, status: 'ACTIVE' as const };
const km = { id: 2, code: 'K1', name: 'Bộ km A', metric: 'ODOMETER_KM' as const, version: 1, status: 'ACTIVE' as const };
const otherHour = { ...hour, id: 3, code: 'H2', name: 'Bộ giờ B' };
const profile: VehicleMaintenanceProfile = { hourStandardId: 1, kmStandardId: 2, totalMachineHours: 200, odoKm: 4500, standards: [hour, km], occurrences: [{ id: 10, standardId: 1, dueMeter: 250, status: 'UPCOMING', alertTier: 'AMBER' }, { id: 11, standardId: 2, dueMeter: 5000, status: 'DUE', alertTier: 'RED' }] };
beforeEach(() => {
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN' } });
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [hour, km, otherHour] } });
});
afterEach(() => { cleanup(); vi.resetAllMocks(); useAppStore.setState({ currentUser: null }); usePermissions.setState({ userId: '', access: null }); });
it('shows exactly one selector per metric, independent progress, and saves replacement without dropping km', async () => {
  const saved = vi.fn();
  vi.mocked(apiClient.patch).mockResolvedValue({ data: { data: { ...profile, hourStandardId: 3 } } });
  render(<VehicleMaintenanceStandards vehicleId={10} profile={profile} onSaved={saved} />);
  await screen.findByRole('option', { name: /Bộ giờ B/ });
  expect(screen.getAllByRole('combobox')).toHaveLength(2);
  expect(screen.getByText('Sắp tới hạn')).toBeTruthy();
  expect(screen.getByText('Tới hạn / Quá hạn')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Bộ bảo dưỡng theo giờ máy'), { target: { value: '3' } });
  expect((screen.getByLabelText('Bộ bảo dưỡng theo km') as HTMLSelectElement).value).toBe('2');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
  await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/maintenance/vehicles/10/standards', { hourStandardId: 3, kmStandardId: 2 }));
  expect(saved).toHaveBeenCalledWith(expect.objectContaining({ hourStandardId: 3 }));
});
it('supports km only and retains entered selections when save fails', async () => {
  vi.mocked(apiClient.patch).mockRejectedValue(new Error('Failed'));
  render(<VehicleMaintenanceStandards vehicleId={10} profile={profile} onSaved={vi.fn()} />);
  await screen.findByRole('option', { name: /Bộ giờ B/ });
  fireEvent.change(screen.getByLabelText('Bộ bảo dưỡng theo giờ máy'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu cấu hình' }));
  await screen.findByRole('alert');
  expect(apiClient.patch).toHaveBeenCalledWith('/maintenance/vehicles/10/standards', { hourStandardId: null, kmStandardId: 2 });
  expect((screen.getByLabelText('Bộ bảo dưỡng theo giờ máy') as HTMLSelectElement).value).toBe('');
});
it('shows the assigned inactive version but does not offer it as a new selection', async () => {
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [otherHour, km] } });
  render(<VehicleMaintenanceStandards vehicleId={10} profile={{ ...profile, standards: [{ ...hour, status: 'INACTIVE' }, km] }} onSaved={vi.fn()} />);
  const option = await screen.findByRole('option', { name: /Bộ giờ A.*Đã ngưng/ });
  expect((option as HTMLOptionElement).disabled).toBe(true);
  expect((screen.getByLabelText('Bộ bảo dưỡng theo giờ máy') as HTMLSelectElement).value).toBe('1');
});
it('shows an unconfigured vehicle and keeps unauthorized users read-only', async () => {
  useAppStore.setState({ currentUser: { id: 2, username: 'driver', fullName: 'Driver', role: 'DRIVER' } });
  render(<VehicleMaintenanceStandards vehicleId={10} profile={{ ...profile, standards: [], occurrences: [], hourStandardId: null, kmStandardId: null }} onSaved={vi.fn()} />);
  await waitFor(() => expect(apiClient.get).not.toHaveBeenCalled());
  expect(screen.getByText('Chưa cấu hình bảo dưỡng.')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Lưu cấu hình' })).toBeNull();
  expect((screen.getByLabelText('Bộ bảo dưỡng theo giờ máy') as HTMLSelectElement).disabled).toBe(true);
});

it('shows assigned standards to a profile viewer without requesting the editing catalog', async () => {
  useAppStore.setState({ currentUser: { id: 3, username: 'viewer', fullName: 'Viewer', role: 'FARM_MANAGER', permissionGroupId: 5 } });
  usePermissions.setState({ userId: '3', access: { groupId: 5, isActive: true, permissions: { fleet: ['view'] }, screens: [], actions: {} } });
  render(<VehicleMaintenanceStandards vehicleId={10} profile={profile} onSaved={vi.fn()} />);
  expect(screen.getByText(/Giờ máy · Bộ giờ A/)).toBeTruthy();
  expect((screen.getByLabelText('Bộ bảo dưỡng theo giờ máy') as HTMLSelectElement).disabled).toBe(true);
  expect(screen.queryByRole('button', { name: 'Lưu cấu hình' })).toBeNull();
  expect(apiClient.get).not.toHaveBeenCalled();
});
