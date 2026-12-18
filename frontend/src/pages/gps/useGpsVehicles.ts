import { useEffect, useMemo, useState } from 'react';
import { gpsApi, GpsLive } from '../../api/gpsApi';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';

export function useGpsVehicles() {
  const complexCode = useAppStore(state => state.selectedKLH);
  const regionCode = useAppStore(state => state.selectedRegion);
  const unit = useAppStore(state => state.selectedManagementUnit);
  const userId = useAppStore(state => state.currentUser?.id);
  const access = usePermissions(state => state.access);
  const scopeKey = JSON.stringify([complexCode, regionCode, unit, userId, access?.groupId, access?.permissions]);
  const [snapshot, setData] = useState<{ scopeKey: string; data: GpsLive } | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState('');
  useEffect(() => {
    let active = true, version = 0, pending = false, intervalMs = 60000;
    let timer: number | undefined;
    setData(null); setLoading(true); setError('');
    const load = async () => {
      if (pending) return;
      pending = true;
      const request = ++version;
      try {
        const result = await gpsApi.live(complexCode, regionCode, true);
        if (active && request === version) {
          intervalMs = result.nextPollDelayMs || result.pollIntervalMs || 60000;
          setData({ scopeKey, data: result });
          setError(result.rateLimited ? '' : result.error || '');
        }
      }
      catch { if (active && request === version) setError('Không tải được dữ liệu GPS. Dùng Làm mới trên header để thử lại.'); }
      finally { pending = false; if (active && request === version) { setLoading(false); window.clearTimeout(timer); timer = window.setTimeout(() => { void load(); }, intervalMs); } }
    };
    void load(); const refresh = () => { void load(); };
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => { active = false; window.clearTimeout(timer); window.removeEventListener('thaco_refresh_current_page', refresh); };
  }, [scopeKey]);
  const data = snapshot?.scopeKey === scopeKey ? snapshot.data : null;
  const vehicles = useMemo(() => (data?.vehicles || []).filter(vehicle => !!vehicle.gpsImei), [data?.vehicles]);
  return { vehicles, loading, error, complexCode, regionCode, scopeKey };
}
