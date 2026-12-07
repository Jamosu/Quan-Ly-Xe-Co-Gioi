import { ListToolbar } from '../../components/filters/ListToolbar';
import { useEffect, useRef, useState } from 'react';
import { Download, History, Search } from 'lucide-react';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { AuditFilter, AuditPage, AuditRow, downloadAudit, getAudit } from '../../api/auditApi';

const actions: Record<string, string> = { POST: 'Tạo / thực hiện', PATCH: 'Cập nhật', PUT: 'Cập nhật', DELETE: 'Xóa', LOGIN: 'Đăng nhập', CREATE: 'Tạo mới', END: 'Ngưng phân công', REPLACE: 'Thay thế', UPDATE: 'Cập nhật', APPROVE: 'Phê duyệt', CANCEL: 'Hủy' };
const entities: Record<string, string> = { HTTP_REQUEST: 'Thao tác hệ thống', MANAGEMENT_UNIT_MANAGER_ASSIGNMENT: 'Phân công nhân sự', FLEET_TRANSFER: 'Điều chuyển / mượn xe', VEHICLE: 'Xe/MMTB', MAINTENANCE: 'Bảo dưỡng', REPAIR: 'Sửa chữa', WORK_ORDER: 'Công việc', DISPATCH_ORDER: 'Lệnh điều xe', PRODUCTION_PLAN: 'Kế hoạch', TRANSPORT_ORDER: 'Vận chuyển', VEHICLE_DRIVER_ASSIGNMENT: 'Phân công lái xe' };
const time = (value: string) => new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });

export function AuditLogsPage() {
  const [from, setFrom] = useState(''), [to, setTo] = useState('');
  const [actor, setActor] = useState(''), [action, setAction] = useState('');
  const [applied, setApplied] = useState<AuditFilter | null>(null);
  const [result, setResult] = useState<AuditPage | null>(null);
  const [loading, setLoading] = useState(false), [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<AuditRow | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [pageSize, setPageSize] = useState(30);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  const reset = () => {
    request.current?.abort(); setLoading(false); setApplied(null); setResult(null); setError('');
  };
  const load = async (filter: AuditFilter, page: number, limit = pageSize, direction = sortDirection) => {
    request.current?.abort();
    const controller = new AbortController(); request.current = controller;
    setLoading(true); setError('');
    try {
      const data = await getAudit({ ...filter, sortDirection: direction }, page, controller.signal, limit);
      if (!controller.signal.aborted) { setResult(data); setApplied({ ...filter, sortDirection: direction }); }
    } catch (err: any) {
      if (!controller.signal.aborted) {
        setResult(null); setApplied(null);
        setError(err?.response?.data?.message || 'Không tải được nhật ký. Vui lòng thử lại.');
      }
    } finally { if (!controller.signal.aborted) setLoading(false); }
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!from || !to || !Number.isFinite(new Date(from).getTime()) || !Number.isFinite(new Date(to).getTime()) || new Date(from) > new Date(to)) {
      setError('Nhập đủ từ ngày giờ và đến ngày giờ; thời điểm bắt đầu không được sau thời điểm kết thúc.'); return;
    }
    void load({ from: new Date(from).toISOString(), to: new Date(to).toISOString(), actor: actor.trim(), action: action.trim() }, 1);
  };
  const download = async () => {
    if (!applied) return;
    setExporting(true); setError('');
    try {
      const blob = await downloadAudit(applied);
      const url = URL.createObjectURL(blob), link = document.createElement('a');
      link.href = url; link.download = 'nhat-ky-hoat-dong.csv'; link.click(); URL.revokeObjectURL(url);
    } catch { setError('Không tải được file nhật ký. Vui lòng thử lại.'); }
    finally { setExporting(false); }
  };
  const columns: Column<AuditRow>[] = [
    { key: 'createdAt', title: 'Ngày giờ', width: '165px', render: row => <span className="text-xs">{time(row.createdAt)}</span> },
    { key: 'actor', title: 'Người thực hiện', render: row => <div className="text-xs"><b>{row.actor.fullName}</b><div className="text-slate-500">{row.actor.username}</div></div> },
    { key: 'action', title: 'Thao tác', render: row => <span className="text-xs font-semibold">{actions[row.action] || row.action}</span> },
    { key: 'reason', title: 'Nội dung', render: row => <div className="text-xs break-all"><b>{entities[row.entityType] || row.entityType}{row.entityId ? ` #${row.entityId}` : ''}</b><p className="text-slate-500 mt-1">{row.reason || row.action}</p></div> },
    { key: 'actions', title: 'Chi tiết', width: '85px', render: row => <Button variant="ghost" size="sm" onClick={() => setDetail(row)}>Xem</Button> },
  ];
  const inputClass = 'mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm';
  return <div className="space-y-5">
    <h1 className="sr-only">Nhật ký hoạt động</h1>
    <form onSubmit={submit}>
    <ListToolbar
    search={<>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-700">Từ ngày giờ<input aria-label="Từ ngày giờ" type="datetime-local" step="1" required className={inputClass} value={from} onChange={e => { reset(); setFrom(e.target.value); }} /></label><label className="text-xs font-semibold text-slate-700">Đến ngày giờ<input aria-label="Đến ngày giờ" type="datetime-local" step="1" required className={inputClass} value={to} onChange={e => { reset(); setTo(e.target.value); }} /></label></div>
    </>}
    filters={<>
      <label className="text-xs font-semibold text-slate-700">Người thực hiện<input aria-label="Người thực hiện" maxLength={100} className={inputClass} placeholder="Họ tên hoặc tên đăng nhập" value={actor} onChange={e => { reset(); setActor(e.target.value); }} /></label>
      <label className="text-xs font-semibold text-slate-700">Thao tác / nội dung<input aria-label="Thao tác / nội dung" maxLength={100} className={inputClass} placeholder="CREATE, PATCH, END hoặc nội dung" value={action} onChange={e => { reset(); setAction(e.target.value); }} /></label>
    </>}
    actions={<>
      <Button type="submit" disabled={loading} icon={<Search size={16} />}>{loading ? 'Đang tải...' : 'Xem nhật ký'}</Button>
      <Button variant="outline" icon={<Download size={16} />} disabled={!applied || loading || exporting || !result?.pagination.total} onClick={download}>{exporting ? 'Đang tải...' : 'Tải nhật ký CSV'}</Button>
    </>}
  ><span className="text-xs text-slate-500">Chỉ tải dữ liệu khi nhập khoảng thời gian và bấm Xem nhật ký.</span></ListToolbar>
    </form>
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {result ? <DataTable columns={columns} data={result.items} title={`${result.pagination.total.toLocaleString('vi-VN')} bản ghi`} subtitle={applied ? `${time(applied.from)} → ${time(applied.to)}` : ''} serverSide sortDirection={sortDirection} onSortDirectionChange={value => { setSortDirection(value); if (applied) void load(applied, 1, pageSize, value); }} pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); if (applied) void load(applied, 1, size); }} controlledPage={result.pagination.page} totalItems={result.pagination.total} onPageChange={page => { if (applied && !loading) void load(applied, page); }} isLoading={loading} showSearch={false} showExport={false} useGlobalFilters={false} onRowClick={setDetail} /> :
      <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-14 text-center text-slate-500"><History className="mx-auto mb-3 text-emerald-600" size={32} /><p>{loading ? 'Đang tải nhật ký...' : 'Chọn từ ngày giờ đến ngày giờ để xem nhật ký.'}</p></div>}
    {detail && <Modal isOpen onClose={() => setDetail(null)} title={`Nhật ký #${detail.id}`} subtitle={time(detail.createdAt)} size="md"><div className="space-y-4"><DetailSection title="Thông tin thao tác" columns={2}><DetailField label="Người thực hiện" value={`${detail.actor.fullName} (${detail.actor.username})`} /><DetailField label="Thời gian" value={time(detail.createdAt)} /><DetailField label="Thao tác" value={`${actions[detail.action] || detail.action} (${detail.action})`} /><DetailField label="Đối tượng" value={`${entities[detail.entityType] || detail.entityType}${detail.entityId ? ` #${detail.entityId}` : ''}`} mono /></DetailSection><DetailSection title="Nội dung / kết quả" columns={2}><DetailField label="Chi tiết ghi nhận" value={detail.reason || 'Không có nội dung bổ sung.'} className="sm:col-span-2" /></DetailSection></div></Modal>}
  </div>;
}
