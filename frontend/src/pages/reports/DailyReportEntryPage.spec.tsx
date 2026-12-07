import { fleetOperationsApi } from '../../api/fleetOperationsApi';
import { cleanup, fireEvent, render as rtlRender, screen, waitFor, within } from '@testing-library/react';
import { webcrypto } from 'node:crypto';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { DailyReportCreatePage } from './DailyReportCreatePage';
import { continueDailyForm } from '../../utils/dailyReportForm';
import { DailyReportEntryPage } from './DailyReportEntryPage';
import { DailyReportListTable } from './DailyReportListTable';
import { dailyReportsApi, DailyEntry } from '../../api/dailyReportsApi';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen } from '../../store/usePermissions';
import { DAILY_REPORT_FIELDS } from '../../utils/dailyReportFields';

vi.mock('../../api/dailyReportsApi', () => ({ dailyReportsApi: { assignments: vi.fn(), assignmentInputs: vi.fn(), context: vi.fn(), duplicates: vi.fn(), list: vi.fn(), get: vi.fn(), exportRows: vi.fn(), save: vi.fn(), saveBatch: vi.fn(), transition: vi.fn(), history: vi.fn() } }));
vi.mock('../../api/fleetOperationsApi', () => ({ fleetOperationsApi: { meters: vi.fn().mockResolvedValue([]), dayContext: vi.fn().mockResolvedValue({ units: [], assets: [], reports: [], windows: [] }), windows: vi.fn().mockResolvedValue([]), transitionDay: vi.fn() } }));
vi.mock('../../store/usePermissions', async importOriginal => ({ ...await importOriginal<Record<string, unknown>>(), canUseScreen: vi.fn(() => true) }));
const refs = { teamLeaders: [{id:5, empCode:'TX-5',fullName:'Nhân viên đội trưởng'}], units: [{ id: 10, name: 'XN Chuối LP1', code: 'LP1', complexCode: 'KOUN_MOM', teamLeaderName: 'Trưởng cơ giới không được lấy' }], jobs: [{ id: 'job-1', code: 'CV-01', name: 'Cày đất', metadataJson: { targetUnit: 'ha' } }], assets: [{ id: 31, type: 'VEHICLE', code: 'MCA-01', name: 'Máy cày', fuelQuotaRate: 0, fuelQuotaUnit: 'L_PER_HOUR' }] };
const date = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const record = { id: 1, clientRequestId: '55555555-5555-4555-8555-555555555555', reportDate: date, managementUnitId: 10, vehicleId: 31, implementId: null, jobId: 'job-1', meterType: 'HOURS', status: 'DRAFT', version: 1, createdAt: `${date}T08:00:00Z`, updatedAt: `${date}T08:00:00Z`,
  valuesJson: { workDate: date, unitName: 'XN Chuối LP1', equipmentName: 'Máy cày', equipmentCode: 'MCA-01', jobName: 'Cày đất', jobCode: 'CV-01', operatorName: 'Người vận hành', teamLeaderEmployeeId:5, workLocation: 'Lô 7', meterStart: 100, meterEnd: 104, actualOutput: 0, actualHours: 4, idleHours: 0, receivedFuel: 0, fuelRate: 0, operatingTotal: 4, standardFuel: 0, outputUnit: 'ha' }, createdBy: { fullName: 'Người nhập' }, updatedBy: { fullName: 'Người nhập' } } as DailyEntry;
beforeEach(() => {
  vi.clearAllMocks(); sessionStorage.clear();
  vi.mocked(fleetOperationsApi.meters).mockResolvedValue([]);
  vi.mocked(fleetOperationsApi.dayContext).mockResolvedValue({units:[],assets:[],reports:[],windows:[]});
  vi.mocked(fleetOperationsApi.windows).mockResolvedValue([]);
  vi.mocked(dailyReportsApi.assignments).mockResolvedValue([]);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 300, height: 40, x: 0, y: 0, left: 0, top: 0, right: 300, bottom: 40, toJSON: () => ({}) });
  vi.mocked(canUseScreen).mockReturnValue(true);
  vi.mocked(dailyReportsApi.context).mockResolvedValue(refs as any);
  vi.mocked(dailyReportsApi.duplicates).mockResolvedValue([]);
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [], total: 0 });
  vi.mocked(dailyReportsApi.get).mockResolvedValue(record);
  vi.mocked(dailyReportsApi.save).mockResolvedValue(record);
  vi.mocked(dailyReportsApi.saveBatch).mockResolvedValue([record]);
  vi.mocked(dailyReportsApi.transition).mockResolvedValue(record);
  vi.mocked(dailyReportsApi.history).mockResolvedValue([]);
  useAppStore.setState({ currentUser: { id: 1, role: 'SUPER_ADMIN', username: 'admin', fullName: 'Người nhập' } as any });
});

it('shows the full diary table and keeps confirmation on the list', async () => {
  const pending = { ...record, status: 'SUBMITTED_ON_TIME', createdBy: { fullName: 'Kế hoạch XN' }, updatedBy: { fullName: 'Trưởng Cơ giới' } } as DailyEntry;
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [pending], total: 1 });
  useAppStore.setState({ currentUser: { id: 4, role: 'FARM_MANAGER', fullName: 'Trưởng Cơ giới' } as any });
  render(<DailyReportEntryPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Xem / Xử lý' }));
  const dialog = within(screen.getByRole('region', { name: 'Báo cáo ngày' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  const table = dialog.getByRole('table', { name: 'Nhật ký công việc dạng bảng' });
  expect(within(table).getByText('MCA-01')).toBeVisible();
  expect(dialog.queryByLabelText('Ngày làm việc')).toBeNull();
  expect(within(table).getByRole('columnheader', { name: 'Năng suất tài xế nhập' })).toBeVisible();
  expect(within(table).getByRole('columnheader', { name: 'Người chỉnh sửa' })).toBeVisible();
  expect(dialog.queryByRole('button', { name: 'Từ chối' })).toBeNull();
  expect(dialog.queryByRole('button', { name: 'Duyệt' })).toBeNull();
  fireEvent.click(dialog.getByRole('button', { name: 'Quay lại danh sách' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Duyệt' }));
  await waitFor(() => expect(dailyReportsApi.transition).toHaveBeenCalledWith(pending, 'confirm', ''));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const render = (element: React.ReactElement, url = '/nhap-bao-cao-ngay') => rtlRender(<MemoryRouter initialEntries={[url]}>{element}</MemoryRouter>);

it('imports Excel from the monthly list and opens the filled form without saving', async () => {
  vi.stubGlobal('crypto', webcrypto);
  render(<Routes>
    <Route path="/nhap-bao-cao-ngay" element={<DailyReportEntryPage />} />
    <Route path="/nhap-bao-cao-ngay/tao-moi" element={<DailyReportCreatePage />} />
  </Routes>, `/nhap-bao-cao-ngay?month=${date.slice(0, 7)}&unit=`);
  const importButton = screen.getByRole('button', { name: 'Nhập Excel' });
  expect(within(importButton.parentElement!).getByRole('button', { name: 'Xuất Excel' })).toBeVisible();
  await waitFor(() => expect(importButton).toBeEnabled());
  fireEvent.click(importButton);
  const modal = within(await screen.findByRole('dialog', { name: 'Nhập báo cáo ngày từ Excel' }));
  const fileInput = modal.getByLabelText('Tệp Excel báo cáo ngày');
  expect(fileInput).toBeDisabled();
  fireEvent.click(modal.getByRole('combobox', { name: 'Đơn vị nhập Excel' }));
  fireEvent.click(await screen.findByText('LP1', { exact: true }));
  expect(fileInput).toBeEnabled();
  fireEvent.change(fileInput, { target: { files: [new File(['mẫu'], 'bao-cao-ngay.txt')] } });
  expect(await modal.findByRole('alert')).toHaveTextContent('Chỉ hỗ trợ file Excel .xlsx hoặc .xls.');

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['STT', ...DAILY_REPORT_FIELDS.map(field => field.label)],
    [1, ...DAILY_REPORT_FIELDS.map(field => record.valuesJson[field.key] ?? '')],
  ]), 'Nhật ký');
  const buffer: ArrayBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const file = new File([buffer], 'bao-cao-ngay.xlsx');
  Object.defineProperty(file, 'arrayBuffer', { value: async () => buffer });
  fireEvent.change(fileInput, { target: { files: [file] } });
  await waitFor(() => expect(modal.getByRole('button', { name: 'Kiểm tra Excel' })).toBeEnabled());
  fireEvent.click(modal.getByRole('button', { name: 'Kiểm tra Excel' }));
  fireEvent.click(await modal.findByRole('button', { name: 'Đưa 1 dòng vào bảng kiểm tra' }));

  expect(await screen.findByLabelText('Tên nhân sự vận hành dòng 1')).toHaveValue('Người vận hành');
  expect(screen.getByLabelText('Đơn vị nhập báo cáo')).toHaveValue('XN Chuối LP1');
  expect(screen.queryByRole('button', { name: 'Nhập Excel' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Về danh sách tháng' })).not.toBeInTheDocument();
  expect(dailyReportsApi.saveBatch).not.toHaveBeenCalled();
});

it('shows export independently of the permission to import reports', async () => {
  vi.mocked(canUseScreen).mockImplementation((_key, action) => action !== 'create');
  render(<DailyReportEntryPage />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Xuất Excel' })).toBeEnabled());
  expect(screen.queryByRole('button', { name: 'Nhập Excel' })).not.toBeInTheDocument();
});

it('offers correction but no return for a linked diary on its month row', async () => {
  const pending: DailyEntry = { ...record, assignmentId: 80, status: 'SUBMITTED_ON_TIME' };
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [pending], total: 1 });
  render(<DailyReportEntryPage />, `/nhap-bao-cao-ngay?month=${date.slice(0, 7)}&unit=10`);
  const row = within(await screen.findByRole('row', { name: /Máy cày/ }));
  expect(row.getByText('XN Chuối LP1')).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(row.getByText('0 ha')).toBeVisible();
  expect(row.getByRole('button', { name: 'Duyệt' })).toBeEnabled();
  expect(row.queryByRole('button', { name: 'Từ chối' })).toBeNull();
  expect(row.getByRole('link', { name: 'Chỉnh sửa nhật ký' })).toHaveAttribute('href', '/nhap-bao-cao-ngay/nhat-ky/1?mode=edit');
  expect(screen.queryByLabelText('Đơn vị lọc báo cáo')).not.toBeInTheDocument();
  expect(screen.getByRole('group', { name: 'Thống kê theo trạng thái' })).toBeVisible();
  expect(dailyReportsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ managementUnitId: 10 }), expect.anything());
  fireEvent.click(screen.getByRole('button', { name: 'Bỏ lọc đơn vị từ liên kết' }));
  await waitFor(() => expect(dailyReportsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ managementUnitId: undefined }), expect.anything()));
});

it('keeps monthly rows read-only for a viewer without review actions', async () => {
  vi.mocked(canUseScreen).mockImplementation((_key, action) => action !== 'confirm' && action !== 'cancel');
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [{ ...record, status: 'SUBMITTED_ON_TIME' }], total: 1 });
  render(<DailyReportEntryPage />);
  const row = within(await screen.findByRole('row', { name: /Máy cày/ }));
  expect(row.getByRole('button', { name: 'Xem / Xử lý' })).toBeEnabled();
  expect(row.queryByRole('button', { name: 'Duyệt' })).toBeNull();
  expect(row.queryByRole('button', { name: 'Từ chối' })).toBeNull();
});
async function openCreate() {
  render(<DailyReportCreatePage />, `/nhap-bao-cao-ngay/tao-moi?month=${date.slice(0,7)}&unit=10`);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Lưu nháp toàn bộ' })).toBeEnabled());
  expect(screen.getAllByRole('row', { name: /Báo cáo dòng/ })).toHaveLength(10);
  expect(screen.getByRole('row', {name:'Báo cáo dòng 2'})).toHaveAttribute('aria-disabled', 'true');
}
async function fillRow() {
  fireEvent.change(screen.getByLabelText('Tên MMTB dòng 1'), {target:{value:' '}});
  fireEvent.click(await screen.findByText('MCA-01', { exact: true }));
  fireEvent.change(screen.getByLabelText('Mã công việc dòng 1'), {target:{value:' '}});
  fireEvent.click(await screen.findByText('CV-01', { exact: true }));
  fireEvent.change(screen.getByLabelText('Tên nhân sự vận hành dòng 1'), { target: { value: 'Người vận hành' } });
  fireEvent.change(screen.getByLabelText('Khu vực - Vị trí làm việc dòng 1'), { target: { value: 'Lô 7' } });
  for (const label of ['Khối lượng thực tế', 'Số giờ không hoạt động', 'Nhiên liệu thực nhận (l)']) fireEvent.change(screen.getByLabelText(`${label} dòng 1`), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText('Chỉ số đồng hồ giờ/km bắt đầu dòng 1'), { target: { value: '100' } });
  fireEvent.change(screen.getByLabelText('Chỉ số đồng hồ giờ/km kết thúc dòng 1'), { target: { value: '100' } });
}
it.each([['HOURS',12.5,104,50,'m3'],['KM',0.35,110,3.5,'km'],['KM',0.35,110,3.5,'m3']] as const)('saves and reopens the selected %s quota and the output unit',async(meterType,fuelRate,meterEnd,standardFuel,savedUnit)=>{
  const dualRefs={...refs,assets:refs.assets.map(asset=>({...asset,catalogAttributes:{fuelQuotaHour:'12.5',fuelQuotaKm:'0.35'}}))};
  vi.mocked(dailyReportsApi.context).mockResolvedValue(dualRefs as any);
  let stored:DailyEntry;
  vi.mocked(dailyReportsApi.saveBatch).mockImplementation(async input=>{
    const payload=input.rows[0];
    stored=JSON.parse(JSON.stringify({...record,clientRequestId:payload.clientRequestId,meterType:payload.meterType,valuesJson:{...record.valuesJson,meterStart:payload.meterStart,meterEnd:payload.meterEnd,fuelRate:payload.fuelRate,standardFuel}}));
    return [stored];
  });
  await openCreate();await fillRow();
  const outputUnit = screen.getByRole('combobox',{name:'ĐVT dòng 1'});
  expect(outputUnit.closest('td')).toHaveAttribute('data-field', 'outputUnit');
  expect(within(outputUnit).getAllByRole('option').map(option => option.textContent)).toEqual(['h', 'km', 'm³']);
  fireEvent.change(screen.getByLabelText('Khối lượng thực tế dòng 1'), {target:{value:'12.5'}});
  if(meterType==='KM'){
    fireEvent.change(outputUnit, {target:{value:'km'}});
    expect(screen.getByLabelText('Chỉ số đồng hồ giờ/km bắt đầu dòng 1')).toHaveValue(null);
  }
  expect(screen.getByLabelText('Định mức nhiên liệu l/h hoặc l/km dòng 1')).toHaveValue(fuelRate);
  fireEvent.change(screen.getByLabelText('Chỉ số đồng hồ giờ/km bắt đầu dòng 1'),{target:{value:'100'}});
  fireEvent.change(screen.getByLabelText('Chỉ số đồng hồ giờ/km kết thúc dòng 1'),{target:{value:String(meterEnd)}});
  fireEvent.change(outputUnit, {target:{value:savedUnit}});
  expect(outputUnit).toHaveValue(savedUnit);
  expect(screen.getByLabelText('Chỉ số đồng hồ giờ/km bắt đầu dòng 1')).toHaveValue(100);
  expect(within(screen.getByRole('row',{name:'Báo cáo dòng 1'})).getByText(String(standardFuel),{exact:true})).toBeVisible();
  fireEvent.click(screen.getByRole('button',{name:'Lưu nháp toàn bộ'}));
  await waitFor(()=>expect(dailyReportsApi.saveBatch).toHaveBeenCalledWith({month:date.slice(0,7),rows:[expect.objectContaining({meterType,fuelRate,meterStart:100,meterEnd,actualOutput:12.5,outputUnit:savedUnit})]}));
  await waitFor(()=>expect(sessionStorage.length).toBe(0));
  cleanup();
  vi.mocked(dailyReportsApi.list).mockResolvedValue({items:[stored!],total:1});
  vi.mocked(dailyReportsApi.get).mockResolvedValue(stored!);
  vi.mocked(dailyReportsApi.context).mockResolvedValue({...dualRefs,assets:dualRefs.assets.map(asset=>({...asset,catalogAttributes:{fuelQuotaHour:'99',fuelQuotaKm:'9'}}))} as any);
  render(<DailyReportEntryPage />,`/nhap-bao-cao-ngay?month=${date.slice(0,7)}&unit=10`);
  fireEvent.click(await screen.findByRole('link',{name:'Chỉnh sửa nhật ký'}));
  expect(await screen.findByLabelText('Định mức nhiên liệu l/h hoặc l/km',{exact:true})).toHaveValue(fuelRate);
  expect(screen.getByRole('combobox',{name:'Loại đồng hồ báo cáo'})).toHaveValue(meterType==='HOURS'?'Giờ máy (h)':'Quãng đường (km)');
  expect(within(screen.getByRole('dialog')).getByText(String(standardFuel),{exact:true})).toBeVisible();
});
it('saves only populated rows atomically, preserves zeros, and resets to new identities on save-and-continue', async () => {
  await openCreate(); await fillRow();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và tạo tiếp' }));
  await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalledWith({month: date.slice(0,7), rows: [expect.objectContaining({ managementUnitId: 10, vehicleId: 31, jobId: 'job-1', meterStart: 100, actualOutput: 0, receivedFuel: 0, fuelRate: 0, submit: false })]}));
  expect(await screen.findByText(/Đã lưu 1 dòng/)).toBeVisible();
  expect(screen.getByLabelText('Tên nhân sự vận hành dòng 1')).toHaveValue('');
  expect(screen.queryByLabelText('Số giờ thực tế dòng 1')).toBeNull();
  const request = vi.mocked(dailyReportsApi.saveBatch).mock.calls[0][0].rows[0].clientRequestId;
  await fillRow(); fireEvent.click(screen.getByRole('button', { name: 'Lưu và tạo tiếp' }));
  await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalledTimes(2));
  expect(vi.mocked(dailyReportsApi.saveBatch).mock.calls[1][0].rows[0].clientRequestId).not.toBe(request);
  expect(sessionStorage.length).toBe(0);
});
it('selects supplemental equipment separately after choosing the primary machine', async () => {
  vi.mocked(dailyReportsApi.context).mockResolvedValue({
    ...refs,
    supplementalAssets: [{ id: 52, type: 'IMPLEMENT', code: 'TB-52', name: 'Gàu đào mương' }],
  } as any);
  await openCreate();
  expect(screen.queryByLabelText('Thiết bị bổ sung dòng 1')).toBeNull();
  await fillRow();
  fireEvent.change(screen.getByLabelText('Thiết bị bổ sung dòng 1'), { target: { value: ' ' } });
  fireEvent.click(await screen.findByText('TB-52', { exact: true }));
  expect(screen.getByLabelText('Mã MMTB dòng 1')).toHaveValue('MCA-01');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và tạo tiếp' }));
  await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalledWith(expect.objectContaining({
    rows: [expect.objectContaining({ vehicleId: 31, supplementalAssetKey: 'IMPLEMENT:52' })],
  })));
  expect(await screen.findByText(/Đã lưu 1 dòng/)).toBeVisible();
});

it('switches MMTB codes within the same catalog type and clears old machine readings only after confirmation', async () => {
  const first = { ...refs.assets[0], vehicleTypeId: 7 };
  vi.mocked(dailyReportsApi.context).mockResolvedValue({
    ...refs,
    assets: [
      first,
      { ...first, id: 32, code: 'MCA-02', name: 'Máy cày số 2', fuelQuotaRate: 9 },
      { ...first, id: 33, code: 'MCA-03', vehicleTypeId: 8 },
      { ...first, id: 34, code: 'MCA-04', vehicleTypeId: null },
    ],
  } as any);
  await openCreate();
  await fillRow();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  const code = screen.getByLabelText('Mã MMTB dòng 1');
  const openCodes = () => {
    fireEvent.mouseDown(code);
    fireEvent.change(code, { target: { value: ' ' } });
    return within(document.querySelector('.searchable-select-menu')!);
  };
  const choices = openCodes();
  expect(choices.getByText('MCA-02', { exact: true })).toBeVisible();
  expect(choices.queryByText('MCA-03', { exact: true })).toBeNull();
  expect(choices.queryByText('MCA-04', { exact: true })).toBeNull();
  fireEvent.click(choices.getByText('MCA-02', { exact: true }));
  expect(code).toHaveValue('MCA-01');
  expect(screen.getByLabelText('Chỉ số đồng hồ giờ/km bắt đầu dòng 1')).toHaveValue(100);
  fireEvent.click(openCodes().getByText('MCA-02', { exact: true }));
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(code).toHaveValue('MCA-02');
  expect(screen.getByLabelText('Tên MMTB dòng 1')).toHaveValue('Máy cày số 2');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu nháp toàn bộ' }));
  await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalledWith(expect.objectContaining({
    rows: [expect.objectContaining({
      vehicleId: 32, jobId: 'job-1', workLocation: 'Lô 7', meterStart: null, meterEnd: null,
      idleHours: null, receivedFuel: null, fuelRate: 9,
    })],
  })));
});

it('retains a failed request across remount and retries the exact batch without duplicates', async () => {
  await openCreate(); await fillRow();
  vi.mocked(dailyReportsApi.saveBatch).mockRejectedValueOnce(new Error('Mất kết nối'));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu và tạo tiếp' }));
  await screen.findByRole('alert');
  const request = vi.mocked(dailyReportsApi.saveBatch).mock.calls[0][0];
  cleanup(); render(<DailyReportCreatePage />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Thử lại lượt lưu' })).toBeEnabled());
  expect(screen.getByLabelText('Tên nhân sự vận hành dòng 1')).toHaveValue('Người vận hành');
  expect(screen.getByLabelText('Tên nhân sự vận hành dòng 1')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại lượt lưu' }));
  await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalledTimes(2));
  expect(vi.mocked(dailyReportsApi.saveBatch).mock.calls[1][0]).toEqual(request);
  expect(await screen.findByText(/Đã lưu 1 dòng/)).toBeVisible();
});
it('keeps validation errors editable and does not submit a partially populated second row', async () => {
  await openCreate(); await fillRow();
  fireEvent.change(screen.getByLabelText('Tên nhân sự vận hành dòng 2'), { target: { value: 'Chưa đủ' } });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi toàn bộ báo cáo' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Dòng 2');
  expect(dailyReportsApi.saveBatch).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Tên nhân sự vận hành dòng 2'), { target: { value: '' } });
  vi.mocked(dailyReportsApi.saveBatch).mockRejectedValueOnce({ response: { status: 409 }, message: 'Trùng đồng hồ' });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi toàn bộ báo cáo' }));
  await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByLabelText('Tên nhân sự vận hành dòng 1')).toBeEnabled());
  expect(screen.getByLabelText('Tên nhân sự vận hành dòng 1')).toHaveValue('Người vận hành');
});
it('continues only context and the ending meter, leaving all new actuals unknown', () => {
  const next = continueDailyForm(record, date.slice(0,7));
  expect(next).toMatchObject({ assetKey: 'VEHICLE:31', jobId: 'job-1', operatorName: 'Người vận hành', meterStart: '104', meterEnd: '', actualOutput: '', actualHours: '', idleHours: '', receivedFuel: '', notes: '' });
  expect(next.clientRequestId).not.toBe(record.clientRequestId);
});
it('queries the entire month and moves across year boundaries without reverting to a day filter', async () => {
  render(<DailyReportEntryPage />, '/nhap-bao-cao-ngay?month=2026-12&unit=10');
  await waitFor(() => expect(dailyReportsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ month: '2026-12', managementUnitId: 10 }), expect.anything()));
  expect(vi.mocked(dailyReportsApi.list).mock.calls[0][0]).not.toHaveProperty('date');
  fireEvent.click(screen.getByRole('button', {name: 'Tháng sau'}));
  await waitFor(() => expect(dailyReportsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ month: '2027-01' }), expect.anything()));
});
it('omits editing and the retired activity link for confirmed records', async () => {
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [{ ...record, status: 'ACCEPTED' }], total: 1 });
  render(<DailyReportEntryPage />);
  await screen.findByText(/MCA-01/);
  expect(screen.queryByRole('link', { name: 'Chỉnh sửa nhật ký' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Nhật ký hoạt động' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Xem / Xử lý' }));
  const dialog = within(screen.getByRole('region', { name: 'Báo cáo ngày' }));
  expect(dialog.queryByRole('button', { name: 'Lưu nháp' })).toBeNull();
  expect(dialog.queryByRole('button', { name: 'Sửa báo cáo' })).toBeNull();
  expect(dialog.queryByRole('link', { name: 'Nhật ký hoạt động' })).toBeNull();
  expect(dailyReportsApi.history).not.toHaveBeenCalled();
});

it('shows work and diary IDs in both column modes and limits row actions to the diary', async () => {
  const pending: DailyEntry = { ...record, status: 'SUBMITTED_ON_TIME', assignmentId: 8, workCode: '2612061008', displayCode: '2612062008',
    planningRecord: { id: 2, displayCode: '2612060002' } };
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [pending], total: 1 });
  render(<DailyReportEntryPage />);
  const table = within(await screen.findByRole('table', { name: 'Danh sách báo cáo ngày' }));
  const row = within(await table.findByRole('row', { name: /Máy cày/ }));
  expect(table.getAllByRole('columnheader').slice(0, 5).map(header => header.textContent))
    .toEqual(['STT', 'ID công việc', 'ID nhật ký', 'Ngày làm việc', 'Công việc']);
  expect(row.getByRole('cell', { name: /2612061008/ })).toBeVisible();
  expect(row.queryByRole('link', { name: '2612061008' })).toBeNull();
  expect(table.queryByRole('columnheader', { name: 'ID kế hoạch' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(table.queryByRole('columnheader', { name: 'ID kế hoạch' })).not.toBeInTheDocument();
  expect(row.queryByRole('cell', { name: /2612060002/ })).not.toBeInTheDocument();
  expect(row.queryByRole('link', { name: 'Xem công việc' })).not.toBeInTheDocument();
  expect(row.queryByRole('link', { name: 'Xem kế hoạch' })).not.toBeInTheDocument();
  expect(row.getByRole('button', { name: 'Xem nhật ký 2612062008' })).toBeEnabled();
  expect(row.getByRole('link', { name: 'Chỉnh sửa nhật ký' })).toBeDefined();
});

it('defaults the date inputs to the selected full month and applies a cross-month range', async () => {
  render(<DailyReportEntryPage />, '/nhap-bao-cao-ngay?month=2026-12&unit=10');
  expect(screen.getByLabelText('Từ ngày')).toHaveValue('2026-12-01');
  expect(screen.getByLabelText('Đến ngày')).toHaveValue('2026-12-31');
  fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-12-29' } });
  fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2027-01-04' } });
  await waitFor(() => expect(dailyReportsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({
    fromDate: '2026-12-29', toDate: '2027-01-04', managementUnitId: 10, page: 1,
  }), expect.anything()));
});
it('defaults to ascending monthly STT across pages and supports descending numbers', () => {
  const props = { rows: [record], total: 61, limit: 30, loading: false, onPage: vi.fn(), onLimit: vi.fn(), onOpen: vi.fn() };
  const view = render(<DailyReportListTable {...props} page={1} />);
  expect(screen.getByRole('button', { name: 'Xem báo cáo STT 1' })).toHaveTextContent('1');
  view.rerender(<MemoryRouter><DailyReportListTable {...props} page={2} /></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'Xem báo cáo STT 31' })).toHaveTextContent('31');
  view.rerender(<MemoryRouter><DailyReportListTable {...props} page={3} /></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'Xem báo cáo STT 61' })).toHaveTextContent('61');
  view.rerender(<MemoryRouter><DailyReportListTable {...props} page={1} sortDirection="desc" /></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'Xem báo cáo STT 61' })).toHaveTextContent('61');
  view.rerender(<MemoryRouter><DailyReportListTable {...props} page={3} sortDirection="desc" /></MemoryRouter>);
  expect(screen.getByRole('button', { name: 'Xem báo cáo STT 1' })).toHaveTextContent('1');
});
it('requests descending monthly results from page one when toggling', async () => {
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [record], total: 61 });
  render(<DailyReportEntryPage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Trang sau' }));
  await waitFor(() => expect(dailyReportsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2, sortDirection: 'asc' }), expect.any(AbortSignal)));
  fireEvent.click(screen.getByRole('switch', { name: 'Sắp xếp giảm dần' }));
  await waitFor(() => expect(dailyReportsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1, sortDirection: 'desc' }), expect.any(AbortSignal)));
});
it('hides write controls for a reader and propagates API failures without inventing report rows', async () => {
  vi.mocked(canUseScreen).mockImplementation((_screen, action) => action === 'view');
  vi.mocked(dailyReportsApi.list).mockRejectedValue({ isAxiosError: true, response: { status: 403, data: { message: 'Không có quyền xem đơn vị này' } } });
  render(<DailyReportEntryPage />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Không có quyền xem đơn vị này');
  expect(screen.queryByRole('button', { name: 'Tạo báo cáo ngày' })).toBeNull();
  expect(screen.queryByText('MCA-01')).toBeNull();
});

it.each(['SUPER_ADMIN', 'FARM_MANAGER'])('lets an authorized %s approve work without offering a return', async role => {
  useAppStore.setState({ currentUser: { id: 1, role, username: 'reviewer', fullName: 'Người duyệt' } as any });
  const submitted = { ...record, status: 'SUBMITTED_ON_TIME' as const };
  vi.mocked(dailyReportsApi.list).mockResolvedValue({ items: [submitted], total: 1 });
  render(<DailyReportEntryPage />);
  expect(await screen.findByRole('button', { name: 'Duyệt' })).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Từ chối' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt' }));
  await waitFor(() => expect(dailyReportsApi.transition).toHaveBeenCalledWith(submitted, 'confirm', ''));
});

it('opens a blank next row only after the current one has its actual inputs and supports wheel/keyboard zoom', async () => {
  await openCreate(); await fillRow();
  fireEvent.change(screen.getByLabelText('Nhiên liệu thực nhận (l) dòng 1'), {target:{value:''}});
  fireEvent.input(screen.getByLabelText('Hạng mục công việc dòng 1'), {target:{value:'Cày đất'}});
  expect(screen.getByRole('row', {name:'Báo cáo dòng 2'})).toHaveAttribute('aria-disabled', 'true');
  expect(screen.queryByLabelText('ĐVT dòng 2')).toBeNull();
  fireEvent.change(screen.getByLabelText('Nhiên liệu thực nhận (l) dòng 1'), {target:{value:'0'}});
  expect(screen.getByRole('row', {name:'Báo cáo dòng 2'})).toHaveAttribute('aria-disabled', 'false');
  expect(screen.getByLabelText('ĐVT dòng 2')).toHaveValue('');
  expect(screen.getByLabelText('Tên đội trưởng quản lý dòng 2')).toHaveValue('');
  expect(screen.getByLabelText('Ngày làm việc dòng 2')).toHaveValue(date);
  expect(screen.getByRole('row', {name:'Báo cáo dòng 3'})).toHaveAttribute('aria-disabled', 'true');
  const table = screen.getByRole('table', {name:'Bảng nhập báo cáo ngày'});
  fireEvent.wheel(table, {ctrlKey:true,deltaY:100});
  expect(screen.getByLabelText('Tỷ lệ thu phóng')).toHaveTextContent('90%');
  fireEvent.keyDown(table, {ctrlKey:true,key:'+'});
  expect(screen.getByLabelText('Tỷ lệ thu phóng')).toHaveTextContent('100%');
  fireEvent.wheel(table, {deltaY:100});
  expect(screen.getByLabelText('Tỷ lệ thu phóng')).toHaveTextContent('100%');
  fireEvent.click(screen.getByRole('button', {name:'Tạo tiếp dòng 1'}));
  expect(screen.getAllByRole('row', {name:/Báo cáo dòng/})).toHaveLength(10);
  expect(screen.getByLabelText('Chỉ số đồng hồ giờ/km bắt đầu dòng 2')).toHaveValue(100);
  expect(screen.getByLabelText('Chỉ số đồng hồ giờ/km kết thúc dòng 2')).toHaveValue(null);
  expect(screen.queryByLabelText('Số giờ thực tế dòng 2')).toBeNull();
  expect(screen.getByLabelText('Khối lượng thực tế dòng 2')).toHaveValue(null);
  fireEvent.change(screen.getByLabelText('Khu vực - Vị trí làm việc dòng 1'), {target:{value:''}});
  expect(screen.getByRole('row', {name:'Báo cáo dòng 2'})).toHaveAttribute('aria-disabled', 'true');
});

it('shows the shared table empty state without record actions', async () => {
  render(<DailyReportEntryPage />);
  const table = within(await screen.findByRole('table', { name: 'Danh sách báo cáo ngày' }));
  expect(await table.findByText('Không có bản ghi phù hợp')).toBeVisible();
  expect(table.queryByRole('button', { name: /Xem nhật ký|Xem \/ Xử lý/ })).toBeNull();
});
it('starts with an empty leader field even for one candidate and saves the employee selected', async () => {
 await openCreate();
 const leader = screen.getByLabelText('Tên đội trưởng quản lý dòng 1');
 expect(leader).toHaveValue('');
 expect(screen.queryByText('Trưởng cơ giới không được lấy')).toBeNull();
 await fillRow();
 fireEvent.change(leader, { target: { value: 'Nhân viên đội trưởng' } });
 fireEvent.click(await screen.findByText('TX-5', { exact: true }));
 expect(leader).toHaveValue('Nhân viên đội trưởng');
 fireEvent.click(screen.getByRole('button', {name:'Lưu và tạo tiếp'}));
 await waitFor(() => expect(dailyReportsApi.saveBatch).toHaveBeenCalled());
 expect(vi.mocked(dailyReportsApi.saveBatch).mock.calls[0][0].rows[0]).toMatchObject({teamLeaderEmployeeId:5});
 expect(vi.mocked(dailyReportsApi.saveBatch).mock.calls[0][0].rows[0]).not.toHaveProperty('actualHours');
});
it('selects the canonical job by name and automatically shows its original code and unit', async () => {
  await openCreate();
  fireEvent.change(screen.getByLabelText('Hạng mục công việc dòng 1'), {target:{value:'Cày'}});
  fireEvent.click(await screen.findByText('CV-01', {exact:true}));
  expect(screen.getByLabelText('Mã công việc dòng 1')).toHaveValue('CV-01');
  expect(screen.getByLabelText('Hạng mục công việc dòng 1')).toHaveValue('Cày đất');
  expect(screen.getByLabelText('ĐVT dòng 1')).toHaveValue('ha');
});
it('fills the code immediately when the typed full job name matches one catalog item', async () => {
  await openCreate();
  fireEvent.input(screen.getByLabelText('Hạng mục công việc dòng 1'), {target:{value:'Cày đất'}});
  expect(screen.getByLabelText('Mã công việc dòng 1')).toHaveValue('CV-01');
  expect(screen.getByLabelText('ĐVT dòng 1')).toHaveValue('ha');
});

it('clears the selected assignment when the report date changes', async () => {
  const task = { id: 77, version: 2, title: 'Giao cày lô 7', vehicleId: 31, managementUnitId: 10, jobId: 'job-1', workLocation: 'Lô 7', outputUnit: 'ha', snapshotJson: { driverName: 'Người được giao', assetCode: 'MCA-01' }, fuelRates: { HOURS: 0, KM: null } };
  vi.mocked(dailyReportsApi.assignments).mockResolvedValue([task] as any);
  vi.mocked(dailyReportsApi.assignmentInputs).mockResolvedValue({ ...refs, assets: refs.assets.map(asset => ({ ...asset, fuelRates: task.fuelRates })) } as any);
  await openCreate();
  fireEvent.focus(screen.getByLabelText('Công việc đã giao dòng 1'));
  fireEvent.keyDown(screen.getByLabelText('Công việc đã giao dòng 1'), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Giao cày lô 7', { exact: true }));
  await waitFor(() => expect(screen.getByRole('row', { name: 'Báo cáo dòng 1' })).toHaveTextContent('Người được giao'));
  const previousDay = new Date(+new Date(date) - 86400000).toISOString().slice(0,10);
  fireEvent.change(screen.getByLabelText('Ngày làm việc dòng 1'), { target: { value: previousDay } });
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Tên nhân sự vận hành dòng 1' })).toBeEnabled());
  expect(screen.getByLabelText('Công việc đã giao dòng 1')).toHaveValue('');
});

it('clears the previous asset readings when selecting an assignment for another asset', async () => {
  const task = { id: 78, version: 2, title: 'Giao xe khác', vehicleId: 32, managementUnitId: 10, jobId: 'job-1', workLocation: 'Lô 8', outputUnit: 'ha', snapshotJson: { driverName: 'Người được giao', assetCode: 'MCA-02' }, fuelRates: { HOURS: 6, KM: null } };
  const nextAsset = { ...refs.assets[0], id: 32, code: 'MCA-02', fuelQuotaRate: 6 };
  vi.mocked(dailyReportsApi.assignments).mockResolvedValue([task] as any);
  vi.mocked(dailyReportsApi.assignmentInputs).mockResolvedValue({ ...refs, assets: [{ ...nextAsset, fuelRates: task.fuelRates }] } as any);
  await openCreate(); await fillRow();
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.focus(screen.getByLabelText('Công việc đã giao dòng 1'));
  fireEvent.keyDown(screen.getByLabelText('Công việc đã giao dòng 1'), { key: 'ArrowDown' });
  fireEvent.click(await screen.findByText('Giao xe khác', { exact: true }));
  await waitFor(() => expect(screen.getByRole('row', { name: 'Báo cáo dòng 1' })).toHaveTextContent('Người được giao'));
  expect(confirm).toHaveBeenCalled();
  expect(screen.getByLabelText('Chỉ số đồng hồ giờ/km bắt đầu dòng 1')).toHaveValue(null);
  expect(screen.getByLabelText('Nhiên liệu thực nhận (l) dòng 1')).toHaveValue(null);
  expect(screen.getByLabelText('Định mức nhiên liệu l/h hoặc l/km dòng 1')).toHaveValue(6);
});

it('opens the pending diary list for the Workplace day and can clear that date filter', async () => {
  render(<DailyReportEntryPage />, '/nhap-bao-cao-ngay?month=2026-11&day=2026-11-27&status=SUBMITTED_ON_TIME');
  await waitFor(() => expect(dailyReportsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ date: '2026-11-27', status: 'SUBMITTED_ON_TIME' }), expect.anything()));
  expect(vi.mocked(dailyReportsApi.list).mock.lastCall?.[0]).not.toHaveProperty('month');
  fireEvent.click(screen.getByRole('button', { name: 'Xem cả tháng' }));
  await waitFor(() => expect(dailyReportsApi.list).toHaveBeenLastCalledWith(expect.objectContaining({ month: '2026-11' }), expect.anything()));
});

