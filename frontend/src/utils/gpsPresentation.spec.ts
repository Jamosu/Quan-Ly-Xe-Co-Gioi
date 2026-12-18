import { expect, it } from 'vitest';
import { GpsVehicle } from '../api/gpsApi';
import { gpsMotion, gpsWarning, trackKml } from './gpsPresentation';
const online = { gpsImei: '351510093667296', lastGpsUpdate: '2026-10-20T01:00:00Z', connectionState: 'ONLINE', currentSpeedKmH: 0, accOn: true } as GpsVehicle;
it('separates movement, ACC-off, offline and missing evidence without using vehicle business status', () => {
  expect(gpsMotion({ ...online, currentSpeedKmH: 10 })).toBe('MOVING');
  expect(gpsMotion(online)).toBe('IDLE'); expect(gpsMotion({ ...online, accOn: false })).toBe('STOPPED');
  expect(gpsMotion({ ...online, connectionState: 'OFFLINE', currentSpeedKmH: 47 })).toBe('OFFLINE');
  expect(gpsMotion({ ...online, connectionState: 'OFFLINE', offlineOver7Days: true })).toBe('OFFLINE');
  expect(gpsWarning({ ...online, connectionState: 'OFFLINE', offlineOver7Days: true })).toBe('LONG_OFFLINE');
  for (const state of ['EXPIRED','INACTIVE'] as const) {
    const device = { ...online, connectionState: state, offlineOver7Days: true };
    expect(gpsMotion(device)).toBe(state);
    expect(gpsWarning(device)).toBe(state === 'EXPIRED' ? 'EXPIRED' : null);
  }
  expect(gpsMotion({ ...online, accOn: null })).toBe('UNKNOWN');
  expect(gpsMotion({ ...online, tracksolidLocation: {speed:'12'} })).toBe('MOVING');
  for (const speed of [null, '', -1, 'bad', undefined]) {
    expect(gpsMotion({ ...online, currentSpeedKmH: 40, tracksolidLocation: { speed } })).toBe('UNKNOWN');
  }
  expect(gpsMotion({ ...online, offlineOver7Days: true })).toBe('IDLE');
  expect(gpsMotion({ ...online, connectionState: 'UNAVAILABLE' })).toBe('UNKNOWN');
  expect(gpsMotion({ ...online, currentSpeedKmH: null })).toBe('UNKNOWN');
  expect(gpsMotion({ ...online, gpsImei: null })).toBe('UNLINKED');
});
it('exports escaped KML names, timestamped coordinates and preserves zero values', () => {
  const xml = trackKml('Xe <A>&B', [{ lat: 13, lng: 106, time: '2026-10-20T01:00:00Z', speed: 0, accOn: false, retransmitted: false, positionType: '1' }]);
  expect(xml).toContain('Xe &lt;A&gt;&amp;B'); expect(xml).toContain('<gx:coord>106 13 0</gx:coord>'); expect(xml).toContain('<when>2026-10-20T01:00:00.000Z</when>');
});
