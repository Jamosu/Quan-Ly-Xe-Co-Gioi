import { assignmentGaps, TodayAssignmentGaps } from './TodayAssignmentGaps';
import { fleetWorkApi, WorkResourceData } from '../../api/fleetWorkApi';
import { render, screen, fireEvent } from '@testing-library/react';
import { vi, it, expect } from 'vitest';
vi.mock('../../api/fleetWorkApi', () => ({ fleetWorkApi: { resources: vi.fn() } }));
const permission = vi.hoisted(() => ({ allowed: true }));
vi.mock('../../store/usePermissions', () => ({ usePermissions: () => null, canUseScreen: () => permission.allowed }));
const data = { assets: [{ id: 1, type: 'VEHICLE', code: 'XE1', name: 'Xe 1' }, { id: 2, type: 'VEHICLE', code: 'XE2', name: 'Xe 2' }, { id: 3, type: 'VEHICLE', code: 'XE3', name: 'Xe 3' }, { id: 4, type: 'IMPLEMENT', code: 'NC', name: 'Nông cụ' }], drivers: [{ id: 1, empCode: 'TX1', fullName: 'Một' }, { id: 2, empCode: 'TX2', fullName: 'Hai' }], assignments: [{ id: 1, vehicleId: 1, driverEmployeeId: 1, snapshotJson: { supplementalAssetKey: 'VEHICLE:2' } }, { id: 2, vehicleId: 1, driverEmployeeId: 1, snapshotJson: {} }] } as WorkResourceData;
it('counts unique eligible vehicles and drivers, excluding bookings and supplemental assets', () => {
  expect(assignmentGaps(data).vehicles.map(row => row.id)).toEqual([3]);
  expect(assignmentGaps(data).drivers.map(row => row.id)).toEqual([2]);
});
it('loads the UTC+7 day and opens the actual unassigned driver list', async () => {
  vi.mocked(fleetWorkApi.resources).mockResolvedValue(data);
  render(<TodayAssignmentGaps managementUnitId={128} />);
  const card = await screen.findByRole('button', { name: /Tài xế chưa được giao việc.*1/ });
  fireEvent.click(card);
  expect(screen.getByText('TX2')).toBeVisible();
  expect(screen.queryByText('TX1')).toBeNull();
  const calls = vi.mocked(fleetWorkApi.resources).mock.calls;
  const query = calls[calls.length - 1][0];
  expect(query.managementUnitId).toBe(128);
  expect(query.startAt).toMatch(/T17:00:00.000Z$/);
  expect(+new Date(query.endAt) - +new Date(query.startAt)).toBe(86400000);
});

it('does not present API failure as zero unassigned resources', async () => {
  vi.mocked(fleetWorkApi.resources).mockRejectedValue(new Error('offline'));
  render(<TodayAssignmentGaps />);
  await screen.findAllByText('Không tải được lịch giao việc hôm nay.');
  expect(screen.getByRole('button', { name: /Xe chưa giao việc hôm nay/ })).toBeDisabled();
});
it('does not request work data without the existing work permission', () => {
  permission.allowed = false;
  const before = vi.mocked(fleetWorkApi.resources).mock.calls.length;
  render(<TodayAssignmentGaps />);
  expect(screen.getAllByText('Chưa được cấp quyền Giao việc')).toHaveLength(3);
  expect(vi.mocked(fleetWorkApi.resources).mock.calls).toHaveLength(before);
  permission.allowed = true;
});
