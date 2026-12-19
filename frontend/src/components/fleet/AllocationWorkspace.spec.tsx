import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { chooseSelect } from '../../test/selectText';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AllocationWorkspace } from './AllocationWorkspace';
import { allocationWorkflowApi } from '../../api/allocationWorkflowApi';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';
import { writeExcelRows } from '../../utils/excelFile';
vi.mock('../../hooks/useScopeCatalog', () => ({ useScopeCatalog: () => [] }));
vi.mock('../../utils/excelFile', () => ({ writeExcelRows: vi.fn() }));

vi.mock('../../api/allocationWorkflowApi', async () => ({ ...await vi.importActual('../../api/allocationWorkflowApi'), allocationWorkflowApi: { context: vi.fn(), recall: vi.fn(), recordSigned: vi.fn(), request: vi.fn(), propose: vi.fn(), advance: vi.fn(), plan: vi.fn() } }));
beforeEach(() => {

  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ units: [{ id: 1, code: 'XN1', name: 'XN của tôi', complexCode: 'KOUN_MOM', unitType: 'XI_NGHIEP' }], types: [{ id: 1, code: 'DAO', name: 'Máy đào', allowedWorkItems: [{ id: 'JOB1', name: 'Đào hạ cote' }] }], assets: [], records: [], requests: [] });
  useAppStore.setState({ currentUser: { id: 42, username: 'test', fullName: 'Test', role: 'FARM_MANAGER', permissionGroupId: 16 }, selectedKLH: 'ALL' });
  usePermissions.setState({ userId: '42', access: { groupId: 16, isActive: true, screens: [{ key: 'menuAllocationHistory', parent: 'allocation', name: 'Lịch sử', group: 'Phân bổ', paths: ['^/doi-xe/lich-su-phan-xe$'], actions: ['view'] }], actions: {}, permissions: { menuAllocationHistory: ['view'], allocation: ['view', 'confirm'], vehicleRequests: ['view', 'create'] } } });
});
it('shows only the assigned A04 roster with no allocation or export actions', async () => {
  usePermissions.setState({ access: { ...usePermissions.getState().access!, groupCode: 'A04',
    permissions: { allocation: ['view'], menuAllocation: ['view'] } } });
  const context = await allocationWorkflowApi.context();
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ ...context,
    assets: [1, 1, 2, null].map((managementUnitId, i) => ({
      id: i, key: 'asset-' + i, code: 'XE-0' + i, name: 'Máy ' + i, status: 'HOAT_DONG',
      managementUnitId, complexCode: 'KOUN_MOM', vehicleTypeId: 1, assetType: i === 1 ? 'IMPLEMENT' : 'VEHICLE',
    })) });
  render(<MemoryRouter><AllocationWorkspace /></MemoryRouter>);
  expect(await screen.findByText('XE-00')).toBeVisible();
  expect(screen.getByText('XE-01')).toBeVisible();
  expect(screen.queryByText(/XE-0[23]/)).toBeNull();
  expect(screen.queryByRole('button', { name: /Lập phiếu|Điều chuyển|Thu hồi|Xuất Excel/ })).toBeNull();
  fireEvent.change(screen.getByPlaceholderText('Tìm mã, tên xe/MMTB hoặc đơn vị'), { target: { value: 'XE-01' } });
  await waitFor(() => expect(screen.queryByText('XE-00')).toBeNull());
  expect(screen.getByText('XE-01')).toBeVisible();
});

it.each([
  ['INITIAL_ALLOCATION', null, 'Phân bổ xe/MMTB'],
  ['TRANSFER', 1, 'Điều chuyển xe/MMTB'],
] as const)('opens the %s workflow from a selected asset without creating a borrowing', async (kind, managementUnitId, title) => {
  const context = await allocationWorkflowApi.context();
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ ...context, assets: [{ key: 'VEHICLE:7', id: 7, assetType: 'VEHICLE', code: 'XE-07', name: 'Xe kiểm tra', complexCode: 'KOUN_MOM', vehicleTypeId: 1, managementUnitId }] as any });
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, permissions: { ...access.permissions, allocation: ['view', 'create'] } } });
  const selection = { kind, assetKeys: ['VEHICLE:7'] };
  const { rerender } = render(<MemoryRouter><AllocationWorkspace selection={selection} /></MemoryRouter>);
  const dialog = await screen.findByRole('dialog', { name: title });
  expect(within(dialog).getByLabelText('Mục đích và lý do bàn giao')).toBeRequired();
  expect(within(dialog).queryByLabelText('Lý do và căn cứ')).not.toBeInTheDocument();
  expect(dialog).not.toHaveTextContent('Công việc được phép theo mục đích bàn giao');
  expect(dialog).not.toHaveTextContent('Đào hạ cote');
  const picker = within(dialog).getByRole('button', { name: 'Xe lập hồ sơ giao nhận' });
  expect(picker.textContent).toBe('');
  expect(picker).toHaveAttribute('title', 'Tìm theo mã hoặc tên xe');
  expect(within(dialog).queryByRole('link', { name: 'Danh mục bãi tập kết' })).toBeNull();
  const table = within(dialog).getByRole('table', { name: 'Xe/MMTB đã chọn' });
  expect(within(table).getByText('XE-07')).toBeVisible();
  expect(within(table).getByText('Xe kiểm tra')).toBeVisible();
  expect(screen.getByLabelText('XN nhận hồ sơ')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Gợi ý nguồn theo BC02 / BC03' })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Đơn vị mượn')).not.toBeInTheDocument();
  expect(allocationWorkflowApi.propose).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
  rerender(<MemoryRouter><AllocationWorkspace selection={{ ...selection }} /></MemoryRouter>);
  expect(await screen.findByRole('dialog', { name: title })).toHaveTextContent('XE-07');
});

it('keeps every selected asset when submitting a batch allocation', async () => {
  const context = await allocationWorkflowApi.context();
  const assets = [7, 8].map(id => ({ key: `VEHICLE:${id}`, id, assetType: 'VEHICLE', code: `XE-${id}`, name: 'Xe kiểm tra', complexCode: 'KOUN_MOM', managementUnitId: null }));
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ ...context, assets } as any);
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, permissions: { ...access.permissions, allocation: ['view', 'create'] } } });
  render(<MemoryRouter><AllocationWorkspace selection={{ kind: 'INITIAL_ALLOCATION', assetKeys: assets.map(asset => asset.key) }} /></MemoryRouter>);
  const dialog = await screen.findByRole('dialog', { name: 'Phân bổ xe/MMTB' });
  expect(dialog).toHaveTextContent('XE-7');
  expect(dialog).toHaveTextContent('XE-8');
  expect(within(dialog).getByRole('button', { name: 'Xe lập hồ sơ giao nhận' }).textContent).toBe('');
  const unit = screen.getByLabelText('XN nhận hồ sơ');
  fireEvent.change(unit, { target: { value: 'XN của tôi' } });
  fireEvent.keyDown(unit, { key: 'ArrowDown' });
  fireEvent.keyDown(unit, { key: 'Enter' });
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ ...context, assets, depots: [
    { id: 10, name: 'Bãi mới của XN', address: 'Địa chỉ mới', complexCode: 'KOUN_MOM', unitIds: [1] },
    { id: 20, name: 'Bãi của XN khác', address: null, complexCode: 'KOUN_MOM', unitIds: [2] },
  ] } as any);
  fireEvent(window, new Event('focus'));
  const depot = await screen.findByRole('combobox', { name: 'Bãi tập kết' });
  await waitFor(() => expect(depot).toBeEnabled());
  fireEvent.change(depot, { target: { value: 'Địa chỉ mới' } });
  fireEvent.keyDown(depot, { key: 'ArrowDown' });
  fireEvent.keyDown(depot, { key: 'Enter' });
  expect(screen.getByText('Địa chỉ mới', { exact: true })).toBeVisible();
  fireEvent.change(screen.getByLabelText('Mục đích và lý do bàn giao'), { target: { value: ' Làm đất ' } });
  fireEvent.change(screen.getByLabelText('Số chứng từ đã ký'), { target: { value: 'BB-07' } });
  fireEvent.submit(dialog.querySelector('form')!);
  expect(await screen.findByRole('alert')).toHaveTextContent('Dán liên kết HTTPS');
  expect(allocationWorkflowApi.recordSigned).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Chứng từ đã ký - Đường dẫn'), { target: { value: 'https://drive.google.com/file/d/testdocument/view' } });
  vi.mocked(allocationWorkflowApi.recordSigned).mockResolvedValue([{ id: 1 }] as any);
  fireEvent.submit(dialog.querySelector('form')!);
  await waitFor(() => expect(allocationWorkflowApi.recordSigned).toHaveBeenCalledWith(expect.objectContaining({
    purpose: 'Làm đất', reason: 'Làm đất',
    kind: 'INITIAL_ALLOCATION', toUnitId: 1, destinationDepotId: 10, handoverRef: 'BB-07', documentUrls: ['https://drive.google.com/file/d/testdocument/view'],
    assets: [{ assetType: 'VEHICLE', assetId: 7 }, { assetType: 'VEHICLE', assetId: 8 }],
  })));
});

it('opens an empty transfer form and requires asset selection before submitting', async () => {
  vi.mocked(allocationWorkflowApi.propose).mockClear();
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, permissions: { ...access.permissions, allocation: ['view', 'create'] } } });
  render(<MemoryRouter><AllocationWorkspace selection={{ kind: 'TRANSFER', assetKeys: [] }} /></MemoryRouter>);
  const dialog = await screen.findByRole('dialog', { name: 'Điều chuyển xe/MMTB' });
  expect(screen.getByLabelText('Xe lập hồ sơ giao nhận')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Xe lập hồ sơ giao nhận' })).toBeDisabled();
  expect(screen.getByLabelText('XN nhận hồ sơ')).toBeDisabled();
  fireEvent.submit(dialog.querySelector('form')!);
  expect(await screen.findByText('Chọn ít nhất một xe/MMTB.')).toBeVisible();
  expect(allocationWorkflowApi.propose).not.toHaveBeenCalled();
});

it('shows only unallocated vehicles when creating an allocation from scratch', async () => {
  const context = await allocationWorkflowApi.context();
  const assets = [null, 1].map((managementUnitId, index) => ({
    id: index + 1, key: `VEHICLE:${index + 1}`, assetType: 'VEHICLE', code: `XE-0${index + 1}`,
    name: 'Xe kiểm tra', managementUnitId, complexCode: 'KOUN_MOM', vehicleTypeId: 1, status: 'CHO_PHAN_CONG',
  }));
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ ...context, assets });
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, permissions: { ...access.permissions, allocation: ['view', 'create'] } } });
  render(<MemoryRouter><AllocationWorkspace selection={{ kind: 'INITIAL_ALLOCATION', assetKeys: [] }} /></MemoryRouter>);
  const dialog = await screen.findByRole('dialog', { name: 'Phân bổ xe/MMTB' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Xe lập hồ sơ giao nhận' }));
  expect(screen.queryByRole('option', { name: /XE-02/ })).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('option', { name: /XE-01/ }));
  const table = within(dialog).getByRole('table', { name: 'Xe/MMTB đã chọn' });
  fireEvent.click(within(table).getByRole('button', { name: 'Bỏ chọn XE-01' }));
  expect(within(dialog).queryByRole('table', { name: 'Xe/MMTB đã chọn' })).not.toBeInTheDocument();
});

it('does not open selected allocation assets without create permission', async () => {
  render(<MemoryRouter><AllocationWorkspace selection={{ kind: 'TRANSFER', assetKeys: ['VEHICLE:7'] }} /></MemoryRouter>);
  await screen.findByRole('heading', { name: 'Phân xe' });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});

it('distinguishes the TGĐ decision maker from A03 recording it for A02',async()=>{
  const context=await allocationWorkflowApi.context();
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({...context,records:[{id:99,kind:'INITIAL_ALLOCATION',stage:'DECIDED',assetCode:'XE99',assetName:'Xe thử',complexCode:'KOUN_MOM',toUnitId:1,toUnitName:'XN của tôi',createdAt:'2026-11-10',requestedDate:'2026-11-10',documents:[],events:[],allowedActions:[],workflowVersion:1,workflow:{version:2,purpose:'Đào đất',proposedUnitId:1,decision:{result:'AGREED',by:'TGĐ kiểm thử',date:'2026-11-10',reference:'QD99',note:'Đồng ý',adjusted:false,recordedBy:{id:3,username:'a03',fullName:'Chuyên viên Ban Cơ giới'},recordedByGroupCode:'A03',recordedForGroupCode:'A02'}}} as any]});
  const detail = (await allocationWorkflowApi.context()).records[0];
  render(<MemoryRouter initialEntries={['/doi-xe/lich-su?transferId=99']}><AllocationWorkspace mode="history" historyDetail={{ record: detail, units: context.units, onClose: vi.fn(), onChanged: vi.fn() }} /></MemoryRouter>);
  expect(await screen.findByText(/Người ghi nhận: Chuyên viên Ban Cơ giới \(a03\)/)).toHaveTextContent('Ghi nhận hộ A02');
  expect(screen.getByText(/TGĐ kiểm thử/)).toBeVisible();
});
it('keeps saved job evidence readable without a job picker when adjusting the recipient', async () => {
  const context = await allocationWorkflowApi.context();
  const record = {
    id: 98, kind: 'INITIAL_ALLOCATION', stage: 'REVIEWED', assetCode: 'XE98', toUnitId: 1,
    reason: 'Đào đất', events: [], allowedActions: ['decision'], allowedWorkItems: context.types[0].allowedWorkItems,
    workflow: { version: 2, purpose: 'Đào đất', purposeJobIds: ['JOB1'] },
  } as any;
  render(<MemoryRouter><AllocationWorkspace mode="history" historyDetail={{ record, units: context.units, onClose: vi.fn(), onChanged: vi.fn() }} /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Ghi quyết định TGĐ' }));
  chooseSelect(screen.getByLabelText('Kết quả quyết định'), 'ADJUSTED');
  expect(screen.getAllByText('Đào đất')).toHaveLength(1);
  fireEvent.click(screen.getByText('Công việc được phép (1)'));
  expect(screen.getByText('Đào hạ cote')).toBeVisible();
  expect(screen.queryByRole('checkbox', { name: 'Đào hạ cote' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Mục đích bàn giao tại XN nhận mới'), { target: { value: 'San nền' } });
  fireEvent.submit(screen.getByRole('dialog').querySelector('form')!);
  await waitFor(() => expect(allocationWorkflowApi.advance).toHaveBeenCalledWith(98, expect.objectContaining({
    decision: 'ADJUSTED', decidedPurpose: 'San nền',
  })));
});

it('shows the latest handover minute author separately from the proposer and recipient', async () => {
  const context = await allocationWorkflowApi.context();
  const at = '2026-11-10T01:00:00Z';
  const record = {
    id: 98, kind: 'INITIAL_ALLOCATION', stage: 'COMPLETED', assetCode: 'XE98', assetName: 'Xe thử', complexCode: 'KOUN_MOM',
    toUnitId: 1, toUnitName: 'XN của tôi', createdAt: at, requestedDate: at, documents: [], allowedActions: [], workflowVersion: 1,
    workflow: { version: 5, purpose: 'Đào đất', proposedUnitId: 1, condition: { reference: 'BB98', description: 'Bình thường', meterType: 'HOURS', meter: 100, fuel: 10, accessories: 'Không có' } },
    events: [
      { action: 'propose', actorId: 10, actorName: 'Người đề xuất', at, note: 'Lập phiếu' },
      { action: 'prepare_handover', actorId: 11, actorName: 'Người lập lần đầu', at, note: 'Lập biên bản' },
      { action: 'prepare_handover', actorId: 12, actorName: 'Người lập lần cuối', at, note: 'Lập lại biên bản' },
      { action: 'receive', actorId: 13, actorName: 'Người nhận', at, note: 'Đã nhận' },
    ],
  } as Awaited<ReturnType<typeof allocationWorkflowApi.context>>['records'][number];
  render(<MemoryRouter><AllocationWorkspace mode="history" historyDetail={{ record, units: context.units, onClose: vi.fn(), onChanged: vi.fn() }} /></MemoryRouter>);
  const label = await screen.findByText('Người lập biên bản', { exact: true });
  expect(label.parentElement).toHaveTextContent('Người lập biên bản Người lập lần cuối');
});

it('opens a signed transfer from asset selection without header shortcuts', async () => {
  const context = await allocationWorkflowApi.context();
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ ...context, canRecordSigned: true });
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, permissions: { ...access.permissions, allocation: ['view', 'create'] } } });
  render(<MemoryRouter><AllocationWorkspace selection={{ kind: 'TRANSFER', assetKeys: [] }} /></MemoryRouter>);
  const dialog = await screen.findByRole('dialog', { name: 'Điều chuyển xe/MMTB' });
  expect(screen.queryByRole('button', { name: /^Phân bổ xe$/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Điều chuyển xe$/ })).not.toBeInTheDocument();
  expect(screen.getByLabelText('Chứng từ đã ký - Đường dẫn')).toBeVisible();
  expect(dialog.querySelector('input[type="file"]')).toBeNull();
  expect(screen.getByRole('button', { name: 'Lưu và áp dụng' })).toBeVisible();
});

it.each(['A02','A03','A04','A05'])('separates processing and tracking for %s and exports filtered requests', async groupCode => {
  const unit = ['A04','A05'].includes(groupCode);
  const label = 'Xử lý';
  const context = await allocationWorkflowApi.context();
  const requests = [1,2].map(id => ({ id, managementUnit: context.units[0], vehicleType: context.types[0], stage: 'SUBMITTED',
    events: [], transfers: [], borrowings: [], quantity: 1, purpose: 'Đào đất', reason: 'Thiếu xe',
    startAt: '2026-12-15', endAt: '2026-12-16', createdAt: '2026-12-15' }));
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ ...context, requests: requests as unknown as typeof context.requests });
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, groupCode, permissions: { vehicleRequests: ['view','create','edit','export','confirm','approve'] } } });
  render(<MemoryRouter><AllocationWorkspace mode="requests" /></MemoryRouter>);
  await screen.findAllByRole('button', { name: label });
  fireEvent.change(screen.getByLabelText('Tìm yêu cầu bổ sung xe'), { target: { value: 'YC-2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Xuất Excel' }));
  await waitFor(() => expect(writeExcelRows).toHaveBeenCalledWith([expect.objectContaining({ 'Số đơn': 'YC-2' })], expect.stringContaining('.xlsx'), expect.any(String)));
  fireEvent.click(screen.getByRole('button', { name: label }));
  expect(!!screen.queryByRole('button', { name: 'Yêu cầu bổ sung xe' })).toBe(true);
  for (const name of ['Đánh dấu đã xem', 'Bắt đầu xem xét', 'Đề xuất phương án', 'Chốt phương án'])
    expect(!!screen.queryByRole('button', { name })).toBe(name === 'Chốt phương án' ? !unit : name === 'Đề xuất phương án' || groupCode !== 'A05');
  expect(screen.getByText(/Lịch sử xử lý/)).toBeVisible();
});
it.each([
  ['A02','TRANSFER','Phân xe'], ['A03','BORROWING','Mượn xe'],
  ['A04','TRANSFER','Theo dõi'], ['A05','BORROWING','Theo dõi'],
])('checks linked actions for %s after approval', async (groupCode, plan, label) => {
  const context = await allocationWorkflowApi.context();
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, groupCode, permissions: {
    vehicleRequests: ['view'], borrowing: ['view','create'], menuAllocation: ['view'], allocation: ['view','create'],
  } } });
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ ...context, requests: [{
    id: 79, managementUnitId: 1, managementUnit: context.units[0], vehicleType: context.types[0], stage: 'APPROVED', plan,
    events: [], transfers: [], borrowings: [], quantity: 1, purpose: 'Đào đất', reason: 'Thiếu xe',
    startAt: '2026-12-15', endAt: '2026-12-16', createdAt: '2026-12-15',
  } as unknown as typeof context.requests[number]] });
  function Location() {
    const { pathname, search } = useLocation();
    return <output>{pathname}{search}</output>;
  }
  render(<MemoryRouter><Location /><AllocationWorkspace mode="requests" /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: label }));
  expect(screen.queryByRole('link', { name: /Lập phiếu/ })).toBeNull();
  if (label === 'Theo dõi') expect(screen.queryByRole('button', { name: /Lập phiếu/ })).toBeNull();
  else {
    const button = screen.getByRole('button', { name: plan === 'TRANSFER' ? 'Lập phiếu tại Phân xe' : 'Lập phiếu mượn theo nhu cầu' });
    expect(button).toHaveAttribute('type', 'button');
    fireEvent.click(button);
    expect(screen.getByText(plan === 'TRANSFER' ? '/doi-xe/phan-xe?requestId=79' : '/doi-xe/tiep-nhan?compose=1&requestId=79')).toBeVisible();
  }
});

it('hides request creation and export with view alone', async () => {
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, groupCode: 'A04', permissions: { vehicleRequests: ['view'] } } });
  render(<MemoryRouter><AllocationWorkspace mode="requests" /></MemoryRouter>);
  await screen.findByLabelText('Tìm yêu cầu bổ sung xe');
  expect(screen.queryByRole('button', { name: 'Yêu cầu bổ sung xe' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Xuất Excel' })).not.toBeInTheDocument();
});
it.each(['XI_NGHIEP','KHAC','DOI'])('selects the only scoped %s when opening a vehicle request', async unitType => {
  const context = await allocationWorkflowApi.context();
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ ...context, units: [{ ...context.units[0], unitType }] });
  render(<MemoryRouter><AllocationWorkspace mode="requests" /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Yêu cầu bổ sung xe' }));
  expect(screen.getByRole('dialog', { name: 'Gửi yêu cầu bổ sung xe' })).toBeVisible();
  expect(screen.getByLabelText('Số lượng')).toBeVisible();
  await waitFor(() => expect(screen.getByLabelText('XN yêu cầu')).toHaveDisplayValue('XN của tôi'));
  expect(screen.queryByRole('button', { name: 'Phân xe' })).not.toBeInTheDocument();
});
it('allows choosing a scoped unit and checks request quantity and dates before sending', async () => {
  const context = await allocationWorkflowApi.context();
  const second = { ...context.units[0], id: 2, code: 'XN2', name: 'XN thứ hai' };
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ ...context, units: [...context.units, second] });
  render(<MemoryRouter><AllocationWorkspace mode="requests" /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Yêu cầu bổ sung xe' }));
  const unit = await screen.findByRole('combobox', { name: 'XN yêu cầu' });
  fireEvent.change(unit, { target: { value: second.name } });
  fireEvent.keyDown(unit, { key: 'ArrowDown' });
  fireEvent.keyDown(unit, { key: 'Enter' });
  expect(unit).toHaveDisplayValue(second.name);
  const quantity = screen.getByLabelText('Số lượng');
  for (const value of ['0', '1.5', '101']) {
    fireEvent.change(quantity, { target: { value } });
    expect(quantity).toBeInvalid();
  }
  fireEvent.change(quantity, { target: { value: '100' } });
  expect(quantity).toBeValid();
  fireEvent.change(screen.getByLabelText('Cần từ ngày'), { target: { value: '2026-12-16' } });
  const end = screen.getByLabelText('Đến ngày');
  fireEvent.change(end, { target: { value: '2026-12-15' } });
  expect(end).toBeInvalid();
  fireEvent.change(end, { target: { value: '2026-12-16' } });
  expect(end).toBeValid();
});
it('submits a request with one description even when the type has suggested jobs', async () => {
  render(<MemoryRouter><AllocationWorkspace mode="requests" /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Yêu cầu bổ sung xe' }));
  await waitFor(() => expect(screen.getByLabelText('XN yêu cầu')).toHaveDisplayValue('XN của tôi'));
  const evidence = screen.getByLabelText('Liên kết - Đường dẫn');
  expect(evidence).toBeVisible();
  const urls = ['https://drive.google.com/file/d/example/view', 'https://docs.google.com/document/d/example/edit'];
  fireEvent.change(evidence, { target: { value: urls.join('\n') } });
  const type = screen.getByLabelText('Loại xe yêu cầu');
  fireEvent.change(type, { target: { value: 'Máy đào' } });
  fireEvent.keyDown(type, { key: 'ArrowDown' });
  fireEvent.keyDown(type, { key: 'Enter' });
  expect(screen.queryByText('Đào hạ cote')).not.toBeInTheDocument();
  const content = screen.getByLabelText('Công việc và lý do yêu cầu xe');
  fireEvent.change(content, { target: { value: '   ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi đề xuất' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Nhập công việc và lý do yêu cầu xe.');
  fireEvent.change(content, { target: { value: 'San nền' } });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và gửi đề xuất' }));
  await waitFor(() => expect(allocationWorkflowApi.request).toHaveBeenCalledWith(expect.objectContaining({
    documentUrls: urls, vehicleTypeId: 1, purpose: 'San nền', reason: 'San nền',
  })));
});

it.each([
  ['Thiếu máy', 'Đào đất · Thiếu máy'],
  ['Đào đất', 'Đào đất'],
])('prefills an approved request with distinct content once (%s)', async (reason, content) => {
  const context = await allocationWorkflowApi.context();
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, permissions: { ...access.permissions, allocation: ['view', 'create'] } } });
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ ...context, requests: [{
    id: 77, managementUnitId: 1, purpose: 'Đào đất', reason, stage: 'APPROVED', plan: 'INITIAL_ALLOCATION',
  } as any] });
  render(<MemoryRouter initialEntries={['/doi-xe/phan-xe?requestId=77']}><AllocationWorkspace /></MemoryRouter>);
  expect(await screen.findByLabelText('Mục đích và lý do bàn giao')).toHaveValue(content);
});

it('does not put request creation or unauthorized allocation writes on the allocation page', async () => {
  render(<MemoryRouter><AllocationWorkspace /></MemoryRouter>);
  await screen.findByRole('heading', { name: 'Phân xe' });
  expect(screen.queryByRole('link', { name: 'Lịch sử phân xe' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Phân xe' })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Lọc nghiệp vụ giao nhận')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Yêu cầu bổ sung xe' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Phân bổ' })).not.toBeInTheDocument();
});
it('keeps the removed header actions absent even with allocation create permission', async () => {
  const { rerender } = render(<MemoryRouter><AllocationWorkspace /></MemoryRouter>);
  await screen.findByRole('heading', { name: 'Phân xe' });
  const state = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...state, permissions: { ...state.permissions, allocation: ['view', 'create'] } } });
  rerender(<MemoryRouter><AllocationWorkspace /></MemoryRouter>);
  expect(screen.queryByRole('button', { name: 'Phân xe' })).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Lịch sử phân xe' })).not.toBeInTheDocument();
  usePermissions.setState({ access: state });
  rerender(<MemoryRouter><AllocationWorkspace /></MemoryRouter>);
  expect(screen.queryByRole('button', { name: 'Phân xe' })).not.toBeInTheDocument();
});

it('reopens an unmet request with its existing plan without requiring a redundant selection', async () => {
  const context = await allocationWorkflowApi.context();
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ ...context, requests: [{
    id: 77, managementUnitId: 1, vehicleTypeId: 1, quantity: 2, startAt: '2026-11-10', endAt: '2026-11-11',
    purpose: 'Đào đất', reason: 'Thiếu xe', stage: 'UNMET', plan: 'UNMET', createdAt: '2026-11-10', updatedAt: '2026-11-10',
    managementUnit: { name: 'XN của tôi', complexCode: 'KOUN_MOM' }, vehicleType: { name: 'Máy đào' }, transfers: [], borrowings: [], events: [],
  }] });
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, permissions: { vehicleRequests: ['view', 'edit'] } } });
  render(<MemoryRouter><AllocationWorkspace mode="requests" /></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'Danh sách' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(await screen.findByRole('button', { name: 'Xử lý' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mở lại nhu cầu' }));
  fireEvent.change(screen.getByLabelText('Nội dung / lý do'), { target: { value: 'Đã có nguồn' } });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận thao tác' }));
  await waitFor(() => expect(allocationWorkflowApi.plan).toHaveBeenCalledWith(77, { action: 'reopen', plan: 'UNMET', note: 'Đã có nguồn', expectedUpdatedAt: '2026-11-10' }));
});

it('recalls the selected vehicle directly without a proposal or signed document', async () => {
  const context = await allocationWorkflowApi.context();
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ ...context,
    assets: [{ key: 'VEHICLE:7', id: 7, assetType: 'VEHICLE', code: 'XE-07', name: 'Xe kiểm tra', complexCode: 'KOUN_MOM', managementUnitId: 1 }],
    depots: [{ id: 8, name: 'Bãi thử', complexCode: 'KOUN_MOM', unitIds: [] }]
  } as typeof context);
  vi.mocked(allocationWorkflowApi.recall).mockResolvedValue([{ id: 44 }] as Awaited<ReturnType<typeof allocationWorkflowApi.recall>>);
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, groupCode: 'A03', permissions: { allocation: ['view', 'create'], menuAllocation:['view'] } } });
  render(<MemoryRouter><AllocationWorkspace selection={{ kind: 'RECALL', assetKeys: ['VEHICLE:7'] }} /></MemoryRouter>);
  const dialog = await screen.findByRole('dialog', {name: 'Thu hồi xe/MMTB'});
  expect(within(dialog).getByLabelText('Ghi chú thu hồi (nếu có)')).not.toBeRequired();
  expect(dialog).not.toHaveTextContent('Mục đích và lý do bàn giao');
  expect(within(dialog).getByRole('button', { name: 'Xí nghiệp giao' })).toHaveClass('px-3');
  expect(within(dialog).getByRole('button', { name: 'Xe lập hồ sơ giao nhận' }).textContent).toBe('');
  expect(dialog).not.toHaveTextContent('Danh mục bãi tập kết');
  expect(dialog).not.toHaveTextContent('Lưu và gửi đề xuất');
  expect(dialog).not.toHaveTextContent('Số chứng từ đã ký');
  const depot = within(dialog).getByRole('combobox', {name:'Bãi tập kết'});
  fireEvent.change(depot, {target:{value:'Bãi thử'}});
  fireEvent.keyDown(depot, {key:'ArrowDown'});
  fireEvent.keyDown(depot, {key:'Enter'});
  fireEvent.click(within(dialog).getByRole('button',{name:'Thu hồi ngay'}));
  expect(await screen.findByText(/Đã thu hồi 1 xe.*GN-44/)).toBeVisible();
  expect(allocationWorkflowApi.recall).toHaveBeenCalledWith({assets:[{assetType:'VEHICLE',assetId:7}],fromUnitId:1,destinationDepotId:8});
});
