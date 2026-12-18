import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Signal } from 'lucide-react';
import { gpsApi, GpsLive } from '../../api/gpsApi';
import { gpsMotion, gpsWarning, gpsMotionStyles, tracksolidStates } from '../../utils/gpsPresentation';
import { useAppStore } from '../../store/useAppStore';
import { canUsePath, usePermissions } from '../../store/usePermissions';

export function GpsOverviewMetric({ vehicleIds }: { vehicleIds: number[] }) {
  const { selectedKLH, selectedRegion, selectedManagementUnit, currentUser } = useAppStore();
  const access = usePermissions(state => state.access);
  const gpsReportPath = '/bao-cao/hieu-qua-van-hanh?report=gps';
  const allowed = canUsePath(gpsReportPath);
  const [data, setData] = useState<GpsLive | null>(null);
  const [error, setError] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, []);
  useEffect(() => {
    let active = true;
    setData(null); setError(false);
    if (allowed) gpsApi.live(selectedKLH, selectedRegion, true).then(result => { if (active) setData(result); }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [selectedKLH, selectedRegion, selectedManagementUnit, currentUser?.id, access, allowed, revision]);
  if (!allowed) return null;
  const ids = new Set(vehicleIds);
  const vehicles = data?.vehicles.filter(vehicle => ids.has(vehicle.id)) || [];
  const online = vehicles.filter(vehicle => vehicle.connectionState === 'ONLINE').length;
  const offline = vehicles.filter(vehicle => gpsMotion(vehicle) === 'OFFLINE').length;
  const offlineOver7Days = vehicles.filter(vehicle => gpsWarning(vehicle) === 'LONG_OFFLINE').length;
  const warnings = vehicles.map(gpsWarning);
  const extra = (['EXPIRED', 'UNKNOWN'] as const).flatMap(key => {
    const count = warnings.filter(value => value === key).length;
    return count ? [`${gpsMotionStyles[key].label} ${count}`] : [];
  });
  return <Link to={gpsReportPath} className="fleet-home-metric fleet-home-gps-metric is-tone-green" aria-label="GPS trực tuyến / mất kết nối / mất liên lạc quá 7 ngày / tổng">
    <span className="fleet-home-metric-icon is-green"><Signal size={18} aria-hidden="true" /></span>
    <span className="fleet-home-metric-body">
      <span>GPS</span>
      <b>{data ? <><span className="text-emerald-700">{online}</span> / {offline} / <strong className="text-rose-700">{!data.error ? offlineOver7Days : '—'}</strong> / {vehicles.length}</> : '—'}</b>
      <small>Trực tuyến / Mất kết nối / Trong đó quá 7 ngày / Tổng</small>
      {data && !data.error && <small>{tracksolidStates.map(key => `${gpsMotionStyles[key].label} ${vehicles.filter(v => gpsMotion(v) === key).length}`).join(' · ')}</small>}
      {(extra.length > 0 || error || data?.error) && <small>{error ? 'Không tải được GPS' : data?.error || extra.join(' · ')}</small>}
    </span>
  </Link>;
}
