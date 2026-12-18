import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fleetOperationsApi, WorkPlan } from '../../api/fleetOperationsApi';
import { ExcelImportDialog } from '../../components/common/ExcelImportDialog';
import { WorkPlansPage } from './WorkPlansPage';
import { blankPlanItem } from './workPlanGridValues';
import { canUseScreen } from '../../store/usePermissions';

vi.mock('../../api/fleetOperationsApi', () => ({ fleetOperationsApi: {
  plans: vi.fn(), plan: vi.fn(), previewPlan: vi.fn(), uploadPlan: vi.fn(), planContext: vi.fn(), planLocations: vi.fn(), sendPlan: vi.fn(),
} }));
vi.mock('../../store/usePermissions', async original => ({ ...await original<Record<string, unknown>>(), canUseScreen: vi.fn(() => true) }));

const item = { key: 'item-1', title: 'Ủi đường', jobId: 'job-1', workLocation: 'Lô 1',
  outputUnit: 'km', targetQuantity: 10, startDate: '2026-12-10', expectedEndDate: '', notes: '' };
const plan: WorkPlan = { id: 1, title: 'Kế hoạch thử', displayCode: '261210001', managementUnitId: 8,
  version: 1, extractionStatus: 'DRAFT', canEditDraft: true, sourceFileName: null, extractedText: '', reviewNotes: '',
  itemsJson: [], batches: [], managementUnit: { name: 'XN Chuối DP1' }, requestingUnit: { name: 'XN Chuối DP1' } };
const emptyMessage = 'Thêm ít nhất một hạng mục trước khi chạy kế hoạch.';

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(canUseScreen).mockReturnValue(true);
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1440, 500));
  vi.mocked(fleetOperationsApi.planLocations).mockResolvedValue([{ id: 'plot-1', code: 'P1', name: 'Lô 1', label: 'Lô 1', farmName: 'Trang trại 1' }]);
  vi.mocked(fleetOperationsApi.plans).mockResolvedValue([plan]);
  vi.mocked(fleetOperationsApi.plan).mockResolvedValue(plan);
  vi.mocked(fleetOperationsApi.planContext).mockResolvedValue({ requestingEnterprises: [], requestingUnits: [], executingUnits: [], planningUnits: [],
    jobs: [{ id: item.jobId, code: 'UI', name: item.title }] });
  vi.mocked(fleetOperationsApi.sendPlan).mockResolvedValue({ ...plan, extractionStatus: 'SUBMITTED' });
});

function open(path = '/ke-hoach-xi-nghiep/1') {
  render(<MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/ke-hoach-xi-nghiep" element={<WorkPlansPage />} />
    <Route path="/ke-hoach-xi-nghiep/tao-moi" element={<WorkPlansPage creating />} />
    <Route path="/ke-hoach-xi-nghiep/:id" element={<WorkPlansPage />} />
  </Routes></MemoryRouter>);
}

it('keeps the plan ID column but filters by title without sending a plan ID', async () => {
  open('/ke-hoach-xi-nghiep');
  await screen.findByRole('button', { name: 'Xem thông tin tạo/sửa' });
  fireEvent.click(screen.getByText('Bộ lọc nâng cao'));
  expect(screen.queryByRole('searchbox', { name: 'ID kế hoạch' })).toBeNull();
  expect(screen.getByLabelText('Đơn vị lọc kế hoạch')).toBeVisible();
  expect(screen.getByRole('columnheader', { name: /ID kế hoạch/ })).toBeVisible();
  fireEvent.change(screen.getByRole('searchbox', { name: 'Tên kế hoạch' }), { target: { value: 'Tháng 12' } });
  await waitFor(() => expect(fleetOperationsApi.plans).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ planTitle: 'Tháng 12' })));
  expect(vi.mocked(fleetOperationsApi.plans).mock.calls.at(-1)![1]).not.toHaveProperty('planCode');
});

it('shows the plan creator and dates in the shared User popover', async () => {
  vi.mocked(fleetOperationsApi.plans).mockResolvedValue([{
    ...plan, createdBy: { fullName: 'Người lập kế hoạch' },
    createdAt: '2026-12-09T18:00:00Z', updatedAt: '2026-12-10T18:00:00Z',
    updatedBy: { fullName: 'Người sửa gần nhất' }, lastEditedAt: '2026-12-10T18:00:00Z',
  }]);
  open('/ke-hoach-xi-nghiep');
  const user = await screen.findByRole('button', { name: 'Xem thông tin tạo/sửa' });
  expect(user.closest('td')).toHaveAttribute('data-column', 'user');
  expect(screen.queryByText('Người lập kế hoạch')).not.toBeInTheDocument();
  fireEvent.click(user);
  const popover = within(document.getElementById(user.getAttribute('aria-controls')!)!);
  expect(popover.getByText('Người lập kế hoạch')).toBeVisible();
  expect(popover.getByText('2026-12-10')).toBeVisible();
  expect(popover.getByText('2026-12-11')).toBeVisible();
  expect(popover.getByText('Người sửa').nextElementSibling).toHaveTextContent('Người sửa gần nhất');
});

it.each(['/ke-hoach-xi-nghiep', '/ke-hoach-xi-nghiep/1', '/ke-hoach-xi-nghiep/1?mode=edit'])(
  'disables running an empty plan at %s without sending it', async path => {
    open(path);
    const run = await screen.findByRole('button', { name: 'Chạy kế hoạch' });
    expect(run).toBeDisabled();
    fireEvent.click(run);
    expect(fleetOperationsApi.sendPlan).not.toHaveBeenCalled();
    if (path.includes('/1')) expect(screen.getByText(emptyMessage)).toBeVisible();
    else expect(run).toHaveAttribute('title', emptyMessage);
  },
);

it('uses current draft rows and disables running again when all content is cleared', async () => {
  open('/ke-hoach-xi-nghiep/1?mode=edit');
  const run = await screen.findByRole('button', { name: 'Chạy kế hoạch' });
  const title = screen.getByLabelText('Hạng mục công việc dòng 1');
  expect(run).toBeDisabled();
  fireEvent.change(title, { target: { value: item.title } });
  expect(run).toBeEnabled();
  fireEvent.click(run);
  expect(fleetOperationsApi.sendPlan).not.toHaveBeenCalled();
  expect(screen.getByRole('alert')).toHaveTextContent('Kiểm tra các ô được đánh dấu');
  fireEvent.change(title, { target: { value: '   ' } });
  expect(run).toBeDisabled();
});

it('does not count blank saved rows as plan content', async () => {
  vi.mocked(fleetOperationsApi.plan).mockResolvedValue({ ...plan, itemsJson: [blankPlanItem()] });
  open();
  expect(await screen.findByRole('button', { name: 'Chạy kế hoạch' })).toBeDisabled();
});

it('still sends a plan with a complete saved item', async () => {
  vi.mocked(fleetOperationsApi.plan).mockResolvedValue({ ...plan, itemsJson: [item] });
  open();
  const run = await screen.findByRole('button', { name: 'Chạy kế hoạch' });
  await waitFor(() => expect(run).toBeEnabled());
  fireEvent.click(run);
  await waitFor(() => expect(fleetOperationsApi.sendPlan).toHaveBeenCalledWith(expect.objectContaining({ id: plan.id }),
    [{ ...item, expectedEndDate: undefined, notes: undefined }], ''));
});

it.each([
  { canAssign: true, completed: false },
  { canAssign: false, completed: false },
  { canAssign: true, completed: true },
])('shows only the plan-level assignment link for eligible work ($canAssign, $completed)', async ({ canAssign, completed }) => {
  const requestingUnits = [{ id: plan.managementUnitId, name: 'XN Chuối DP1', complexCode: 'KOUN_MOM' }];
  vi.mocked(canUseScreen).mockImplementation(screen => screen !== 'workAssignments' || canAssign);
  vi.mocked(fleetOperationsApi.planContext).mockResolvedValue({ requestingEnterprises: [], requestingUnits, executingUnits: [], planningUnits: [], jobs: [] });
  vi.mocked(fleetOperationsApi.plan).mockResolvedValue({ ...plan, canEditDraft: false, extractionStatus: 'READY', itemsJson: [item],
    batches: [{ ...item, id: 9, version: 1, planItemKey: item.key, notes: null, expectedEndDate: null,
      displayStatus: completed ? 'COMPLETED' : 'ASSIGNED' }] });
  open();
  const region = await screen.findByRole('region', { name: 'Hạng mục kế hoạch' });
  await within(region).findByText(item.title);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Tải dữ liệu kế hoạch' })).toBeVisible());
  for (const mode of ['Cột chính', 'Hiện tất cả']) {
    fireEvent.click(within(region).getByRole('tab', { name: mode }));
    expect(within(region).queryByRole('columnheader', { name: 'Tác vụ' })).not.toBeInTheDocument();
    expect(within(region).queryByRole('link', { name: 'Giao việc' })).not.toBeInTheDocument();
  }
  const link = screen.queryByRole('link', { name: 'Giao việc' });
  if (canAssign && !completed) expect(link).toHaveAttribute('href', '/giao-cong-viec/them-trong-ngay?planId=1');
  else expect(link).not.toBeInTheDocument();
});

it('starts with five plan rows and numbers only the first row until dates are entered', async () => {
  open('/ke-hoach-xi-nghiep/tao-moi');
  fireEvent.change(await screen.findByLabelText('Cách tạo kế hoạch'), { target: { value: 'manual' } });
  const table = await screen.findByRole('table', { name: 'Bảng nhập hạng mục kế hoạch' });
  await waitFor(() => expect(table.querySelectorAll('tbody tr')).toHaveLength(5));
  const numbers = () => [...table.querySelectorAll('tbody th[scope="row"]')].map(cell => cell.textContent);
  expect(numbers()).toEqual(['1','','','','']);
  fireEvent.change(screen.getByLabelText('Ngày bắt đầu dòng 2'), { target: { value: '10/12/2026' } });
  expect(numbers()).toEqual(['1','2','','','']);
  fireEvent.change(screen.getByLabelText('Ngày bắt đầu dòng 2'), { target: { value: '' } });
  expect(numbers()).toEqual(['1','','','','']);
  fireEvent.change(screen.getByLabelText('Ngày hoàn thành dòng 3'), { target: { value: '11/12/2026' } });
  expect(numbers()).toEqual(['1','','3','','']);
  fireEvent.click(screen.getByRole('button', { name: 'Xóa dòng 3' }));
  expect(table.querySelectorAll('tbody tr')).toHaveLength(5);
});

it('shows the rejected size and 10 MB limit in a popup before preview, and accepts a corrected selection', async () => {
  vi.mocked(fleetOperationsApi.planContext).mockResolvedValue({ requestingEnterprises: [], requestingUnits: [], executingUnits: [], jobs: [],
    planningUnits: [{ id: 8, name: 'XN Chuối DP1', complexCode: 'KOUN_MOM', mechanicalHead: null, planners: [] }] });
  vi.mocked(fleetOperationsApi.previewPlan).mockRejectedValueOnce({ isAxiosError: true, response: { status: 413 } });
  render(<ExcelImportDialog />);
  const dialog = document.querySelector('dialog')!;
  dialog.showModal = () => { dialog.open = true; };
  open('/ke-hoach-xi-nghiep/tao-moi');
  const title = await screen.findByLabelText('Tên kế hoạch');
  await waitFor(() => expect(title).toBeEnabled());
  fireEvent.change(title, { target: { value: 'Thử nhập' } });
  const input = screen.getByLabelText(/Tệp kế hoạch/);
  await waitFor(() => expect(input).toBeEnabled());
  const select = (size: number) => fireEvent.change(input, { target: { files: [{ name: 'mau.xlsx', size }] } });
  select(10485761);
  expect(await screen.findByRole('dialog', { name: 'Không thể nhập Excel' })).toHaveTextContent(/mau.xlsx.*10\.485\.761.*10 MB/);
  expect(fleetOperationsApi.previewPlan).not.toHaveBeenCalled();
  expect(fleetOperationsApi.uploadPlan).not.toHaveBeenCalled();
  dialog.open = false;
  fireEvent(dialog, new Event('close'));
  select(10485760);
  await waitFor(() => expect(fleetOperationsApi.previewPlan).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(dialog).toHaveTextContent(/Máy chủ từ chối.*10 MB/));
});

it.each([true, false])('only shows the download action for retained source files (%s)', async hasSourceFile => {
  vi.mocked(fleetOperationsApi.plan).mockResolvedValue({ ...plan, sourceFileName: 'mau.xlsx', hasSourceFile });
  open();
  await screen.findByText('Thông tin bổ sung');
  expect(!!screen.queryByText('Tải file nguồn')).toBe(hasSourceFile);
});
