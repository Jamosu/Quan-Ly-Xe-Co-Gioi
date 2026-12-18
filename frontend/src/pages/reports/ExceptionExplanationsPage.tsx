import { ArrowLeft, ClipboardCheck, Clock3, ExternalLink, FileText, MessageSquare, PenLine, Send } from 'lucide-react';
import { ListKanbanSwitch } from '../../components/data-display/ListKanbanSwitch';
import { ListToolbar } from '../../components/filters/ListToolbar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { exceptionExplanationsApi as api, Explanation, ExplanationContent, ExplanationDecision, ExplanationSummary, EXPLANATION_STATES } from '../../api/exceptionExplanationsApi';
import { INSPECTION_CLASSIFICATIONS } from '../../api/fieldInspectionsApi';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUsePath, canUseScreen, usePermissions } from '../../store/usePermissions';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { SortDirection } from '../../components/data-display/TableSortToggle';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { SelectText } from '../../components/common/SelectText';
import { FleetDocuments } from '../../components/fleet/FleetDocuments';
import { FleetFileInput, fleetDocumentLinkError } from '../../components/fleet/FleetFileInput';
import { ExplanationKanban } from '../../components/fleet/ExplanationKanban';
import { OverdueDiarySources } from '../../components/fleet/OverdueDiarySources';
import { splitDocumentLinks } from '../../utils/documentLinks';

const input = 'mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base';
const date = (value?: string | null) => value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok' }) : '—';
const sourceStates: Record<string, string> = { OPEN: 'Đang mở', CLOSED: 'Hoàn thành', RESOLVED: 'Đã hết ngoại lệ', DISMISSED: 'Đã bỏ qua', ACKNOWLEDGED: 'Đã ghi nhận' };
const eventNames: Record<string, string> = { CREATE: 'Lập yêu cầu', GROUP: 'Gộp vi phạm', DRAFT: 'Lưu nháp', SUBMIT: 'Gửi giải trình', SUPPLEMENT: 'Yêu cầu bổ sung', CLOSED: 'Xác nhận và đóng sổ', CONTINUE: 'Cho vận hành tiếp', RECALL: 'Quyết định thu hồi', PERSONNEL: 'Ghi nhận vi phạm quản lý', RECALL_CREATED: 'Lập phiếu thu hồi' };
const badge = (status: string) => <span className={`inline-block rounded-full px-2 py-1 text-xs font-semibold ${status === 'CLOSED' ? 'bg-emerald-50 text-emerald-800' : status === 'SUBMITTED' ? 'bg-blue-50 text-blue-800' : 'bg-amber-50 text-amber-900'}`}>{EXPLANATION_STATES[status] || status}</span>;

export function ExceptionExplanationsPage() {
  const [params, setParams] = useSearchParams(), id = Number(params.get('id')) || null;
  const requestedMode = params.get('mode');
  const source = params.get('source'), sourceId = Number(params.get('sourceId')) || undefined;
  const sourceValid = (source === 'UC19' || source === 'UC20') && !!sourceId;
  const selectedKLH = useAppStore(state => state.selectedKLH);
  usePermissions(state => state.access);
  const specialist = canUseScreen('exceptionExplanations', 'create') || canUseScreen('exceptionExplanations', 'approve');
  const [view, setView] = useState<'list' | 'kanban'>('list');
  const [limit, setLimit] = useState(10);
  const kanban = specialist && view === 'kanban' && !sourceValid;
  const [rows, setRows] = useState<ExplanationSummary[]>([]), [active, setActive] = useState<Explanation | null>(null);
  const [page, setPage] = useState(1), [total, setTotal] = useState(0), [direction, setDirection] = useState<SortDirection>('asc');
  const [status, setStatus] = useState(''), [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [emptySource, setEmptySource] = useState('');
  const sourceKey = sourceValid ? `${source}:${sourceId}` : '';
  const [mode, setMode] = useState<'create' | 'explain' | 'review' | 'recall' | null>(null), [busy, setBusy] = useState(false), [formError, setFormError] = useState('');
  const [content, setContent] = useState<ExplanationContent>({ cause: '', result: '', documentIds: [] });
  const [requestText, setRequestText] = useState(''), [dueAt, setDueAt] = useState('');
  const [note, setNote] = useState('');
  const [documentRef, setDocumentRef] = useState(''), [decision, setDecision] = useState<ExplanationDecision | ''>('');
  const [depot, setDepot] = useState('');
  const admin = useAppStore(state => state.currentUser?.role === 'SUPER_ADMIN' && !state.currentUser.permissionGroupId);
  const currentUserId = useAppStore(state => state.currentUser?.id);
  const [links, setLinks] = useState('');
  const request = useRef(0);
  const load = useCallback(async () => {
    const version = ++request.current;
    setLoading(true); setError(''); setEmptySource('');
    try {
      if (id) {
        const row = await api.detail(id);
        if (version !== request.current) return;
        if (row.id !== id) setParams(current => {
          const next = new URLSearchParams(current);
          next.set('id', String(row.id));
          return next;
        }, { replace: true });
        else setActive(row);
      }
      else if (kanban) { setActive(null); }
      else {
        setActive(null);
        const result = await api.list({ page, limit, direction, status: status || undefined, search: search.trim() || undefined, complexCode: ['ALL', 'ALL_KLH'].includes(selectedKLH) ? undefined : selectedKLH, ...(sourceValid ? { source: source!, sourceId } : {}) });
        if (version !== request.current) return;
        if (sourceValid && result.items.length) setParams({ id: String(result.items[0].id) }, { replace: true });
        if (sourceValid && !result.pagination.total && !result.items.length && !status && !search.trim())
          setEmptySource(sourceKey);
        setRows(result.items); setTotal(result.pagination.total);
      }
    } catch (e) { if (version === request.current) { setError(apiErrorMessage(e)); setActive(null); setRows([]); } }
    finally { if (version === request.current) setLoading(false); }
  }, [id, page, limit, kanban, direction, status, search, selectedKLH, source, sourceId, sourceValid, sourceKey, setParams]);
  useEffect(() => { void load(); const refresh = () => void load(); window.addEventListener('thaco_refresh_current_page', refresh); return () => { request.current++; window.removeEventListener('thaco_refresh_current_page', refresh); }; }, [load]);
  useEffect(() => { setActive(null); setMode(null); }, [id]);
  useEffect(() => { setPage(1); }, [selectedKLH]);
  useEffect(() => { if (!mode) return; const preventLoss = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; }; window.addEventListener('beforeunload', preventLoss); return () => window.removeEventListener('beforeunload', preventLoss); }, [mode]);
  const open = useCallback((next: typeof mode) => {
    setFormError(''); setLinks(''); setRequestText(''); setDueAt(''); setMode(next); setNote(''); setDocumentRef(''); setDecision(''); setDepot('');
    if (next === 'explain' && active) {
      const previous = active.draft || active.submissions[active.submissions.length - 1];
      setContent(previous ? { cause: previous.cause, result: previous.result, documentIds: [...previous.documentIds], ...(admin ? { providedBy: active.draft?.proxy?.providedBy || '', proxyReason: active.draft?.proxy?.reason || '' } : {}) } : { cause: '', result: '', documentIds: [] });
    }
  }, [active, admin]);
  const close = () => { if (!busy && window.confirm('Đóng biểu mẫu? Nội dung chưa lưu sẽ bị bỏ.')) setMode(null); };
  const saved = async (row: Explanation, message: string) => {
    setParams({ id: String(row.id) }); setMode(null); setNotice(message); window.dispatchEvent(new Event('operational-data-updated'));
    if (id === row.id) setActive(await api.detail(row.id));
  };
  const save = async (action: 'create' | 'draft' | 'submit' | 'recall' | ExplanationDecision | '') => {
    if (busy) return; setBusy(true); setFormError('');
    try {
      if (action === 'create' && sourceValid) {
        if (!requestText.trim()) throw new Error('Nhập yêu cầu giải trình.');
        await saved(await api.create({ source: source!, sourceId: sourceId!, requestText, ...(dueAt ? { dueAt: `${dueAt}T23:59:59+07:00` } : {}) }), 'Đã lập yêu cầu giải trình.');
      } else if (active && (action === 'draft' || action === 'submit')) {
        if (action === 'submit' && (!content.cause.trim() || !content.result.trim())) throw new Error('Nhập nguyên nhân và kết quả khắc phục.');
        const documentUrls = splitDocumentLinks(links);
        if (documentUrls.length) { const message = fleetDocumentLinkError(documentUrls); if (message) throw new Error(message); }
        if (content.documentIds.length + documentUrls.length > 5) throw new Error('Mỗi lần giải trình tối đa 5 minh chứng.');
        await saved(await api.save(active.id, action === 'submit', { ...content, ...(admin ? { providedBy: content.providedBy || '', proxyReason: content.proxyReason || '' } : {}), expectedVersion: active.version, documentUrls }), action === 'submit' ? 'Đã gửi giải trình. Chờ chuyên viên cơ giới xác nhận.' : 'Đã lưu nháp.');
      } else if (active && action === 'recall') {
        if (!depot) throw new Error('Chọn bãi tiếp nhận thu hồi.');
        await saved(await api.startRecall(active.id, active.version, Number(depot)), 'Đã lập phiếu thu hồi.');
      } else if (active && (action === 'SUPPLEMENT' || action === 'CLOSED' || action === 'CONTINUE' || action === 'RECALL' || action === 'PERSONNEL')) {
        if (!note.trim()) throw new Error('Nhập kết luận hoặc nội dung bổ sung.');
        const signed = action === 'CONTINUE' || action === 'RECALL' || action === 'PERSONNEL';
        const urls = signed ? splitDocumentLinks(links) : [];
        if (signed && (!documentRef.trim() || urls.length !== 1 || fleetDocumentLinkError(urls)))
          throw new Error('Nhập số biên bản và một liên kết HTTPS của bản đã ký.');
        const result = await api.review(active.id, { expectedVersion: active.version, decision: action, note,
          ...(signed ? { documentRef, documentUrl: urls[0] } : {}) });
        await saved(result, action === 'SUPPLEMENT' ? 'Đã yêu cầu bổ sung giải trình.'
          : action === 'RECALL' ? 'Đã ghi nhận biên bản. Tiếp tục lập phiếu thu hồi.' : 'Đã đóng sổ giải trình.');
      } else if (mode === 'review') throw new Error('Chọn hướng xử lý.');
    } catch (e) { setFormError(e instanceof Error && !('response' in e) ? e.message : apiErrorMessage(e)); }
    finally { setBusy(false); }
  };
  const isA03 = usePermissions(state => state.access?.groupCode) === 'A03';
  const canExplain = (row: ExplanationSummary) => (admin || !row.automatic || !!row.recipientId && String(row.recipientId) === String(currentUserId)) &&
    ['WAITING', 'SUPPLEMENT'].includes(row.status) && canUseScreen('exceptionExplanations', 'edit');
  const canReview = (row: ExplanationSummary) => isA03 && row.status === 'SUBMITTED' && canUseScreen('exceptionExplanations', 'approve');
  const explainable = !!active && canExplain(active);
  const reviewable = !!active && canReview(active);
  const lastSubmission = active?.submissions.at(-1);
  const diaryReview = !!active?.overdueSources?.some(item => item.decisionEligible);
  useEffect(() => {
    if (!requestedMode || loading || active?.id !== id) return;
    if (requestedMode === 'explain' && explainable) open('explain');
    if (requestedMode === 'review' && reviewable) open('review');
    setParams(current => {
      const next = new URLSearchParams(current);
      next.delete('mode');
      return next;
    }, { replace: true });
  }, [requestedMode, loading, active?.id, id, explainable, reviewable, open, setParams]);
  const hasVehicles = !!active?.overdueSources?.some(item => item.decisionEligible && /^(VEHICLE|IMPLEMENT):/.test(item.assetKey || ''));
  const signedReview = mode === 'review' && diaryReview;
  const recallItems = active?.resolution ? [...new Map(active.resolution.items.filter(item => /^(VEHICLE|IMPLEMENT):/.test(item.assetKey))
    .map(item => [item.assetKey, item])).values()] : [];
  const hasRecall = (key: string) => active?.recalls?.some(row => row.stage !== 'RETURNED' &&
    (row.vehicleId ? `VEHICLE:${row.vehicleId}` : `IMPLEMENT:${row.implementId}`) === key);
  const canStartRecall = active?.status === 'WAITING_RECALL' && isA03 && canUseScreen('exceptionExplanations', 'approve') &&
    canUseScreen('allocation', 'create') && canUseScreen('menuAllocation') && recallItems.some(item => !hasRecall(item.assetKey));
  const columns: Column<ExplanationSummary>[] = [
    { key: 'id', title: 'Số phiếu', render: row => <><b className="text-emerald-800">GT-{row.id}</b><p className="text-xs text-slate-500">{date(row.createdAt)}</p></> },
    { key: 'unitName', title: 'Xí nghiệp' },
    { key: 'title', title: 'Nội dung phiếu', render: row => <><b>{row.inspectionId ? 'Biên bản KT-' + row.inspectionId : (row.alertCount || 0) > 1 ? 'Nhật ký quá hạn D+3' : 'Ngoại lệ #' + row.alertEventId}</b>
      <p className="line-clamp-2 text-sm">{row.title}</p></> },
    { key: 'assetCode', title: 'Xe / MMTB', render: row => row.inspectionAssetCount ? row.inspectionAssetCount + ' xe' : (row.alertCount ?? 0) > 1 ? row.alertCount + ' lượt quá hạn' : row.assetCode },
    { key: 'source', title: 'Nguồn', render: row => [row.alertEventId && `Ngoại lệ #${row.alertEventId}`, row.inspectionId && `Biên bản KT-${row.inspectionId}`, ...(row.linkedInspections || []).map(item => `Biên bản KT-${item.id}`)].filter(Boolean).join(' / ') },
    { key: 'dueAt', title: 'Hạn khắc phục', render: row => <>{date(row.dueAt)}{row.dueAt && new Date(row.dueAt) < new Date() && row.status !== 'CLOSED' && <p className="text-xs text-red-700">Quá hạn khắc phục</p>}</> },
    { key: 'status', title: 'Trạng thái', render: row => <>{badge(row.status)}{row.automatic && !row.recipientId && ['WAITING', 'SUPPLEMENT'].includes(row.status) && canUseScreen('exceptionExplanations', 'approve') && <p className="text-xs text-amber-800">Chưa có A04 nhận phiếu</p>}</> },
    { key: 'user', title: 'User', render: row => <AuditUserPopover createdDate={row.createdAt} createdUser={row.createdByName} updatedDate={row.updatedAt} updatedUser={row.updatedByName} /> },
    { key: 'actions', title: 'Tác vụ', render: row => <div className="flex items-center justify-center gap-1">
      <TableRowActions viewTitle={'Xem phiếu GT-' + row.id} onView={() => setParams({ id: String(row.id) })} />
      {canExplain(row) && <Button size="sm" variant="outline" icon={<PenLine size={17} />} onClick={() => setParams({ id: String(row.id), mode: 'explain' })}>{admin ? 'Ghi nhận hộ' : row.status === 'SUPPLEMENT' ? 'Bổ sung giải trình' : 'Giải trình'}</Button>}
      {canReview(row) && <Button size="sm" variant="outline" icon={<ClipboardCheck size={17} />} onClick={() => setParams({ id: String(row.id), mode: 'review' })}>Xác nhận giải trình</Button>}
    </div> },
  ];
  const sourceLink = active?.inspectionId ? '/kiem-tra-hien-truong' : '/ngoai-le-van-hanh';
  const overdueSources = active?.overdueSources ?? [];
  const grouped = overdueSources.length > 0;
  const inspectionAssets = active?.sourceSnapshot.detailsJson?.assets;
  const issue = grouped ? undefined : active?.sourceSnapshot.message?.trim() || active?.sourceSnapshot.detailsJson?.description?.trim();
  const sourceUpdate = grouped ? undefined : active?.sourceCurrent?.message?.trim();
  const sourceStatus = grouped ? undefined : active?.sourceCurrent?.status || active?.sourceSnapshot.status;
  const requestTextShown = active && (active.automatic || active.inspectionId && active.createdByName === 'Hệ thống') && issue && active.requestText?.endsWith(issue)
    ? active.requestText.slice(0, -issue.length).trim()
    : active?.requestText;
  return <div className="min-w-0 space-y-4">
    <h1 className="sr-only">Giải trình ngoại lệ</h1>
    {error && <div role="alert" className="text-sm text-red-700">{error} <Button variant="outline" size="sm" onClick={() => void load()}>Thử lại</Button></div>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {id ? <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="outline" icon={<ArrowLeft size={17} />} onClick={() => { setNotice(''); setParams({}); }}>Danh sách giải trình</Button>
        {active && !loading && <div className="flex flex-wrap items-center gap-2">
          {!grouped && canUsePath(sourceLink) && <Link className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50" to={`${sourceLink}?id=${active.inspectionId || active.alertEventId}`}>
            <ExternalLink size={16} aria-hidden />{active.inspectionId ? `Xem biên bản KT-${active.inspectionId}` : `Xem ngoại lệ #${active.alertEventId}`}
          </Link>}
          {explainable && <Button icon={<PenLine size={17} />} onClick={() => open('explain')}>{admin ? 'Ghi nhận hộ' : active.draft ? 'Tiếp tục nhập' : active.status === 'SUPPLEMENT' ? 'Bổ sung giải trình' : 'Giải trình'}</Button>}
          {reviewable && <Button icon={<ClipboardCheck size={17} />} onClick={() => open('review')}>Xác nhận giải trình</Button>}
          {canStartRecall && <Button onClick={() => open('recall')}>Lập phiếu thu hồi</Button>}
        </div>}
      </div>
      {loading && <p role="status">Đang tải hồ sơ…</p>}
      {active && !loading && <>
        <article className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="border-b border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-emerald-900 px-5 py-4 text-white">
            <div><p className="mb-1 text-xs font-semibold uppercase tracking-widest text-emerald-100">GT-{active.id} · {active.inspectionId ? 'Biên bản KT-' + active.inspectionId : grouped ? 'Nhật ký D+3' : 'Ngoại lệ #' + active.alertEventId}</p>
              <h2 className="text-xl font-bold">Phiếu giải trình ngoại lệ</h2></div>
            {badge(active.status)}
          </div>
          <dl className="grid gap-4 bg-slate-50 px-5 py-4 text-sm sm:grid-cols-2 xl:grid-cols-4 [&_dt]:mb-1 [&_dt]:text-slate-500 [&_dd]:break-words [&_dd]:font-semibold">
            <div><dt>Xí nghiệp</dt><dd>{active.unitName}</dd></div>
            <div><dt>Người lập</dt><dd>{active.createdByName}</dd></div>
            <div><dt>Ngày lập</dt><dd>{date(active.createdAt)}</dd></div>
            <div><dt>Hạn khắc phục</dt><dd>{date(active.dueAt)}</dd></div>
          </dl>
        </header>
        <div className="grid w-full min-w-0 items-start gap-0 lg:grid-cols-[minmax(0,1fr)_minmax(17rem,25%)] [overflow-wrap:anywhere]">
          <div className="min-w-0 divide-y divide-slate-200 lg:border-r">
          <section className="min-w-0 space-y-3 p-4 sm:p-5">
            <h3 className="flex items-center gap-2 font-bold"><FileText size={18} className="text-emerald-700" />1. Nội dung yêu cầu</h3>
            {!grouped && <div className="overflow-hidden rounded-lg border text-sm">
              <div className="grid grid-cols-[minmax(7rem,30%)_1fr] gap-3 bg-slate-50 px-3 py-2 font-semibold"><span>Mã xe</span><span>Tên xe / MMTB</span></div>
              {(inspectionAssets || [{ code: active.assetCode, name: active.assetName }]).map((asset, i) => <div key={i} className="grid grid-cols-[minmax(7rem,30%)_1fr] gap-3 border-t px-3 py-2"><b>{asset.code}</b><span>{asset.name}</span></div>)}
            </div>}
            {!grouped && active.title && !issue?.includes(active.title.trim()) && <p className="break-words text-sm font-semibold">{active.title}</p>}
            {grouped && <OverdueDiarySources items={overdueSources} linkSources={canUsePath(sourceLink)} />}
            {issue && <p className="whitespace-pre-wrap break-words text-sm">{issue}</p>}
            {requestTextShown && requestTextShown !== issue && <p className="whitespace-pre-wrap break-words text-sm"><b>Yêu cầu</b><br />{requestTextShown}</p>}
            {!grouped && (sourceStatus || active.sourceCurrent?.explanationClosedAt) && <p className="text-sm text-slate-600">{active.inspectionId ? 'Kiểm tra hiện trường' : 'Ngoại lệ vận hành'} · {active.sourceCurrent?.explanationClosedAt ? 'Đã xử lý qua giải trình' : sourceStates[sourceStatus || ''] || sourceStatus}{active.sourceCurrent?.updatedAt && ` · ${date(active.sourceCurrent.updatedAt)}`}</p>}
            {sourceUpdate && sourceUpdate !== issue && <p className="whitespace-pre-wrap break-words text-sm text-slate-600"><b>Căn cứ hiện tại</b><br />{sourceUpdate}</p>}
            {canUsePath('/kiem-tra-hien-truong') && active.linkedInspections?.map(item => <p key={item.id} className="text-sm"><Link className="font-semibold text-emerald-800 underline" to={`/kiem-tra-hien-truong?id=${item.id}`}>Biên bản KT-{item.id}</Link> · {sourceStates[item.status] || item.status}</p>)}
            {active.automatic && ['WAITING', 'SUPPLEMENT'].includes(active.status) && !active.recipientId && canUseScreen('exceptionExplanations', 'approve') && <p className="text-sm font-semibold text-amber-800">Chưa có A04 nhận phiếu</p>}
            {active.unitInspections?.map(kt => <details key={kt.id} className="rounded-xl border bg-white p-3 text-sm">
              <summary className="cursor-pointer font-semibold text-emerald-800">Xem biên bản KT-{kt.id} · {sourceStates[kt.status] || kt.status}</summary>
              <p className="my-2">{date(kt.inspectedAt)} · {INSPECTION_CLASSIFICATIONS[kt.classification] || kt.classification}</p>
              <p className="whitespace-pre-wrap break-words">{kt.detailsJson.description}</p>
              {Object.entries({ 'Trực tiếp': kt.detailsJson.directResponsible, 'Gián tiếp 1': kt.detailsJson.indirectResponsible1, 'Gián tiếp 2': kt.detailsJson.indirectResponsible2, 'P.QLVH': kt.detailsJson.operationsManager, 'Ghi chú': kt.detailsJson.notes }).map(([label, value]) => value && <p key={label} className="mt-1 break-words"><b>{label}</b> {value}</p>)}
              {!!kt.documents.length && <FleetDocuments path={`/exception-explanations/${active.id}/documents`} documents={kt.documents} />}
            </details>)}
            {!active.unitInspections && !!active.sourceSnapshot.documents?.length && <FleetDocuments path={`/field-inspections/${active.inspectionId}/documents`} documents={active.sourceSnapshot.documents} />}
          </section>
          <section className="space-y-4 p-4 sm:p-5">
            <h3 className="flex items-center gap-2 font-bold"><MessageSquare size={18} className="text-emerald-700" />2. Giải trình của xí nghiệp</h3>
            {!active.submissions.length && <p className="text-sm text-slate-500">Chưa gửi giải trình.</p>}
            {[...active.submissions].reverse().map((submission, reverseIndex) => <article key={active.submissions.length - reverseIndex} className="space-y-3 border-t border-slate-100 pt-3">
              <h4 className="break-words text-sm font-bold">Lần gửi {active.submissions.length - reverseIndex} · {submission.actorName} · {date(submission.at)}</h4>
              {submission.proxy && <p className="text-sm text-slate-700"><b>Ghi nhận hộ</b> {submission.proxy.providedBy} · {submission.proxy.reason}</p>}
              <p className="whitespace-pre-wrap break-words text-sm"><b>Nguyên nhân</b><br />{submission.cause}</p><p className="whitespace-pre-wrap break-words text-sm"><b>Kết quả khắc phục</b><br />{submission.result}</p>
              {!!submission.documentIds.length && <FleetDocuments path={`/exception-explanations/${active.id}/documents`} documents={active.documents.filter(doc => submission.documentIds.includes(doc.id))} />}
              {reverseIndex > 0 && submission.review && <div className={`rounded-lg border-l-4 p-3 text-sm ${submission.review.decision === 'SUPPLEMENT' ? 'border-amber-400 bg-amber-50' : 'border-emerald-500 bg-emerald-50'}`}><b>{eventNames[submission.review.decision] || submission.review.decision} · {submission.review.actorName}</b><p className="whitespace-pre-wrap break-words">{submission.review.note}</p><p className="text-xs text-slate-500">{date(submission.review.at)}</p></div>}
            </article>)}
          </section>
          <section className="space-y-3 p-4 sm:p-5">
            <h3 className="flex items-center gap-2 font-bold"><ClipboardCheck size={18} className="text-emerald-700" />3. Xác nhận của chuyên viên cơ giới</h3>
            {lastSubmission?.review ? <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
              <b>{eventNames[lastSubmission.review.decision] || lastSubmission.review.decision}</b>
              <p className="whitespace-pre-wrap">{lastSubmission.review.note}</p>
              <p className="text-slate-600">{lastSubmission.review.actorName} · {date(lastSubmission.review.at)}</p>
            </div> : <p className="text-sm text-slate-600">{active.status === 'SUBMITTED' ? 'Đã nhận giải trình, chờ xác nhận.' : EXPLANATION_STATES[active.status]}</p>}
          </section>
          {active.resolution && <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
            <h3 className="font-bold">Biên bản {active.resolution.documentRef}</h3>
            <p className="text-sm">{eventNames[active.resolution.decision]} · {active.resolution.actorName} · {date(active.resolution.at)}</p>
            <p className="whitespace-pre-wrap break-words text-sm">{active.resolution.note}</p>
            <FleetDocuments path={`/exception-explanations/${active.id}/documents`} documents={active.documents.filter(doc => doc.id === active.resolution?.documentId)} />
            <OverdueDiarySources items={active.resolution.items.map(item => ({ ...item, reportOverdue: true }))} />
            {active.resolution.decision === 'RECALL' && <>
              <h4 className="font-semibold">Tiến độ thu hồi</h4>
              <ul className="space-y-1 text-sm">{(active.recalls ?? []).map(row => <li key={row.id}>
                {canUsePath('/doi-xe/lich-su') ? <Link className="text-emerald-800 underline" to={`/doi-xe/lich-su?transferId=${row.id}`}>GN-{row.id}</Link> : `GN-${row.id}`}
                {' · '}{row.assetCode}{row.destination && ` · ${row.destination}`} · {row.stage === 'COMPLETED' ? 'Đã nhận tại bãi' : row.stage === 'RETURNED' ? 'Đã trả phiếu' : 'Đang giao nhận'}
              </li>)}</ul>
            </>}
          </section>}
          </div>
          <aside className="min-w-0 border-t p-4 sm:p-5 lg:border-0">
            <h3 className="flex items-center gap-2 font-bold"><Clock3 size={18} className="text-emerald-700" />Lịch sử xử lý</h3>
            {!active.events.length && <p className="mt-3 text-sm text-slate-500">Chưa có lịch sử.</p>}
            <ol className="mt-5">
              {[...active.events].reverse().map((event, index) => <li key={index} className="relative ml-1 border-l-2 border-emerald-100 pb-5 pl-4 last:border-transparent last:pb-0">
                <span className={`absolute -left-[6px] top-1 h-2.5 w-2.5 rounded-full ring-4 ring-white ${index ? 'bg-slate-300' : 'bg-emerald-600'}`} />
                <p className="text-sm font-semibold">{eventNames[event.action] || event.action}</p>
                <p className="mt-1 text-sm text-slate-700">{event.actorName}</p>
                <p className="mt-0.5 text-xs text-slate-500">{date(event.at)}</p>
                {event.note && <details className="mt-1 text-sm"><summary className="cursor-pointer font-medium text-emerald-800">Xem nội dung</summary><p className="mt-1 whitespace-pre-wrap">{event.note}</p></details>}
              </li>)}
            </ol>
          </aside>
        </div>
        </article>
      </>}
    </> : <>
      {sourceValid && !loading && !error && emptySource === sourceKey && !rows.length && <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"><p className="text-sm">{source === 'UC20' ? `Biên bản KT-${sourceId}` : `Ngoại lệ #${sourceId}`} · Chưa có phiếu trong phạm vi đang xem.</p>{canUseScreen('exceptionExplanations', 'create') && <Button onClick={() => open('create')}>Lập yêu cầu giải trình</Button>}</section>}
      <ListToolbar
      search={<label className="text-sm">Tìm hồ sơ<input aria-label="Tìm hồ sơ giải trình" className={`${input} h-10`} value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Mã xe, nội dung, đơn vị…" /></label>}
      filters={<>
        <label className="text-sm">Trạng thái<SelectText aria-label="Lọc trạng thái giải trình" className={input} value={status} onChange={value => { setStatus(value); setPage(1); }}><option value="">Tất cả trạng thái</option>{Object.entries(EXPLANATION_STATES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</SelectText></label>
      </>}
    />
      {specialist && !sourceValid && <ListKanbanSwitch label="Chế độ xem giải trình" view={view} onChange={setView} />}
      {kanban ? <ExplanationKanban query={{ search: search.trim() || undefined, status: status || undefined, complexCode: ['ALL', 'ALL_KLH'].includes(selectedKLH) ? undefined : selectedKLH, direction }} onOpen={value => setParams({ id: String(value) })} /> : <DataTable columns={columns} primaryColumns={['id', 'unitName', 'title', 'assetCode', 'status', 'user', 'actions']} data={rows} isLoading={loading} showSearch={false} showExport={false} useGlobalFilters={false} serverSide controlledPage={page} totalItems={total} pageSize={limit} onPageSizeChange={value => { setLimit(value); setPage(1); }} onPageChange={setPage} sortDirection={direction} onSortDirectionChange={value => { setDirection(value); setPage(1); }} />}
    </>}
    <Modal isOpen={mode !== null} onClose={close} size="lg" title={mode === 'create' ? 'Lập yêu cầu giải trình' : mode === 'review' ? `Chuyên viên cơ giới xác nhận GT-${active?.id}` : mode === 'recall' ? 'Lập phiếu thu hồi' : admin ? `Ghi nhận hộ GT-${active?.id}` : `Giải trình GT-${active?.id}`} footer={null}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); void save(mode === 'create' ? 'create' : mode === 'recall' ? 'recall' : mode === 'review' ? signedReview ? decision : 'CLOSED' : 'submit'); }}>
        {mode === 'create' && <><p className="text-sm">{source === 'UC20' ? `Biên bản KT-${sourceId}` : `Ngoại lệ #${sourceId}`}</p><label className="block text-sm font-semibold">Yêu cầu giải trình<textarea aria-label="Yêu cầu giải trình" className={input} rows={4} maxLength={4000} value={requestText} onChange={e => setRequestText(e.target.value)} /></label><label className="block text-sm">Hạn khắc phục<input type="date" className={input} value={dueAt} onChange={e => setDueAt(e.target.value)} /></label></>}
        {mode === 'explain' && <>
          {admin && <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold">Người cung cấp nội dung<input className={input} maxLength={191} value={content.providedBy || ''} onChange={e => setContent({ ...content, providedBy: e.target.value })} /></label>
            <label className="text-sm font-semibold">Lý do ghi hộ<input className={input} maxLength={2000} value={content.proxyReason || ''} onChange={e => setContent({ ...content, proxyReason: e.target.value })} /></label>
          </div>}
          {grouped && <details className="rounded-lg bg-slate-50 p-3 text-sm">
            <summary className="cursor-pointer font-semibold">Danh sách xe vi phạm trong phiếu</summary>
            <div className="mt-2 max-h-56 overflow-y-auto"><OverdueDiarySources items={overdueSources} /></div>
          </details>}
          <label className="block text-sm font-semibold">Nguyên nhân<textarea aria-label="Nguyên nhân" className={input} rows={4} maxLength={4000} value={content.cause} onChange={e => setContent({ ...content, cause: e.target.value })} /></label>
          <label className="block text-sm font-semibold">Kết quả khắc phục<textarea aria-label="Kết quả khắc phục" className={input} rows={4} maxLength={4000} value={content.result} onChange={e => setContent({ ...content, result: e.target.value })} /></label>
          {!!active?.documents.length && <fieldset className="space-y-2"><legend className="text-sm font-semibold">Chọn lại minh chứng</legend>{active.documents.map(doc => <label key={doc.id} className="flex min-h-10 items-center gap-2 break-all text-sm"><input type="checkbox" checked={content.documentIds.includes(doc.id)} onChange={e => setContent({ ...content, documentIds: e.target.checked ? [...content.documentIds, doc.id] : content.documentIds.filter(value => value !== doc.id) })} />{doc.filename}</label>)}</fieldset>}
          <FleetFileInput label="Minh chứng" links={links} onLinksChange={setLinks} disabled={busy} />
        </>}
        {mode === 'review' && <><label className="block text-sm font-semibold">Kết luận hoặc yêu cầu bổ sung<textarea aria-label="Kết luận hoặc yêu cầu bổ sung" className={input} rows={4} maxLength={4000} value={note} onChange={e => setNote(e.target.value)} /></label>{signedReview ? <>
          <label className="block text-sm font-semibold">Hướng xử lý<SelectText aria-label="Hướng xử lý" className={input} value={decision} onChange={value => setDecision(value as ExplanationDecision | '')}>
            <option value="">Chọn hướng xử lý</option>{hasVehicles ? <><option value="CONTINUE">Cho vận hành tiếp</option><option value="RECALL">Thu hồi toàn bộ xe vi phạm</option></> : <option value="PERSONNEL">Ghi nhận vi phạm quản lý tài xế</option>}
          </SelectText></label>
          {!!decision && <><label className="block text-sm font-semibold">Số biên bản<input className={input} maxLength={191} value={documentRef} onChange={e => setDocumentRef(e.target.value)} /></label><FleetFileInput label="Biên bản vi phạm đã ký" links={links} onLinksChange={setLinks} disabled={busy} /></>}
        </> : <p className="text-sm text-slate-600">Đóng sổ cập nhật cảnh báo và biên bản liên quan.</p>}</>}
        {mode === 'recall' && <div className="space-y-2">
          <p className="text-sm">Xí nghiệp giao · {active?.unitName}. Chỉ lập cho xe chưa có phiếu thu hồi hiệu lực.</p>
          <label className="block text-sm font-semibold">Bãi tiếp nhận<SearchableSelect appearance="form" ariaLabel="Bãi tiếp nhận" className={input}
            options={(active?.recallDepots || []).map(item => ({ value: String(item.id), label: item.name, subLabel: item.address || undefined }))} value={depot} onChange={setDepot} /></label>
        </div>}
        {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200/80 pt-3"><Button type="button" variant="outline" disabled={busy} onClick={close}>Hủy</Button>{mode === 'explain' && <Button type="button" variant="outline" disabled={busy} onClick={() => void save('draft')}>Lưu nháp</Button>}{mode === 'review' && <Button type="button" variant="outline" disabled={busy} onClick={() => void save('SUPPLEMENT')}>Yêu cầu bổ sung</Button>}<Button type="submit" icon={mode === 'review' ? <ClipboardCheck size={16} /> : <Send size={16} />} disabled={busy || (mode === 'review' && !reviewable) || (signedReview && !decision)}>{busy ? 'Đang lưu…' : mode === 'create' ? 'Lập yêu cầu' : mode === 'recall' ? 'Lập phiếu thu hồi' : mode === 'review' ? signedReview && decision === 'RECALL' ? 'Xác nhận và chờ thu hồi' : 'Xác nhận và đóng sổ' : 'Gửi giải trình'}</Button></div>
      </form>
    </Modal>
  </div>;
}
