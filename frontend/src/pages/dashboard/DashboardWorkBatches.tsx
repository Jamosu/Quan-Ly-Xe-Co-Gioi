import { useId, useState } from 'react';
import { Search, X, ChevronDown } from 'lucide-react';
import { Link } from 'react-router-dom';
import { OperationalReport } from '../../api/fleetOperationsApi';
import { canUsePath } from '../../store/usePermissions';

type Batch = OperationalReport['batches'][number];
const isOverdue = (batch: Batch) => batch.daysToDeadline != null && batch.daysToDeadline < 0 && batch.targetQuantity > 0 && batch.quantity < batch.targetQuantity;
function deadlineIndicator(batch: Batch) {
  if (batch.targetQuantity > 0 && batch.quantity >= batch.targetQuantity) return { tone: 'complete', label: 'Đủ khối lượng · Chưa đóng đợt' };
  if (!batch.expectedEndDate) return { tone: 'unknown', label: 'Chưa có hạn kết thúc' };
  if (batch.daysToDeadline == null) return { tone: 'unknown', label: 'Chưa có đánh giá thời hạn' };
  if (isOverdue(batch)) return { tone: 'overdue', label: `Trễ ${-batch.daysToDeadline} ngày` };
  if (batch.daysToDeadline < 0) return { tone: 'due', label: `Đã qua hạn ${-batch.daysToDeadline} ngày · Chưa có mục tiêu` };
  if (batch.daysToDeadline === 0) return { tone: 'due', label: 'Đến hạn hôm nay' };
  return { tone: 'remaining', label: `Còn ${batch.daysToDeadline} ngày đến hạn` };
}
export function DashboardWorkBatches({ batches, date, defaultExpanded = false, periodLabel = 'Hôm nay đã xác nhận' }: { batches: Batch[]; date: string; defaultExpanded?: boolean; periodLabel?: string }) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [searchText, setSearchText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const listId = useId();
  const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/gi, 'd').toLocaleLowerCase('vi-VN').trim();
  const query = normalize(searchQuery);
  const groups = new Map<string, { plan: Batch['plan']; rows: Batch[] }>();
  for (const batch of batches) {
    const key = batch.plan ? `PLAN:${batch.plan.id}` : `UNLINKED:${batch.managementUnitId}`;
    const group = groups.get(key) || { plan: batch.plan, rows: [] };
    group.rows.push(batch); groups.set(key, group);
  }
  const matching = [...groups.entries()].sort((a, b) => Number(!!b[1].plan) - Number(!!a[1].plan)).map(([key, group]) => {
    const planMatch = !query || [group.plan?.title, group.plan?.requestingEnterprise?.name, group.plan?.requestingUnit?.name].some(value => value && normalize(value).includes(query));
    const rows = planMatch ? group.rows : group.rows.filter(batch => [batch.title, batch.workLocation, batch.managementUnit?.name].some(value => value && normalize(value).includes(query)));
    return { key, ...group, rows };
  }).filter(group => group.rows.length > 0);
  const enterprises = new Map<string, { name: string; plans: typeof matching }>();
  for (const group of matching) {
    const enterprise = group.plan?.requestingEnterprise, unit = group.plan?.requestingUnit;
    const key = enterprise ? `ENTERPRISE:${enterprise.id}` : unit ? `UNIT:${unit.id}` : 'UNKNOWN';
    const entry = enterprises.get(key) || { name: enterprise?.name || unit?.name || 'Chưa xác định xí nghiệp yêu cầu', plans: [] };
    entry.plans.push(group); enterprises.set(key, entry);
  }
  const overdueCount = batches.filter(isOverdue).length;
  const number = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
  const day = (value: string) => new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Bangkok' });
  if (!batches.length) return null;
  return <section className="dashboard-work-batches" aria-label="Kế hoạch và đợt công việc">
    <div className="dashboard-work-batches-top">
      <div className="dashboard-work-batches-heading">
        <h3>Kế hoạch &amp; đợt công việc đang mở</h3>
        <div className="dashboard-work-batches-summary">
          <p>{groups.size} kế hoạch/nhóm · {batches.length} đợt · Lũy kế đến {day(date)}</p>
          {overdueCount > 0 && <span className="dashboard-batch-deadline overdue">Toàn phạm vi: {overdueCount} công việc trễ hạn</span>}
        </div>
      </div>
      <button type="button" className="dashboard-batch-toggle" aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(value => !value)}>{expanded ? 'Thu gọn' : 'Xem kế hoạch'}<ChevronDown size={15} className={expanded ? 'rotate-180' : ''} /></button>
      <form className="dashboard-batch-search" onSubmit={event => { event.preventDefault(); setSearchQuery(searchText.trim()); setExpanded(true); }}>
        <input type="search" aria-label="Tìm kế hoạch và đợt công việc" placeholder="Tìm xí nghiệp, kế hoạch, công việc, lô/thửa…" value={searchText} onChange={event => setSearchText(event.target.value)} />
        <button type="submit"><Search size={15} />Tìm kiếm</button>
        {query && <button type="button" className="dashboard-batch-clear" aria-label="Xóa tìm kiếm kế hoạch" onClick={() => { setSearchText(''); setSearchQuery(''); }}><X size={15} /></button>}
      </form>
    </div>
    {expanded && <div id={listId} className="dashboard-batch-results" aria-live="polite">
    {query && <p className="text-xs text-slate-500">{matching.reduce((sum, group) => sum + group.rows.length, 0)} đợt phù hợp</p>}
    {!matching.length && <p className="text-sm text-slate-500">Không tìm thấy kế hoạch hoặc công việc phù hợp.</p>}
    {[...enterprises.entries()].map(([enterpriseKey, enterprise]) => {
      const rows = enterprise.plans.flatMap(plan => plan.rows), lateCount = rows.filter(isOverdue).length;
      return <details key={`${enterpriseKey}:${query}`} open={query || defaultExpanded ? true : undefined} className="dashboard-batch-enterprise" aria-label={`Xí nghiệp yêu cầu: ${enterprise.name}`}>
        <summary className="dashboard-batch-enterprise-heading">
          <div className="dashboard-batch-enterprise-main">
            <h4>{enterprise.name}</h4>
            <span className="dashboard-batch-requester">(yêu cầu)</span>
            <p>{enterprise.plans.length} kế hoạch/nhóm · {rows.length} công việc</p>
          </div>
          <span className="dashboard-batch-enterprise-count">{lateCount > 0 && <span className="dashboard-batch-deadline overdue">{lateCount} việc trễ hạn</span>}<ChevronDown size={15} /></span>
        </summary>
        <div className="dashboard-batch-enterprise-plans">
    {enterprise.plans.map(group => {
      const key = group.key;
      const starts = group.rows.map(batch => batch.startDate).sort(), ends = group.rows.flatMap(batch => batch.expectedEndDate ? [batch.expectedEndDate] : []).sort();
      const missingEnds = group.rows.length - ends.length, lateCount = group.rows.filter(isOverdue).length;
      return <details key={`${key}:${query}`} open={query || defaultExpanded ? true : undefined} className="dashboard-batch-plan" aria-label={group.plan?.title || 'Đợt chưa liên kết kế hoạch'}>
        <summary className="dashboard-batch-plan-heading">
          <div className="dashboard-batch-plan-main">
            <h5 className="dashboard-batch-plan-title">{group.plan?.title || 'Đợt chưa liên kết kế hoạch'}</h5>
            <p className="dashboard-batch-plan-dates">Thời gian các đợt mở: {day(starts[0])} → {missingEnds ? `Chưa đủ hạn kết thúc (${missingEnds} việc)` : day(ends[ends.length - 1])}</p>
          </div>
          <span className="dashboard-batch-plan-count">
            {lateCount > 0 && <span className="dashboard-batch-deadline overdue">{lateCount} việc trễ hạn</span>}
            <span>{group.rows.length} công việc</span>
            <ChevronDown size={15} />
          </span>
        </summary>
        {group.plan && canUsePath('/ke-hoach-xi-nghiep') && (
          <div className="dashboard-batch-plan-toolbar">
            <Link to={`/ke-hoach-xi-nghiep/${group.plan.id}`} className="dashboard-batch-plan-link">Xem kế hoạch ↗</Link>
          </div>
        )}
        <div className={`dashboard-batch-jobs${group.rows.length === 1 ? ' dashboard-batch-jobs--single' : ''}`}>
        {group.rows.map(batch => {
          const deadline = deadlineIndicator(batch);
          return <div key={batch.id} className="dashboard-batch-job" aria-label={`Đợt ${batch.title}`}>
          <div className="dashboard-batch-job-heading">
            <h6 className="dashboard-batch-job-title">{batch.title}</h6>
            <div className="dashboard-batch-job-status">
              <span className={`dashboard-batch-deadline ${deadline.tone}`}>{deadline.label}</span>
              <div className="dashboard-batch-progress">
                <strong>{batch.progress == null ? 'Chưa có mục tiêu' : `${number(batch.progress)}%`}</strong>
                <span>Lũy kế đợt</span>
              </div>
            </div>
          </div>
          <div className="dashboard-batch-meta">
            <p><strong>Địa điểm / Lô, thửa:</strong> {batch.workLocation || 'Chưa ghi nhận'}</p>
            <p>Thực hiện: {batch.managementUnit?.name || `Đơn vị #${batch.managementUnitId}`}</p>
            <p className="dashboard-batch-meta-dates"><strong>Kế hoạch:</strong> Từ {day(batch.startDate)} đến {batch.expectedEndDate ? day(batch.expectedEndDate) : 'Chưa có ngày dự kiến kết thúc'}</p>
          </div>
          <div className="dashboard-batch-track" role="progressbar" aria-label={`Tiến độ ${batch.title}`} aria-valuenow={batch.progress == null ? undefined : Math.min(100, Math.max(0, batch.progress))} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${Math.min(100, Math.max(0, batch.progress || 0))}%` }} /></div>
          <div className="dashboard-batch-quantities"><span>{periodLabel}: <b>{batch.periodQuantity == null ? 'Chưa có dữ liệu' : `${number(batch.periodQuantity)} ${batch.outputUnit}`}</b></span><span>Lũy kế: <b>{number(batch.quantity)} / {number(batch.targetQuantity)} {batch.outputUnit}</b></span>{batch.targetQuantity > 0 && <span>Còn lại: <b>{number(Math.max(0, batch.targetQuantity - batch.quantity))} {batch.outputUnit}</b></span>}</div>
        </div>; })}
        </div>
      </details>;
    })}
        </div>
      </details>;
    })}
    </div>}
  </section>;
}
