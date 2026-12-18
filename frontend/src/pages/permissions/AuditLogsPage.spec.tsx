import { chooseSelect } from '../../test/selectText';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AuditLogsPage } from './AuditLogsPage';
import { getAudit, downloadAudit, previewAuditRecovery, restoreAuditAction } from '../../api/auditApi';
import { MemoryRouter } from 'react-router-dom';
vi.mock('../../api/auditApi', async importOriginal => ({
  ...await importOriginal<typeof import('../../api/auditApi')>(), getAudit: vi.fn(), downloadAudit: vi.fn(), previewAuditRecovery: vi.fn(), restoreAuditAction: vi.fn(),
}));

const result = { items: [{ id: 1, createdAt: '2026-10-09T02:34:56Z', actor: { id: 1, fullName: 'Người thật', username: 'admin' }, entityType: 'MANAGEMENT_UNIT_MANAGER_ASSIGNMENT', entityId: 7, action: 'END', reason: 'Ngưng phân công' }], pagination: { page: 1, limit: 30, total: 1, totalPages: 1 } };
describe('On-demand activity logs', () => {
  beforeEach(() => { vi.clearAllMocks(); vi.mocked(getAudit).mockResolvedValue(result); });
  const dates = () => {
    fireEvent.change(screen.getByLabelText('Từ ngày giờ'), { target: { value: '2026-10-01T00:00:00' } });
    fireEvent.change(screen.getByLabelText('Đến ngày giờ'), { target: { value: '2026-10-09T23:59:59' } });
  };
  it('does not fetch on mount or while filling dates, and rejects reversed ranges', () => {
    render(<AuditLogsPage />); dates();
    expect(getAudit).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Tải nhật ký CSV' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Từ ngày giờ'), { target: { value: '2026-10-10T00:00:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xem nhật ký' }));
    expect(screen.getByRole('alert')).toHaveTextContent('không được sau');
    expect(getAudit).not.toHaveBeenCalled();
  });
  it('queries only on submit, displays real actor/time, and clears old results on filter changes', async () => {
    render(<AuditLogsPage />); dates();
    fireEvent.click(screen.getByRole('button', { name: 'Xem nhật ký' }));
    expect(await screen.findByText('Người thật')).toBeInTheDocument();
    expect(getAudit).toHaveBeenCalledWith(expect.objectContaining({ from: '2026-09-30T17:00:00.000Z', to: '2026-10-09T16:59:59.000Z' }), 1, expect.any(AbortSignal), 30);
    expect(screen.getByText(/09:34:56/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
    fireEvent.change(screen.getByLabelText('Người thực hiện'), { target: { value: 'other' } });
    expect(screen.queryByText('Người thật')).not.toBeInTheDocument();
    expect(getAudit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Tải nhật ký CSV' })).toBeDisabled();
  });
  it('fetches the selected page size on the server while preserving the applied filter', async () => {
    render(<AuditLogsPage />); dates();
    fireEvent.click(screen.getByRole('button', { name: 'Xem nhật ký' }));
    await screen.findByText('Người thật');
    chooseSelect(screen.getByRole('combobox', { name: 'Số dòng/trang' }), '200');
    await waitFor(() => expect(getAudit).toHaveBeenLastCalledWith(expect.objectContaining({ from: expect.any(String), to: expect.any(String) }), 1, expect.any(AbortSignal), 200));
  });
  it('filters by event and presents actor, screen, outcome and technical details', async () => {
    vi.mocked(getAudit).mockResolvedValue({
      ...result,
      items: [{ ...result.items[0], action: 'DELETE', entityType: 'HTTP_REQUEST', activity: {
        operation: 'Xóa', resource: 'Tài khoản', screenName: 'Quản lý tài khoản', status: 403,
        outcome: 'Bị từ chối quyền', method: 'DELETE', path: '/api/users/:id',
      } }],
    });
    render(<AuditLogsPage />); dates();
    fireEvent.click(screen.getByRole('button', { name: 'Bộ lọc nâng cao' }));
    chooseSelect(screen.getByRole('combobox', { name: 'Loại thao tác' }), 'DELETE');
    fireEvent.click(screen.getByRole('button', { name: 'Xem nhật ký' }));
    expect(await screen.findByText('Quản lý tài khoản')).toBeVisible();
    expect(getAudit).toHaveBeenCalledWith(expect.objectContaining({ event: 'DELETE' }), 1, expect.any(AbortSignal), 30);
    fireEvent.click(screen.getByRole('button', { name: 'Xem' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('Bị từ chối quyền');
    expect(screen.getByRole('dialog')).toHaveTextContent('Tài khoản #7');
    const technical = screen.getByText('Thông tin kỹ thuật').closest('details')!;
    technical.open = true;
    expect(screen.getByText('DELETE /api/users/:id')).toBeVisible();
  });
  it('downloads with the applied range and reports failures without demo rows', async () => {
    render(<AuditLogsPage />); dates();
    fireEvent.click(screen.getByRole('button', { name: 'Xem nhật ký' }));
    await screen.findByText('Người thật');
    vi.mocked(downloadAudit).mockRejectedValue(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Tải nhật ký CSV' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Không tải được file');
    expect(downloadAudit).toHaveBeenCalledWith(expect.objectContaining({ from: expect.any(String), to: expect.any(String) }));
    vi.mocked(getAudit).mockRejectedValue(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'Xem nhật ký' }));
    await waitFor(() => expect(screen.queryByText('Người thật')).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent('Không tải được nhật ký');
    expect(screen.queryByText('AUD-01')).not.toBeInTheDocument();
  });
  it('previews eligible recovery and requires a reason before confirming', async () => {
    const path = '/danh-muc/nhan-vien';
    vi.mocked(getAudit).mockResolvedValue({ ...result, items: [{ ...result.items[0], action: 'EMPLOYEE_DELETE', entityType: 'EMPLOYEE_RECORD', recoveryPath: path }] });
    vi.mocked(previewAuditRecovery).mockResolvedValue({ title: 'Khôi phục hồ sơ nhân viên', path, target: 'NV-01', changes: [{ label: 'Hồ sơ', current: 'Đã xóa', restored: 'Hoạt động' }] });
    vi.mocked(restoreAuditAction).mockResolvedValue({ id: 8, path });
    render(<MemoryRouter><AuditLogsPage /></MemoryRouter>); dates();
    fireEvent.click(screen.getByRole('button', { name: 'Xem nhật ký' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Xem$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Kiểm tra khôi phục' }));
    await screen.findByText('Đã xóa');
    expect(previewAuditRecovery).toHaveBeenCalledWith(1, expect.any(AbortSignal));
    expect(screen.getByRole('button', { name: 'Xác nhận khôi phục' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Lý do khôi phục'), { target: { value: 'Xóa nhầm hồ sơ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận khôi phục' }));
    expect(await screen.findByRole('status')).toHaveTextContent('#8');
    expect(restoreAuditAction).toHaveBeenCalledWith(1, 'Xóa nhầm hồ sơ');
  });
});
