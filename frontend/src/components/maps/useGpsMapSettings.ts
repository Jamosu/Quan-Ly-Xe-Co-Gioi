import { useEffect, useState } from 'react';
import { gpsApi, GpsMapSettings } from '../../api/gpsApi';

let pending: Promise<GpsMapSettings> | undefined;
export const fetchGpsMapSettings = () => pending || (pending = gpsApi.mapSettings().finally(() => { pending = undefined; }));
export function useGpsMapSettings() {
  const [settings, setSettings] = useState<GpsMapSettings | null>(null), [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const load = async () => { try { const result = await fetchGpsMapSettings(); if (active) { setSettings(result); setError(''); } } catch { if (active) setError('Chưa tải được danh mục bản đồ. Đang dùng ArcGIS Satellite.'); } };
    void load(); window.addEventListener('gps-map-settings-updated', load); window.addEventListener('thaco_refresh_current_page', load);
    return () => { active = false; window.removeEventListener('gps-map-settings-updated', load); window.removeEventListener('thaco_refresh_current_page', load); };
  }, []);
  return { settings, error };
}
