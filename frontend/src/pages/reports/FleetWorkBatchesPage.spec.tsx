import { workLocationsApi } from '../../api/workLocationsApi';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { FleetWorkBatchesPage } from './FleetWorkBatchesPage';
import { fleetWorkApi, type FleetWorkBatch } from '../../api/fleetWorkApi';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen } from '../../store/usePermissions';

vi.mock('../../api/fleetWorkApi', () => ({ fleetWorkApi: { batches: vi.fn(), context: vi.fn(), createBatch: vi.fn() } }));
vi.mock('../../api/workLocationsApi', async original => ({ ...await original<Record<string, unknown>>(), workLocationsApi: { locations: vi.fn() } }));
vi.mock('../../hooks/useScopeCatalog', () => ({ useScopeCatalog: () => [] }));
vi.mock('../../store/usePermissions', async original => ({ ...await original<Record<string, unknown>>(), canUseScreen: vi.fn(() => true), useHeaderUnitFilterOnly: () => false }));

const currentUser = useAppStore.getState().currentUser;
beforeEach(() => {
  vi.resetAllMocks();
  useAppStore.setState({ currentUser: { role: 'FARM_MANAGER' } as never });
  vi.mocked(canUseScreen).mockReturnValue(true);
  vi.mocked(fleetWorkApi.context).mockResolvedValue({ units: [], jobs: [], drivers: [], assets: [] });
  vi.mocked(fleetWorkApi.batches).mockResolvedValue([]);
});
afterEach(() => useAppStore.setState({ currentUser }));
const show = () => render(<MemoryRouter initialEntries={['/giao-cong-viec/dot-cong-viec?planId=4']}><FleetWorkBatchesPage /></MemoryRouter>);

it('offers only open, unfinished plan work and links to the existing batch', async () => {
  const row = { id: 7, planId: 4, plan: { title: 'Kế hoạch A', extractionStatus: 'READY' }, managementUnitId: 10,
    title: 'Ủi đường', remainingQuantity: 4, targetQuantity: 10, outputUnit: 'km', displayStatus: 'ASSIGNED' } as FleetWorkBatch;
  vi.mocked(fleetWorkApi.batches).mockResolvedValueOnce([]).mockResolvedValue([
    row, { ...row, id: 8, title: 'Vét mương', displayStatus: 'PENDING_ASSIGNMENT' },
    { ...row, planId: null }, { ...row, closedAt: '2026-12-10' }, { ...row, remainingQuantity: 0 },
    { ...row, displayStatus: 'COMPLETED' }, { ...row, plan: { title: 'Nháp', extractionStatus: 'DRAFT' } },
  ]);
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Tạo đợt công việc' }));
  expect(await screen.findByRole('link', { name: 'Giao việc Ủi đường' })).toHaveAttribute('href', '/giao-cong-viec/them-trong-ngay?unit=10&batchId=7');
  expect(screen.getAllByRole('link', { name: /^Giao việc / })).toHaveLength(2);
  expect(fleetWorkApi.batches).toHaveBeenLastCalledWith({ managementUnitId: undefined, planId: 4 }, expect.any(AbortSignal));
  fireEvent.change(screen.getByLabelText('Tìm công việc trong kế hoạch'), { target: { value: 'mương' } });
  expect(screen.queryByText('Ủi đường')).toBeNull();
  expect(screen.getByText('Vét mương')).toBeVisible();
  expect(fleetWorkApi.createBatch).not.toHaveBeenCalled();
});
it('keeps manual creation available when no plan work remains', async () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Tạo đợt công việc' }));
  await screen.findByText(/Không có công việc từ kế hoạch/);
  fireEvent.click(screen.getByText('Tạo đợt ngoài kế hoạch'));
  expect(screen.getByLabelText('Tên đợt')).toBeVisible();
});
it('clears the location when a manual batch moves to another unit', async () => {
  vi.mocked(fleetWorkApi.context).mockResolvedValue({ jobs: [], drivers: [], assets: [], units: [{ id: 10, code: 'DP1', name: 'XN DP1', complexCode: 'KOUN_MOM' },
    { id: 11, code: 'DP2', name: 'XN DP2', complexCode: 'KOUN_MOM' }] });
  vi.mocked(workLocationsApi.locations).mockResolvedValue([{ id: 'SITE:1', code: 'VT1', name: 'Lô 1', label: 'Lô 1', farmName: 'Vị trí làm việc' }]);
  show();
  fireEvent.click(screen.getByRole('button', { name: 'Tạo đợt công việc' }));
  await screen.findByText(/Không có công việc từ kế hoạch/);
  fireEvent.click(screen.getByText('Tạo đợt ngoài kế hoạch'));
  const unit = screen.getByLabelText('Đơn vị tạo đợt');
  const location = screen.getByLabelText('Địa điểm đợt');
  const pick = (input: HTMLElement, value: string) => {
    fireEvent.change(input, { target: { value } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
  };
  pick(unit, 'XN DP1');
  await waitFor(() => expect(workLocationsApi.locations).toHaveBeenCalledWith(10, expect.any(AbortSignal)));
  await waitFor(() => expect(location).toHaveAttribute('placeholder', 'Chọn khu vực, lô/thửa hoặc nhập vị trí'));
  pick(location, 'Lô 1');
  expect(location).toHaveValue('Lô 1');
  pick(unit, 'XN DP2');
  await waitFor(() => expect(workLocationsApi.locations).toHaveBeenCalledWith(11, expect.any(AbortSignal)));
  expect(unit).toHaveValue('XN DP2');
  expect(location).toHaveValue('');
});

it('does not offer creation to a viewer', async () => {
  vi.mocked(canUseScreen).mockImplementation((_, action) => action !== 'create');
  show();
  await waitFor(() => expect(fleetWorkApi.batches).toHaveBeenCalled());
  expect(screen.queryByText('Tạo đợt công việc')).toBeNull();
});
