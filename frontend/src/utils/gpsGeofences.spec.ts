import { expect, it } from 'vitest';
import { GpsFence } from '../api/gpsApi';
import { fenceKindLabel, fenceLabelPoint, fenceLabelsVisible, fenceMapStyle, fencePopupHtml, fenceSpeedLabel } from './gpsGeofences';
it('keeps saved colors, highlights the selected region and dims only other regions', () => {
  expect(fenceMapStyle({ id: 'a', color: '#16a34a' }, 'a')).toMatchObject({ color: '#16a34a', opacity: 1, fillOpacity: 0.3, weight: 4, dimmed: false });
  expect(fenceMapStyle({ id: 'b', color: '#ea580c' }, 'a')).toMatchObject({ color: '#ea580c', opacity: 0.22, fillOpacity: 0.025, dimmed: true });
  expect(fenceMapStyle({ id: 'a' })).toMatchObject({ color: '#7c3aed', opacity: 1, dimmed: false });
  expect(fenceMapStyle({ id: 'a', color: 'invalid' }).color).toBe('#7c3aed');
});
it('shows names at the 500 m scale or closer and accounts for latitude', () => {
  expect(fenceLabelsVisible(13, 13.44)).toBe(false);
  expect(fenceLabelsVisible(14, 13.44)).toBe(true);
  expect(fenceLabelsVisible(18, 13.44)).toBe(true);
  expect(fenceLabelsVisible(13, 60)).toBe(true);
});
it('keeps zero limits, missing configuration and escapes external fence text', () => {
  const fence = { id: 'zone', name: '<img onerror=alert(1)>', type: 'circle', radius: 200, vehicles: [], alerts: ['out'] } as unknown as GpsFence;
  expect(fenceSpeedLabel(fence)).toBe('Chưa cấu hình tốc độ');
  expect(fenceSpeedLabel({ ...fence, maxSpeedKmH: 0 })).toBe('Tối đa 0 km/h');
  expect(fencePopupHtml(fence)).toContain('&lt;img');
  expect(fencePopupHtml(fence)).not.toContain('<img');
});
it('places the name at a circle center, the middle of an area and halfway along an uneven road', () => {
  expect(fenceKindLabel({ type: 'polygon' })).toBe('Khu vực');
  expect(fenceKindLabel({ type: 'polyline' })).toBe('Đường');
  expect(fenceLabelPoint({ points: [] })).toBeNull();
  expect(fenceLabelPoint({ type: 'circle', radius: 200, points: [{ lat: 13, lng: 106 }] })).toEqual({ lat: 13, lng: 106 });
  expect(fenceLabelPoint({ type: 'polygon', points: [{ lat: 13, lng: 106 }, { lat: 13, lng: 108 }, { lat: 15, lng: 108 }, { lat: 15, lng: 106 }] })).toEqual({ lat: 14, lng: 107 });
  const point = fenceLabelPoint({ type: 'polyline', points: [{ lat: 13, lng: 106 }, { lat: 13, lng: 106.01 }, { lat: 13, lng: 106.04 }] });
  expect(point?.lat).toBe(13); expect(point?.lng).toBeCloseTo(106.02);
  expect(fenceLabelPoint({ type: 'polyline', points: [{ lat: 91, lng: 106 }] })).toBeNull();
});
