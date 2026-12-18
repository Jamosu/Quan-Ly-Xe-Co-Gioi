import { useEffect, useRef, useState } from 'react';
import { gpsApi, GpsFence } from '../../api/gpsApi';

export function useGpsFences(complexCode: string, regionCode: string, pollIntervalMs = 60000) {
  const interval = useRef(pollIntervalMs);
  interval.current = pollIntervalMs;
  const [fences, setFences] = useState<GpsFence[]>([]), [error, setError] = useState('');
  useEffect(() => {
    let active = true, pending = false;
    let timer: ReturnType<typeof setTimeout>;
    setFences([]); setError('');
    const load = async () => {
      if (!active || pending) return;
      pending = true; clearTimeout(timer);
      try { const result = await gpsApi.fences(complexCode, regionCode); if (active) { setFences(result); setError(''); } }
      catch { if (active) setError('Không tải được vùng giám sát nội bộ. Giữ vùng đã tải, nếu có. Dùng Làm mới trên header để thử lại.'); }
      finally { pending = false; if (active) timer = setTimeout(() => void load(), interval.current); }
    };
    void load(); const refresh = () => { void load(); };
    window.addEventListener('thaco_refresh_current_page', refresh); window.addEventListener('gps-geofences-updated', refresh);
    return () => { active = false; clearTimeout(timer); window.removeEventListener('thaco_refresh_current_page', refresh); window.removeEventListener('gps-geofences-updated', refresh); };
  }, [complexCode, regionCode]);
  return { fences, error };
}
