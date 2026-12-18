import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { fleetOperationsApi, OperationalReport } from '../../api/fleetOperationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { useAppStore } from '../../store/useAppStore';
import { canUsePath, canUseScreen, usePermissions } from '../../store/usePermissions';
import { reportToday } from '../../utils/dailyReportForm';
export function DailyOperationsSummary({ managementUnitId }: { managementUnitId?: number }) {
  const complexCode = useAppStore(s => s.selectedKLH), regionCode = useAppStore(s => s.selectedRegion), userId = useAppStore(s => s.currentUser?.id), access = usePermissions(s => s.access);
  const [data, setData] = useState<OperationalReport | null>(null), [error, setError] = useState(''), [revision, setRevision] = useState(0);
  useEffect(() => { const refresh = () => setRevision(value => value + 1); window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, []);
  const allowed = canUseScreen('workplace');
  useEffect(() => { const controller = new AbortController(); setData(null); setError(''); if (allowed) fleetOperationsApi.report({ reportContext: 'WORKPLACE', date: reportToday(), complexCode, regionCode, managementUnitId }, controller.signal).then(row => { if (!controller.signal.aborted) setData(row); }).catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e)); }); return () => controller.abort(); }, [complexCode, regionCode, userId, access, managementUnitId, revision, allowed]);
  if (!allowed) return null;
  const count = data?.exceptions.filter(row => row.status !== 'RESOLVED' && ['VIOLATION', 'REVIEW'].includes(row.evidence?.state || '')).length;
  return (
    <section className="fleet-home-daily">
      <div className="fleet-home-panel-title">
        <h2>Công việc hôm nay</h2>
        <div className="flex flex-wrap items-center gap-3">
          <span>{reportToday().split('-').reverse().join('/')}</span>
          {canUsePath('/bao-cao/hieu-qua-van-hanh') && (
            <Link to={`/bao-cao/hieu-qua-van-hanh?date=${reportToday()}${managementUnitId ? `&unit=${managementUnitId}` : ''}`} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
              Báo cáo chi tiết<ArrowUpRight size={13} />
            </Link>
          )}
        </div>
      </div>
      {error ? <p role="alert" className="fleet-home-error">{error}</p> : data ? (
        <div className="fleet-home-daily-content">
          <div className="fleet-home-journal">
            <b>{data.officialCount ? `${data.officialCount.toLocaleString('vi-VN')} nhật ký đã duyệt` : 'Chưa có nhật ký đã duyệt'}</b>
            {data.officialCount > 0 && (
              <p>{data.hours.toLocaleString('vi-VN')} giờ làm việc · {data.receivedFuel.toLocaleString('vi-VN')} lít nhiên liệu cấp</p>
            )}
          </div>
          <div className="fleet-home-daily-numbers">
            {canUsePath('/nhap-bao-cao-ngay') ? (
              <Link to={`/nhap-bao-cao-ngay?status=SUBMITTED_ON_TIME&month=${reportToday().slice(0, 7)}${managementUnitId ? `&unit=${managementUnitId}` : ''}`}><b>{data.pendingCount}</b><span>chờ duyệt</span><ArrowUpRight size={13} /></Link>
            ) : <div><b>{data.pendingCount}</b><span>chờ duyệt</span></div>}
            {canUsePath('/ngoai-le-van-hanh') ? (
              <Link to="/ngoai-le-van-hanh"><b>{count}</b><span>ngoại lệ mở</span><ArrowUpRight size={13} /></Link>
            ) : <div><b>{count}</b><span>ngoại lệ mở</span></div>}
          </div>
        </div>
      ) : <p role="status" className="fleet-home-empty">Đang tải công việc hôm nay…</p>}
    </section>
  );
}
