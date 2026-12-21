import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Clock3, Minus } from 'lucide-react';
import { ALERT_PURPOSE_LABELS, alertPurpose, workflowActionLabel, workflowItemKey } from '../../utils/alertNavigation';
import { AlertItem } from '../../store/useAppStore';
import { exceptionExplanationsApi, OverdueDiarySource } from '../../api/exceptionExplanationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { OverdueDiarySources } from './OverdueDiarySources';

export function WorkflowNotice({ notices, onClose, onOpen, onInbox, onCollapse }: {
  notices: AlertItem[];
  onClose: (items: AlertItem[]) => void;
  onOpen: (alert: AlertItem) => void;
  onInbox: () => void;
  onCollapse: () => void;
}) {
  // Show one card per type so a batch of requests cannot crowd out diary reminders.
  const groups = new Map<string, AlertItem[]>();
  for (const item of notices) {
    const type = item.sourceType === 'FLEET_BORROWING_REMINDER' && String(item.id).endsWith(':PENDING_LENDER')
      ? 'PENDING_LENDER' : item.alertType || item.sourceType || 'SYSTEM';
    const group = groups.get(type) ?? [];
    group.push(item);
    groups.set(type, group);
  }
  return createPortal(
    <aside aria-label="Thông báo công việc" aria-live="polite" className="fixed inset-x-3 bottom-3 z-40 flex max-h-[70dvh] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:bottom-auto sm:left-auto sm:right-6 sm:top-20 sm:w-96">
      <div className="flex shrink-0 items-center gap-1 border-b bg-white py-2 pl-3 pr-2">
        <h2 className="mr-auto flex items-center gap-2 text-sm font-bold text-slate-900 sm:text-base"><Bell size={17} className="hidden text-emerald-700 min-[360px]:block" />Thông báo</h2>
        <button type="button" onClick={onInbox} title="Xem tất cả thông báo" aria-label={`Xem tất cả thông báo (${notices.length})`}
          className="min-h-9 min-w-11 rounded-lg px-2 text-base font-semibold tabular-nums text-emerald-700 hover:bg-emerald-50">
          + ({notices.length})
        </button>
        <button type="button" title="Ẩn thông báo cho đến khi bấm dấu +" onClick={onCollapse}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-emerald-50 hover:text-emerald-800">
          <Minus size={18} />
        </button>
      </div>
      <div className="min-h-0 divide-y divide-slate-100 overflow-y-auto overscroll-contain">
        {[...groups.values()].slice(0, 3).map(group => {
          const item = group[0];
          const late = item.overdueDiary;
          const missing = item.pendingDiary;
          const review = item.alertType === 'BORROWING_REVIEW';
          const label = late ? 'Nhật ký quá D+3' : missing ? 'Nhật ký còn thiếu' : review ? 'Phiếu mượn chờ duyệt'
            : item.sourceType === 'FLEET_BORROWING_REMINDER' && String(item.id).endsWith(':PENDING_LENDER')
              ? 'Yêu cầu mượn xe mới' : ALERT_PURPOSE_LABELS[alertPurpose(item)];
          const message = late ? `${late.unitName} · ${late.count} mục trong phiếu GT-${item.sourceId}`
            : missing ? `${missing.count} dòng đang chờ nhập hoàn thành.` : item.message;
          return <section key={workflowItemKey(item)} aria-label={label} className="space-y-2 p-4">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
              <span className={late ? 'text-rose-700' : review ? 'text-emerald-700' : 'text-sky-700'}>{label}</span>
              {group.length > 1 && <button type="button" className="rounded bg-slate-100 px-2 py-1" onClick={onInbox}>+{group.length - 1} khác</button>}
              {item.isRead && <span className="text-amber-700">Nhắc lại</span>}
            </div>
            {!missing && <h3 className="break-words font-semibold text-slate-900">{late ? 'Vi phạm quá D+3' : item.title}</h3>}
            <p className="break-words text-sm text-slate-600">{message}</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="outline" className="min-h-10" onClick={() => onClose([item])}>Đóng</Button>
              <Button size="sm" className="min-h-10" onClick={() => onOpen(item)}>
                {late ? late.canExplain ? 'Giải trình ngay' : 'Xem danh sách vi phạm' : missing ? 'Xem nhật ký còn thiếu' : workflowActionLabel(item)}
              </Button>
            </div>
          </section>;
        })}
      </div>
      <button type="button" onClick={() => onClose(notices)} className="flex min-h-11 w-full shrink-0 items-center justify-center gap-2 border-t bg-slate-50 text-sm font-semibold text-slate-700 hover:bg-slate-100">
        <Clock3 size={15} /> Nhắc lại sau 15 phút
      </button>
    </aside>, document.body,
  );
}

export function OverdueDiaryNoticeDetails({ notice, onClose }: { notice: AlertItem; onClose: () => void }) {
  const [items, setItems] = useState<OverdueDiarySource[]>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    void exceptionExplanationsApi.reminderDetails(notice.id, request.signal)
      .then(result => { if (!request.signal.aborted) setItems(result.overdueSources); })
      .catch(cause => { if (!request.signal.aborted) setError(apiErrorMessage(cause)); });
    return () => request.abort();
  }, [notice.id, attempt]);
  return createPortal(
    <Modal isOpen onClose={onClose} size="lg" title={`Nhật ký quá D+3 · GT-${notice.sourceId}`} subtitle={notice.overdueDiary?.unitName}>
      {error ? <div role="alert" className="space-y-2"><p className="text-red-700">{error}</p><Button variant="outline" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Tải lại</Button></div>
        : items ? <OverdueDiarySources items={items} /> : <p role="status">Đang tải danh sách xe…</p>}
    </Modal>, document.body,
  );
}
