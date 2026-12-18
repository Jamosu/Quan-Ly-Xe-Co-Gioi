import { finiteNumber, gpsPoint } from './gps.utils';
export interface GpsFenceGeometry { type: string; points: unknown; radius?: number | null }

export function fenceGeometry(fence: GpsFenceGeometry) {
  const rows: unknown[] = Array.isArray(fence.points) ? fence.points : [];
  const points = rows.flatMap(row => {
    if (!row || typeof row !== 'object' || !('lat' in row) || !('lng' in row) || typeof row.lat !== 'number' || typeof row.lng !== 'number') return [];
    const point = gpsPoint(row.lat, row.lng); return point ? [point] : [];
  });
  const radius = finiteNumber(fence.radius);
  const valid = points.length === rows.length && (fence.type === 'circle' ? points.length === 1 && radius !== null && radius > 0 : fence.type === 'polyline' ? points.length >= 2 : fence.type === 'polygon' && points.length >= 3);
  return { points: valid ? points : [], radius: fence.type === 'circle' ? radius : null };
}

export function insideGpsFence(point: { lat: number; lng: number }, fence: GpsFenceGeometry) {
  const { points, radius } = fenceGeometry(fence);
  if (!points.length || fence.type === 'polyline') return null;
  if (radius) {
    const radians = Math.PI / 180, a = points[0];
    const h = Math.sin((point.lat - a.lat) * radians / 2) ** 2 + Math.cos(a.lat * radians) * Math.cos(point.lat * radians) * Math.sin((point.lng - a.lng) * radians / 2) ** 2;
    return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, h))) <= radius;
  }
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i], b = points[j];
    const cross = (point.lng - a.lng) * (b.lat - a.lat) - (point.lat - a.lat) * (b.lng - a.lng);
    if (Math.abs(cross) < 1e-12 && point.lat >= Math.min(a.lat, b.lat) && point.lat <= Math.max(a.lat, b.lat) && point.lng >= Math.min(a.lng, b.lng) && point.lng <= Math.max(a.lng, b.lng)) return true;
    if ((a.lat > point.lat) !== (b.lat > point.lat) && point.lng < (b.lng - a.lng) * (point.lat - a.lat) / (b.lat - a.lat) + a.lng) inside = !inside;
  }
  return inside;
}

export function validFenceDefinition(fence: GpsFenceGeometry) {
  const { points, radius } = fenceGeometry(fence);
  if (!points.length) return false;
  if (fence.type === 'circle') return Number.isInteger(radius) && radius! >= 200 && radius! <= 5000;
  if (fence.type === 'polyline') return points.every((point, index) => !index || point.lat !== points[index - 1].lat || point.lng !== points[index - 1].lng);
  const ring = [...points];
  if (ring[0].lat === ring[ring.length - 1].lat && ring[0].lng === ring[ring.length - 1].lng) ring.pop();
  if (ring.length < 3 || new Set(ring.map(point => `${point.lat},${point.lng}`)).size !== ring.length) return false;
  const cross = (a: typeof ring[0], b: typeof ring[0], c: typeof ring[0]) => (b.lng - a.lng) * (c.lat - a.lat) - (b.lat - a.lat) * (c.lng - a.lng);
  const between = (a: typeof ring[0], b: typeof ring[0], c: typeof ring[0]) => Math.abs(cross(a, b, c)) < 1e-12 && c.lat >= Math.min(a.lat, b.lat) && c.lat <= Math.max(a.lat, b.lat) && c.lng >= Math.min(a.lng, b.lng) && c.lng <= Math.max(a.lng, b.lng);
  let area = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    area += a.lng * b.lat - b.lng * a.lat;
    for (let j = i + 2; j < ring.length; j++) {
      if (i === 0 && j === ring.length - 1) continue;
      const c = ring[j], d = ring[(j + 1) % ring.length];
      if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0 || between(a, b, c) || between(a, b, d) || between(c, d, a) || between(c, d, b)) return false;
    }
  }
  return Math.abs(area) > 1e-12;
}

export function fenceSpeedViolation(speed: number, rule: { minSpeedKmH: number | null; maxSpeedKmH: number | null }) {
  if (rule.maxSpeedKmH !== null && speed > rule.maxSpeedKmH) return 'HIGH';
  if (speed > 0 && rule.minSpeedKmH !== null && speed < rule.minSpeedKmH) return 'LOW';
  return null;
}
