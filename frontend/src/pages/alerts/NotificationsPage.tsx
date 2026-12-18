import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowRightLeft, CalendarCheck, CheckCheck, ClipboardList, Inbox, MapPin, MessageSquare, Search } from 'lucide-react';
import { useNotifications } from '../../hooks/NotificationContext';
import { useAppStore, type AlertItem } from '../../store/useAppStore';
import { canUsePath, usePermissions } from '../../store/usePermissions';
import { OverdueDiaryNoticeDetails } from '../../components/fleet/OverdueDiaryNotice';
import { ALERT_PURPOSE_LABELS, alertPurpose, compareOperationalAlerts, requiresFollowUp, resolveAlertTarget, workflowActionLabel, workflowItemKey } from '../../utils/alertNavigation';

const icons = { DIARY: ClipboardList, EXPLANATION: MessageSquare, LOCATION: MapPin, HANDOVER: ArrowRightLeft, BORROWING: CalendarCheck };
const urgent = (item: AlertItem) => item.alertType === 'BORROWING_REVIEW' || item.severity !== 'INFO' || !!item.overdueDiary || !!item.pendingDiary;
function priority(item: AlertItem, code?: string) {
  if (item.overdueDiary || item.alertType === 'BORROWING_REVIEW') return 0;
  if (item.pendingDiary || item.severity === 'CRITICAL') return 1;
  if (item.severity === 'WARNING') return 2;
  if (code === 'A03' && item.sourceType === 'WORK_LOCATION_PROPOSAL') return 3;
  if (code === 'A05' && alertPurpose(item) === 'DIARY') return 3;
  if (item.sourceType === 'FLEET_DIARY_REVIEW') return 4;
  return 5;
}
const when = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' });
const filters = ['Tất cả', 'Chờ xử lý', 'Chưa xem', 'Ưu tiên', 'Đã xem'] as const;

export default function NotificationsPage() {
  const feed = useNotifications();
  const user = useAppStore(s => s.currentUser);
  const access = usePermissions(s => s.access);
  if (!feed?.workflow) return null;
  const role = user?.role === 'SUPER_ADMIN' ? 'Admin' : access?.groupName || access?.groupCode;
  return <div className="min-w-0 space-y-3">
    <p className="text-sm text-slate-600">{role}{role && ' · '}Trong phạm vi được giao</p>
    <Tasks key={feed.key} feed={feed} />
  </div>;
}

function Tasks({ feed }: { feed: NonNullable<ReturnType<typeof useNotifications>> }) {
  const navigate = useNavigate();
  const group = usePermissions(state => state.access?.groupCode);
  const [filter, setFilter] = useState<typeof filters[number]>('Tất cả');
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<AlertItem>();
  const [limit, setLimit] = useState(20);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const markAll = async () => {
    setSaving(true);
    setError('');
    try { await feed.markAllSeen(); }
    catch { setError('Một số thông báo chưa lưu được lượt xem. Vui lòng thử lại.'); }
    finally { setSaving(false); }
  };
  const seen = (item: AlertItem) => {
    void feed.markSeen(item).catch(() => setError('Chưa lưu được trạng thái đã xem.'));
  };
  const matches = (item: AlertItem, tab: typeof filter) => tab === 'Tất cả' || (tab === 'Chờ xử lý' ? requiresFollowUp(item) : tab === 'Ưu tiên' ? urgent(item) : !!item.isRead === (tab === 'Đã xem'));
  const search = query.trim().toLocaleLowerCase('vi');
  const items = feed.items.filter(item => [item.title, item.message, item.unit, item.vehicle?.code, item.overdueDiary?.unitName, ALERT_PURPOSE_LABELS[alertPurpose(item)]]
    .join(' ').toLocaleLowerCase('vi').includes(search));
  const rows = items.filter(item => matches(item, filter)).sort((a,b) =>
    Number(!!a.isRead) - Number(!!b.isRead) || priority(a,group) - priority(b,group) || compareOperationalAlerts(a,b));
  return <section aria-label="Việc của tôi" className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-4 py-3">
      <p className="text-sm text-slate-600">Việc chưa xử lý sẽ được nhắc lại sau 15 phút.</p>
      <button type="button" onClick={() => void markAll()} disabled={saving || !feed.items.some(item => !item.isRead)}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 disabled:cursor-default disabled:opacity-50">
        <CheckCheck size={17} />{saving ? 'Đang lưu…' : 'Đã xem tất cả'}
      </button>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-3 sm:p-4">
      <div className="flex flex-wrap gap-1">{filters.map(tab => <button type="button" key={tab} aria-pressed={filter === tab}
        onClick={() => { setFilter(tab); setLimit(20); }}
        className={'min-h-10 rounded-lg px-3 text-sm font-semibold ' + (filter === tab ? 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200' : 'text-slate-600 hover:bg-slate-50')}>
        {tab} <span className="ml-1 text-xs tabular-nums">{feed.loading ? '…' : items.filter(item => matches(item,tab)).length}</span>
      </button>)}</div>
      <label className="flex min-h-10 w-full items-center gap-2 rounded-lg border border-slate-200 px-3 text-slate-500 focus-within:border-emerald-600 sm:w-72">
        <Search size={16} /><input className="min-w-0 flex-1 bg-transparent text-sm text-slate-800 outline-none" type="search" aria-label="Tìm thông báo"
          placeholder="Tìm nội dung, xe, đơn vị…" value={query} onChange={e => { setQuery(e.target.value); setLimit(20); }} />
      </label>
    </div>
    {feed.errors.length > 0 && <p role="status" className="bg-amber-50 px-5 py-3 text-sm text-amber-900">Chưa tải được {feed.errors.join(', ')}. Dùng nút làm mới trên thanh công cụ để thử lại.</p>}
    {error && <p role="alert" className="px-5 py-3 text-sm text-rose-800">{error}</p>}
    {feed.loading ? <p role="status" className="p-8 text-center">Đang tải thông báo…</p> : !rows.length ?
      <div className="px-4 py-12 text-center text-sm font-medium text-slate-600"><Inbox className="mx-auto mb-3 text-slate-400" size={32} />
        {search || filter !== 'Tất cả' ? 'Không có thông báo phù hợp.' : feed.errors.length ? 'Chưa có dữ liệu từ các nguồn đã tải.' : 'Hiện chưa có việc cần theo dõi.'}</div> :
      <ul className="divide-y divide-slate-100">{rows.slice(0,limit).map(item => {
        const purpose = alertPurpose(item);
        const Icon = icons[purpose as keyof typeof icons] || Inbox;
        const path = resolveAlertTarget(item);
        const showDetails = item.overdueDiary && !item.overdueDiary.canExplain;
        const target = path && canUsePath(path);
        const time = new Date(item.occurredAt || item.createdAt);
        return <li key={workflowItemKey(item)} className={'flex items-start gap-3 px-3 py-4 sm:gap-4 sm:px-5 ' + (item.isRead ? '' : 'bg-emerald-50/30')}>
          <span className={'shrink-0 rounded-xl p-2.5 ' + (urgent(item) ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600')}><Icon size={19} /></span>
          <div className="min-w-0 flex-1 sm:flex sm:items-center sm:gap-4">
            <div className="min-w-0 flex-1 break-words">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                {!item.isRead && <span aria-label="Chưa xem" className="h-2 w-2 rounded-full bg-emerald-600" />}
                <span className="font-semibold text-slate-700">{ALERT_PURPOSE_LABELS[purpose]}</span>
                {urgent(item) && <span className="rounded bg-rose-100 px-1.5 py-0.5 font-semibold text-rose-800">Ưu tiên</span>}
                {requiresFollowUp(item) && <span className="rounded bg-amber-50 px-1.5 py-0.5 font-medium text-amber-800">Chờ xử lý</span>}
                {item.unit || item.overdueDiary?.unitName}
                {!item.pendingDiary && Number.isFinite(time.getTime()) && <time dateTime={time.toISOString()}>{when.format(time)}</time>}
              </div>
              <h2 className="mt-1 text-sm font-bold text-slate-900">{item.title}</h2>
              <p className="mt-1 text-sm leading-5 text-slate-600">{item.message}</p>
            </div>
            <div className="mt-2 flex shrink-0 flex-wrap items-center gap-2 sm:mt-0">
              {!item.isRead && <button type="button" title="Đánh dấu đã xem" aria-label={'Đánh dấu đã xem ' + item.title} onClick={() => seen(item)}
                className="rounded-lg p-2.5 text-slate-500 hover:bg-slate-100"><CheckCheck size={18} /></button>}
              {(showDetails || target) && <button type="button" className="flex min-h-10 items-center gap-2 rounded-lg border border-emerald-200 bg-white px-3 text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
                onClick={() => { if (showDetails) setDetail(item); else if (path) { seen(item); navigate(path); } }}>
                {workflowActionLabel(item)}<ArrowRight size={15} />
              </button>}
            </div>
          </div>
        </li>;
      })}</ul>}
    {rows.length > limit && <button className="w-full border-t py-3 text-sm font-semibold text-emerald-800" onClick={() => setLimit(limit+20)}>Xem thêm ({rows.length-limit})</button>}
    {detail && <OverdueDiaryNoticeDetails notice={detail} onClose={() => { seen(detail); setDetail(undefined); }} />}
  </section>;
}
