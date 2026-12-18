import { useEffect, useState } from 'react';
import { dailyReportsApi, DailyDuplicateRow } from '../../api/dailyReportsApi';
import { DailyForm } from '../../utils/dailyReportForm';
import { dailyDuplicateKey } from '../../utils/dailyReportDuplicates';

export function DailyReportDuplicateWarning({ rows, excludeId, revision = 0 }: { rows: DailyForm[]; excludeId?: number; revision?: number }) {
  const [existing, setExisting] = useState<Array<DailyDuplicateRow & { managementUnitId: string }>>([]), [failed, setFailed] = useState(false);
  const dates = JSON.stringify([...new Set(rows.filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row.reportDate) && Number(row.managementUnitId) > 0).map(row => `${row.reportDate}:${row.managementUnitId}`))].sort());
  const identities = JSON.stringify([...new Set(rows.map(dailyDuplicateKey).filter(Boolean))].sort());
  useEffect(() => {
    const controller = new AbortController(); setExisting([]); setFailed(false);
    const timer = setTimeout(() => { Promise.all((JSON.parse(dates) as string[]).map(async value => { const [date, unit] = value.split(':'); return (await dailyReportsApi.duplicates(date, Number(unit), controller.signal)).map(row => ({ ...row, managementUnitId: unit })); })).then(data => { if (!controller.signal.aborted) setExisting(data.flat()); }).catch(() => { if (!controller.signal.aborted) setFailed(true); }); }, 350);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [dates, identities, revision]);
  const warnings = rows.flatMap((row, index) => {
    const key = dailyDuplicateKey(row); if (!key) return [];
    const local = rows.flatMap((other, position) => position !== index && dailyDuplicateKey(other) === key ? [position + 1] : []);
    const stored = existing.filter(other => other.id !== excludeId && dailyDuplicateKey(other) === key);
    if (!local.length && !stored.length) return [];
    return [`Dòng ${index + 1}: ${row.reportDate.split('-').reverse().join('/')} · ${row.operatorName.trim()} · ${local.length ? `trùng dòng ${local.join(', ')} trong bảng` : ''}${local.length && stored.length ? '; ' : ''}${stored.length ? `đã có ${stored.length} báo cáo cùng ngày, nhân sự và xe/MMTB trong dữ liệu đã lưu` : ''}.`];
  });
  if (!warnings.length && !failed) return null;
  return <div role="status" className="max-h-60 space-y-1 overflow-y-auto rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><b>Cảnh báo kiểm tra trùng báo cáo</b>{warnings.map((warning, index) => <p key={index}>{warning}</p>)}{failed && <p>Chưa kiểm tra được dữ liệu đã lưu. Dùng Làm mới trên thanh đầu trang để kiểm tra lại.</p>}<p>Kiểm tra công việc và đồng hồ trước khi lưu; không tự xóa hoặc gộp các dòng.</p></div>;
}
