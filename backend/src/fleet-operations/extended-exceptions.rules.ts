import { EvaluationState } from './work-exceptions.rules';
import { GpsFenceGeometry, insideGpsFence } from '../gps/gps-geofence-speed.utils';

export interface Comparison { state: EvaluationState; reason: string; actual: number | null; standard: number | null; limit: number | null }
export function declaredWorkHours(row: { meterType: string; valuesJson: unknown }): number | null {
  const values = row.valuesJson as Record<string, unknown>;
  const hours = values.actualHours ?? (row.meterType === 'HOURS' ? values.operatingTotal : null);
  return typeof hours === 'number' && Number.isFinite(hours) && hours >= 0 ? hours : null;
}
export function profileProductivity(value: unknown): { norm: number; unit: string } | null {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d+(?:[.,]\d+)?)\s+([^/]+)\/\s*(\d+(?:[.,]\d+)?)?\s*(?:h|giờ)$/i);
  if (!match) return null;
  const output = Number(match[1].replace(',', '.')), hours = match[3] ? Number(match[3].replace(',', '.')) : 1;
  return output > 0 && hours > 0 && match[2].trim() ? { norm: output / hours, unit: match[2].trim() } : null;
}
export function compareJob(jobId: string, allowed: string[] | null, label: string): Comparison {
  if (allowed === null || !allowed.length) return { state: 'INSUFFICIENT', reason: `Chưa lưu danh sách công việc ${label}; không suy diễn từ mô tả tự do.`, actual: null, standard: null, limit: null };
  const matches = allowed.includes(jobId);
  return { state: matches ? 'NORMAL' : 'VIOLATION', reason: matches ? `Công việc thuộc ${label}.` : `Công việc không thuộc ${label} đã lưu khi lập nhật ký.`, actual: matches ? 1 : 0, standard: 1, limit: 1 };
}
export interface GpsDiaryPoint { time: Date; lat: number; lng: number; accOn: boolean | null; speed: number | null }
export function compareGpsDiary(points: GpsDiaryPoint[], start: Date, end: Date, declaredHours: number | null, toleranceHours: number | null, maxGapMinutes: number | null): Comparison & { observedHours: number; coveredHours: number; lastSignal: string | null } {
  const ordered = points.filter(p => p.time >= start && p.time <= end).sort((a, b) => +a.time - +b.time);
  let observedHours = 0, coveredHours = 0, movingHours = 0;
  for (let i = 1; i < ordered.length; i++) {
    const a = ordered[i - 1], b = ordered[i], hours = (+b.time - +a.time) / 3600000;
    if (hours <= 0 || maxGapMinutes == null || hours * 60 > maxGapMinutes) continue;
    if (a.speed != null && a.speed > 0 && b.speed != null && b.speed > 0) movingHours += hours;
    if (a.accOn == null || b.accOn == null || a.accOn !== b.accOn) continue;
    coveredHours += hours;
    if (a.accOn && b.accOn) observedHours += hours;
  }
  const result = { actual: observedHours, standard: declaredHours, limit: declaredHours == null || toleranceHours == null ? null : declaredHours + toleranceHours, observedHours, coveredHours, lastSignal: ordered.at(-1)?.time.toISOString() ?? null };
  if (!ordered.length || maxGapMinutes == null || toleranceHours == null || declaredHours == null) return { ...result, state: 'INSUFFICIENT', reason: 'Chưa đủ hành trình có ACC, nhật ký đã xác nhận hoặc cấu hình GPS. Mất tín hiệu không được kết luận vi phạm.' };
  if (declaredHours === 0 && movingHours > toleranceHours + 1e-6) return { ...result, actual: movingHours, state: 'VIOLATION', reason: `GPS có ít nhất ${movingHours.toFixed(2)} giờ di chuyển, nhưng nhật ký không ghi hoạt động. Ngưỡng ${toleranceHours} giờ; cần đối chiếu hành trình.` };
  // ACC chỉ là bằng chứng thiết bị bật, không tự quy đổi thời gian mất tín hiệu thành giờ máy.
  if (observedHours > declaredHours + toleranceHours + 1e-6) return { ...result, state: 'VIOLATION', reason: `GPS ghi nhận ít nhất ${observedHours.toFixed(2)} giờ bật ACC; nhật ký ${declaredHours} giờ, vượt ngưỡng ${toleranceHours} giờ. Cần kiểm tra bằng hành trình, không tự sửa nhật ký.` };
  const duration = (+end - +start) / 3600000, unknownHours = Math.max(0, duration - coveredHours);
  if (declaredHours > observedHours + unknownHours + toleranceHours + 1e-6) return { ...result, state: 'VIOLATION', reason: `Nhật ký ${declaredHours} giờ vượt cả giới hạn GPS có thể ghi nhận ${(observedHours + unknownHours).toFixed(2)} giờ và ngưỡng ${toleranceHours} giờ.` };
  if (observedHours < declaredHours - toleranceHours - 1e-6 || observedHours + unknownHours > declaredHours + toleranceHours + 1e-6) return { ...result, state: 'INSUFFICIENT', reason: `GPS có ${coveredHours.toFixed(2)} giờ đủ mẫu, còn ${unknownHours.toFixed(2)} giờ chưa đủ căn cứ. Không kết luận sai lệch từ khoảng mất tín hiệu.` };
  return { ...result, state: 'NORMAL', reason: `GPS ${observedHours.toFixed(2)} giờ bật ACC, nhật ký ${declaredHours} giờ; trong ngưỡng ${toleranceHours} giờ.` };
}
export function compareGpsLocation(points: GpsDiaryPoint[], zones: GpsFenceGeometry[], maxGapMinutes: number | null, toleranceHours: number | null): Comparison {
  if (points.length < 2 || !zones.length || maxGapMinutes == null || toleranceHours == null) return { state: 'INSUFFICIENT', reason: 'Chưa đủ hành trình, ranh giới vị trí hoặc ngưỡng GPS để đối chiếu.', actual: null, standard: 0, limit: toleranceHours };
  let outside = 0, observed = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], hours = (+b.time - +a.time) / 3600000;
    if (hours <= 0 || hours * 60 > maxGapMinutes || !(a.accOn && b.accOn || a.speed != null && a.speed > 0 && b.speed != null && b.speed > 0)) continue;
    observed += hours;
    if (zones.every(zone => insideGpsFence(a, zone) === false && insideGpsFence(b, zone) === false)) outside += hours;
  }
  return { state: !observed ? 'INSUFFICIENT' : outside > toleranceHours + 1e-6 ? 'REVIEW' : 'NORMAL', actual: outside, standard: 0, limit: toleranceHours, reason: !observed ? 'Chưa có khoảng hoạt động đủ mẫu để đối chiếu vị trí.' : `GPS ghi nhận ${outside.toFixed(2)} giờ hoạt động ngoài toàn bộ ranh giới vị trí đã khai. Ngưỡng ${toleranceHours} giờ; cần đối chiếu cả thời gian di chuyển vì nhật ký chưa có khung giờ riêng cho từng công việc.` };
}
export function snapshotIds(value: unknown): string[] | null {
  if (typeof value !== 'string') return null;
  try { const ids: unknown = JSON.parse(value); return Array.isArray(ids) && ids.every(id => typeof id === 'string') ? ids : null; } catch { return null; }
}
