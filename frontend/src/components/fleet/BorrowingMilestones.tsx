import React from 'react';
import type { FleetBorrowing } from '../../api/fleetBorrowingsApi';
import { borrowingDateTime, borrowingMilestones } from '../../utils/fleetBorrowingView';

export const BorrowingMilestones: React.FC<{ record: FleetBorrowing }> = ({ record }) => <section aria-label="Mốc thời gian phiếu mượn" className="rounded-xl border border-slate-200 p-4">
  <h3 className="mb-3 font-bold">Mốc thời gian xử lý</h3>
  <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">{borrowingMilestones(record).map(milestone => <li key={milestone.key} className={`min-w-0 rounded-lg border p-3 text-xs ${milestone.at ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'}`}>
    <p className="font-semibold">{milestone.label}</p><time className="mt-2 block" dateTime={milestone.at || undefined}>{milestone.at ? borrowingDateTime(milestone.at) : milestone.optional ? 'Tùy chọn' : 'Chưa có mốc thời gian'}</time>
    {milestone.actor && <p className="mt-1 break-words text-slate-600">{milestone.actor}</p>}
  </li>)}</ol>
</section>;
