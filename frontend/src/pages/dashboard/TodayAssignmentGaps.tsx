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
    { key: 'assignments', label: 'Việc đã giao', icon: ClipboardCheck },
    { key: 'vehicles', label: 'Xe chưa giao việc hôm nay', icon: Truck },
    { key: 'drivers', label: 'Tài xế chưa được giao việc', icon: Users },
  ] as const;

  return (
    <section className="fleet-home-gaps" aria-label="Giao việc">
      <div className="workplace-dispatch">
        {cards.map(item => {
          const count = data?.[item.key].length;
          const total = item.key === 'vehicles' ? data?.vehicleTotal : item.key === 'drivers' ? data?.driverTotal : undefined;
          const assigned = total != null && count != null ? total - count : 0;
          return (
            <button key={item.key} type="button" disabled={!data} aria-expanded={expanded === item.key}
              onClick={() => setExpanded(expanded === item.key ? null : item.key)}>
              <span className="workplace-resource"><item.icon size={18} aria-hidden="true" />{item.label}<ChevronRight size={16} aria-hidden="true" /></span>
              <span className="workplace-quantity">
                <strong>{count?.toLocaleString('vi-VN') ?? '—'}</strong>
                {total != null && <span>trên {total.toLocaleString('vi-VN')} {item.key === 'vehicles' ? 'xe' : 'tài xế'}</span>}
              </span>
              {total != null && <span className="workplace-capacity">
                <span className="workplace-meter" aria-hidden="true">
                  <span style={{ width: total ? assigned / total * 100 + '%' : 0 }} />
                  <span style={{ width: total && count ? count / total * 100 + '%' : 0 }} />
                </span>
                <span>Đã giao <b>{assigned.toLocaleString('vi-VN')}</b></span>
              </span>}
              {!data && <small>{!allowed ? 'Chưa được cấp quyền Giao việc' : error || 'Đang tải lịch hôm nay…'}</small>}
            </button>
          );
        })}
      </div>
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

