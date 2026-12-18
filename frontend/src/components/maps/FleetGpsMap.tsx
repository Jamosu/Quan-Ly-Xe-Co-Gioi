import React, { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { GpsMapLayerId, GpsPoint } from '../../api/gpsApi';
import { validPoint } from '../../utils/gpsPresentation';
import { useGpsMapSettings } from './useGpsMapSettings';
import { GoogleGpsMap } from './GoogleGpsMap';
import { createLeafletVehicleIconHtml } from '../../utils/vehicleIcons';
import { gpsFollowOffset, GpsFollowState, nextGpsFollowState } from '../../utils/gpsFollow';
import { fenceLabelPoint, fenceLabelsVisible, fenceMapStyle } from '../../utils/gpsGeofences';
import { placeMapLabels, playbackTimeLabel } from '../../utils/gpsMapLabels';
import { kmzGeoJson, KmzMapLayer, useKmzOverlays } from './useKmzOverlays';
import { KmzOverlayDetails, KmzOverlaySwitch } from './KmzOverlayPicker';
import { bindGpsPopupDrag } from './gpsPopupDrag';

export interface GpsMapMarker extends GpsPoint {
  id: string | number;
  label: string;
  detail?: string;
  playbackTime?: string;
  color?: string;
  iconType?: string;
  imageDataUrl?: string | null;
  headingDegrees?: number | null;
  popupHtml?: string;
}
export interface GpsMapRegion { id: string; type?: string; points: GpsPoint[]; radius?: number | null; label: string; popupHtml?: string; color?: string }
export interface FleetGpsMapProps {
  markers?: GpsMapMarker[]; path?: GpsPoint[]; pathColor?: string;
  animateFit?: boolean;
  progressPath?: { points: GpsPoint[]; color: string };
  regions?: GpsMapRegion[];
  selectedId?: string | number; onSelect?: (id: string | number) => void;
  popupRequest?: number;
  followSelected?: boolean;
  withKmzOverlays?: boolean;
  collapsibleKmz?: boolean;
  manageKmzOverlays?: boolean;
  allowKmzUpload?: boolean;
  overlayLayers?: KmzMapLayer[];
  overlayOpacity?: number;
  overlayFocus?: { key: string; request: number };
  requireGoogleMap?: boolean;
  popupSide?: 'right' | 'left';
  selectedRegionId?: string; onRegionSelect?: (id: string) => void;
  focusRegion?: { id: string; request: number }; preserveViewport?: boolean;
  onMapClick?: (point: GpsPoint) => void; fitKey?: string; className?: string;
}
const empty: never[] = [];

function keepPopupInView(popup: L.Popup | undefined, view: L.Map, side: 'left' | 'right', restore?: () => boolean) {
  if (!popup?.isOpen()) return;
  const size = view.getSize();
  popup.options.maxWidth = Math.max(160, Math.min(310, size.x - 52));
  popup.options.minWidth = Math.min(200, popup.options.maxWidth);
  popup.options.maxHeight = Math.max(120, size.y - 40);
  popup.update();
  if (restore?.()) return;
  const rect = popup.getElement()?.getBoundingClientRect(), container = view.getContainer().getBoundingClientRect();
  if (!rect?.width || !rect.height) return;
  const point = view.latLngToContainerPoint(popup.getLatLng()!);
  const clamp = (value: number, extent: number, half: number) => Math.max(half + 8, Math.min(extent - half - 8, value));
  const x = clamp(point.x + (side === 'left' ? -1 : 1) * (rect.width / 2 + 16), size.x, rect.width / 2);
  const y = clamp(point.y - 18, size.y, rect.height / 2);
  const offset = L.point(popup.options.offset || [0, 0]);
  popup.options.offset = offset.add([x - (rect.left - container.left + rect.width / 2), y - (rect.top - container.top + rect.height / 2)]);
  popup.update();
}

export const FleetGpsMap: React.FC<FleetGpsMapProps> = props => {
  const { settings, error } = useGpsMapSettings();
  const container = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<GpsMapLayerId | null>(null);
  const radioGroup = useId();
  const overlays = useKmzOverlays(!!props.withKmzOverlays);
  const readyLayers = settings?.layers.filter(item => item.enabled && item.ready && (!props.requireGoogleMap || item.provider === 'GOOGLE')) || [];
  const connectedLayers = readyLayers.filter(item => item.provider !== 'OSM');
  const layers = connectedLayers.length ? connectedLayers : readyLayers;
  const layer = layers.find(item => item.id === (chosen || settings?.defaultLayer))?.id || layers.find(item => item.id === settings?.defaultLayer)?.id || layers[0]?.id || 'ARCGIS_SATELLITE';
  return <><div ref={container} className={`relative isolate min-w-0 bg-slate-100 ${props.className || 'h-[560px] sm:h-[580px]'}`}>
    {props.requireGoogleMap && !layers.length ? <div role="status" className="flex h-full items-center justify-center p-8 text-center text-sm text-slate-600">Cấu hình lớp Google Maps để xem địa chỉ.</div> : layer.startsWith('GOOGLE_') && settings?.googleApiKey ? <GoogleGpsMap key={settings.googleApiKey} {...props} overlayLayers={overlays.layers} overlayFocus={overlays.focus} overlayOpacity={overlays.opacity / 100} className="h-full" layer={layer} apiKey={settings.googleApiKey} /> : <LeafletGpsMap {...props} overlayLayers={overlays.layers} overlayFocus={overlays.focus} overlayOpacity={overlays.opacity / 100} className="h-full" layer={layer} />}
    <details className="absolute right-3 top-3 z-[450] max-w-[calc(100%-24px)] rounded-lg border bg-white text-xs shadow-md"><summary className="cursor-pointer select-none px-3 py-2 font-semibold">Lớp bản đồ</summary><fieldset aria-label="Chọn lớp bản đồ" className="max-h-[320px] space-y-1 overflow-y-auto border-t p-3">{layers.map(item => <label key={item.id} className="flex cursor-pointer items-center gap-2 py-1 text-slate-700"><input type="radio" name={radioGroup} value={item.id} checked={layer === item.id} onChange={() => setChosen(item.id)} /><span>{item.name}</span></label>)}{!settings && <p>{error || 'Đang tải danh mục bản đồ…'}</p>}<Link to="/danh-muc/ban-do-gps" className="block border-t pt-2 font-semibold text-primary">Quản lý danh mục bản đồ →</Link></fieldset></details>
    {props.withKmzOverlays && <KmzOverlaySwitch allowUpload={props.allowKmzUpload} overlays={overlays} google={layer.startsWith('GOOGLE_') && !!settings?.googleApiKey} />}
    <button type="button" aria-label="Toàn màn hình bản đồ" className="absolute bottom-7 right-3 z-[450] rounded border bg-white px-3 py-2 text-xs shadow" onClick={() => { if (document.fullscreenElement) void document.exitFullscreen(); else void container.current?.requestFullscreen?.(); }}>⛶</button>
    {error && <p role="status" className="absolute bottom-16 left-3 right-3 z-[401] rounded bg-amber-50 p-2 text-xs text-amber-900">{error}</p>}
  </div>{props.withKmzOverlays && <KmzOverlayDetails collapsible={props.collapsibleKmz} overlays={overlays} manageFiles={props.manageKmzOverlays} onLocate={key => {
    overlays.focusLayer(key);
    container.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }} />}</>;
};

const LeafletGpsMap: React.FC<FleetGpsMapProps & { layer: GpsMapLayerId }> = ({ markers = empty, path = empty, pathColor = '#0ea5e9', progressPath, animateFit, regions = empty, selectedId, popupRequest, followSelected, popupSide = 'right', onSelect, onMapClick, fitKey = '', className, layer, selectedRegionId, onRegionSelect, focusRegion, preserveViewport, overlayLayers = empty, overlayFocus, overlayOpacity = 1 }) => {
  const element = useRef<HTMLDivElement>(null), map = useRef<L.Map>(), features = useRef<L.LayerGroup>(), geometry = useRef<L.LayerGroup>(), geometryBounds = useRef(L.latLngBounds([]));
  const overlayBounds = useRef(new Map<string, L.LatLngBounds>());
  const overlayShapes = useRef<{ item: L.GeoJSON; ignoreOpacity?: boolean }[]>([]);
  const baseLayers = useRef<Record<string, L.Layer>>({}), activeBase = useRef<L.Layer>();
  const onSelectRef = useRef(onSelect), onClickRef = useRef(onMapClick), lastFit = useRef('');
  const followRef = useRef<() => void>(() => {}), placePopup = useRef<() => void>(() => {});
  const popupDrag = useRef<ReturnType<typeof bindGpsPopupDrag>>();
  const dismissedPopup = useRef<{ id: string | number; request?: number }>();
  const redrawingMarkers = useRef(false);
  const tracking = useRef<GpsFollowState>();
  const regionPopup = useRef<{ id: string; position: L.LatLng }>();
  const layoutLabelsRef = useRef<() => void>(() => {});
  const labelOffsets = useRef(new Map<string, { x: number; y: number }>()), regionSelectRef = useRef(onRegionSelect);
  const [tileError, setTileError] = useState(false);
  onSelectRef.current = onSelect; onClickRef.current = onMapClick; regionSelectRef.current = onRegionSelect;
  useEffect(() => {
    const view = L.map(element.current!, { center: [14, 106], zoom: 6, zoomControl: true });
    map.current = view;
    const drag = bindGpsPopupDrag(view.getContainer(), root => root.closest('.leaflet-popup'));
    popupDrag.current = drag;
    view.on('move', drag.restore);
    view.on('moveend zoomend', () => placePopup.current());
    const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 20, maxNativeZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' });
    const arcgis = (service: string, attribution: string) => L.tileLayer(`https://services.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 20, maxNativeZoom: 19, attribution });
    const imagery = () => arcgis('World_Imagery', 'Tiles &copy; Esri · Maxar · Earthstar Geographics · GIS User Community');
    baseLayers.current = { OSM: streets, ARCGIS_STREET: arcgis('World_Street_Map', 'Esri · HERE · Garmin · &copy; OpenStreetMap contributors · GIS User Community'), ARCGIS_SATELLITE: imagery(), ARCGIS_HYBRID: L.layerGroup([imagery(), arcgis('Reference/World_Transportation', 'Esri · HERE · Garmin'), arcgis('Reference/World_Boundaries_and_Places', 'Esri · HERE · Garmin')]) };
    L.control.scale({ imperial: false }).addTo(view);
    const error = () => setTileError(true), loaded = () => setTileError(false);
    for (const base of Object.values(baseLayers.current)) { if (base instanceof L.LayerGroup) base.eachLayer(tile => { tile.on('tileerror', error); tile.on('tileload', loaded); }); else { base.on('tileerror', error); base.on('tileload', loaded); } }
    features.current = L.layerGroup().addTo(view);
    geometry.current = L.layerGroup().addTo(view);
    const clearRegion = () => { regionPopup.current = undefined; view.closePopup(); regionSelectRef.current?.(''); };
    view.on('click', event => { if (onClickRef.current) onClickRef.current({ lat: event.latlng.lat, lng: event.latlng.lng }); else clearRegion(); });
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented && document.body.style.overflow !== 'hidden' && !onClickRef.current && !document.querySelector('[role="dialog"], [aria-modal="true"]')) clearRegion(); };
    window.addEventListener('keydown', escape, true);
    const observer = new ResizeObserver(() => { view.invalidateSize({ pan: false }); followRef.current(); placePopup.current(); layoutLabelsRef.current(); }); observer.observe(element.current!);
    return () => { window.removeEventListener('keydown', escape, true); observer.disconnect(); drag.dispose(); popupDrag.current = undefined; view.remove(); map.current = undefined; features.current = undefined; geometry.current = undefined; lastFit.current = ''; };
  }, []);
  useEffect(() => { const view = map.current; if (!view) return; activeBase.current?.remove(); activeBase.current = baseLayers.current[layer] || baseLayers.current.ARCGIS_SATELLITE; activeBase.current.addTo(view); setTileError(false); }, [layer]);
  useEffect(() => {
    const view = map.current;
    if (!view || !overlayLayers.length) return;
    const pane = view.getPane('kmz-overlays') || view.createPane('kmz-overlays');
    pane.style.zIndex = '360';
    const renderer = L.canvas({ pane: 'kmz-overlays' });
    const overlays = overlayLayers.map(layer => {
      const labelPaneName = layer.ignoreOpacity ? 'kmz-labels-fixed' : 'kmz-labels';
      const labelPane = view.getPane(labelPaneName) || view.createPane(labelPaneName);
      labelPane.style.zIndex = layer.ignoreOpacity ? '641' : '640';
      const item = L.geoJSON(kmzGeoJson(layer.data), {
        style: { renderer, color: layer.color, weight: 2, fillOpacity: 0.14, interactive: false },
        pointToLayer: (feature, point) => {
          const marker = L.circleMarker(point, { renderer, radius: 4, fillOpacity: 0.9, color: layer.color, bubblingMouseEvents: false });
          if (feature.properties?.name) {
            const label = document.createElement('span'); label.textContent = feature.properties.name;
            marker.bindTooltip(label, { pane: labelPaneName, direction: 'top', offset: [0, -3], permanent: /[\p{L}]{2}/u.test(label.textContent) });
            marker.on('click', () => marker.openTooltip());
            if (feature.properties.description) {
              const detail = document.createElement('p'); detail.className = 'whitespace-pre-wrap'; detail.textContent = feature.properties.description;
              marker.bindPopup(detail);
            }
          }
          return marker;
        },
      }).addTo(view);
      overlayBounds.current.set(layer.key, item.getBounds());
      return { item, ignoreOpacity: layer.ignoreOpacity };
    });
    overlayShapes.current = overlays;
    return () => {
      overlays.forEach(({ item }) => item.remove());
      renderer.remove();
      overlayShapes.current = [];
      overlayBounds.current.clear();
    };
  }, [overlayLayers]);
  useEffect(() => {
    const labels = map.current?.getPane('kmz-labels');
    if (labels) {
      labels.style.opacity = String(overlayOpacity);
      labels.style.visibility = overlayOpacity ? '' : 'hidden';
    }
    for (const { item, ignoreOpacity } of overlayShapes.current) {
      const opacity = ignoreOpacity ? 1 : overlayOpacity;
      item.eachLayer(shape => {
        if (!(shape instanceof L.Path)) return;
        const isPoint = shape instanceof L.CircleMarker;
        shape.setStyle({ opacity, fillOpacity: (isPoint ? 0.9 : 0.14) * opacity, interactive: isPoint && opacity > 0 });
      });
    }
  }, [overlayLayers, overlayOpacity]);
  useEffect(() => {
    const bounds = overlayFocus && overlayBounds.current.get(overlayFocus.key);
    if (bounds?.isValid()) map.current?.fitBounds(bounds, { padding: [35, 35], maxZoom: 17 });
  }, [overlayFocus]);
  useEffect(() => {
    const group = geometry.current, view = map.current;
    if (!group || !view) return;
    const opened = regionPopup.current;
    layoutLabelsRef.current = () => {};
    group.clearLayers();
    const updateLabels: Array<() => void> = [];
    const labels: Array<{ id: string; center: L.LatLng; dot: L.CircleMarker; hovered: boolean; line?: L.Polyline }> = [];
    const bounds = L.latLngBounds([]);
    const route = path.filter(validPoint).map(point => L.latLng(point.lat, point.lng));
    if (route.length) { L.polyline(route, { color: pathColor, weight: 4, opacity: 0.9 }).addTo(group); route.forEach(point => bounds.extend(point)); }
    for (const region of [...regions].sort((a, b) => Number(a.id === selectedRegionId) - Number(b.id === selectedRegionId))) {
      const vertices = region.points.filter(validPoint).map(point => L.latLng(point.lat, point.lng));
      if (!vertices.length) continue;
      const style = { ...fenceMapStyle(region, regions.some(item => item.id === selectedRegionId) ? selectedRegionId : undefined), bubblingMouseEvents: false };
      const shape = region.radius && region.radius > 0 ? L.circle(vertices[0], { radius: region.radius, ...style }) : region.type === 'polyline' ? L.polyline(vertices, style) : L.polygon(vertices, style);
      shape.addTo(group);
      const bindInfo = (target: L.Layer) => {
        if (!region.popupHtml) return;
        target.bindPopup(region.popupHtml, { autoPan: false, maxWidth: 280 });
        target.on('popupopen', (event: L.PopupEvent) => { regionPopup.current = { id: region.id, position: event.popup.getLatLng()! }; });
        target.on('popupclose', () => { regionPopup.current = undefined; });
      };
      bindInfo(shape);
      shape.on('click', () => onRegionSelect?.(region.id));
      const center = fenceLabelPoint(region);
      if (center) {
        const label = document.createElement('span'); label.textContent = region.label; label.style.color = style.color;
        const dot = L.circleMarker([center.lat, center.lng], { radius: 4, color: '#fff', opacity: style.opacity, weight: 2, fillColor: style.color, fillOpacity: style.opacity, bubblingMouseEvents: false }).addTo(group);
        const entry = { id: region.id, center: L.latLng(center.lat, center.lng), dot, hovered: false };
        labels.push(entry);
        const nearby = () => fenceLabelsVisible(view.getZoom(), center.lat);
        let permanent = nearby();
        const bindLabel = () => dot.bindTooltip(label, { permanent, opacity: style.dimmed ? 0.4 : 1, direction: 'right' as const, offset: [7, 0] as [number, number], className: 'gps-region-name' });
        bindLabel();
        updateLabels.push(() => { const next = nearby(); if (next !== permanent) { permanent = next; dot.unbindTooltip(); bindLabel(); } });
        shape.on('mouseover', () => { entry.hovered = true; dot.openTooltip(); layoutLabelsRef.current(); });
        shape.on('mouseout', () => { entry.hovered = false; if (!nearby()) dot.closeTooltip(); layoutLabelsRef.current(); });
        dot.on('tooltipopen', () => layoutLabelsRef.current());
        dot.on('mouseover', () => { entry.hovered = true; layoutLabelsRef.current(); });
        dot.on('mouseout', () => { entry.hovered = false; layoutLabelsRef.current(); });
        bindInfo(dot);
        dot.on('click', () => onRegionSelect?.(region.id));
      }
      if (opened?.id === region.id) shape.openPopup(opened.position);
      bounds.extend(shape.getBounds());
    }
    geometryBounds.current = bounds;
    const layout = () => {
      const size = view.getSize(); if (!size.x || !size.y) return;
      const container = view.getContainer().getBoundingClientRect();
      const obstacles = [...view.getContainer().querySelectorAll('.thaco-gps-marker-container > div, .leaflet-control')].map(node => { const rect = node.getBoundingClientRect(); return { x: rect.left - container.left, y: rect.top - container.top, width: rect.width, height: rect.height }; });
      const visible = labels.flatMap(entry => {
        const tooltip = entry.dot.getTooltip(), node = tooltip?.getElement();
        if (!node || !tooltip?.isOpen()) { entry.line?.setLatLngs([]); return []; }
        node.style.display = ''; const rect = node.getBoundingClientRect();
        if (!rect.width || !rect.height) return [];
        const point = view.latLngToContainerPoint(entry.center);
        return [{ ...entry, tooltip, node, x: point.x, y: point.y, width: rect.width, height: rect.height }];
      });
      const placed = placeMapLabels(visible, obstacles, size.x, size.y, labelOffsets.current);
      for (const label of visible) {
        const box = placed.get(label.id), entry = labels.find(item => item.id === label.id)!;
        label.node.style.display = box ? '' : 'none';
        if (!box) { entry.line?.setLatLngs([]); continue; }
        label.tooltip.options.offset = L.point(box.x - label.x - 6, box.y + box.height / 2 - label.y);
        label.tooltip.update();
        const endpoint = view.containerPointToLatLng([Math.max(box.x, Math.min(box.x + box.width, label.x)), Math.max(box.y, Math.min(box.y + box.height, label.y))]);
        const style = fenceMapStyle(regions.find(region => region.id === entry.id)!, regions.some(item => item.id === selectedRegionId) ? selectedRegionId : undefined);
        entry.line ||= L.polyline([], { color: style.color, weight: 1, opacity: style.opacity * 0.6, interactive: false }).addTo(group);
        entry.line.setLatLngs([entry.center, endpoint]);
      }
    };
    layoutLabelsRef.current = layout;
    const zoomed = () => { updateLabels.forEach(update => update()); layout(); };
    view.on('zoomend moveend', zoomed); layout();
    return () => { view.off('zoomend moveend', zoomed); layoutLabelsRef.current = () => {}; };
  }, [path, pathColor, regions, selectedRegionId, onRegionSelect]);
  useEffect(() => {
    const view = map.current;
    if (!view || !progressPath) return;
    const line = L.polyline(progressPath.points.filter(validPoint), {
      color: progressPath.color, weight: 5, interactive: false,
    }).addTo(view);
    return () => { line.remove(); };
  }, [progressPath]);
  useEffect(() => {
    const region = regions.find(item => item.id === focusRegion?.id), view = map.current;
    if (!region || !view) return;
    const points = region.points.filter(validPoint);
    if (!points.length) return;
    const bounds = region.radius ? L.circle([points[0].lat, points[0].lng], { radius: region.radius }).getBounds() : L.latLngBounds(points.map(point => L.latLng(point.lat, point.lng)));
    view.fitBounds(bounds, { padding: [35, 35], maxZoom: 17 });
  }, [focusRegion]);
  useEffect(() => {
    const group = features.current, view = map.current;
    if (!group || !view) return;
    redrawingMarkers.current = true;
    group.clearLayers();
    redrawingMarkers.current = false;
    let vehiclePopup: L.Popup | undefined;
    placePopup.current = () => keepPopupInView(vehiclePopup, view, popupSide, popupDrag.current?.restore);
    const bounds = L.latLngBounds([]);
    // Live GPS waits for vehicles even when geofences arrive first.
    if ((!preserveViewport || path.length) && geometryBounds.current.isValid()) bounds.extend(geometryBounds.current);
    for (const item of markers.filter(validPoint)) {
      const selected = item.id === selectedId, color = item.color || '#16a34a';
      if (item.iconType) {
        const iconHtml = createLeafletVehicleIconHtml({
          iconType: item.iconType,
          imageDataUrl: item.imageDataUrl,
          statusColor: color,
          label: item.label,
          selected,
        });
        const isLeft = popupSide === 'left';
        const customIcon = L.divIcon({
          html: iconHtml,
          className: 'thaco-custom-leaflet-marker',
          iconSize: [36, 54],
          iconAnchor: [18, 53],
          popupAnchor: isLeft ? [-160, -18] : [160, -18],
        });
        const marker = L.marker([item.lat, item.lng], {
          icon: customIcon,
          zIndexOffset: selected ? 1000 : 1,
        }).addTo(group);

        if (item.popupHtml) {
          marker.bindPopup(item.popupHtml, {
            maxWidth: Math.max(160, Math.min(310, view.getSize().x - 52)),
            minWidth: 160,
            maxHeight: Math.max(120, view.getSize().y - 40),
            className: `thaco-vehicle-popup ${isLeft ? 'thaco-popup-left' : 'thaco-popup-right'}`,
            autoPan: false,
          });
          marker.on('popupopen', (event: L.PopupEvent) => {
            dismissedPopup.current = undefined;
            vehiclePopup = event.popup;
            placePopup.current();
          });
          marker.on('popupclose', () => {
            vehiclePopup = undefined;
            if (redrawingMarkers.current) return;
            dismissedPopup.current = { id: item.id, request: popupRequest };
            popupDrag.current?.reset();
          });
        } else {
          const detail = document.createElement('div');
          detail.textContent = `${item.label}${item.detail ? ' · ' + item.detail : ''}`;
          marker.bindPopup(detail, { autoPan: !followSelected && !selected });
        }

        marker.on('click', () => onSelectRef.current?.(item.id));
        const dismissed = dismissedPopup.current;
        if (selected && !(dismissed?.id === item.id && dismissed.request === popupRequest)) marker.openPopup();
      } else {
        const marker = L.circleMarker([item.lat, item.lng], { radius: selected ? 9 : 7, color: selected ? '#0f172a' : '#fff', weight: 2, fillColor: color, fillOpacity: 1 }).addTo(group);
        const label = item.playbackTime ? playbackTimeLabel(item.playbackTime) : document.createElement('span');
        if (!item.playbackTime) label.textContent = item.label;
        marker.bindTooltip(label, { permanent: selected, direction: 'top', offset: [0, -10] });
        const detail = document.createElement('div'); detail.textContent = `${item.label}${item.detail ? ' · ' + item.detail : ''}`;
        marker.bindPopup(detail, { autoPan: !followSelected && !selected }); marker.on('click', () => onSelectRef.current?.(item.id));
      }
      bounds.extend([item.lat, item.lng]);
    }
    const fitVersion = `${fitKey}:${selectedId ?? ''}:${path.length}:${preserveViewport ? '' : regions.map(region => region.id).join(',')}`;
    const selected = markers.find(item => item.id === selectedId && validPoint(item));
    let focusSelection = lastFit.current !== fitVersion && !!selected && !path.length && (!regions.length || preserveViewport);
    if (preserveViewport && !bounds.isValid()) lastFit.current = '';
    if (bounds.isValid() && lastFit.current !== fitVersion) {
      if (selected && !path.length && (!regions.length || preserveViewport)) view.setView([selected.lat, selected.lng], 16);
      else view.fitBounds(bounds, { padding: [40, 40], maxZoom: 17, animate: animateFit });
      lastFit.current = fitVersion;
    }
    tracking.current = selected ? nextGpsFollowState(tracking.current, selected, !!followSelected) : undefined;
    followRef.current = () => {
      if (!selected || (!followSelected && !focusSelection)) return;
      focusSelection = false;
      const size = view.getSize(), offset = gpsFollowOffset(tracking.current?.headingDegrees, size.x, size.y);
      const center = offset.x || offset.y ? view.unproject(view.project([selected.lat, selected.lng]).subtract([offset.x, offset.y])) : [selected.lat, selected.lng] as [number, number];
      view.panTo(center, { animate: false });
    };
    followRef.current();
    placePopup.current();
    layoutLabelsRef.current();
  }, [markers, path, regions, selectedId, popupRequest, fitKey, followSelected, popupSide, preserveViewport]);
  const fitAll = () => {
    const view = map.current; if (!view) return;
    const bounds = L.latLngBounds([]);
    if (geometryBounds.current.isValid()) bounds.extend(geometryBounds.current);
    features.current?.eachLayer(layer => {
      if ('getLatLng' in layer) bounds.extend((layer as L.Marker | L.CircleMarker).getLatLng());
    });
    if (bounds.isValid()) view.fitBounds(bounds, { padding: [35, 35], maxZoom: 17 });
  };
  return <div className={`relative isolate min-w-0 bg-slate-100 ${className}`}>
    <div ref={element} role="region" aria-label="Bản đồ GPS đường phố và vệ tinh" className="h-full w-full" />
    <div className="absolute bottom-7 right-14 z-[401]"><button type="button" className="rounded border bg-white px-3 py-2 text-xs font-semibold shadow" onClick={fitAll}>Xem tất cả</button></div>
    {tileError && <p role="status" className="absolute bottom-16 left-3 right-3 z-[401] rounded bg-amber-50 p-2 text-xs text-amber-900">Một số ô bản đồ chưa tải được. Thử đổi lớp Đường phố / Vệ tinh.</p>}
  </div>;
};

