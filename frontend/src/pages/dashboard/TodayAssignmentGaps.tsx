import { useEffect, useState } from 'react';
import { fleetWorkApi, WorkResourceData } from '../../api/fleetWorkApi';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { reportToday } from '../../utils/dailyReportForm';
import { DataTable } from '../../components/data-display/DataTable';
import { ClipboardCheck, Truck, Users, ChevronRight, X } from 'lucide-react';

export function assignmentGaps(data: WorkResourceData) {
  const assignedAssets = new Set(data.assignments.flatMap(row => [row.vehicleId ? `VEHICLE:${row.vehicleId}` : `IMPLEMENT:${row.implementId}`, row.snapshotJson.supplementalAssetKey]));
  const assignedDrivers = new Set(data.assignments.map(row => row.driverEmployeeId));
  return {
    assignments: data.assignments,
    vehicleTotal: new Set(data.assets.filter(row => row.type === 'VEHICLE').map(row => row.id)).size,
    driverTotal: new Set(data.drivers.map(row => row.id)).size,
    vehicles: [...new Map(data.assets.filter(row => row.type === 'VEHICLE' && !assignedAssets.has(`VEHICLE:${row.id}`)).map(row => [row.id, row])).values()],
    drivers: [...new Map(data.drivers.filter(row => !assignedDrivers.has(row.id)).map(row => [row.id, row])).values()],
  };
}
export function TodayAssignmentGaps({ managementUnitId }: { managementUnitId?: number }) {
  const { selectedKLH, selectedRegion, selectedManagementUnit, currentUser } = useAppStore();
  const access = usePermissions(s => s.access);
  const allowed = canUseScreen('workAssignments');
  const [data, setData] = useState<ReturnType<typeof assignmentGaps> | null>(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [expanded, setExpanded] = useState<'assignments' | 'vehicles' | 'drivers' | null>(null);
  const today = reportToday();
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, []);
  useEffect(() => {
    setData(null); setError(''); setExpanded(null);
    if (!allowed) return;
    const controller = new AbortController();
    const start = new Date(`${today}T00:00:00+07:00`);
    fleetWorkApi.resources({ startAt: start.toISOString(), endAt: new Date(+start + 86400000).toISOString(), managementUnitId }, controller.signal)
      .then(result => { if (!controller.signal.aborted) setData(assignmentGaps(result)); })
      .catch(() => { if (!controller.signal.aborted) setError('Không tải được lịch giao việc hôm nay.'); });
    return () => controller.abort();
  }, [today, managementUnitId, selectedKLH, selectedRegion, selectedManagementUnit, currentUser?.id, access, revision, allowed]);
  const cards = [
    { key: 'assignments', label: 'Việc đã giao', icon: ClipboardCheck, tone: 'is-tone-green', iconTone: 'is-green' },
    { key: 'vehicles', label: 'Xe chưa giao việc hôm nay', icon: Truck, tone: 'is-tone-blue', iconTone: 'is-blue' },
    { key: 'drivers', label: 'Tài xế chưa được giao việc', icon: Users, tone: 'is-tone-amber', iconTone: 'is-amber' },
  ] as const;

  return (
    <section className="fleet-home-gaps" aria-label="Giao việc">
      <div className="fleet-home-gaps-heading"><h2>Giao việc</h2></div>
      <div className="fleet-home-gaps-cards">
        {cards.map(item => (
          <button key={item.key} type="button" className={item.tone} disabled={!data} aria-expanded={expanded === item.key} onClick={() => setExpanded(expanded === item.key ? null : item.key)}>
            <span className={`fleet-home-metric-icon ${item.iconTone}`}><item.icon size={20} aria-hidden="true" /></span>
            <span>
              <span>{item.label}</span>
              {!data && <small>{!allowed ? 'Chưa được cấp quyền Giao việc' : error || 'Đang tải lịch hôm nay…'}</small>}
            </span>
            <b>{data ? data[item.key].length.toLocaleString('vi-VN') : '—'}</b>
            <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-slate-400" />
          </button>
        ))}
      </div>
      {data && (
        <div className="workplace-assignment-chart" aria-label="Tình hình giao việc theo nguồn lực">
          {([
            { label: 'Xe', total: data.vehicleTotal, remaining: data.vehicles.length },
            { label: 'Tài xế', total: data.driverTotal, remaining: data.drivers.length },
          ]).map(({ label, total, remaining }) => (
            <div key={label} className="workplace-assignment-row">
              <b>{label}</b>
              <div className="workplace-assignment-track" aria-hidden="true">
                <span style={{ width: `${total ? (total - remaining) / total * 100 : 0}%` }} />
                <span style={{ width: `${total ? remaining / total * 100 : 0}%` }} />
              </div>
              <div className="workplace-assignment-legend">
                <span><i className="bg-emerald-600" /> Đã giao <b>{(total - remaining).toLocaleString('vi-VN')}</b></span>
                <span><i className="bg-amber-500" /> Chưa giao <b>{remaining.toLocaleString('vi-VN')}</b></span>
              </div>
            </div>
          ))}
        </div>
      )}
      {expanded && data && (
        <div className="fleet-home-panel p-3">
          <div className="flex items-center justify-between gap-2 pb-3">
            <h3 className="text-sm font-semibold">{cards.find(item => item.key === expanded)?.label}</h3>
            <button type="button" aria-label={expanded === 'assignments' ? 'Đóng danh sách việc đã giao' : 'Đóng danh sách chưa giao việc'} onClick={() => setExpanded(null)} className="p-2"><X size={18} /></button>
          </div>
          {expanded === 'assignments' && <DataTable data={data.assignments.map(row => ({ id: row.id, title: row.title, assetCode: row.snapshotJson.assetCode || '—', driverName: row.snapshotJson.driverName || '—', unitName: row.snapshotJson.unitName || '—' }))} useGlobalFilters={false} showExport={false} columns={[
            { key: 'title', title: 'Công việc' },
            { key: 'assetCode', title: 'Mã xe/MMTB' },
            { key: 'driverName', title: 'Tài xế' },
            { key: 'unitName', title: 'Đơn vị' },
          ]} searchKeys={['title', 'assetCode', 'driverName', 'unitName']} />}
          {expanded === 'vehicles' && <DataTable data={data.vehicles} useGlobalFilters={false} showExport={false} columns={[{ key: 'code', title: 'Mã xe' }, { key: 'name', title: 'Tên xe' }]} searchKeys={['code', 'name']} />}
          {expanded === 'drivers' && <DataTable data={data.drivers} useGlobalFilters={false} showExport={false} columns={[{ key: 'empCode', title: 'Mã tài xế' }, { key: 'fullName', title: 'Họ tên' }]} searchKeys={['empCode', 'fullName']} />}
        </div>
      )}
    </section>
  );
}

