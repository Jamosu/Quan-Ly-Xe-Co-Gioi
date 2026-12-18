import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SsoAccessRequests } from './SsoAccessRequests';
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

const renderRequests = (requests = [unlinked], focusId?: number) => {
  const onDone = vi.fn();
  render(<MemoryRouter><SsoAccessRequests requests={requests} groups={groups} units={[]} complexes={[{ code: 'KOUN_MOM', name: 'KLH Koun Mom' }]} focusId={focusId} onDone={onDone} /></MemoryRouter>);
  return onDone;
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [employee] } });
  vi.mocked(apiClient.post).mockResolvedValue({ data: { data: {} } });
});

it('approves a request: finds the employee by the Workspace email, grants the group and the whole complex', async () => {
  const onDone = renderRequests();
  expect(screen.getByRole('heading', { name: /Yêu cầu cấp tài khoản từ Workspace \(1\)/ })).toBeInTheDocument();
  expect(screen.getByText(/Chưa khớp hồ sơ nhân viên/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt' }));
  const dialog = within(screen.getByRole('dialog'));
  await waitFor(() => expect(dialog.getByRole('combobox', { name: 'Nhân viên tạo tài khoản' })).toHaveValue('NV030 · Nhân viên B'));
  const groupSelect = dialog.getByRole('combobox', { name: 'Nhóm quyền duyệt' });
  expect(dialog.getByRole('button', { name: 'Duyệt và kích hoạt' })).toBeDisabled();
  chooseSelect(groupSelect, '15');
  expect(() => chooseSelect(groupSelect, '18')).toThrow();
  expect(() => chooseSelect(groupSelect, '20')).toThrow();
  fireEvent.click(dialog.getByRole('button', { name: 'Duyệt và kích hoạt' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/permission-groups/accounts/73/sso-approve', { employeeRecordId: 30, groupId: 15, scopeLevel: 'COMPLEX', managementUnitIds: [] }));
  await waitFor(() => expect(onDone).toHaveBeenCalled());
});

it('approves without an employee record: the Admin picks the KLH and may correct the name', async () => {
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: [] } });
  renderRequests([{ ...unlinked, username: 'vohoanganh3@thaco.com.vn', fullName: 'vohoanganh3' }]);
  fireEvent.click(screen.getByRole('button', { name: 'Duyệt' }));
  const dialog = within(screen.getByRole('dialog'));
  expect(await dialog.findByText(/Có thể duyệt không cần hồ sơ/)).toBeInTheDocument();
  expect(dialog.getByRole('combobox', { name: 'Nhân viên tạo tài khoản' })).not.toBeRequired();
  chooseSelect(dialog.getByRole('combobox', { name: 'Nhóm quyền duyệt' }), '15');
  expect(dialog.getByRole('button', { name: 'Duyệt và kích hoạt' })).toBeDisabled();
  chooseSelect(dialog.getByRole('combobox', { name: 'Khu liên hợp tài khoản' }), 'KOUN_MOM');
  fireEvent.change(dialog.getByLabelText('Họ và tên tài khoản'), { target: { value: 'Võ Hoàng Anh' } });
  fireEvent.click(dialog.getByRole('button', { name: 'Duyệt và kích hoạt' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/permission-groups/accounts/73/sso-approve', { complexCode: 'KOUN_MOM', fullName: 'Võ Hoàng Anh', groupId: 15, scopeLevel: 'COMPLEX', managementUnitIds: [] }));
});

it('opens the request named by the notification link and keeps an existing employee link', async () => {
  renderRequests([{ ...unlinked, employeeRecord: employee }], 73);
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByText(/NV030 · Nhân viên B/)).toBeInTheDocument();
  chooseSelect(dialog.getByRole('combobox', { name: 'Nhóm quyền duyệt' }), '15');
  fireEvent.click(dialog.getByRole('button', { name: 'Duyệt và kích hoạt' }));
  await waitFor(() => expect(apiClient.post).toHaveBeenCalledWith('/permission-groups/accounts/73/sso-approve', { groupId: 15, scopeLevel: 'COMPLEX', managementUnitIds: [] }));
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
