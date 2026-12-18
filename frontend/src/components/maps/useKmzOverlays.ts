import { useEffect, useMemo, useRef, useState } from 'react';
import type { FeatureCollection } from 'geojson';
import { gpsApi, GpsOverlay, GpsOverlayGeometry } from '../../api/gpsApi';
import { useAppStore } from '../../store/useAppStore';

export const overlaysChanged = 'gps-kmz-overlays-updated';
export type KmzMapLayer = { key: string; color: string; data: GpsOverlayGeometry; ignoreOpacity?: boolean };

export function useKmzOverlays(enabled: boolean) {
  const complex = useAppStore(state => state.selectedKLH);
  const region = 'ALL';
  const userId = useAppStore(state => state.currentUser?.id);
  const scope = [userId, complex, region].join(':');
  const storageKey = userId != null ? 'fleet:geofence:kmz:' + scope : undefined;
  const [saveMessage, setSaveMessage] = useState('');
  const [list, setList] = useState<{ scope: string; files: GpsOverlay[]; error?: string }>();
  const [selected, setSelected] = useState<Record<string, { scope: string; visible: boolean; data?: GpsOverlayGeometry; error?: string }>>({});
  const [shown, setShown] = useState(false);
  const [opacity, setOpacity] = useState(100);
  const [ignoreOpacity, setIgnoreOpacity] = useState<Set<string>>(() => new Set());
  const [focus, setFocus] = useState({ key: '', request: 0 });
  const controllers = useRef(new Map<string, AbortController>());

  useEffect(() => {
    if (!enabled) return;
    let request: AbortController | undefined;
    const active = controllers.current;
    setSelected({});
    setIgnoreOpacity(new Set());
    setShown(false);
    setOpacity(100);
    setSaveMessage('');
    let restored = false;
    const load = async () => {
      request?.abort();
      const current = new AbortController();
      request = current;
      try {
        const files = await gpsApi.overlays(complex, region, current.signal);
        if (current.signal.aborted) return;
        if (!restored && storageKey && files.length) {
          restored = true;
          try {
            const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
            if (saved && typeof saved.shown === 'boolean' && Number.isFinite(saved.opacity)
                && saved.opacity >= 0 && saved.opacity <= 100 && Array.isArray(saved.visible) && Array.isArray(saved.fixed)) {
              setOpacity(saved.opacity);
              setShown(saved.shown);
              const fixed = new Set<string>();
              const visible = new Set(saved.visible);
              const ignored = new Set(saved.fixed);
              for (const file of files) {
                const ids = file.layers.map(layer => layer.id);
                for (const id of ids) if (ignored.has(file.id + ':' + id)) fixed.add(file.id + ':' + id);
                const checked = ids.filter(id => visible.has(file.id + ':' + id));
                if (checked.length) void toggleMany(file.id, checked, true, saved.shown);
              }
              setIgnoreOpacity(fixed);
            }
          } catch {
            setSaveMessage('Không đọc được cấu hình đã lưu trên trình duyệt này.');
          }
        }
        setList(previous => {
          if (previous?.scope === scope && !previous.error && JSON.stringify(previous.files) === JSON.stringify(files)) return previous;
          return { scope, files };
        });
      } catch {
        if (!current.signal.aborted) setList({ scope, files: [], error: 'Không tải được lớp phủ KMZ.' });
      } finally {
        if (request === current) request = undefined;
      }
    };
    void load();
    window.addEventListener('thaco_refresh_current_page', load);
    window.addEventListener(overlaysChanged, load);
    window.addEventListener('focus', load);
    const timer = window.setInterval(() => {
      if (!document.hidden && !request) void load();
    }, 15000);
    return () => {
      request?.abort();
      active.forEach(controller => controller.abort());
      active.clear();
      window.clearInterval(timer);
      window.removeEventListener('focus', load);
      window.removeEventListener('thaco_refresh_current_page', load);
      window.removeEventListener(overlaysChanged, load);
    };
  }, [enabled, scope, complex, region, storageKey]);

  async function toggleMany(file: string, layerIds: string[], visible: boolean, reveal = true) {
    setSaveMessage('');
    const keys = layerIds.map(layer => file + ':' + layer);
    setSelected(current => {
      const next = { ...current };
      for (const key of keys) next[key] = { ...next[key], scope, visible, error: undefined };
      return next;
    });
    if (!visible) return;
    if (reveal) setShown(true);
    const pending = layerIds.flatMap((layer, index) => {
      const key = keys[index];
      if ((selected[key]?.scope === scope && selected[key]?.data) || controllers.current.has(key)) return [];
      const controller = new AbortController();
      controllers.current.set(key, controller);
      return [{ key, layer, controller }];
    });
    if (!pending.length) return;
    const loaded = await Promise.all(pending.map(async ({ key, layer, controller }) => {
      try { return { key, controller, data: await gpsApi.overlayLayer(file, layer, complex, region, controller.signal) }; }
      catch { return { key, controller, error: "Không tải được lớp này." }; }
    }));
    setSelected(current => {
      const next = { ...current };
      for (const { key, controller, data, error } of loaded) {
        if (controller.signal.aborted || current[key]?.scope !== scope) continue;
        next[key] = { ...current[key], data, error, visible: !error && current[key].visible };
      }
      return next;
    });
    for (const { key, controller } of pending) if (controllers.current.get(key) === controller) controllers.current.delete(key);
  }

  function setOpacityTargets(file: string, layerIds: string[], affected: boolean) {
    setSaveMessage('');
    setIgnoreOpacity(current => {
      const next = new Set(current);
      for (const id of layerIds) {
        const key = file + ':' + id;
        if (affected) next.delete(key);
        else next.add(key);
      }
      return next;
    });
  }

  const files = enabled && list?.scope === scope ? list.files : undefined;
  const layers = useMemo(() => shown ? (files?.flatMap(file => file.layers.flatMap((layer, index) => {
    const key = file.id + ':' + layer.id, entry = selected[key];
    if (!entry?.visible || !entry.data || entry.scope !== scope) return [];
    const color = layer.id === 'BOUNDARY' ? '#f97316' : layer.id === 'MAIN_ROADS' ? '#0ea5e9'
      : ['#f97316', '#0891b2', '#16a34a', '#a855f7', '#facc15'][index % 5];
    return [{ key, color, data: entry.data, ignoreOpacity: ignoreOpacity.has(key) }];
  })) ?? []) : [], [files, selected, scope, shown, ignoreOpacity]);
  function showOnMap(visible: boolean) {
    setSaveMessage('');
    setShown(visible);
    if (!visible || !files?.length || files.some(file => file.layers.some(layer => selected[file.id + ':' + layer.id]?.visible))) return;
    const first = files[0];
    void toggleMany(first.id, first.layers.map(layer => layer.id), true);
  }

  function focusLayer(key: string) {
    setShown(true);
    setFocus(current => ({ key, request: current.request + 1 }));
  }

  function saveSettings() {
    if (!storageKey || !files?.length) return;
    const keys = files.flatMap(file => file.layers.map(layer => file.id + ':' + layer.id));
    const visible = keys.filter(key => selected[key]?.visible);
    const fixed = keys.filter(key => ignoreOpacity.has(key));
    try {
      localStorage.setItem(storageKey, JSON.stringify({ shown, opacity, visible, fixed }));
      setSaveMessage('Đã lưu cho các trang GPS trên trình duyệt này.');
    } catch {
      setSaveMessage('Không lưu được. Hãy kiểm tra quyền lưu trữ của trình duyệt.');
    }
  }

  return { saveSettings, saveMessage, canSave: !!storageKey, files, layers, selected, toggleMany, focus, focusLayer, shown, showOnMap, opacity, setOpacity: (value: number) => { setSaveMessage(''); setOpacity(value); }, ignoreOpacity, setOpacityTargets, error: list?.scope === scope ? list.error : undefined };
}

export function kmzGeoJson(data: GpsOverlayGeometry): FeatureCollection {
  const features: FeatureCollection['features'] = data.points.map(({ position, name, description }) => ({
    type: 'Feature', properties: { name, description }, geometry: { type: 'Point', coordinates: position },
  }));
  if (data.lines.length) features.push({ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: data.lines } });
  if (data.polygons.length) features.push({ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: data.polygons } });
  return { type: 'FeatureCollection', features };
}

