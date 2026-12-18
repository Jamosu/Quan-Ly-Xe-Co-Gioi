import { GpsFence, GpsPoint } from '../api/gpsApi';
import { validPoint, xmlEscape } from './gpsPresentation';

export const fenceKindLabel = (fence: { type?: string }) => fence.type === 'polyline' ? 'Đường' : 'Khu vực';
export const fenceShapeLabel = (fence: { type?: string; radius?: number | null }) => fence.type === 'circle' ? `Hình tròn · ${fence.radius ?? '—'} m` : fence.type === 'polyline' ? 'Đường nối điểm' : 'Đa giác';

export const fenceLabelsVisible = (zoom: number, latitude: number) =>
  // A 100 px scale below 1 km displays 500 m or less on the map's scale bar.
  156543.03392 * Math.cos(latitude * Math.PI / 180) / 2 ** zoom * 100 < 1000;

export function fenceMapStyle(region: { id: string; color?: string }, selectedId?: string) {
  const selected = region.id === selectedId, dimmed = !!selectedId && !selected;
  return { color: /^#[0-9a-fA-F]{6}$/.test(region.color || '') ? region.color! : '#7c3aed', opacity: dimmed ? 0.22 : 1, fillOpacity: dimmed ? 0.025 : selected ? 0.3 : 0.12, weight: selected ? 4 : 2, dimmed };
}

export function fenceLabelPoint(region: { type?: string; points: GpsPoint[]; radius?: number | null }): GpsPoint | null {
  const points = region.points.filter(validPoint);
  if (!points.length) return null;
  if (region.radius || points.length === 1) return points[0];
  if (region.type === 'polyline') {
    const lengths = points.slice(1).map((point, index) => Math.hypot(point.lat - points[index].lat, (point.lng - points[index].lng) * Math.cos((point.lat + points[index].lat) * Math.PI / 360)));
    let remaining = lengths.reduce((total, length) => total + length, 0) / 2;
    for (let index = 0; index < lengths.length; index++) {
      const length = lengths[index];
      if (length && remaining <= length) {
        const a = points[index], b = points[index + 1], fraction = remaining / length;
        return { lat: a.lat + (b.lat - a.lat) * fraction, lng: a.lng + (b.lng - a.lng) * fraction };
      }
      remaining -= length;
    }
    return points[0];
  }
  return { lat: (Math.min(...points.map(point => point.lat)) + Math.max(...points.map(point => point.lat))) / 2, lng: (Math.min(...points.map(point => point.lng)) + Math.max(...points.map(point => point.lng))) / 2 };
}

export const fenceSpeedLabel = (fence: GpsFence) => fence.minSpeedKmH == null && fence.maxSpeedKmH == null ? 'Chưa cấu hình tốc độ'
  : [fence.minSpeedKmH == null ? '' : `Tối thiểu ${fence.minSpeedKmH} km/h`, fence.maxSpeedKmH == null ? '' : `Tối đa ${fence.maxSpeedKmH} km/h`].filter(Boolean).join(' · ');

export const fencePopupHtml = (fence: GpsFence) => `<div style="max-width:260px;font-size:12px;overflow-wrap:anywhere"><b>${xmlEscape(fence.name)}</b><p>${fenceKindLabel(fence)} · ${fenceShapeLabel(fence)}</p><p>${fence.active === false ? 'Ngưng hoạt động' : 'Hoạt động'}</p>${fence.type !== 'polyline' && (fence.minSpeedKmH != null || fence.maxSpeedKmH != null) ? `<p>${xmlEscape(fenceSpeedLabel(fence))}</p>` : ''}<p>${xmlEscape(fence.alerts.map(alert => alert === 'in' ? 'Cảnh báo vào vùng' : alert === 'out' ? 'Cảnh báo ra vùng' : alert).join(' · '))}</p><a href="/gps/geofence?fenceId=${encodeURIComponent(fence.id)}">Mở quản lý vùng →</a></div>`;
