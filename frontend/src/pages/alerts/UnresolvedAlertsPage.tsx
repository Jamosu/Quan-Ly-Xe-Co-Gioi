import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ArrowRightLeft, ClipboardList, Clock3, Eye, Truck, Wrench } from 'lucide-react';
import { apiClient } from '../../api/client';
import { apiErrorMessage } from '../../api/apiError';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { SelectText } from '../../components/common/SelectText';
import { DataTable, type Column } from '../../components/data-display/DataTable';
import { ListToolbar } from '../../components/filters/ListToolbar';
import { useWorkflowAlerts } from '../../hooks/useWorkflowAlerts';
import { AlertItem, useAppStore } from '../../store/useAppStore';
import { canUsePath, canUseScreen } from '../../store/usePermissions';
import { ALERT_CATEGORY_LABELS, ALERT_PURPOSE_LABELS, alertPurpose, compareOperationalAlerts, resolveAlertTarget } from '../../utils/alertNavigation';

const sections = [
  { id: 'MAINTENANCE', title: 'Bảo dưỡng', icon: Wrench, color: 'bg-amber-50 text-amber-800' },
  { id: 'DIARY', title: 'Nhật ký', icon: ClipboardList, color: 'bg-sky-50 text-sky-800' },
  { id: 'BORROWING', title: 'Mượn–trả', icon: ArrowRightLeft, color: 'bg-violet-50 text-violet-800' },
  { id: 'DISPATCH', title: 'Điều xe', icon: Truck, color: 'bg-emerald-50 text-emerald-800' },
] as const;

type Section = typeof sections[number]['id'];
type ReadState = 'ALL' | 'UNREAD' | 'READ';
interface AlertPage {
  items: AlertItem[];
  summary: { unread: number; byPurpose?: Record<string, number> };
  pagination: { total: number };
}
const unwrap = <T,>(response: { data: { data?: T } & Partial<T> }) => (response.data.data ?? response.data) as T;
const equipment = (row: AlertItem) => row.vehicle?.plate || row.vehicle?.code || row.implement?.code || '—';
const dateTime = (value: string | Date) => new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
const selectClass = 'min-h-11 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold';
const tableClass = '[&_thead]:text-xs [&_tbody_td]:text-sm [&_tbody_td]:leading-relaxed sm:[&_tbody_td]:py-3';

export function UnresolvedAlertsPage() {
  const scope = useAppStore(state => `${state.selectedKLH}:${state.selectedRegion}:${state.selectedManagementUnit}`);
  const markAlertRead = useAppStore(state => state.markAlertRead);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [section, setSection] = useState<Section | ''>('');
  const [snapshot, setSnapshot] = useState<{ scope: string; list: AlertPage }>();
  const list = snapshot?.scope === scope ? snapshot.list : undefined;
  const [listError, setListError] = useState('');
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [readState, setReadState] = useState<ReadState>('ALL');
  const [severity, setSeverity] = useState('');
  const [category, setCategory] = useState('');
  const [selected, setSelected] = useState<AlertItem | null>(null);
  const [reason, setReason] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const { items: workflow, errors: sourceErrors, loading: loadingWorkflow, markSeen } = useWorkflowAlerts();
  const canEdit = canUseScreen('alerts', 'edit');

  const purpose = section === 'BORROWING' ? undefined : section || undefined;
  const refresh = () => window.dispatchEvent(new Event('thaco_alerts_refresh'));
  useEffect(() => {
    const onRefresh = (event: Event) => {
      if ((event as CustomEvent)?.detail?.scopeChanged) setPage(1);
      setRevision(value => value + 1);
    };
    window.addEventListener('thaco_alerts_refresh', onRefresh);
    window.addEventListener('thaco_refresh_current_page', onRefresh);
    const timer = window.setInterval(() => setRevision(value => value + 1), 30_000);
    return () => {
      window.removeEventListener('thaco_alerts_refresh', onRefresh);
      window.removeEventListener('thaco_refresh_current_page', onRefresh);
      window.clearInterval(timer);
    };
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => { setPage(1); setQuery(search.trim()); }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setListError('');
    apiClient.get('/alerts', { params: { page, limit, sortDirection, purpose, category: section ? undefined : category || undefined, readState, severity: severity || undefined, search: query || undefined, overview: '1' }, signal: controller.signal })
      .then(response => {
        if (controller.signal.aborted) return;
        const result = unwrap<AlertPage>(response);
        setSnapshot({ scope, list: result });
        if (page > 1 && result.pagination.total <= (page - 1) * limit) setPage(Math.max(1, Math.ceil(result.pagination.total / limit)));
      }).catch(error => {
        if (!controller.signal.aborted) { setSnapshot(undefined); setListError(apiErrorMessage(error)); }
      }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [scope, revision, page, limit, sortDirection, section, purpose, category, readState, severity, query]);

  const showDetails = useCallback(async (alert: AlertItem) => {
    setSelected(alert);
    setReason(alert.handlingReason || '');
    setActionError('');
    if (alert.isRead) return;
    try {
      const receipt = unwrap<{ readAt?: string }>(await apiClient.patch(`/alerts/${alert.id}/read`));
      markAlertRead(alert.id, receipt.readAt);
      setSelected(current => current?.id === alert.id ? { ...current, isRead: true, readAt: receipt.readAt } : current);
      window.dispatchEvent(new Event('thaco_alerts_refresh'));
    } catch (error) { setActionError(apiErrorMessage(error)); }
  }, [markAlertRead]);
  const alertId = params.get('alertId');
  useEffect(() => {
    if (!alertId || !/^\d+$/.test(alertId)) return;
    const controller = new AbortController();
    apiClient.get('/alerts', { params: { id: alertId, limit: 1 }, signal: controller.signal })
      .then(response => {
        if (controller.signal.aborted) return;
        const alert = unwrap<AlertPage>(response).items[0];
        if (alert) void showDetails(alert);
        else setActionError('Cảnh báo này không còn trong danh sách đang mở hoặc ngoài phạm vi hiện tại.');
      }).catch(error => { if (!controller.signal.aborted) setActionError(apiErrorMessage(error)); });
    return () => controller.abort();
  }, [alertId, scope, showDetails]);

  const closeDetails = () => {
    if (busy) return;
    setSelected(null); setReason(''); setActionError('');
    if (alertId) setParams(previous => { const next = new URLSearchParams(previous); next.delete('alertId'); return next; }, { replace: true });
  };
  const changeStatus = async (status: 'IN_PROGRESS' | 'RESOLVED' | 'DISMISSED') => {
    if (!selected || busy || !canEdit || status !== 'IN_PROGRESS' && !reason.trim()) return;
    setBusy(true); setActionError('');
    try {
      await apiClient.patch(`/alerts/${selected.id}/status`, { status, reason: reason.trim() || undefined });
      closeDetails(); refresh();
    } catch (error) { setActionError(apiErrorMessage(error)); }
    finally { setBusy(false); }
  };
  const markAll = async () => {
    if (busy) return;
    setBusy(true); setActionError('');
    try {
      await apiClient.post('/alerts/read-all', null, { params: { purpose, category: section ? undefined : category || undefined, severity: severity || undefined, search: query || undefined } });
      refresh();
    } catch (error) { setActionError(apiErrorMessage(error)); }
    finally { setBusy(false); }
  };

  const targetFor = (row: AlertItem) => {
    const path = resolveAlertTarget(row);
    return !path.startsWith('/canh-bao/chua-xu-ly?alertId=') && canUsePath(path) ? path : undefined;
  };
  const goTo = (row: AlertItem, task: boolean) => {
    const path = targetFor(row);
    if (!path) return;
    if (task) void markSeen(row).catch(() => {});
    else if (!row.isRead) void apiClient.patch(`/alerts/${row.id}/read`).then(response => {
      markAlertRead(row.id, unwrap<{ readAt?: string }>(response).readAt); refresh();
    }).catch(() => {});
    navigate(path);
  };

  const workflowRows = workflow
    .filter(row => ['DIARY', 'BORROWING', 'EXPLANATION'].includes(alertPurpose(row)))
    .filter(row => section ? alertPurpose(row) === section : !category || row.category === category)
    .filter(row => (!query || `${row.title} ${row.message} ${row.unit || ''}`.toLocaleLowerCase('vi').includes(query.toLocaleLowerCase('vi')))
      && (!severity || row.severity === severity))
    .sort(compareOperationalAlerts);
  const commonColumns: Column<AlertItem>[] = [
    { key: 'title', title: 'Nội dung', width: '44%', render: row => <div className="min-w-0"><strong className="block text-slate-900">{row.title}</strong><span className="block text-slate-600">{row.message}</span></div> },
    { key: 'unit', title: 'Đơn vị', width: '18%', render: row => row.unit || '—' },
    { key: 'purpose', title: 'Nghiệp vụ', render: row => ALERT_PURPOSE_LABELS[alertPurpose(row)] },
    { key: 'severity', title: 'Mức độ', render: row => row.severity === 'CRITICAL' ? <Badge variant="red" dot>Khẩn cấp</Badge> : row.severity === 'WARNING' ? <Badge variant="amber" dot>Cảnh báo</Badge> : <Badge variant="blue">Thông tin</Badge> },
    { key: 'vehicle', title: 'Xe/MMTB', render: row => equipment(row) },
    { key: 'createdAt', title: 'Phát sinh', render: row => dateTime(row.occurredAt || row.createdAt) },
  ];
  const linkAction = (row: AlertItem, task: boolean) => targetFor(row) && <Button type="button" variant="outline" size="sm" icon={<ArrowRight size={16} />}
    aria-label={alertPurpose(row) === 'DISPATCH' ? 'Mở báo cáo điều xe' : 'Đi tới xử lý'} onClick={() => goTo(row, task)} />;
  const columns: Column<AlertItem>[] = [...commonColumns,
    { key: 'isRead', title: 'Lượt xem', render: row => row.isRead ? <Badge variant="gray">Đã xem</Badge> : <Badge variant="blue" dot>Chưa xem</Badge> },
    { key: 'status', title: 'Xử lý', render: row => row.status === 'IN_PROGRESS' ? <Badge variant="amber">Đang xử lý</Badge> : <Badge variant="gray">Đang mở</Badge> },
    { key: 'actions', title: 'Tác vụ', width: '112px', render: row => <><Button type="button" variant="outline" size="sm" icon={<Eye size={16} />} aria-label="Xem chi tiết" onClick={() => void showDetails(row)} />{linkAction(row, false)}</> },
  ];
  const showWorkflow = section !== 'MAINTENANCE' && section !== 'DISPATCH';
  const showAlerts = section !== 'BORROWING';

  return <div className="min-w-0 space-y-4 pb-6">
    <h1 className="sr-only">Cảnh báo chưa xử lý</h1>
    <div aria-label="Lọc theo nghiệp vụ" className="grid grid-cols-2 gap-2 md:grid-cols-4 sm:gap-3">
      {sections.map(({ id, title, icon: Icon, color }) => {
        const stored = id === 'BORROWING' ? 0 : list?.summary.byPurpose?.[id] || 0;
        const derived = workflow.filter(row => alertPurpose(row) === id).length;
        const missing = id !== 'BORROWING' && !list || id === 'BORROWING' && (loadingWorkflow || sourceErrors.includes('Mượn–trả')) ||
          id === 'DIARY' && (loadingWorkflow || sourceErrors.some(name => name.includes('nhật ký') || name.includes('Nhật ký')));
        return <button key={id} type="button" aria-pressed={section === id} aria-label={title} onClick={() => { setSection(section === id ? '' : id); setPage(1); }}
          className={`flex min-w-0 items-start gap-2.5 rounded-2xl border bg-white p-3 text-left shadow-2xs transition-colors sm:p-4 ${section === id ? 'border-emerald-600 ring-1 ring-emerald-600' : 'border-slate-200 hover:border-slate-400'}`}>
          <span className={`flex size-8 shrink-0 items-center justify-center rounded-lg sm:size-10 ${color}`}><Icon size={19} aria-hidden="true" /></span>
          <span className="min-w-0"><span className="block text-sm font-semibold text-slate-700">{title}</span><span className="mt-0.5 block text-xl font-bold tabular-nums text-slate-900 sm:text-2xl">{missing ? '—' : (stored + derived).toLocaleString('vi-VN')}</span></span>
        </button>;
      })}
    </div>

    <ListToolbar activeCount={Number(showAlerts && readState !== 'ALL') + Number(!!severity) + Number(!section && !!category)}
      search={<label className="relative block"><span className="sr-only">Tìm cảnh báo</span><input type="search" aria-label="Tìm cảnh báo"
        placeholder="Tìm theo nội dung, mã xe hoặc phiếu…" value={search} onChange={event => setSearch(event.target.value)} className="h-11 w-full rounded-xl border border-slate-200 px-3 text-base outline-none focus:border-emerald-600 sm:text-sm" /></label>}
      filters={<>
        {showAlerts && <label className="text-sm font-semibold">Trạng thái xem<SelectText aria-label="Lọc trạng thái xem" className={selectClass} value={readState}
          onChange={value => { setReadState(value as ReadState); setPage(1); }}>
          <option value="ALL">Tất cả trạng thái xem</option><option value="UNREAD">Chưa xem</option><option value="READ">Đã xem</option>
        </SelectText></label>}
        {!section && <label className="text-sm font-semibold">Phân hệ<SelectText aria-label="Lọc phân hệ cảnh báo" className={selectClass} value={category}
          onChange={value => { setCategory(value); setPage(1); }}>
          <option value="">Tất cả phân hệ</option>{Object.entries(ALERT_CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </SelectText></label>}
        <label className="text-sm font-semibold">Mức độ<SelectText aria-label="Lọc mức độ" className={selectClass} value={severity}
          onChange={value => { setSeverity(value); setPage(1); }}>
          <option value="">Tất cả mức độ</option><option value="CRITICAL">Khẩn cấp</option><option value="WARNING">Cảnh báo</option><option value="INFO">Thông tin</option>
        </SelectText></label>
      </>}
      actions={<>
        {section && <Button type="button" variant="outline" onClick={() => { setSection(''); setPage(1); }}>Tất cả nghiệp vụ</Button>}
        {showAlerts && readState !== 'READ' && <Button type="button" variant="outline" disabled={loading || busy || !list?.summary.unread} onClick={() => void markAll()}>Đánh dấu tất cả đã xem</Button>}
      </>}
    />
    {listError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">Không tải được cảnh báo. {listError}</p>}
    {sourceErrors.length > 0 && <p role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Chưa tải được {sourceErrors.join(', ')}.</p>}
    {actionError && !selected && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{actionError}</p>}
    {showWorkflow && (!!section || workflowRows.length > 0) && <section className="space-y-2" aria-label="Việc cần xử lý">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-800"><Clock3 size={16} aria-hidden="true" />Việc cần xử lý</h2>
      <DataTable title="Việc cần xử lý" data={workflowRows} isLoading={loadingWorkflow} pageSize={section ? 15 : 5} useGlobalFilters={false} showSearch={false} showExport={false}
        tableClassName={tableClass} primaryColumns={['title', 'unit', 'purpose', 'actions']} columns={[
          ...commonColumns.filter(column => column.key !== 'vehicle'),
          { key: 'actions', title: 'Tác vụ', width: '80px', render: row => linkAction(row, true) },
        ]} />
    </section>}
    {showAlerts && <section className="space-y-2" aria-label="Cảnh báo đang mở">
      <h2 className="text-sm font-semibold text-slate-800">Cảnh báo đang mở</h2>
      <DataTable title="Cảnh báo đang mở" data={list?.items || []} columns={columns} isLoading={loading}
        primaryColumns={['title', 'unit', 'severity', 'status', 'actions']} tableClassName={tableClass} showSearch={false} useGlobalFilters={false}
        showExport={canUseScreen('alerts', 'export')} exportLabel="Xuất trang hiện tại"
        serverSide controlledPage={page} totalItems={list?.pagination.total || 0} pageSize={limit}
        onPageChange={setPage} onPageSizeChange={size => { setLimit(Math.min(size, 100)); setPage(1); }}
        sortDirection={sortDirection} onSortDirectionChange={setSortDirection} />
    </section>}

    {selected && <Modal isOpen onClose={closeDetails} title={selected.title} subtitle={ALERT_PURPOSE_LABELS[alertPurpose(selected)]} size="lg" hideFooter>
      <div className="space-y-4 text-sm text-slate-700">
        <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-3 text-slate-900">
          <p className="font-semibold">{selected.message}</p>
        </div>
        <DetailSection title="Chi tiết cảnh báo" columns={2}>
          <DetailField label="Thời gian ghi nhận" value={dateTime(selected.occurredAt || selected.createdAt)} />
          <DetailField label="Xe / MMTB" value={equipment(selected)} />
          <DetailField label="Đơn vị" value={selected.unit || '—'} />
          <DetailField label="Vị trí" value={selected.location || '—'} />
        </DetailSection>
        {actionError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-800">{actionError}</p>}
        {canEdit && selected.alertType !== 'RENTAL_EXPIRED' && <label className="block text-xs font-semibold text-slate-700">Lý do / kết luận
          <textarea value={reason} aria-label="Lý do xử lý cảnh báo" onChange={event => setReason(event.target.value)} rows={3}
            placeholder="Bắt buộc khi hoàn tất hoặc bỏ qua" className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm font-normal focus:border-emerald-500 focus:outline-none" />
        </label>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200/80 pt-3">
          <Button variant="outline" disabled={busy} onClick={closeDetails}>Đóng</Button>
          {targetFor(selected) && <Button variant="outline" onClick={() => goTo(selected, false)}>{alertPurpose(selected) === 'DISPATCH' ? 'Mở báo cáo điều xe' : 'Đi tới xử lý'}</Button>}
          {canEdit && selected.status !== 'IN_PROGRESS' && <Button variant="outline" disabled={busy} onClick={() => void changeStatus('IN_PROGRESS')}>Bắt đầu xử lý</Button>}
          {canEdit && selected.alertType === 'RENTAL_EXPIRED' && targetFor(selected) && <>
            <Button onClick={() => navigate(`${targetFor(selected)}&rentalAction=renew`)}>Gia hạn</Button>
            <Button variant="outline" onClick={() => navigate(`${targetFor(selected)}&rentalAction=pause`)}>Tạm dừng thuê</Button>
          </>}
          {canEdit && selected.alertType !== 'RENTAL_EXPIRED' && <>
            <Button variant="outline" disabled={busy || !reason.trim()} onClick={() => void changeStatus('DISMISSED')}>Bỏ qua</Button>
            <Button disabled={busy || !reason.trim()} onClick={() => void changeStatus('RESOLVED')}>Hoàn tất xử lý</Button>
          </>}
        </div>
      </div>
    </Modal>}
  </div>;
}
