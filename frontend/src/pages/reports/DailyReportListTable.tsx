import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Minus, Plus } from 'lucide-react';
import { DailyEntry } from '../../api/dailyReportsApi';
import { Button } from '../../components/common/Button';
import { PageSizeSelect } from '../../components/data-display/PageSizeSelect';
import { SortDirection } from '../../components/data-display/TableSortToggle';
import { ResponsiveTable } from '../../components/data-display/ResponsiveTable';
import { TableActionCell } from '../../components/data-display/TableActionCell';
import { DAILY_REPORT_FIELDS } from '../../utils/dailyReportFields';
import { activityLabels, DAILY_STATUSES, WORK_DIARY_STATUSES, dailySupplementalLabel } from '../../utils/dailyReportForm';
import { DailyReportSheetHead } from './DailyReportSheetHead';
import './DailyReportSheet.css';

export function DailyReportListTable({ rows, page = 1, limit = 30, total = rows.length, loading = false, detail = false, diary = false, onPage, onLimit, onOpen, reviewActions, sortDirection = 'asc', onSortDirectionChange }: {
  sortDirection?: SortDirection; onSortDirectionChange?: (direction: SortDirection) => void;
  reviewActions?: (row: DailyEntry) => ReactNode;
  rows: DailyEntry[]; page?: number; limit?: number; total?: number; loading?: boolean; detail?: boolean; diary?: boolean;
  onPage?: (page: number) => void; onLimit?: (limit: number) => void; onOpen?: (row: DailyEntry) => void;
}) {
  const [zoom, setZoom] = useState(100), [dragging, setDragging] = useState(false);
  const board = useRef<HTMLDivElement>(null), drag = useRef<{ pane: HTMLElement; x: number; left: number } | null>(null);
  useEffect(() => {
    const element = board.current; if (!element) return;
    const wheel = (event: WheelEvent) => { if (!event.ctrlKey || !event.deltaY) return; event.preventDefault(); setZoom(value => Math.max(50, Math.min(150, value + (event.deltaY < 0 ? 10 : -10)))); };
    element.addEventListener('wheel', wheel, { passive: false }); return () => element.removeEventListener('wheel', wheel);
  }, []);
  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => { drag.current = null; setDragging(false); if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); };
  return <section className="min-w-0 space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500"><p>{detail ? 'Kéo hoặc cuộn trong bảng để xem đầy đủ nhật ký.' : 'Bấm ID nhật ký để xem chi tiết.'}</p><div role="group" aria-label="Thu phóng danh sách" className="hidden items-center gap-1 lg:flex"><Button size="sm" variant="outline" aria-label="Thu nhỏ bảng" disabled={zoom <= 50} onClick={() => setZoom(value => Math.max(50, value - 10))} icon={<Minus className="h-3.5 w-3.5" />} /><output aria-label="Tỷ lệ thu phóng" aria-live="polite" className="w-10 text-center">{zoom}%</output><Button size="sm" variant="outline" aria-label="Phóng to bảng" disabled={zoom >= 150} onClick={() => setZoom(value => Math.min(150, value + 10))} icon={<Plus className="h-3.5 w-3.5" />} /><Button size="sm" variant="ghost" onClick={() => setZoom(100)}>100%</Button></div></div>
    <div ref={board} className={`daily-list-sheet min-w-0 overflow-hidden rounded-xl border bg-white ${dragging ? 'daily-entry-dragging' : ''}`} onPointerDown={event => {
      if (event.button !== 0 || event.pointerType !== 'mouse') return;
      const target = event.target as HTMLElement, pane = target.closest<HTMLElement>('.data-table-scroll');
      if (!pane || target.closest('button, a, input, select, textarea, label')) return;
      drag.current = { pane, x: event.clientX, left: pane.scrollLeft }; event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault(); setDragging(true);
    }} onPointerMove={event => { if (drag.current) drag.current.pane.scrollLeft = drag.current.left + drag.current.x - event.clientX; }} onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={() => { drag.current = null; setDragging(false); }} onKeyDown={event => {
      if (!event.ctrlKey || !['+', '=', '-', '0'].includes(event.key)) return; event.preventDefault(); setZoom(value => event.key === '0' ? 100 : Math.max(50, Math.min(150, value + (event.key === '-' ? -10 : 10))));
    }}>
      <ResponsiveTable sortable={!detail} sortDirection={sortDirection} onSortDirectionChange={onSortDirectionChange} primaryColumns={diary ? [0, 1, 2, 3, 4, 5, 10, 15, 19, 23, 25] : [0, 1, 2, 3, 4, 6, 8]} paginate={false} aria-label={detail ? 'Chi tiết nhật ký dạng bảng' : 'Danh sách báo cáo ngày theo tháng'} tabIndex={0} style={{ zoom: zoom / 100 }}>
        <DailyReportSheetHead diary={diary} audit={diary} actions={diary} showUnit={diary} />
        <tbody>{loading ? <tr><td colSpan={diary ? 26 : 19} role="status">Đang tải báo cáo…</td></tr> : rows.length ? rows.map((row, index) => {
          const number = sortDirection === 'desc' ? total - (page - 1) * limit - index : (page - 1) * limit + index + 1;
          const supplemental = dailySupplementalLabel(row.valuesJson);
          return <tr key={`${row.reportKind || 'WORK'}-${row.id}`}>{diary && <td className="tabular-nums">{row.workCode || '—'}</td>}<td>{onOpen ? <button type="button" title="Xem chi tiết" aria-label={row.displayCode ? `Xem nhật ký ${row.displayCode}` : `Xem báo cáo STT ${number}`} className="daily-report-number font-semibold text-emerald-800 underline" onClick={() => onOpen(row)}>{row.displayCode || number}</button> : detail ? number : row.displayCode || number}</td>{diary && <td>{row.valuesJson.unitName || row.snapshotJson?.unitName || '—'}</td>}{DAILY_REPORT_FIELDS.map(field => {
            const value = row.valuesJson[field.key];
            return <td key={field.key} className="whitespace-pre-wrap break-words">
              {value == null ? '' : field.key === 'workDate' ? String(value).split('-').reverse().join('/') :
                diary && field.key === 'actualOutput' && row.valuesJson.outputUnit ? `${value} ${row.valuesJson.outputUnit}` : value}
              {field.key === 'equipmentName' && supplemental && <span className="block text-slate-600">Kèm {supplemental}</span>}
            </td>;
          })}{diary && <>
            <td>{activityLabels[row.activity || 'WORKING']}<p className="whitespace-pre-wrap">{row.valuesJson.activityReason}</p></td>
            <td className="whitespace-pre-wrap">{row.valuesJson.lateEntryReason}</td>
            <td>{(row.reportKind === 'ACTIVITY' ? DAILY_STATUSES : WORK_DIARY_STATUSES)[row.status]}</td>
            <td>{row.createdBy?.fullName || '—'}{row.valuesJson.lastEditorName && <small className="block text-slate-600">Sửa: {row.valuesJson.lastEditorName}{row.valuesJson.lastEditedAt && <><br />{new Date(String(row.valuesJson.lastEditedAt)).toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok' })}</>}</small>}</td>
            <td className="daily-entry-actions">
              <TableActionCell>
                {reviewActions?.(row)}
                {onOpen && <Button size="sm" variant="outline" onClick={() => onOpen(row)}>Xem / Xử lý</Button>}
              </TableActionCell>
            </td>
          </>}</tr>;
        }) : Array.from({ length: 5 }, (_, index) => <tr key={`empty-${index}`} aria-label={`Dòng trống ${index + 1}`} className="daily-report-empty-row">{Array.from({ length: diary ? 26 : 19 }, (_, column) => <td key={column}>&nbsp;</td>)}</tr>)}</tbody>
      </ResponsiveTable>
    </div>
    {!detail && onLimit && <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-3 text-sm"><p>{total} dòng báo cáo · Trang {page}/{Math.max(1, Math.ceil(total / limit))}</p><PageSizeSelect value={limit} onChange={onLimit} disabled={loading} /><div className="flex gap-2"><Button variant="outline" disabled={loading || page <= 1} onClick={() => onPage?.(page - 1)}>Trang trước</Button><Button variant="outline" disabled={loading || page * limit >= total} onClick={() => onPage?.(page + 1)}>Trang sau</Button></div></div>}
  </section>;
}
