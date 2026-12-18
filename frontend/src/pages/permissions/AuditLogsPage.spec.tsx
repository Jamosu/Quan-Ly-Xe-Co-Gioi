import { chooseSelect } from '../../test/selectText';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AuditLogsPage } from './AuditLogsPage';
import { getAudit, downloadAudit } from '../../api/auditApi';
vi.mock('../../api/auditApi', () => ({ getAudit: vi.fn(), downloadAudit: vi.fn() }));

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
    expect(getAudit).toHaveBeenCalledWith(expect.objectContaining({ from: new Date('2026-10-01T00:00:00').toISOString(), to: new Date('2026-10-09T23:59:59').toISOString() }), 1, expect.any(AbortSignal), 30);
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
});
