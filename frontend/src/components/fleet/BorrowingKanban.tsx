import React from 'react';
import type { FleetBorrowing } from '../../api/fleetBorrowingsApi';
import { BORROWING_STAGES } from '../../api/fleetBorrowingsApi';
import { BORROWING_STATUSES, borrowingCurrentMilestone, borrowingDateTime } from '../../utils/fleetBorrowingView';
import { TableRowActions } from '../common/TableRowActions';
import { BorrowingQuickApproval } from './BorrowingQuickApproval';

const KANBAN_STYLES: Record<string, {
  borderTop: string;
  headerBg: string;
  badgeBg: string;
  badgeText: string;
  accentBar: string;
}> = {
  SENT: {
    borderTop: 'border-t-4 border-t-sky-500',
    headerBg: 'bg-sky-50/80 border border-sky-100 text-sky-950',
    badgeBg: 'bg-sky-100',
    badgeText: 'text-sky-800',
    accentBar: 'border-l-4 border-l-sky-500',
  },
  ACCEPTED: {
    borderTop: 'border-t-4 border-t-amber-500',
    headerBg: 'bg-amber-50/80 border border-amber-100 text-amber-950',
    badgeBg: 'bg-amber-100',
    badgeText: 'text-amber-800',
    accentBar: 'border-l-4 border-l-amber-500',
  },
  APPROVED: {
    borderTop: 'border-t-4 border-t-emerald-500',
    headerBg: 'bg-emerald-50/80 border border-emerald-100 text-emerald-950',
    badgeBg: 'bg-emerald-100',
    badgeText: 'text-emerald-800',
    accentBar: 'border-l-4 border-l-emerald-500',
  },
  RETURNED: {
    borderTop: 'border-t-4 border-t-purple-500',
    headerBg: 'bg-purple-50/80 border border-purple-100 text-purple-950',
    badgeBg: 'bg-purple-100',
    badgeText: 'text-purple-800',
    accentBar: 'border-l-4 border-l-purple-500',
  },
  RETURN_CONFIRMED: {
    borderTop: 'border-t-4 border-t-teal-600',
    headerBg: 'bg-teal-50/80 border border-teal-100 text-teal-950',
    badgeBg: 'bg-teal-100',
    badgeText: 'text-teal-800',
    accentBar: 'border-l-4 border-l-teal-600',
  },
  REJECTED: {
    borderTop: 'border-t-4 border-t-rose-500',
    headerBg: 'bg-rose-50/80 border border-rose-100 text-rose-950',
    badgeBg: 'bg-rose-100',
    badgeText: 'text-rose-800',
    accentBar: 'border-l-4 border-l-rose-500',
  },
};

export const BorrowingKanban: React.FC<{ records: FleetBorrowing[]; onOpen: (record: FleetBorrowing) => void; onChanged: (record: FleetBorrowing) => void }> = ({ records, onOpen, onChanged }) => (
  <section aria-label="Kanban mượn và cho mượn" className="grid min-w-0 grid-cols-1 items-start gap-3.5 md:grid-cols-2 xl:grid-cols-5">
    {BORROWING_STATUSES.filter(status => status.key !== 'REJECTED' || records.some(row => row.stage === 'REJECTED')).map(status => {
      const rows = records.filter(row => (status.stages as readonly string[]).includes(row.stage));
      const style = KANBAN_STYLES[status.key] || KANBAN_STYLES.SENT;
      return (
        <section key={status.key} aria-label={status.label} className={`min-w-0 rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3 shadow-2xs ${style.borderTop}`}>
          <h3 className={`mb-3 flex items-center justify-between gap-2 rounded-xl p-2.5 text-sm font-bold shadow-2xs ${style.headerBg}`}>
            <span>{status.label}</span>
            <span className={`flex h-6 min-w-6 items-center justify-center rounded-lg px-2 text-xs font-black tabular-nums shadow-2xs ${style.badgeBg} ${style.badgeText}`}>{rows.length}</span>
          </h3>
          <div className="space-y-3">
            {!rows.length && (
              <p className="rounded-xl border border-dashed border-slate-200 bg-white/50 py-8 text-center text-xs text-slate-400">Không có phiếu</p>
            )}
            {rows.map(row => (
              <article key={row.id} className={`min-w-0 rounded-xl border border-slate-200/80 bg-white p-3.5 shadow-xs transition-all hover:border-slate-300 hover:shadow-md ${style.accentBar}`}>
                <button type="button" aria-label={`Mở phiếu ${row.code}`} onClick={() => onOpen(row)} className="w-full space-y-2 text-left text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <p className="break-words font-extrabold text-primary">{row.code}</p>
                    <span className="text-[10px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded">v{row.version}</span>
                  </div>
                  <p className="break-words font-bold text-slate-900">{row.assetCode} · {row.assetName}</p>
                  <p className="break-words text-slate-600 font-medium">{row.fromUnitName} → {row.toUnitName}</p>
                  <p className="break-words text-slate-500 line-clamp-2">{row.purpose}</p>
                  <p className="text-slate-500 font-medium">{new Date(row.startAt).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} – {new Date(new Date(row.endAt).getTime() - 1).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>
                  <p className="text-slate-600 font-semibold">{BORROWING_STAGES[row.stage]}</p>
                  {row.overdue && <p className="font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded border border-rose-200">Quá hạn · Chưa trả xe</p>}
                  <time className="block text-[10.5px] text-slate-400" dateTime={borrowingCurrentMilestone(row)?.at || undefined}>{borrowingDateTime(borrowingCurrentMilestone(row)?.at)}</time>
                </button>
                <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-2.5">
                  <TableRowActions onView={() => onOpen(row)} viewTitle={`Xem chi tiết ${row.code}`} />
                  <BorrowingQuickApproval record={row} onChanged={onChanged} />
                </div>
              </article>
            ))}
          </div>
        </section>
      );
    })}
  </section>
);
