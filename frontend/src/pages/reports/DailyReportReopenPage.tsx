import { ArrowLeft, Unlock } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { dailyReopenLimit } from '../../../../backend/src/common/utils/daily-diary-workflow';
import { apiErrorMessage } from '../../api/apiError';
import { dailyReportsApi, type DailyEntry } from '../../api/dailyReportsApi';
import { Button } from '../../components/common/Button';
import { DataTable, type Column } from '../../components/data-display/DataTable';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';
import { dailyDiaryListFilters } from '../../utils/dailyReportForm';
import { DiaryProductionSheet, diaryProductionValues } from './DiaryProductionSheet';
import { canOpenDiaryBook, diaryListParams } from './DiaryRowTools';

const reportColumns: Column<DailyEntry>[] = [
  { key: 'code', title: 'ID nhật ký', render: row => row.displayCode || row.id },
  { key: 'date', title: 'Ngày làm việc', render: row => row.reportDate.slice(0, 10).split('-').reverse().join('/') },
  { key: 'asset', title: 'Xe/MMTB', render: row => [row.valuesJson.equipmentCode, row.valuesJson.equipmentName].filter(Boolean).join(' · ') },
  { key: 'title', title: 'Hạng mục công việc', render: row => row.valuesJson.assignmentTitle || row.valuesJson.jobName || '—' },
  { key: 'unit', title: 'Đơn vị', render: row => row.valuesJson.unitName || '—' },
];

export function DailyReportReopenPage() {
  const navigate = useNavigate(), [params] = useSearchParams();
  const { state } = useLocation();
  const user = useAppStore(store => store.currentUser);
  const access = usePermissions(store => store.access);
  const permissionUserId = usePermissions(store => store.userId);
  const scope = useAppStore(store => [store.selectedKLH, store.selectedRegion, store.selectedManagementUnit].join(':'));
  const group = user && permissionUserId === String(user.id) ? access?.groupCode : undefined;
  const allowed = canOpenDiaryBook(user?.role, group);
  const filtered = params.get('all') === '1';
  const { query, invalidRange } = useMemo(() => dailyDiaryListFilters(params), [params]);
  const sortDirection = params.get('reopenSort') === 'desc' ? 'desc' : 'asc';
  const idsParam = params.get('ids') || '';
  const ids = useMemo(() => idsParam.split(',').map(Number), [idsParam]);
  const valid = filtered ? !invalidRange : /^[1-9]\d{0,9}(,[1-9]\d{0,9})*$/.test(idsParam) && ids.length <= dailyReopenLimit &&
    new Set(ids).size === ids.length && ids.every(id => id <= 2147483647);
  const backQuery = diaryListParams(params.toString());
  const back = '/nhap-bao-cao-ngay' + (backQuery.size ? '?' + backQuery : '?status=ACCEPTED');
  const [reason, setReason] = useState('');
  const [rows, setRows] = useState<DailyEntry[]>();
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const current = rows?.length === 1 ? rows[0] : undefined;
  useEffect(() => {
    if (!allowed || !valid) return;
    const controller = new AbortController();
    setLoading(true); setRows(undefined); setError('');
    const preview = filtered
      ? dailyReportsApi.previewFilteredReopen({ ...query, sortDirection }, controller.signal)
      : dailyReportsApi.previewReopen(ids, controller.signal);
    const excluded = new Set<number>(Array.isArray(state?.excludedReopenIds) ? state.excludedReopenIds : []);
    preview
      .then(data => { if (!controller.signal.aborted) setRows(data.filter(row => !filtered || !excluded.has(row.id))); })
      .catch(cause => { if (!controller.signal.aborted) setError(apiErrorMessage(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [allowed, ids, valid, filtered, query, sortDirection, state, revision, scope]);
  useEffect(() => {
    const refresh = () => { if (!inFlight.current) setRevision(value => value + 1); };
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!allowed || loading || inFlight.current || !rows?.length || !reason.trim()) return;
    inFlight.current = true; setSaving(true); setError('');
    try {
      const opened = await dailyReportsApi.reopenBatch(rows, reason.trim());
      window.dispatchEvent(new Event('operational-data-updated'));
      navigate(back, { replace: true, state: { diaryNotice: `Đã mở sổ ${opened.length} nhật ký. Các dòng đã chuyển về Chờ nhập nhật ký.` } });
    } catch (cause) {
      setError(apiErrorMessage(cause));
    } finally {
      inFlight.current = false; setSaving(false);
    }
  };

  return <div className="min-w-0 space-y-4 pb-6">
    <header className="flex items-center gap-3">
      <Button type="button" variant="outline" className="min-h-11 min-w-11 px-2" aria-label="Quay lại danh sách"
        disabled={saving} icon={<ArrowLeft className="size-4" aria-hidden="true" />} onClick={() => navigate(back)} />
      <h1 className="text-xl font-bold">Mở sổ nhật ký</h1>
    </header>
    {!allowed ? <p role={access ? 'alert' : 'status'}>{access ? 'Bạn không có quyền mở sổ nhật ký.' : 'Đang tải quyền mở sổ…'}</p>
      : !valid ? <p role="alert">Chọn nhật ký đã hoàn thành cần mở sổ từ danh sách.</p>
      : <form className="space-y-4" onSubmit={event => void submit(event)}>
        <section className="space-y-3 rounded-xl border bg-white p-4">
          <label className="block text-sm font-semibold">Lý do mở sổ
            <textarea className="mt-1 block min-h-24 w-full rounded-lg border border-slate-300 p-2 text-base" maxLength={2000}
              value={reason} onChange={event => setReason(event.target.value)} disabled={saving} required />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-slate-600">{filtered && !rows ? 'Theo bộ lọc hiện tại' : `${rows?.length ?? ids.length} nhật ký đã chọn`}</p>
            <Button type="submit" className="min-h-11"
              icon={<Unlock className="size-4" aria-hidden="true" />} disabled={loading || saving || !reason.trim() || !rows?.length}>
              {saving ? 'Đang mở sổ…' : (rows?.length ?? (filtered ? 0 : ids.length)) === 1 ? 'Mở sổ' : 'Mở sổ các nhật ký đã chọn'}
            </Button>
          </div>
          {error && <p role="alert" className="rounded-lg bg-rose-50 p-2 text-sm text-rose-800">{error}</p>}
        </section>
        {loading && <p role="status">Đang tải nhật ký đã chọn…</p>}
        {rows?.length === 0 && <p role="status">Không có nhật ký công việc đã hoàn thành được chọn trong bộ lọc này.</p>}
        {current ? <DiaryProductionSheet values={diaryProductionValues(current)} diaryCode={current.displayCode}
          unit={String(current.valuesJson.unitName || '')} title={current.valuesJson.assignmentTitle}
          editor={current.valuesJson.lastEditorName} editedAt={current.valuesJson.lastEditedAt} />
          : !!rows?.length && <DataTable columns={reportColumns} data={rows} compact showSearch={false} showExport={false} useGlobalFilters={false} />}
      </form>}
  </div>;
}
