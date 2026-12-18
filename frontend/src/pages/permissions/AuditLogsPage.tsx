import { ListToolbar } from '../../components/filters/ListToolbar';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, History, RotateCcw, Search } from 'lucide-react';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { SelectText } from '../../components/common/SelectText';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { AuditFilter, AuditPage, AuditRecoveryPreview, AuditRow, auditEventLabels, downloadAudit, getAudit, previewAuditRecovery, restoreAuditAction } from '../../api/auditApi';
import { apiErrorMessage } from '../../api/apiError';

const actions: Record<string, string> = {
  ...auditEventLabels, CREATE: 'Tạo mới', END: 'Ngưng phân công', REPLACE: 'Thay thế',
  UPDATE: 'Cập nhật', APPROVE: 'Phê duyệt', CANCEL: 'Hủy',
};
const entities: Record<string, string> = {
  HTTP_REQUEST: 'Thao tác hệ thống', EMPLOYEE_RECORD: 'Hồ sơ nhân viên', MANAGEMENT_UNIT_MANAGER_ASSIGNMENT: 'Phân công nhân sự',
  FLEET_TRANSFER: 'Điều chuyển / mượn xe', VEHICLE: 'Xe/MMTB', MAINTENANCE: 'Bảo dưỡng',
  REPAIR: 'Sửa chữa', WORK_ORDER: 'Công việc', DISPATCH_ORDER: 'Lệnh điều xe',
  PRODUCTION_PLAN: 'Kế hoạch', TRANSPORT_ORDER: 'Vận chuyển', VEHICLE_DRIVER_ASSIGNMENT: 'Phân công lái xe',
};
const timeZone = 'Asia/Ho_Chi_Minh';
const time = (value: string) => new Date(value).toLocaleString('vi-VN', { timeZone });
const localDay = () => new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format();
const operation = (row: AuditRow) => row.activity?.operation || actions[row.action] || row.action;

function target(row: AuditRow) {
  const resource = row.activity?.resource || (!row.activity ? entities[row.entityType] || row.entityType : undefined);
  const id = row.entityId ?? row.activity?.reference;
  return [resource, id ? '#' + id : undefined].filter(Boolean).join(' ');
}

function Outcome({ row }: { row: AuditRow }) {
  const status = row.activity?.status;
  if (!status || !row.activity?.outcome) return <span className="text-slate-500">Đã ghi nhận</span>;
  const tone = status < 400 ? 'bg-emerald-50 text-emerald-800' : status >= 500 ? 'bg-red-50 text-red-800' : 'bg-amber-50 text-amber-900';
  return <span className={'inline-flex rounded-full px-2 py-1 text-xs font-semibold ' + tone}>{row.activity.outcome}</span>;
}

import { canUseScreen, usePermissions } from '../../store/usePermissions';

export function AuditLogsPage() {
  const canExport = usePermissions(() => canUseScreen('menuAdminAudit', 'export'));
  const canRestore = usePermissions(() => canUseScreen('menuAdminAudit', 'restore'));
  const [from, setFrom] = useState(() => localDay() + 'T00:00:00'), [to, setTo] = useState(() => localDay() + 'T23:59:59');
  const [actor, setActor] = useState(''), [action, setAction] = useState('');
  const [eventFilter, setEventFilter] = useState<AuditFilter['event']>();
  const [applied, setApplied] = useState<AuditFilter | null>(null);
  const [result, setResult] = useState<AuditPage | null>(null);
  const [loading, setLoading] = useState(false), [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<AuditRow | null>(null);
  const [preview, setPreview] = useState<AuditRecoveryPreview | null>(null);
  const [checking, setChecking] = useState(false), [restoring, setRestoring] = useState(false);
  const [recoveryError, setRecoveryError] = useState(''), [reason, setReason] = useState('');
  const [restored, setRestored] = useState<{ id: number; path: string } | null>(null);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [pageSize, setPageSize] = useState(30);
  const request = useRef<AbortController | null>(null);
  const recoveryRequest = useRef<AbortController | null>(null);
  useEffect(() => () => { request.current?.abort(); recoveryRequest.current?.abort(); }, []);

  const openDetail = (row: AuditRow | null) => {
    if (restoring) return;
    recoveryRequest.current?.abort();
    setPreview(null); setChecking(false); setRecoveryError(''); setReason(''); setDetail(row);
  };

  const checkRecovery = async () => {
    if (!detail || checking) return;
    const controller = new AbortController(); recoveryRequest.current = controller;
    setChecking(true); setRecoveryError(''); setPreview(null);
    try {
      const data = await previewAuditRecovery(detail.id, controller.signal);
      if (!controller.signal.aborted) setPreview(data);
    } catch (cause) {
      if (!controller.signal.aborted) setRecoveryError(apiErrorMessage(cause));
    } finally { if (!controller.signal.aborted) setChecking(false); }
  };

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
    const start = new Date(from + '+07:00'), end = new Date(to + '+07:00');
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || start > end) {
      setError('Nhập đủ từ ngày giờ và đến ngày giờ. Thời điểm bắt đầu không được sau thời điểm kết thúc.');
      return;
    }
    void load({ from: start.toISOString(), to: end.toISOString(), actor: actor.trim(), action: action.trim(), event: eventFilter }, 1);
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

  const confirmRecovery = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!detail || !preview || !reason.trim() || restoring) return;
    setRestoring(true); setRecoveryError(''); setRestored(null);
    try {
      const completed = await restoreAuditAction(detail.id, reason.trim());
      setRestored(completed); setDetail(null); setPreview(null);
      if (applied) void load(applied, result?.pagination.page ?? 1);
    } catch (cause) { setRecoveryError(apiErrorMessage(cause)); }
    finally { setRestoring(false); }
  };
  const columns: Column<AuditRow>[] = [
    { key: 'createdAt', title: 'Ngày giờ', width: '165px', render: row => <span className="text-xs">{time(row.createdAt)}</span> },
    { key: 'actor', title: 'Người thực hiện', render: row => <div className="text-xs"><b>{row.actor.fullName}</b><div className="text-slate-500">{row.actor.username}</div></div> },
    { key: 'action', title: 'Thao tác', render: row => <span className="text-xs font-semibold">{operation(row)}</span> },
    { key: 'location', title: 'Màn hình / Đối tượng', render: row => {
      const place = row.activity?.screenName, resource = target(row);
      return <div className="break-words text-xs"><strong>{place || resource || '—'}</strong>
        {place && resource && <p className="mt-1 text-slate-500">{resource}</p>}
      </div>;
    } },
    { key: 'outcome', title: 'Kết quả', render: row => <Outcome row={row} /> },
    { key: 'actions', title: 'Chi tiết', width: '85px', render: row => <Button variant="ghost" size="sm" onClick={event => { event.stopPropagation(); openDetail(row); }}>Xem</Button> },
  ];
  const inputClass = 'mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm';
  const editPath = detail && (detail.recoveryPath || detail.activity?.screenPath || (detail.entityType === 'EMPLOYEE_RECORD' ? '/danh-muc/nhan-vien' : undefined));
  return <div className="space-y-5">
    <h1 className="sr-only">Nhật ký hoạt động</h1>
    <form onSubmit={submit}>
    <ListToolbar
    search={<>
      <div className="grid min-w-0 gap-3 sm:grid-cols-2"><label className="text-xs font-semibold text-slate-700">Từ ngày giờ<input aria-label="Từ ngày giờ" type="datetime-local" step="1" required className={inputClass} value={from} onChange={e => { reset(); setFrom(e.target.value); }} /></label><label className="text-xs font-semibold text-slate-700">Đến ngày giờ<input aria-label="Đến ngày giờ" type="datetime-local" step="1" required className={inputClass} value={to} onChange={e => { reset(); setTo(e.target.value); }} /></label></div>
    </>}
    filters={<>
      <label className="text-xs font-semibold text-slate-700">Người thực hiện<input aria-label="Người thực hiện" maxLength={100} className={inputClass} placeholder="Họ tên hoặc tên đăng nhập" value={actor} onChange={e => { reset(); setActor(e.target.value); }} /></label>
      <label className="text-xs font-semibold text-slate-700">Loại thao tác
        <SelectText aria-label="Loại thao tác" className="mt-1 w-full" value={eventFilter || ''} onChange={value => { reset(); setEventFilter((value || undefined) as AuditFilter['event']); }}>
          <option value="">Tất cả thao tác</option>
          {Object.entries(auditEventLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </SelectText>
      </label>
      <label className="text-xs font-semibold text-slate-700">Từ khóa<input aria-label="Từ khóa" maxLength={100} className={inputClass} placeholder="Màn hình, đối tượng hoặc thao tác" value={action} onChange={e => { reset(); setAction(e.target.value); }} /></label>
    </>}
    actions={<>
      <Button type="submit" disabled={loading} icon={<Search size={16} />}>{loading ? 'Đang tải...' : 'Xem nhật ký'}</Button>
      {canExport && <Button variant="outline" icon={<Download size={16} />} disabled={!applied || loading || exporting || !result?.pagination.total} onClick={download}>{exporting ? 'Đang tải...' : 'Tải nhật ký CSV'}</Button>}
    </>}
  ><span className="text-xs text-slate-500">Thời gian hiển thị theo giờ Việt Nam (UTC+7).</span></ListToolbar>
    </form>
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {restored && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">Đã khôi phục. Lượt khôi phục được ghi ở nhật ký #{restored.id}. <Link className="font-semibold underline" to={restored.path}>Mở hồ sơ liên quan</Link></p>}
    {result ? <DataTable columns={columns} data={result.items} title={`${result.pagination.total.toLocaleString('vi-VN')} bản ghi`} subtitle={applied ? `${time(applied.from)} → ${time(applied.to)}` : ''} serverSide sortDirection={sortDirection} onSortDirectionChange={value => { setSortDirection(value); if (applied) void load(applied, 1, pageSize, value); }} pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); if (applied) void load(applied, 1, size); }} controlledPage={result.pagination.page} totalItems={result.pagination.total} onPageChange={page => { if (applied && !loading) void load(applied, page); }} isLoading={loading} showSearch={false} showExport={false} useGlobalFilters={false} onRowClick={openDetail} /> :
      <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-14 text-center text-slate-500"><History className="mx-auto mb-3 text-emerald-600" size={32} /><p>{loading ? 'Đang tải nhật ký...' : 'Bấm Xem nhật ký để tải các thao tác trong khoảng giờ đã chọn.'}</p></div>}
    {detail && <Modal isOpen onClose={() => openDetail(null)} title={operation(detail)} subtitle={time(detail.createdAt)} size="md">
      <div className="space-y-4">
        <DetailSection title="Thông tin thao tác" columns={2}>
          <DetailField label="Người thực hiện" value={detail.actor.fullName || detail.actor.username} />
          <DetailField label="Tên đăng nhập" value={detail.actor.username} />
          {detail.activity?.groupCode && <DetailField label="Nhóm quyền khi thực hiện" value={detail.activity.groupCode} />}
          {detail.activity?.screenName && <DetailField label="Màn hình" value={detail.activity.screenName} />}
          {target(detail) && <DetailField label="Đối tượng" value={target(detail)} />}
          <DetailField label="Kết quả" badge={<Outcome row={detail} />} />
        </DetailSection>
        {(!detail.activity || detail.action !== 'SCREEN_VIEW' && !detail.activity.method) && detail.reason &&
          <DetailSection title="Nội dung ghi nhận" columns={2}>
            <DetailField label="Ghi chú" value={detail.reason} className="sm:col-span-2" />
          </DetailSection>
        }
        {detail.action !== 'SCREEN_VIEW' && <div className="flex flex-wrap items-center gap-3">
          {canRestore && detail.recoveryPath && !preview && <Button variant="outline" disabled={checking} icon={<RotateCcw size={16} />} onClick={() => void checkRecovery()}>{checking ? 'Đang kiểm tra…' : 'Kiểm tra khôi phục'}</Button>}
          {editPath && <a className="font-semibold text-teal-800 underline" href={editPath}>Mở màn hình nghiệp vụ</a>}
        </div>}
        {canRestore && preview && <form onSubmit={confirmRecovery} className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
          <h4 className="font-semibold text-slate-800">{preview.title}</h4>
          <p className="text-sm text-slate-600">{preview.target}</p>
          {preview.changes.map(field => <div key={field.label} className="grid grid-cols-2 gap-2 border-t border-slate-200 pt-2">
            <strong className="col-span-2 text-slate-700">{field.label}</strong>
            <DetailField label="Hiện tại" value={field.current || '—'} />
            <DetailField label="Sau khi khôi phục" value={field.restored || '—'} />
          </div>)}
          {preview.notice && <p className="text-sm text-slate-600">{preview.notice}</p>}
          <label className="block text-xs font-semibold text-slate-700">Lý do khôi phục
            <textarea className={inputClass} value={reason} maxLength={300} required rows={2} onChange={event => setReason(event.target.value)} />
          </label>
          <div className="flex justify-end"><Button type="submit" disabled={restoring || !reason.trim()}>{restoring ? 'Đang khôi phục…' : 'Xác nhận khôi phục'}</Button></div>
        </form>}
        {recoveryError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{recoveryError}</p>}
        <details className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
          <summary className="cursor-pointer font-semibold text-slate-700">Thông tin kỹ thuật</summary>
          <div className="mt-2 grid gap-x-4 sm:grid-cols-2">
            <DetailField label="Mã nhật ký" value={'#' + detail.id} />
            {detail.activity?.method && <DetailField label="Yêu cầu API" value={[detail.activity.method, detail.activity.path].filter(Boolean).join(' ')} />}
            {detail.activity?.screenPath && <DetailField label="Đường dẫn màn hình" value={detail.activity.screenPath} />}
            {detail.activity?.method && detail.activity.status !== undefined && <DetailField label="Mã phản hồi" value={'HTTP ' + detail.activity.status} />}
            {detail.activity?.durationMs !== undefined && <DetailField label="Thời gian xử lý" value={detail.activity.durationMs + ' ms'} />}
          </div>
        </details>
      </div>
    </Modal>}
  </div>;
}
