import { expect, it } from 'vitest';
import { createLeafletVehicleIconHtml, resolveVehicleIconType, SVG_PATHS, vehicleIconContent, TracksolidIconType } from './vehicleIcons';

it('uses only the saved icon, falls back for missing/unknown values, and escapes marker labels', () => {
  for (const type of Object.keys(SVG_PATHS) as TracksolidIconType[]) {
    expect(resolveVehicleIconType({ gpsIcon: type })).toBe(type);
    expect(SVG_PATHS[type]('#dc2626')).toContain('#dc2626');
  }
  expect(resolveVehicleIconType()).toBe('tracker');
  expect(resolveVehicleIconType({ gpsIcon: 'icon-custom' })).toBe('icon-custom');
  expect(vehicleIconContent('unknown','#dc2626')).toBe(SVG_PATHS.tracker('#dc2626'));
  expect(createLeafletVehicleIconHtml({ iconType: 'truck', statusColor: '#dc2626', label: '<img src=x onerror=alert(1)>' })).toContain('&lt;img src=x onerror=alert(1)&gt;');
});

it('renders custom raster masks with separate ids while refusing external/script image sources', () => {
  const image = 'data:image/png;base64,aGVsbG8=';
  const first = vehicleIconContent('truck','#dc2626',image), second = vehicleIconContent('truck','#16a34a',image);
  expect(first).toContain(image); expect(first).toContain('mask-type:alpha'); expect(first).toContain('#dc2626');
  expect(first.match(/id="([^"]+)"/)?.[1]).not.toBe(second.match(/id="([^"]+)"/)?.[1]);
  expect(vehicleIconContent('truck','#dc2626','https://example.com/x.svg')).not.toContain('example.com');
});
