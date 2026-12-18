import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { VehicleDayPage } from './VehicleDayPage';

vi.mock('../../api/fleetOperationsApi', () => ({ fleetOperationsApi: {
  vehicleMonth: async () => ({ assets: [] }), vehicleFuelMonth: async () => ({ assets: [] }),
} }));
vi.mock('../../store/usePermissions', async original => ({ ...await original<Record<string, unknown>>(), canUsePath: () => true }));

it.each([true, false])('keeps report controls without a cross-link, fuel=%s', async fuel => {
  render(<MemoryRouter><VehicleDayPage fuel={fuel} /></MemoryRouter>);
  const controls = within(screen.getByRole('region', { name: 'Bộ lọc báo cáo theo xe' }));
  expect(controls.queryByRole('link')).toBeNull();
  expect(controls.getByLabelText('Tháng báo cáo')).toBeVisible();
  expect(controls.getByText('In chi tiết')).toBeVisible();
  expect(controls.getByText('Xuất Word')).toBeVisible();
  expect(await screen.findByText(/Không có xe|Chưa có xe|Không tìm thấy xe/)).toBeVisible();
});
