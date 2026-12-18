import React, { useEffect, useRef, useState } from 'react';
import type { GpsMapLayerId } from '../../api/gpsApi';
import type { FleetGpsMapProps } from './FleetGpsMap';
import { vehicleIconContent } from '../../utils/vehicleIcons';
import { validPoint } from '../../utils/gpsPresentation';
import { gpsFollowOffset, GpsFollowState, nextGpsFollowState } from '../../utils/gpsFollow';
import { fenceLabelPoint, fenceLabelsVisible, fenceMapStyle } from '../../utils/gpsGeofences';
import { placeMapLabels, playbackTimeLabel } from '../../utils/gpsMapLabels';
import { kmzGeoJson } from './useKmzOverlays';
import { bindGpsPopupDrag } from './gpsPopupDrag';

let sdk: Promise<typeof google> | undefined;
function loadGoogleMaps(key: string) {
  if (window.google?.maps?.Map) return Promise.resolve(window.google);
  if (!sdk) sdk = new Promise<typeof google>((resolve, reject) => {
    const scope = window as typeof window & { fleetGpsGoogleReady?: () => void; gm_authFailure?: () => void };
    const script = document.createElement('script');
    const timeout = window.setTimeout(() => fail(), 20000);
    const fail = () => { window.clearTimeout(timeout); script.remove(); delete scope.fleetGpsGoogleReady; reject(new Error('Không tải được Google Maps. Kiểm tra API key, Maps JavaScript API, thanh toán và tên miền được phép.')); };
    scope.gm_authFailure = () => { window.dispatchEvent(new Event('gps-google-auth-failed')); fail(); };
    scope.fleetGpsGoogleReady = () => { window.clearTimeout(timeout); delete scope.fleetGpsGoogleReady; resolve(window.google); };
    script.async = true;
    script.src = `https://maps.googleapis.com/maps/api/js?${new URLSearchParams({ key, loading: 'async', callback: 'fleetGpsGoogleReady', language: 'vi', v: 'weekly' })}`;
    script.onerror = fail; document.head.append(script);
  }).catch(error => { sdk = undefined; throw error; });
  return sdk;
}
export const googleMapType = (layer: GpsMapLayerId) => layer === 'GOOGLE_TERRAIN' ? 'terrain' : layer === 'GOOGLE_SATELLITE' ? 'satellite' : layer === 'GOOGLE_HYBRID' ? 'hybrid' : 'roadmap';
const empty: never[] = [];
export const GoogleGpsMap: React.FC<FleetGpsMapProps & { layer: GpsMapLayerId; apiKey: string }> = ({ apiKey, layer, markers = empty, regions = empty, path = empty, pathColor = '#0ea5e9', progressPath, selectedId, popupRequest, followSelected, onSelect, onMapClick, fitKey = '', className, selectedRegionId, onRegionSelect, focusRegion, preserveViewport, overlayLayers = empty, overlayFocus, overlayOpacity = 1 }) => {
  const element = useRef<HTMLDivElement>(null), map = useRef<google.maps.Map>(), traffic = useRef<google.maps.TrafficLayer>(), info = useRef<google.maps.InfoWindow>();
  const staticBounds = useRef<google.maps.LatLngBounds>(), circles = useRef<Array<google.maps.Circle | google.maps.Marker>>([]), lastFit = useRef('');
  const overlayData = useRef<{ data: google.maps.Data; color: string; ignoreOpacity?: boolean }[]>([]);
  const overlayBounds = useRef(new Map<string, google.maps.LatLngBounds>());
  const selectRef = useRef(onSelect), clickRef = useRef(onMapClick);
  const followRef = useRef<() => void>(() => {});
  const tracking = useRef<GpsFollowState>();
  const popupDrag = useRef<ReturnType<typeof bindGpsPopupDrag>>();
  const openedPopup = useRef<{ id: string | number; request?: number }>();
  const dismissedPopup = useRef<typeof openedPopup.current>();
  const regionPopupId = useRef<string>();
  const layoutLabelsRef = useRef<() => void>(() => {}), markersRef = useRef(markers);
  const labelOffsets = useRef(new Map<string, { x: number; y: number }>()), regionSelectRef = useRef(onRegionSelect);
  markersRef.current = markers;
  selectRef.current = onSelect; clickRef.current = onMapClick; regionSelectRef.current = onRegionSelect;
  const [ready, setReady] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    const drag = bindGpsPopupDrag(element.current!, root => {
      const outer = root.closest<HTMLElement>('.gm-style-iw-t');
      return outer?.offsetWidth && outer.offsetHeight ? outer : root.closest('[role="dialog"]');
    });
    popupDrag.current = drag;
    const dismissPopup = () => {
      regionPopupId.current = undefined;
      dismissedPopup.current = openedPopup.current;
      openedPopup.current = undefined;
      drag.reset();
    };
    const clearRegion = () => { dismissPopup(); info.current?.close(); regionSelectRef.current?.(''); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented && document.body.style.overflow !== 'hidden' && !clickRef.current && !document.querySelector('[role="dialog"], [aria-modal="true"]')) clearRegion(); };
    window.addEventListener('keydown', escape, true);
    const authFailed = () => setError('Google Maps từ chối API key. Admin cần kiểm tra key, thanh toán và tên miền trong danh mục bản đồ.');
    window.addEventListener('gps-google-auth-failed', authFailed);
    void loadGoogleMaps(apiKey).then(() => {
      if (!active) return;
      const view = new google.maps.Map(element.current!, { center: { lat: 14, lng: 106 }, zoom: 6, mapTypeControl: false, streetViewControl: false, fullscreenControl: false, scaleControl: true, zoomControlOptions: { position: google.maps.ControlPosition.LEFT_TOP } });
      map.current = view; traffic.current = new google.maps.TrafficLayer(); info.current = new google.maps.InfoWindow({ disableAutoPan: true, maxWidth: 310 });
      info.current.addListener('closeclick', dismissPopup);
      info.current.addListener('domready', drag.restore);
      view.addListener('bounds_changed', drag.restore);
      view.addListener('idle', drag.restore);
      view.addListener('click', (event: google.maps.MapMouseEvent) => { if (clickRef.current) { if (event.latLng) clickRef.current(event.latLng.toJSON()); } else clearRegion(); });
      view.addListener('zoom_changed', () => circles.current.forEach(circle => { if (circle instanceof google.maps.Circle) circle.setRadius(156543.03392 * Math.cos(circle.getCenter()!.lat() * Math.PI / 180) / 2 ** (view.getZoom() || 6) * (circle.get('zIndex') === 2 ? 9 : 7)); }));
      view.addListener('projection_changed', () => followRef.current());
      setReady(true);
    }).catch(err => { if (active) setError(err.message); });
    return () => { active = false; drag.dispose(); popupDrag.current = undefined; window.removeEventListener('keydown', escape, true); window.removeEventListener('gps-google-auth-failed', authFailed); info.current?.close(); traffic.current?.setMap(null); if (map.current) google.maps.event.clearInstanceListeners(map.current); map.current = undefined; };
  }, [apiKey]);
  useEffect(() => {
    if (!ready || !element.current) return;
    const observer = new ResizeObserver(() => { if (map.current) { google.maps.event.trigger(map.current, 'resize'); followRef.current(); popupDrag.current?.restore(); layoutLabelsRef.current(); } });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [ready]);
  useEffect(() => { if (!ready || !map.current) return; map.current.setMapTypeId(googleMapType(layer)); traffic.current?.setMap(layer === 'GOOGLE_TRAFFIC' ? map.current : null); }, [layer, ready]);
  useEffect(() => {
    const view = map.current;
    if (!ready || !view || !overlayLayers.length) return;
    const items = overlayLayers.map(layer => {
      const data = new google.maps.Data({ map: view });
      const bounds = new google.maps.LatLngBounds();
      const features = data.addGeoJson(kmzGeoJson(layer.data));
      for (const feature of features) feature.getGeometry()?.forEachLatLng(point => bounds.extend(point));
      overlayBounds.current.set(layer.key, bounds);
      const listener = data.addListener('click', (event: google.maps.Data.MouseEvent) => {
        const name = event.feature.getProperty('name');
        if (!name || !event.latLng) return;
        const text = document.createElement('div'); text.textContent = String(name);
        const description = event.feature.getProperty('description');
        if (description) {
          const detail = document.createElement('p'); detail.className = 'whitespace-pre-wrap'; detail.textContent = String(description); text.append(detail);
        }
        info.current?.setContent(text); info.current?.setPosition(event.latLng); info.current?.open({ map: view });
      });
      return { data, listener, color: layer.color, ignoreOpacity: layer.ignoreOpacity };
    });
    overlayData.current = items;
    return () => { for (const { data, listener } of items) { listener.remove(); data.setMap(null); } overlayData.current = []; overlayBounds.current.clear(); };
  }, [ready, overlayLayers]);
  useEffect(() => {
    for (const { data, color, ignoreOpacity } of overlayData.current) {
      const opacity = ignoreOpacity ? 1 : overlayOpacity;
      data.setStyle(feature => ({
        visible: opacity > 0, clickable: feature.getGeometry()?.getType() === 'Point',
        strokeColor: color, strokeOpacity: opacity, fillColor: color, strokeWeight: 2, fillOpacity: 0.14 * opacity,
        title: String(feature.getProperty('name') || ''), icon: { path: google.maps.SymbolPath.CIRCLE, fillColor: color, fillOpacity: 0.9 * opacity, strokeOpacity: opacity, strokeWeight: 1, scale: 5 },
      }));
    }
  }, [ready, overlayLayers, overlayOpacity]);
  useEffect(() => {
    const bounds = overlayFocus && overlayBounds.current.get(overlayFocus.key);
    if (ready && bounds && !bounds.isEmpty()) map.current?.fitBounds(bounds, 35);
  }, [ready, overlayFocus]);
  useEffect(() => {
    if (!ready || !map.current) return;
    const view = map.current, bounds = new google.maps.LatLngBounds(), objects: Array<google.maps.Polyline | google.maps.Polygon | google.maps.Circle | google.maps.Marker> = [];
    const updateLabels: Array<() => void> = [];
    const labels: Array<{ id: string; center: google.maps.LatLngLiteral; dot: google.maps.Marker; icon: google.maps.Icon; label: google.maps.MarkerLabel; width: number; height: number; hovered: boolean; nearby: () => boolean; line?: google.maps.Polyline }> = [];
    if (regionPopupId.current) { const region = regions.find(item => item.id === regionPopupId.current); if (region?.popupHtml) info.current?.setContent(region.popupHtml); else { regionPopupId.current = undefined; info.current?.close(); } }
    const route = path.filter(validPoint);
    if (route.length) { objects.push(new google.maps.Polyline({ map: view, path: route, strokeColor: pathColor, strokeWeight: 4 })); route.forEach(point => bounds.extend(point)); }
    for (const region of regions) {
      const points = region.points.filter(validPoint); if (!points.length) continue;
      const appearance = fenceMapStyle(region, regions.some(item => item.id === selectedRegionId) ? selectedRegionId : undefined);
      const style = { strokeColor: appearance.color, fillColor: appearance.color, strokeOpacity: appearance.opacity, fillOpacity: appearance.fillOpacity, strokeWeight: appearance.weight, zIndex: region.id === selectedRegionId ? 2 : 1 };
      const shape = region.radius && region.radius > 0 ? new google.maps.Circle({ map: view, center: points[0], radius: region.radius, ...style }) : region.type === 'polyline' ? new google.maps.Polyline({ map: view, path: points, ...style }) : new google.maps.Polygon({ map: view, paths: points, ...style });
      objects.push(shape);
      if (shape instanceof google.maps.Circle && shape.getBounds()) bounds.union(shape.getBounds()!); else points.forEach(point => bounds.extend(point));
      const openRegion = (position: google.maps.LatLng | google.maps.LatLngLiteral) => { if (region.popupHtml) { regionPopupId.current = region.id; info.current?.setContent(region.popupHtml); info.current?.setPosition(position); info.current?.open({ map: view, shouldFocus: false }); } onRegionSelect?.(region.id); };
      shape.addListener('click', (event: google.maps.MapMouseEvent) => openRegion(event.latLng || points[0]));
      const center = fenceLabelPoint(region);
      if (center) {
        const label = { text: region.label, color: appearance.color, fontSize: '12px', fontWeight: '700', fontFamily: 'Arial', className: `gps-region-google-name${appearance.dimmed ? ' gps-region-google-dimmed' : ''}` };
        const nearby = () => fenceLabelsVisible(view.getZoom() || 6, center.lat);
        const icon = { url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="4" fill="${appearance.color}" opacity="${appearance.opacity}" stroke="white" stroke-width="2"/></svg>`), scaledSize: new google.maps.Size(10, 10), anchor: new google.maps.Point(5, 5), labelOrigin: new google.maps.Point(14 + region.label.length * 3, 5) };
        const dot = new google.maps.Marker({ map: view, position: center, title: region.label, zIndex: 3,
          icon,
          label: nearby() ? label : null,
        });
        const measure = document.createElement('span'); measure.textContent = region.label;
        Object.assign(measure.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'nowrap', font: '700 12px Arial' });
        element.current!.append(measure); const labelWidth = measure.getBoundingClientRect().width; measure.remove();
        const entry = { id: region.id, center, dot, icon, label, width: labelWidth + 18, height: 28, hovered: false, nearby };
        labels.push(entry);
        const updateLabel = () => dot.setLabel(entry.hovered || nearby() ? label : null);
        updateLabels.push(updateLabel);
        for (const target of [shape, dot]) {
          target.addListener('mouseover', () => { entry.hovered = true; updateLabel(); layoutLabelsRef.current(); });
          target.addListener('mouseout', () => { entry.hovered = false; updateLabel(); layoutLabelsRef.current(); });
        }
        dot.addListener('click', () => openRegion(center));
        objects.push(dot);
      }
    }
    staticBounds.current = bounds;
    const layout = () => {
      const width = element.current?.clientWidth || 0, height = element.current?.clientHeight || 0;
      if (!labels.length || !width || !height) return;
      const projection = view.getProjection(), center = view.getCenter(); if (!projection || !center) return;
      const origin = projection.fromLatLngToPoint(center); if (!origin) return;
      const scale = 2 ** (view.getZoom() || 6);
      const project = (point: google.maps.LatLngLiteral) => { const world = projection.fromLatLngToPoint(new google.maps.LatLng(point.lat, point.lng))!; return { x: (world.x - origin.x) * scale + width / 2, y: (world.y - origin.y) * scale + height / 2 }; };
      const obstacles = markersRef.current.filter(validPoint).map(marker => { const point = project(marker); const size = Math.max(36, marker.label.length * 8 + 12); return { x: point.x - size / 2, y: point.y - 44, width: size, height: 62 }; });
      const visible = labels.filter(entry => entry.hovered || entry.nearby()).map(entry => ({ ...entry, ...project(entry.center) }));
      const placed = placeMapLabels(visible, obstacles, width, height, labelOffsets.current);
      for (const entry of labels) {
        const box = placed.get(entry.id), point = project(entry.center);
        entry.dot.setLabel(box ? entry.label : null);
        if (!box) { entry.line?.setPath([]); continue; }
        entry.dot.setIcon({ ...entry.icon, labelOrigin: new google.maps.Point(5 + box.x + box.width / 2 - point.x, 5 + box.y + box.height / 2 - point.y) });
        const x = Math.max(box.x, Math.min(box.x + box.width, point.x)), y = Math.max(box.y, Math.min(box.y + box.height, point.y));
        const endpoint = projection.fromPointToLatLng(new google.maps.Point(origin.x + (x - width / 2) / scale, origin.y + (y - height / 2) / scale));
        if (!endpoint) continue;
        const appearance = fenceMapStyle(regions.find(region => region.id === entry.id)!, regions.some(item => item.id === selectedRegionId) ? selectedRegionId : undefined);
        if (!entry.line) { entry.line = new google.maps.Polyline({ map: view, strokeColor: appearance.color, strokeWeight: 1, strokeOpacity: appearance.opacity * 0.6, clickable: false }); objects.push(entry.line); }
        entry.line.setPath([entry.center, endpoint]);
      }
    };
    layoutLabelsRef.current = layout;
    const zoomListener = view.addListener('zoom_changed', () => { updateLabels.forEach(update => update()); layout(); });
    const idleListener = view.addListener('idle', layout); layout();
    return () => { zoomListener.remove(); idleListener.remove(); layoutLabelsRef.current = () => {}; objects.forEach(object => { google.maps.event.clearInstanceListeners(object); object.setMap(null); }); };
  }, [ready, path, pathColor, regions, selectedRegionId, onRegionSelect]);
  useEffect(() => {
    if (!ready || !map.current || !progressPath) return;
    const line = new google.maps.Polyline({
      map: map.current, path: progressPath.points.filter(validPoint), strokeColor: progressPath.color,
      strokeWeight: 5, zIndex: 1, clickable: false,
    });
    return () => { line.setMap(null); };
  }, [ready, progressPath]);
  useEffect(() => {
    const region = regions.find(item => item.id === focusRegion?.id), view = map.current;
    if (!ready || !region || !view) return;
    const points = region.points.filter(validPoint); if (!points.length) return;
    const bounds = new google.maps.LatLngBounds();
    if (region.radius) { const circle = new google.maps.Circle({ center: points[0], radius: region.radius }); if (circle.getBounds()) bounds.union(circle.getBounds()!); }
    else points.forEach(point => bounds.extend(point));
    view.fitBounds(bounds, 35);
  }, [ready, focusRegion]);
  useEffect(() => {
    if (!ready || !map.current) return;
    const view = map.current, bounds = new google.maps.LatLngBounds();
    // Live GPS waits for vehicles even when geofences arrive first.
    if ((!preserveViewport || path.length) && staticBounds.current && !staticBounds.current.isEmpty()) bounds.union(staticBounds.current);
    circles.current = markers.filter(validPoint).map(marker => {
      const point = { lat: marker.lat, lng: marker.lng }, selected = marker.id === selectedId;
      const circle = marker.iconType ? new google.maps.Marker({
        map: view, position: point, title: marker.label, zIndex: selected ? 2 : 1,
        icon: { url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="15" fill="white" stroke="${marker.color || '#16a34a'}" stroke-width="2"/><g transform="translate(4 4)">${vehicleIconContent(marker.iconType, marker.color || '#16a34a', marker.imageDataUrl)}</g></svg>`)}`, scaledSize: new google.maps.Size(selected ? 34 : 30, selected ? 34 : 30), anchor: new google.maps.Point(selected ? 17 : 15, selected ? 17 : 15) },
      }) : new google.maps.Circle({ map: view, center: point, radius: 156543.03392 * Math.cos(point.lat * Math.PI / 180) / 2 ** (view.getZoom() || 6) * (selected ? 9 : 7), fillColor: marker.color || '#16a34a', fillOpacity: 1, strokeColor: selected ? '#0f172a' : '#fff', strokeWeight: 2, zIndex: selected ? 2 : 1 });
      const open = () => {
        regionPopupId.current = undefined;
        if (openedPopup.current?.id !== marker.id) popupDrag.current?.reset();
        openedPopup.current = { id: marker.id, request: popupRequest };
        dismissedPopup.current = undefined;
        if (marker.popupHtml) {
          info.current?.setContent(marker.popupHtml);
        } else if (marker.playbackTime) {
          info.current?.setContent(playbackTimeLabel(marker.playbackTime));
        } else {
          const label = document.createElement('span');
          label.textContent = `${marker.label}${marker.detail ? ' · ' + marker.detail : ''}`;
          info.current?.setContent(label);
        }
        info.current?.setPosition(point);
        info.current?.open({ map: view, shouldFocus: false });
      };
      circle.addListener('click', () => { selectRef.current?.(marker.id); open(); });
      const dismissed = dismissedPopup.current;
      if (selected && !(dismissed?.id === marker.id && dismissed.request === popupRequest)) open();
      bounds.extend(point); return circle;
    });
    const version = `${fitKey}:${selectedId ?? ''}:${path.length}:${preserveViewport ? '' : regions.map(region => region.id).join(',')}`;
    let focusSelection = lastFit.current !== version && markers.some(marker => marker.id === selectedId && validPoint(marker)) && !path.length && (!regions.length || preserveViewport);
    if (preserveViewport && bounds.isEmpty()) lastFit.current = '';
    if (!bounds.isEmpty() && lastFit.current !== version) { const selected = markers.find(marker => marker.id === selectedId && validPoint(marker)); if (selected && !path.length && (!regions.length || preserveViewport)) { view.setCenter(selected); view.setZoom(16); } else { view.fitBounds(bounds, 40); const listener = google.maps.event.addListenerOnce(view, 'idle', () => { if ((view.getZoom() || 0) > 17) view.setZoom(17); }); void listener; } lastFit.current = version; }
    const selected = markers.find(marker => marker.id === selectedId && validPoint(marker));
    tracking.current = selected ? nextGpsFollowState(tracking.current, selected, !!followSelected) : undefined;
    followRef.current = () => {
      if (!selected || (!followSelected && !focusSelection)) return;
      const offset = gpsFollowOffset(tracking.current?.headingDegrees, element.current?.clientWidth || 0, element.current?.clientHeight || 0);
      const projection = view.getProjection(), point = projection?.fromLatLngToPoint(new google.maps.LatLng(selected.lat, selected.lng));
      if (!point) return;
      focusSelection = false;
      const scale = 2 ** (view.getZoom() || 6);
      const center = point ? projection!.fromPointToLatLng(new google.maps.Point(point.x - offset.x / scale, point.y - offset.y / scale)) : null;
      view.panTo(center || selected);
    };
    followRef.current();
    layoutLabelsRef.current();
    return () => { circles.current.forEach(circle => { google.maps.event.clearInstanceListeners(circle); circle.setMap(null); }); circles.current = []; if (!regionPopupId.current) info.current?.close(); };
  }, [ready, markers, selectedId, popupRequest, path, regions, fitKey, followSelected, preserveViewport]);
  const fitAll = () => { if (!map.current) return; const bounds = new google.maps.LatLngBounds(); if (staticBounds.current && !staticBounds.current.isEmpty()) bounds.union(staticBounds.current); markers.filter(validPoint).forEach(marker => bounds.extend(marker)); if (!bounds.isEmpty()) map.current.fitBounds(bounds, 40); };
  return <div className={`relative ${className}`}><div ref={element} role="region" aria-label="Bản đồ GPS Google Maps" className="h-full w-full" />{error ? <p role="alert" className="absolute inset-x-3 bottom-16 rounded bg-rose-50 p-3 text-xs text-rose-900">{error}</p> : !ready ? <p className="absolute bottom-16 left-3 rounded bg-white p-3 text-xs">Đang tải Google Maps…</p> : <button className="absolute bottom-7 left-3 rounded border bg-white px-3 py-2 text-xs font-semibold shadow" onClick={fitAll}>Xem tất cả</button>}</div>;
};
