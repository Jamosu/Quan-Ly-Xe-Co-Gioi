import { useEffect, useRef, useState } from 'react';
import { exceptionExplanationsApi, ExplanationQuery, ExplanationSummary, EXPLANATION_STATES } from '../../api/exceptionExplanationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../common/Button';
import { TableRowActions } from '../common/TableRowActions';

interface Lane { items: ExplanationSummary[]; total: number; page: number; loading: boolean; error: string }
const colors: Record<string, string> = { WAITING: 'border-t-amber-400', SUBMITTED: 'border-t-blue-500', SUPPLEMENT: 'border-t-orange-500', WAITING_RECALL: 'border-t-violet-500', CLOSED: 'border-t-emerald-500' };

export function ExplanationKanban({ query, onOpen }: { query: ExplanationQuery; onOpen: (id: number) => void }) {
  const [lanes, setLanes] = useState<Record<string, Lane>>({}), revision = useRef(0);
  const statuses = Object.keys(EXPLANATION_STATES).filter(key => !query.status || key === query.status);
  const { search, complexCode, direction, status } = query;
  const load = async (key: string, page: number, version: number) => {
    setLanes(previous => ({ ...previous, [key]: { items: [], total: 0, page: 0, ...previous[key], loading: true, error: '' } }));
    try {
      const result = await exceptionExplanationsApi.list({ search, complexCode, direction, status: key, page, limit: 10 });
      if (version !== revision.current) return;
      setLanes(previous => ({ ...previous, [key]: { items: page === 1 ? result.items : [...previous[key].items, ...result.items], total: result.pagination.total, page, loading: false, error: '' } }));
    } catch (error) {
      if (version === revision.current) setLanes(previous => ({ ...previous, [key]: { ...previous[key], loading: false, error: apiErrorMessage(error) } }));
    }
  };
  useEffect(() => {
    const refresh = () => { const version = ++revision.current; setLanes({}); for (const key of Object.keys(EXPLANATION_STATES).filter(key => !status || key === status)) void load(key, 1, version); };
    refresh(); window.addEventListener('thaco_refresh_current_page', refresh);
    return () => { revision.current++; window.removeEventListener('thaco_refresh_current_page', refresh); };
  }, [search, complexCode, direction, status]);
  return <section aria-label="Kanban giải trình của chuyên viên" className="grid min-w-0 grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-5">
    {statuses.map(key => {
      const lane = lanes[key];
      return <section key={key} aria-label={EXPLANATION_STATES[key]} className={`min-w-0 space-y-3 rounded-xl border border-t-4 bg-slate-50 p-3 ${colors[key]}`}>
        <h2 className="flex items-center justify-between gap-2 text-sm font-bold"><span>{EXPLANATION_STATES[key]}</span><span aria-label={`Tổng ${EXPLANATION_STATES[key]}`} className="rounded-lg bg-white px-2 py-1 tabular-nums">{lane?.page ? lane.total : '—'}</span></h2>
        {!lane || lane.loading && !lane.items.length ? <p role="status" className="text-sm text-slate-500">Đang tải hồ sơ…</p> : <>
          {lane.error && <div role="alert" className="space-y-2 text-sm text-red-700"><p>{lane.error}</p><Button variant="outline" size="sm" onClick={() => void load(key, lane.page + 1, revision.current)}>Thử lại</Button></div>}
          {!lane.items.length && !lane.error && <p className="py-4 text-sm text-slate-500">Chưa có hồ sơ.</p>}
          {lane.items.map(row => <article key={row.id} className="min-w-0 space-y-2 rounded-xl border border-slate-200 bg-white p-3">
            <p className="flex flex-wrap gap-x-2 break-words text-xs text-slate-600"><strong className="text-emerald-800">GT-{row.id}</strong><span className="min-w-0">{row.unitName}</span></p>
            <h3 className="break-words text-sm font-bold">{(row.alertCount ?? 0) > 1 ? `${row.alertCount} mục vi phạm` : `${row.assetCode} · ${row.assetName}`}</h3>
            <p className="break-words text-sm">{row.title}</p>
            {row.automatic && !row.recipientId && ['WAITING', 'SUPPLEMENT'].includes(row.status) && <p className="text-xs font-semibold text-amber-800">Chưa có A04 nhận phiếu</p>}
            {row.dueAt && <p className="text-xs text-slate-600">Hạn · {new Date(row.dueAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Bangkok' })}
              {new Date(row.dueAt) < new Date() && row.status !== 'CLOSED' && <strong className="text-red-700"> · Quá hạn</strong>}
            </p>}
            <TableRowActions onView={() => onOpen(row.id)} />
          </article>)}
          {lane.items.length < lane.total && <Button type="button" variant="outline" size="sm" disabled={lane.loading} onClick={() => void load(key, lane.page + 1, revision.current)}>{lane.loading ? 'Đang tải…' : `Xem thêm (${lane.items.length}/${lane.total})`}</Button>}
        </>}
      </section>;
    })}
  </section>;
}
