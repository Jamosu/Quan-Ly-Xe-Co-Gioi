import { ListKanbanSwitch } from '../../components/data-display/ListKanbanSwitch';
import { ListToolbar } from '../../components/filters/ListToolbar';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { exceptionExplanationsApi as api, Explanation, ExplanationContent, ExplanationSummary, EXPLANATION_STATES } from '../../api/exceptionExplanationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUsePath, canUseScreen, usePermissions } from '../../store/usePermissions';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { SortDirection } from '../../components/data-display/TableSortToggle';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { SelectText } from '../../components/common/SelectText';
import { FleetDocuments } from '../../components/fleet/FleetDocuments';
import { FleetFileInput, fleetDriveLinkError } from '../../components/fleet/FleetFileInput';
import { ExplanationKanban } from '../../components/fleet/ExplanationKanban';
import { splitDocumentLinks } from '../../utils/documentLinks';

const input = 'mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base';
const date = (value?: string | null) => value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok' }) : '—';
const sourceStates: Record<string, string> = { OPEN: 'Đang mở', CLOSED: 'Hoàn thành', RESOLVED: 'Đã hết ngoại lệ', DISMISSED: 'Đã bỏ qua', ACKNOWLEDGED: 'Đã ghi nhận' };
const eventNames: Record<string, string> = { CREATE: 'Lập yêu cầu', DRAFT: 'Lưu nháp', SUBMIT: 'Gửi giải trình', SUPPLEMENT: 'Yêu cầu bổ sung', CLOSED: 'Chốt và đóng sổ' };
const badge = (status: string) => <span className={`inline-block rounded-full px-2 py-1 text-xs font-semibold ${status === 'CLOSED' ? 'bg-emerald-50 text-emerald-800' : status === 'SUBMITTED' ? 'bg-blue-50 text-blue-800' : 'bg-amber-50 text-amber-900'}`}>{EXPLANATION_STATES[status] || status}</span>;

export function ExceptionExplanationsPage() {
  const [params, setParams] = useSearchParams(), id = Number(params.get('id')) || null;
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
  const [loading, setLoading] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [mode, setMode] = useState<'create' | 'explain' | 'review' | null>(null), [busy, setBusy] = useState(false), [formError, setFormError] = useState('');
  const [content, setContent] = useState<ExplanationContent>({ cause: '', result: '', documentIds: [] });
  const [requestText, setRequestText] = useState(''), [dueAt, setDueAt] = useState('');
  const [note, setNote] = useState('');
  const currentUserId = useAppStore(state => state.currentUser?.id);
  const [links, setLinks] = useState('');
  const request = useRef(0);
  const load = useCallback(async () => {
    const version = ++request.current;
    setLoading(true); setError('');
    try {
      if (id) { const row = await api.detail(id); if (version === request.current) setActive(row); }
      else if (kanban) { setActive(null); }
      else {
        setActive(null);
        const result = await api.list({ page, limit, direction, status: status || undefined, search: search.trim() || undefined, complexCode: ['ALL', 'ALL_KLH'].includes(selectedKLH) ? undefined : selectedKLH, ...(sourceValid ? { source: source!, sourceId } : {}) });
        if (version !== request.current) return;
        if (sourceValid && result.items.length) setParams({ id: String(result.items[0].id) }, { replace: true });
        setRows(result.items); setTotal(result.pagination.total);
      }
    } catch (e) { if (version === request.current) { setError(apiErrorMessage(e)); setActive(null); setRows([]); } }
    finally { if (version === request.current) setLoading(false); }
  }, [id, page, limit, kanban, direction, status, search, selectedKLH, source, sourceId, sourceValid, setParams]);
  useEffect(() => { void load(); const refresh = () => void load(); window.addEventListener('thaco_refresh_current_page', refresh); return () => { request.current++; window.removeEventListener('thaco_refresh_current_page', refresh); }; }, [load]);
  useEffect(() => { setActive(null); setMode(null); }, [id]);
  useEffect(() => { setPage(1); }, [selectedKLH]);
  useEffect(() => { if (!mode) return; const preventLoss = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; }; window.addEventListener('beforeunload', preventLoss); return () => window.removeEventListener('beforeunload', preventLoss); }, [mode]);
  const open = (next: typeof mode) => {
    setFormError(''); setLinks(''); setRequestText(''); setDueAt(''); setMode(next); setNote('');
    if (next === 'explain' && active) {
      const previous = active.draft || active.submissions[active.submissions.length - 1];
      setContent(previous ? { cause: previous.cause, result: previous.result, documentIds: [...previous.documentIds] } : { cause: '', result: '', documentIds: [] });
    }
  };
  const close = () => { if (!busy && window.confirm('Đóng biểu mẫu? Nội dung chưa lưu sẽ bị bỏ.')) setMode(null); };
  const saved = async (row: Explanation, message: string) => {
    setParams({ id: String(row.id) }); setMode(null); setNotice(message); window.dispatchEvent(new Event('operational-data-updated'));
    if (id === row.id) setActive(await api.detail(row.id));
  };
  const save = async (action: 'create' | 'draft' | 'submit' | 'SUPPLEMENT' | 'CLOSED') => {
    if (busy) return; setBusy(true); setFormError('');
    try {
      if (action === 'create' && sourceValid) {
        if (!requestText.trim()) throw new Error('Nhập yêu cầu giải trình.');
        await saved(await api.create({ source: source!, sourceId: sourceId!, requestText, ...(dueAt ? { dueAt: `${dueAt}T23:59:59+07:00` } : {}) }), 'Đã lập yêu cầu giải trình.');
      } else if (active && (action === 'draft' || action === 'submit')) {
        if (action === 'submit' && (!content.cause.trim() || !content.result.trim())) throw new Error('Nhập nguyên nhân và kết quả khắc phục.');
        const documentUrls = splitDocumentLinks(links);
        if (documentUrls.length) { const message = fleetDriveLinkError(documentUrls); if (message) throw new Error(message); }
        if (content.documentIds.length + documentUrls.length > 5) throw new Error('Mỗi lần giải trình tối đa 5 minh chứng.');
        await saved(await api.save(active.id, action === 'submit', { ...content, expectedVersion: active.version, documentUrls }), action === 'submit' ? 'Đã gửi giải trình, chờ đánh giá.' : 'Đã lưu nháp; chưa gửi đánh giá.');
      } else if (active && (action === 'SUPPLEMENT' || action === 'CLOSED')) {
        if (!note.trim()) throw new Error('Nhập kết luận hoặc nội dung bổ sung.');
        await saved(await api.review(active.id, { expectedVersion: active.version, decision: action, note }), action === 'CLOSED' ? 'Đã đóng sổ giải trình.' : 'Đã yêu cầu bổ sung giải trình.');
      }
    } catch (e) { setFormError(e instanceof Error && !('response' in e) ? e.message : apiErrorMessage(e)); }
    finally { setBusy(false); }
  };
  const explainable = !!active && (!active.automatic || String(active.recipientId) === String(currentUserId)) && ['WAITING', 'SUPPLEMENT'].includes(active.status) && canUseScreen('exceptionExplanations', 'edit');
  const reviewable = active?.status === 'SUBMITTED' && canUseScreen('exceptionExplanations', 'approve');
  const columns: Column<ExplanationSummary>[] = [
    { key: 'assetCode', title: 'Xe / MMTB', render: row => <><b>{row.assetCode}</b><p className="text-xs text-slate-500">GT-{row.id}</p></> },
    { key: 'title', title: 'Nội dung' }, { key: 'unitName', title: 'Đơn vị' },
    { key: 'source', title: 'Nguồn', render: row => [row.alertEventId && `UC19 · #${row.alertEventId}`, row.inspectionId && `UC20 · KT-${row.inspectionId}`, ...(row.linkedInspections || []).map(item => `UC20 · KT-${item.id}`)].filter(Boolean).join(' / ') },
    { key: 'dueAt', title: 'Hạn khắc phục', render: row => <>{date(row.dueAt)}{row.dueAt && new Date(row.dueAt) < new Date() && row.status !== 'CLOSED' && <p className="text-xs text-red-700">Quá hạn khắc phục</p>}</> },
    { key: 'status', title: 'Trạng thái', render: row => <>{badge(row.status)}{row.automatic && !row.recipientId && ['WAITING', 'SUPPLEMENT'].includes(row.status) && canUseScreen('exceptionExplanations', 'approve') && <p className="text-xs text-amber-800">Chưa có A04 nhận phiếu</p>}</> },
    { key: 'user', title: 'User', render: row => <AuditUserPopover createdDate={row.createdAt} createdUser={row.createdByName} updatedDate={row.updatedAt} updatedUser={row.updatedByName} /> },
    { key: 'actions', title: 'Tác vụ', render: row => <TableRowActions onView={() => setParams({ id: String(row.id) })} /> },
  ];
  const sourceLink = active?.inspectionId ? '/kiem-tra-hien-truong' : '/ngoai-le-van-hanh';
  const issue = active?.sourceSnapshot.message?.trim() || active?.sourceSnapshot.detailsJson?.description?.trim();
  const sourceUpdate = active?.sourceCurrent?.message?.trim();
  const sourceStatus = active?.sourceCurrent?.status || active?.sourceSnapshot.status;
  const requestTextShown = active?.automatic && issue && active.requestText.endsWith(issue)
    ? active.requestText.slice(0, -issue.length).trim()
    : active?.requestText;
  return <div className="min-w-0 space-y-4">
    <h1 className="sr-only">Giải trình ngoại lệ</h1>
    {error && <div role="alert" className="text-sm text-red-700">{error} <Button variant="outline" size="sm" onClick={() => void load()}>Thử lại</Button></div>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    {id ? <>
      <Button variant="outline" onClick={() => setParams({})}>← Danh sách giải trình</Button>
      {loading && <p role="status">Đang tải hồ sơ…</p>}
      {active && !loading && <>
        <div className="max-w-5xl space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><h2 className="break-words font-bold">GT-{active.id} · {active.assetCode} · {active.assetName}</h2><p className="break-words text-sm text-slate-600">{active.unitName}</p></div>{badge(active.status)}</div>
          <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"><h3 className="font-bold">Ngoại lệ</h3>
            {active.title && !issue?.includes(active.title.trim()) && <p className="break-words text-sm font-semibold">{active.title}</p>}
            {issue && <p className="whitespace-pre-wrap break-words text-sm">{issue}</p>}
            {requestTextShown && requestTextShown !== issue && <p className="whitespace-pre-wrap break-words text-sm"><b>Yêu cầu</b><br />{requestTextShown}</p>}
            {active.dueAt && <p className="text-sm">Hạn khắc phục · {date(active.dueAt)}</p>}
            {(sourceStatus || active.sourceCurrent?.explanationClosedAt) && <p className="text-sm text-slate-600">{active.inspectionId ? 'UC20' : 'UC19'} · {active.sourceCurrent?.explanationClosedAt ? 'Đã xử lý qua giải trình' : sourceStates[sourceStatus || ''] || sourceStatus}{active.sourceCurrent?.updatedAt && ` · ${date(active.sourceCurrent.updatedAt)}`}</p>}
            {sourceUpdate && sourceUpdate !== issue && <p className="whitespace-pre-wrap break-words text-sm text-slate-600"><b>Căn cứ hiện tại</b><br />{sourceUpdate}</p>}
            {canUsePath(sourceLink) && <Link className="inline-block py-2 text-sm font-semibold text-emerald-800 underline" to={`${sourceLink}?id=${active.inspectionId || active.alertEventId}`}>Mở màn hình nguồn {active.inspectionId ? `KT-${active.inspectionId}` : `#${active.alertEventId}`}</Link>}
            {canUsePath('/kiem-tra-hien-truong') && active.linkedInspections?.map(item => <p key={item.id} className="text-sm"><Link className="font-semibold text-emerald-800 underline" to={`/kiem-tra-hien-truong?id=${item.id}`}>Biên bản KT-{item.id}</Link> · {sourceStates[item.status] || item.status}</p>)}
            {active.automatic && ['WAITING', 'SUPPLEMENT'].includes(active.status) && !active.recipientId && canUseScreen('exceptionExplanations', 'approve') && <p className="text-sm font-semibold text-amber-800">Chưa có A04 nhận phiếu</p>}
            {!!active.sourceSnapshot.documents?.length && <FleetDocuments path={`/field-inspections/${active.inspectionId}/documents`} documents={active.sourceSnapshot.documents} />}
          </section>
          <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-3"><h3 className="font-bold">Giải trình</h3><div className="flex flex-wrap gap-2">{explainable && <Button onClick={() => open('explain')}>{active.draft ? 'Tiếp tục nhập' : 'Giải trình'}</Button>}{reviewable && <Button onClick={() => open('review')}>Đánh giá</Button>}</div></div>
            {!active.submissions.length && <p className="text-sm text-slate-500">Chưa gửi giải trình.</p>}
            {[...active.submissions].reverse().map((submission, reverseIndex) => <article key={active.submissions.length - reverseIndex} className="space-y-3 border-t border-slate-100 pt-3">
              <h4 className="break-words text-sm font-bold">Lần gửi {active.submissions.length - reverseIndex} · {submission.actorName} · {date(submission.at)}</h4>
              <p className="whitespace-pre-wrap break-words text-sm"><b>Nguyên nhân</b><br />{submission.cause}</p><p className="whitespace-pre-wrap break-words text-sm"><b>Kết quả khắc phục</b><br />{submission.result}</p>
              {!!submission.documentIds.length && <FleetDocuments path={`/exception-explanations/${active.id}/documents`} documents={active.documents.filter(doc => submission.documentIds.includes(doc.id))} />}
              {submission.review && <div className="rounded-lg bg-slate-50 p-3 text-sm"><b>{submission.review.decision === 'CLOSED' ? 'Chấp nhận' : 'Yêu cầu bổ sung'} · {submission.review.actorName}</b><p className="whitespace-pre-wrap break-words">{submission.review.note}</p><p className="text-xs text-slate-500">{date(submission.review.at)}</p></div>}
            </article>)}
          </section>
          {!!active.events.length && <details className="rounded-xl border border-slate-200 bg-white px-4">
            <summary className="min-h-11 cursor-pointer py-3 font-semibold">Lịch sử xử lý</summary>
            <ol className="space-y-4 pb-4">{active.events.map((event, index) => <li key={index} className="border-l-2 border-emerald-100 pl-3"><p className="text-sm font-semibold">{eventNames[event.action] || event.action}</p><p className="break-words text-xs text-slate-600">{event.actorName} · {date(event.at)}</p>{event.note && <p className="mt-1 whitespace-pre-wrap break-words text-sm">{event.note}</p>}</li>)}</ol>
          </details>}
        </div>
      </>}
    </> : <>
      {sourceValid && !loading && !rows.length && <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"><p className="text-sm">{source} #{sourceId} · Chưa có phiếu trong phạm vi đang xem.</p>{canUseScreen('exceptionExplanations', 'create') && <Button onClick={() => open('create')}>Lập yêu cầu giải trình</Button>}</section>}
      <ListToolbar
      search={<label className="text-sm">Tìm hồ sơ<input aria-label="Tìm hồ sơ giải trình" className={`${input} h-10`} value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} placeholder="Mã xe, nội dung, đơn vị…" /></label>}
      filters={<>
        <label className="text-sm">Trạng thái<SelectText aria-label="Lọc trạng thái giải trình" className={input} value={status} onChange={value => { setStatus(value); setPage(1); }}><option value="">Tất cả trạng thái</option>{Object.entries(EXPLANATION_STATES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</SelectText></label>
      </>}
    />
      {specialist && !sourceValid && <ListKanbanSwitch label="Chế độ xem giải trình" view={view} onChange={setView} />}
      {kanban ? <ExplanationKanban query={{ search: search.trim() || undefined, status: status || undefined, complexCode: ['ALL', 'ALL_KLH'].includes(selectedKLH) ? undefined : selectedKLH, direction }} onOpen={value => setParams({ id: String(value) })} /> : <DataTable columns={columns} primaryColumns={['assetCode', 'title', 'dueAt', 'status', 'user', 'actions']} data={rows} isLoading={loading} showSearch={false} showExport={false} useGlobalFilters={false} serverSide controlledPage={page} totalItems={total} pageSize={limit} onPageSizeChange={value => { setLimit(value); setPage(1); }} onPageChange={setPage} sortDirection={direction} onSortDirectionChange={value => { setDirection(value); setPage(1); }} />}
    </>}
    <Modal isOpen={mode !== null} onClose={close} size="lg" title={mode === 'create' ? 'Lập yêu cầu giải trình' : mode === 'review' ? `Đánh giá GT-${active?.id}` : `Giải trình GT-${active?.id}`} footer={null}>
      <form className="space-y-4" onSubmit={e => { e.preventDefault(); void save(mode === 'create' ? 'create' : mode === 'review' ? 'CLOSED' : 'submit'); }}>
        {mode === 'create' && <><p className="text-sm">{source} #{sourceId}</p><label className="block text-sm font-semibold">Yêu cầu giải trình<textarea aria-label="Yêu cầu giải trình" className={input} rows={4} maxLength={4000} value={requestText} onChange={e => setRequestText(e.target.value)} /></label><label className="block text-sm">Hạn khắc phục<input type="date" className={input} value={dueAt} onChange={e => setDueAt(e.target.value)} /></label></>}
        {mode === 'explain' && <>
          <label className="block text-sm font-semibold">Nguyên nhân<textarea aria-label="Nguyên nhân" className={input} rows={4} maxLength={4000} value={content.cause} onChange={e => setContent({ ...content, cause: e.target.value })} /></label>
          <label className="block text-sm font-semibold">Kết quả khắc phục<textarea aria-label="Kết quả khắc phục" className={input} rows={4} maxLength={4000} value={content.result} onChange={e => setContent({ ...content, result: e.target.value })} /></label>
          {!!active?.documents.length && <fieldset className="space-y-2"><legend className="text-sm font-semibold">Chọn lại minh chứng</legend>{active.documents.map(doc => <label key={doc.id} className="flex min-h-10 items-center gap-2 break-all text-sm"><input type="checkbox" checked={content.documentIds.includes(doc.id)} onChange={e => setContent({ ...content, documentIds: e.target.checked ? [...content.documentIds, doc.id] : content.documentIds.filter(value => value !== doc.id) })} />{doc.filename}</label>)}</fieldset>}
          <FleetFileInput label="Minh chứng" links={links} onLinksChange={setLinks} disabled={busy} />
        </>}
        {mode === 'review' && <><label className="block text-sm font-semibold">Kết luận hoặc yêu cầu bổ sung<textarea aria-label="Kết luận hoặc yêu cầu bổ sung" className={input} rows={4} maxLength={4000} value={note} onChange={e => setNote(e.target.value)} /></label><p className="text-sm text-slate-600">Đóng sổ tắt cảnh báo và hoàn thành biên bản liên quan.</p></>}
        {formError && <p role="alert" className="text-sm text-red-700">{formError}</p>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200/80 pt-3"><Button type="button" variant="outline" disabled={busy} onClick={close}>Hủy</Button>{mode === 'explain' && <Button type="button" variant="outline" disabled={busy} onClick={() => void save('draft')}>Lưu nháp</Button>}{mode === 'review' && <Button type="button" variant="outline" disabled={busy} onClick={() => void save('SUPPLEMENT')}>Yêu cầu bổ sung</Button>}<Button type="submit" disabled={busy}>{busy ? 'Đang lưu…' : mode === 'create' ? 'Lập yêu cầu' : mode === 'review' ? 'Chốt và đóng sổ' : 'Gửi giải trình'}</Button></div>
      </form>
    </Modal>
  </div>;
}
