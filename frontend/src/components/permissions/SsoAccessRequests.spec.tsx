import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SsoAccessRequests, type SsoRequest } from './SsoAccessRequests';
import { apiClient } from '../../api/client';
import { chooseSelect } from '../../test/selectText';

vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), post: vi.fn() } }));

const employee = { id: 30, empCode: 'NV030', fullName: 'Nhân viên B', email: 'nv.b@thagrico.vn', complex: 'KOUN_MOM', softwareRole: 'A03', status: 'Đang làm việc' };
const groups = [
  { id: 15, code: 'A03', name: 'Chuyên viên', isActive: true },
  { id: 18, code: 'A06', name: 'Quản trị hệ thống', isActive: true },
  { id: 20, code: 'DRIVER', name: 'Tài xế', isActive: true },
];
const unlinked = { id: 73, username: 'nv.b@thagrico.vn', fullName: 'nv.b', createdAt: '2026-12-18T03:00:00Z', employeeRecord: null };

const renderRequests = (requests: SsoRequest[] = [unlinked], focusId?: number) => {
  const onDone = vi.fn();
  render(<MemoryRouter><SsoAccessRequests requests={requests} groups={groups} units={[]} complexes={[{ code: 'KOUN_MOM', name: 'KLH Koun Mom' }, { code: 'KLH_B', name: 'KLH B' }]} focusId={focusId} onDone={onDone} /></MemoryRouter>);
  return onDone;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [employee] } });
  vi.mocked(apiClient.post).mockResolvedValue({ data: { data: {} } });
});

it('filters Workspace identities and opens the selected request even with duplicate names', () => {
  const linked = { ...unlinked, id: 74, username: 'other@thagrico.vn', employeeRecord: employee };
  renderRequests([{ ...unlinked, fullName: employee.fullName }, linked]);
  const search = screen.getByRole('searchbox');
  const type = (value: string) => fireEvent.change(search, { target: { value } });
  type('nhan vien b');
  expect(screen.getAllByRole('button', { name: 'Duyệt' })).toHaveLength(2);
  type('NV030');
  expect(screen.queryByText(unlinked.username)).toBeNull();
  chooseSelect(screen.getByLabelText('Khu liên hợp theo hồ sơ'), 'KLH_B');
  expect(screen.getByText(/Không có yêu cầu phù hợp/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Xóa bộ lọc' }));
  chooseSelect(screen.getByLabelText('Trạng thái khớp hồ sơ'), 'unlinked');
  expect(screen.queryByText(linked.username)).toBeNull();
  type('NV.B@THAGRICO.VN');
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt' }));
  expect(screen.getByText('Duyệt yêu cầu — ' + unlinked.username)).toBeVisible();
  expect(apiClient.post).not.toHaveBeenCalled();
});

it('approves without an employee record: the Admin picks the KLH and may correct the name', async () => {
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [] } });
  renderRequests([{ ...unlinked, username: 'nguoidung@thaco.com.vn', fullName: 'nguoidung' }]);
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.queryByRole('combobox', { name: 'Nhân viên tạo tài khoản' })).not.toBeInTheDocument();
  expect(dialog.getByLabelText('Họ và tên tài khoản')).toHaveValue('nguoidung');
  const groupSelect = dialog.getByRole('combobox', { name: 'Nhóm quyền duyệt' });
  chooseSelect(groupSelect, '15');
  expect(() => chooseSelect(groupSelect, '20')).toThrow();
  expect(dialog.getByRole('button', { name: 'Duyệt và kích hoạt' })).toBeDisabled();
  chooseSelect(dialog.getByRole('combobox', { name: 'Khu liên hợp tài khoản' }), 'KOUN_MOM');
  fireEvent.change(dialog.getByLabelText('Họ và tên tài khoản'), { target: { value: 'Nguyễn Văn A' } });
  fireEvent.change(dialog.getByLabelText('Mật khẩu Fleet khởi tạo'), { target: { value: 'Example-Password-42' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Duyệt và kích hoạt' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/permission-groups/accounts/73/sso-approve', { password: 'Example-Password-42', complexCode: 'KOUN_MOM', fullName: 'Nguyễn Văn A', groupId: 15, scopeLevel: 'COMPLEX', managementUnitIds: [] }));
});

it('selects A06 and replaces any prior unit selection with complex scope', async () => {
  renderRequests();
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt' }));
  const dialog = within(screen.getByRole('dialog'));
  chooseSelect(dialog.getByRole('combobox', { name: 'Khu vực được cấp' }), 'UNIT');
  chooseSelect(dialog.getByRole('combobox', { name: 'Nhóm quyền duyệt' }), '18');
  expect(dialog.queryByRole('combobox', { name: 'Khu vực được cấp' })).toBeNull();
  const submit = dialog.getByRole('button', { name: 'Duyệt và kích hoạt' });
  expect(submit).toBeDisabled();
  chooseSelect(dialog.getByRole('combobox', { name: 'Khu liên hợp tài khoản' }), 'KOUN_MOM');
  fireEvent.click(dialog.getByRole('checkbox', { name: 'KLH B' }));
  fireEvent.click(submit);
  expect(apiClient.post).not.toHaveBeenCalled();
  fireEvent.change(dialog.getByLabelText('Mật khẩu Fleet khởi tạo'), { target: { value: 'Example-Password-42' } });
  fireEvent.click(submit);
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/permission-groups/accounts/73/sso-approve', expect.objectContaining({
    password: 'Example-Password-42', groupId: 18, complexCode: 'KOUN_MOM', complexes: ['KOUN_MOM','KLH_B'], scopeLevel: 'COMPLEX', managementUnitIds: [],
  })));
});

it('opens the request named by the notification link and keeps an existing employee link', async () => {
  renderRequests([{ ...unlinked, employeeRecord: employee }], 73);
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByText(/NV030 · Nhân viên B/)).toBeInTheDocument();
  chooseSelect(dialog.getByRole('combobox', { name: 'Nhóm quyền duyệt' }), '15');
  fireEvent.change(dialog.getByLabelText('Mật khẩu Fleet khởi tạo'), { target: { value: 'Example-Password-42' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Duyệt và kích hoạt' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/permission-groups/accounts/73/sso-approve', { password: 'Example-Password-42', groupId: 15, scopeLevel: 'COMPLEX', managementUnitIds: [] }));
});

it('rejects a request with a reason', async () => {
  const onDone = renderRequests();
  fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
  const dialog = within(screen.getByRole('dialog'));
  fireEvent.change(dialog.getByLabelText('Lý do từ chối'), { target: { value: 'Không thuộc KLH' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Từ chối yêu cầu' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/permission-groups/accounts/73/sso-reject', { reason: 'Không thuộc KLH' }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
});

it('shows nothing when there is no request', () => {
  renderRequests([]);
  expect(screen.queryByRole('region', { name: 'Yêu cầu cấp tài khoản từ Workspace' })).not.toBeInTheDocument();
});
