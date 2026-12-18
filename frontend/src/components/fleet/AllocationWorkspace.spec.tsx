import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AllocationWorkspace } from './AllocationWorkspace';
import { allocationWorkflowApi } from '../../api/allocationWorkflowApi';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';

vi.mock('../../api/allocationWorkflowApi', async () => ({ ...await vi.importActual('../../api/allocationWorkflowApi'), allocationWorkflowApi: { context: vi.fn(), decisions: vi.fn(), request: vi.fn(), propose: vi.fn(), advance: vi.fn(), plan: vi.fn() } }));
beforeEach(() => {
  vi.mocked(allocationWorkflowApi.decisions).mockResolvedValue({units:[],types:[],assets:[],records:[],requests:[]});
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ units: [{ id: 1, code: 'XN1', name: 'XN của tôi', complexCode: 'KOUN_MOM', unitType: 'XI_NGHIEP' }], types: [{ id: 1, code: 'DAO', name: 'Máy đào' }], assets: [], records: [], requests: [] });
  useAppStore.setState({ currentUser: { id: 42, username: 'test', fullName: 'Test', role: 'FARM_MANAGER', permissionGroupId: 16 }, selectedKLH: 'ALL' });
  usePermissions.setState({ userId: '42', access: { groupId: 16, isActive: true, screens: [{ key: 'menuAllocationHistory', parent: 'allocation', name: 'Lịch sử', group: 'Phân bổ', paths: ['^/doi-xe/lich-su-phan-xe$'], actions: ['view'] }], actions: {}, permissions: { menuAllocationHistory: ['view'], allocation: ['view', 'confirm'], vehicleRequests: ['view', 'create'] } } });
});
it.each([
  ['INITIAL_ALLOCATION', null, 'Chuẩn bị phân bổ'],
  ['TRANSFER', 1, 'Chuẩn bị điều chuyển'],
] as const)('opens the %s workflow from a selected asset without creating a borrowing', async (kind, managementUnitId, title) => {
  const context = await allocationWorkflowApi.context();
  vi.mocked(allocationWorkflowApi.context).mockResolvedValue({ ...context, assets: [{ key: 'VEHICLE:7', id: 7, assetType: 'VEHICLE', code: 'XE-07', name: 'Xe kiểm tra', complexCode: 'KOUN_MOM', managementUnitId }] as any });
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, permissions: { ...access.permissions, allocation: ['view', 'create'] } } });
  const selection = { kind, assetKeys: ['VEHICLE:7'] };
  const { rerender } = render(<MemoryRouter><AllocationWorkspace selection={selection} /></MemoryRouter>);
  const dialog = await screen.findByRole('dialog', { name: title });
  expect(dialog).toHaveTextContent('XE-07 · Xe kiểm tra');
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
  const dialog = await screen.findByRole('dialog', { name: 'Chuẩn bị phân bổ' });
  expect(dialog).toHaveTextContent('XE-7');
  expect(dialog).toHaveTextContent('XE-8');
  const unit = screen.getByLabelText('XN nhận hồ sơ');
  fireEvent.change(unit, { target: { value: 'XN của tôi' } });
  fireEvent.keyDown(unit, { key: 'ArrowDown' });
  fireEvent.keyDown(unit, { key: 'Enter' });
  fireEvent.change(screen.getByLabelText('Công việc / mục đích bàn giao'), { target: { value: 'Làm đất' } });
  fireEvent.change(screen.getByLabelText('Lý do và căn cứ'), { target: { value: 'Bổ sung xe' } });
  fireEvent.submit(dialog.querySelector('form')!);
  await waitFor(() => expect(allocationWorkflowApi.propose).toHaveBeenCalledWith(expect.objectContaining({ kind: 'INITIAL_ALLOCATION', toUnitId: 1, assets: [{ assetType: 'VEHICLE', assetId: 7 }, { assetType: 'VEHICLE', assetId: 8 }] })));
});

it('opens an empty transfer form and requires asset selection before submitting', async () => {
  vi.mocked(allocationWorkflowApi.propose).mockClear();
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, permissions: { ...access.permissions, allocation: ['view', 'create'] } } });
  render(<MemoryRouter><AllocationWorkspace selection={{ kind: 'TRANSFER', assetKeys: [] }} /></MemoryRouter>);
  const dialog = await screen.findByRole('dialog', { name: 'Chuẩn bị điều chuyển' });
  expect(screen.getByLabelText('Xe lập hồ sơ giao nhận')).toBeVisible();
  fireEvent.submit(dialog.querySelector('form')!);
  expect(await screen.findByText('Chọn ít nhất một xe/MMTB.')).toBeVisible();
  expect(allocationWorkflowApi.propose).not.toHaveBeenCalled();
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

it('handles a decision directly from the dedicated queue in list or Kanban and removes the processed record',async()=>{
  const context=await allocationWorkflowApi.context();
  const pending:any={id:88,kind:'TRANSFER',stage:'REVIEWED',assetCode:'XE88',assetName:'Máy đào',complexCode:'KOUN_MOM',fromUnitName:'XN-A',toUnitId:1,toUnitName:'XN của tôi',requestedDate:'2026-11-10',createdAt:'2026-11-10',createdBy:{fullName:'Người lập',username:'a03'},documents:[],events:[],allowedActions:['decision'],workflowVersion:1,workflow:{version:1,purpose:'Đào đất',proposedUnitId:1}};
  vi.mocked(allocationWorkflowApi.decisions).mockResolvedValue({...context,records:[pending]});
  render(<MemoryRouter><AllocationWorkspace mode="decisions" /></MemoryRouter>);
  expect(await screen.findByRole('heading',{name:'Quyết định TGĐ'})).toBeVisible();
  await screen.findByRole('button',{name:'Ghi quyết định TGĐ'});
  expect(screen.getAllByRole('textbox', { name: 'Tìm hồ sơ chờ quyết định' })).toHaveLength(1);
  expect(screen.queryByPlaceholderText('Tìm kiếm dữ liệu...')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
  expect(screen.getByLabelText('Lọc nghiệp vụ chờ quyết định')).toBeInTheDocument();
  expect(screen.getByLabelText('Lọc người lập hồ sơ')).toBeInTheDocument();
  const viewSwitch = screen.getByRole('group', { name: 'Chế độ hiển thị' });
  expect(viewSwitch.parentElement).toContainElement(screen.getByText('1 hồ sơ cần xử lý'));
  fireEvent.click(screen.getByRole('button',{name:'Kanban'}));
  expect(screen.getByRole('region',{name:'Hàng chờ Chờ ghi quyết định'})).toHaveTextContent('XE88');
  fireEvent.change(screen.getByLabelText('Tìm hồ sơ chờ quyết định'),{target:{value:'Không khớp'}});
  expect(screen.queryByRole('button',{name:'Ghi quyết định TGĐ'})).not.toBeInTheDocument();
  expect(viewSwitch.parentElement).toContainElement(screen.getByText('0 hồ sơ cần xử lý'));
  fireEvent.change(screen.getByLabelText('Tìm hồ sơ chờ quyết định'),{target:{value:'XE88'}});
  fireEvent.click(screen.getByRole('button',{name:'Ghi quyết định TGĐ'}));
  expect(screen.getByLabelText('Người quyết định')).toBeVisible();
  fireEvent.change(screen.getByLabelText('Người quyết định'),{target:{value:'TGĐ'}});
  fireEvent.change(screen.getByLabelText('Số văn bản / căn cứ chỉ đạo'),{target:{value:'QD88'}});
  fireEvent.change(screen.getByLabelText('Nội dung / lý do'),{target:{value:'Đồng ý'}});
  vi.mocked(allocationWorkflowApi.decisions).mockResolvedValue({...context,records:[]});
  fireEvent.click(screen.getByRole('button',{name:'Xác nhận thao tác'}));
  await waitFor(()=>expect(allocationWorkflowApi.advance).toHaveBeenCalledWith(88,expect.objectContaining({action:'decision',expectedVersion:1,decisionBy:'TGĐ'})));
  await waitFor(()=>expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(screen.queryByText(/GN-88/)).not.toBeInTheDocument();
});
it('does not offer a decision action to a read-only queue viewer',async()=>{
  const context=await allocationWorkflowApi.context();
  vi.mocked(allocationWorkflowApi.decisions).mockResolvedValue({...context,records:[{id:88,kind:'TRANSFER',stage:'PROPOSED',assetCode:'XE88',assetName:'Xe',complexCode:'KOUN_MOM',documents:[],events:[],allowedActions:[],workflow:{version:0,purpose:'Đào đất'}} as any]});
  render(<MemoryRouter><AllocationWorkspace mode="decisions" /></MemoryRouter>);
  await screen.findByRole('button',{name:'Xem hồ sơ'});
  expect(screen.queryByRole('button',{name:'Ghi quyết định TGĐ'})).not.toBeInTheDocument();
});
it('keeps request composition on its separate page for the unit actor', async () => {
  render(<MemoryRouter><AllocationWorkspace mode="requests" /></MemoryRouter>);
  fireEvent.click(await screen.findByRole('button', { name: 'Yêu cầu bổ sung xe' }));
  expect(screen.getByRole('dialog', { name: 'Gửi yêu cầu bổ sung xe' })).toBeVisible();
  expect(screen.getByLabelText('Số lượng')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Phân xe' })).not.toBeInTheDocument();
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
  fireEvent.click(await screen.findByRole('button', { name: 'Xem / Xử lý' }));
  fireEvent.click(screen.getByRole('button', { name: 'Mở lại nhu cầu' }));
  fireEvent.change(screen.getByLabelText('Nội dung / lý do'), { target: { value: 'Đã có nguồn' } });
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận thao tác' }));
  await waitFor(() => expect(allocationWorkflowApi.plan).toHaveBeenCalledWith(77, { action: 'reopen', plan: 'UNMET', note: 'Đã có nguồn', expectedUpdatedAt: '2026-11-10' }));
});
