import { Link } from 'react-router-dom';
import { OverdueDiarySource } from '../../api/exceptionExplanationsApi';
import { ResponsiveTable } from '../data-display/ResponsiveTable';

const date = (day: string) => day.split('-').reverse().join('/');
const period = (from: string, to: string) => from === to ? date(from) : `${date(from)} – ${date(to)}`;
const code = (item: OverdueDiarySource, link: boolean) => link
  ? <Link className="font-semibold text-emerald-800 underline" to={`/ngoai-le-van-hanh?id=${item.id}`}>{item.assetCode}</Link>
  : <strong>{item.assetCode}</strong>;
const diaryStatus = (item: OverdueDiarySource) => item.status === 'RESOLVED' ? 'Đã xử lý' : item.reportedLate ? 'Đã bổ sung trễ' : 'Chưa báo cáo';

export function OverdueDiarySources({ items, linkSources = false }: { items: OverdueDiarySource[]; linkSources?: boolean }) {
  const schedule = items.flatMap(item => item.scheduleGap ? [{ item, gap: item.scheduleGap }] : []);
  const diaryByAsset = new Map<string, Map<string, OverdueDiarySource>>();
  for (const item of items) {
    if (item.reportOverdue === false) continue;
    const key = item.assetKey || item.assetCode;
    let dates = diaryByAsset.get(key);
    if (!dates) { dates = new Map(); diaryByAsset.set(key, dates); }
    dates.set(item.reportDate, item);
  }
  const compareAsset = (a: OverdueDiarySource, b: OverdueDiarySource) => a.assetCode.localeCompare(b.assetCode, 'vi', { numeric: true });
  schedule.sort((a, b) => compareAsset(a.item, b.item) || a.gap.from.localeCompare(b.gap.from));
  const diary = [...diaryByAsset.values()].map(dates => [...dates.values()].sort((a, b) => a.reportDate.localeCompare(b.reportDate)))
    .sort((a, b) => compareAsset(a[0], b[0]));
  return <div className="min-w-0 space-y-4">
    {!!schedule.length && <section className="min-w-0 space-y-2">
      <h4 className="font-semibold">Chưa giao việc</h4>
      <ResponsiveTable aria-label="Chưa giao việc" showColumnTabs={false} sortable={false}>
        <thead><tr><th scope="col">Xe / MMTB</th><th scope="col">Khoảng ngày vi phạm</th><th scope="col">Số ngày</th><th scope="col">Trạng thái</th></tr></thead>
        <tbody>{schedule.map(({ item, gap }) => <tr key={item.id}>
          <td>{code(item, linkSources)}<span className="block text-xs text-slate-600">{item.assetName}</span></td>
          <td>{period(gap.from, gap.to)}</td><td><strong>{gap.days} ngày</strong></td><td>{gap.active ? 'Chưa giao việc' : 'Đã kết thúc'}</td>
        </tr>)}</tbody>
      </ResponsiveTable>
    </section>}
    {[
      { title: 'Xe/MMTB quá hạn nhật ký', resource: 'Xe / MMTB', rows: diary.filter(group => !group[0].assetKey?.startsWith('DRIVER:')) },
      { title: 'Tài xế quá hạn nhật ký', resource: 'Tài xế', rows: diary.filter(group => group[0].assetKey?.startsWith('DRIVER:')) },
    ].filter(section => section.rows.length > 0).map(section => <section key={section.title} className="min-w-0 space-y-2">
      <h4 className="font-semibold">{section.title}</h4>
      <ResponsiveTable aria-label={section.title} showColumnTabs={false} sortable={false}>
        <thead><tr><th scope="col">{section.resource}</th><th scope="col">Ngày vi phạm</th><th scope="col">Số ngày</th></tr></thead>
        <tbody>{section.rows.map(rows => {
          const first = rows[0];
          return <tr key={first.assetKey || first.assetCode}>
            <td><strong>{first.assetCode}</strong><span className="block text-xs text-slate-600">{first.assetName}</span></td>
            <td><details>
              <summary className="cursor-pointer text-emerald-800">{period(first.reportDate, rows.at(-1)!.reportDate)}</summary>
              <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-left text-xs" aria-label={`Ngày nhật ký quá hạn của ${first.assetCode}`}>
                {rows.map(item => <li key={item.id}>
                  {linkSources ? <Link className="font-semibold text-emerald-800 underline" to={`/ngoai-le-van-hanh?id=${item.id}`}>{date(item.reportDate)}</Link> : date(item.reportDate)} · {diaryStatus(item)}
                </li>)}
              </ul>
            </details></td>
            <td><strong>{rows.length} ngày</strong></td>
          </tr>;
        })}</tbody>
      </ResponsiveTable>
    </section>)}
  </div>;
}
