import { compareGpsDiary, compareGpsLocation, declaredWorkHours, compareJob, profileProductivity, snapshotIds } from './extended-exceptions.rules';
describe('UC19/31 — đối chiếu có căn cứ', () => {
  const start = new Date('2026-11-10T00:00:00+07:00'), end = new Date(+start + 86400000);
  const point = (hour: number, accOn: boolean | null = true) => ({ time: new Date(+start + hour * 3600000), lat: 14, lng: 107, speed: 0, accOn });
  it('uses the hour meter after removal of the duplicated actual-hours input and never treats km as hours', () => {
    expect(declaredWorkHours({ meterType: 'HOURS', valuesJson: { operatingTotal: 4 } })).toBe(4);
    expect(declaredWorkHours({ meterType: 'KM', valuesJson: { operatingTotal: 4 } })).toBeNull();
    expect(declaredWorkHours({ meterType: 'KM', valuesJson: { actualHours: 0, operatingTotal: 4 } })).toBe(0);
  });
  it('flags proven movement against an idle declaration even if ACC is unavailable', () => {
    const moving = [point(0, null), point(1, null)].map(row => ({ ...row, speed: 20 }));
    expect(compareGpsDiary(moving, start, end, 0, 0.5, 60).state).toBe('VIOLATION');
    expect(compareGpsDiary(moving, start, end, 8, 0.5, 60).state).toBe('INSUFFICIENT');
  });
  it('checks explicit frozen work boundaries and sends travel outside them for review', () => {
    const zone = { type: 'circle', points: [{ lat: 12, lng: 106 }], radius: 300 };
    expect(compareGpsLocation([point(0), point(1)], [zone], 60, 0.5).state).toBe('REVIEW');
    expect(compareGpsLocation([point(0), point(1)].map(row => ({ ...row, lat: 12, lng: 106 })), [zone], 60, 0.5).state).toBe('NORMAL');
    expect(compareGpsLocation([point(0), point(1)], [], 60, 0.5).state).toBe('INSUFFICIENT');
    expect(compareGpsLocation([point(0), point(2)], [zone], 60, 0.5).state).toBe('INSUFFICIENT');
    expect(compareGpsLocation([], [zone], 60, 0.5).state).toBe('INSUFFICIENT');
  });
  it('reads only explicit productivity units from existing asset profiles', () => {
    expect(profileProductivity('4 ha/8h')).toEqual({ norm: 0.5, unit: 'ha' });
    expect(profileProductivity('400 buồng/8h')).toEqual({ norm: 50, unit: 'buồng' });
    expect(profileProductivity('0,5 ha/giờ')).toEqual({ norm: 0.5, unit: 'ha' });
    expect(profileProductivity('4 ha/0h')).toBeNull();
    expect(profileProductivity('khoảng 4 ha/ngày')).toBeNull();
  });
  it('does not infer job permissions from missing or free-text purpose', () => {
    expect(compareJob('J1', null, 'mục đích').state).toBe('INSUFFICIENT');
    expect(compareJob('J1', [], 'công năng').state).toBe('INSUFFICIENT');
    expect(snapshotIds('San gạt')).toBeNull();
    expect(snapshotIds('[1]')).toBeNull();
    expect(snapshotIds('["J1"]')).toEqual(['J1']);
    expect(compareJob('J1', ['J1'], 'công năng').state).toBe('NORMAL');
    expect(compareJob('J2', ['J1'], 'công năng').state).toBe('VIOLATION');
  });
  it('never turns offline time or unknown ignition into machine hours', () => {
    expect(compareGpsDiary([], start, end, 8, 1, 10).state).toBe('INSUFFICIENT');
    const gap = compareGpsDiary([point(0), point(8)], start, end, 0, 1, 10);
    expect(gap.observedHours).toBe(0); expect(gap.state).toBe('INSUFFICIENT');
    expect(compareGpsDiary([point(0, null), point(1, null)], start, end, 0, 0, 60).state).toBe('INSUFFICIENT');
  });
  it('can prove a lower bound above declared hours without assuming missing periods', () => {
    const result = compareGpsDiary([point(0), point(1), point(2)], start, end, 0, 1, 60);
    expect(result.observedHours).toBe(2); expect(result.state).toBe('VIOLATION');
    expect(compareGpsDiary([point(0), point(1)], start, end, null, 0, 60).state).toBe('INSUFFICIENT');
  });
  it('only accepts normal or excessive declarations when the unknown interval permits the conclusion', () => {
    const off = Array.from({ length: 25 }, (_, hour) => point(hour, false));
    expect(compareGpsDiary(off, start, end, 0, 0, 60).state).toBe('NORMAL');
    expect(compareGpsDiary(off, start, end, 2, 1, 60).state).toBe('VIOLATION');
    expect(compareGpsDiary(off, start, end, 1, 1, 60).state).toBe('NORMAL');
  });
  it('requires explicit thresholds including valid zero tolerance', () => {
    const points = [point(0), point(1)];
    expect(compareGpsDiary(points, start, end, 0, null, 60).state).toBe('INSUFFICIENT');
    expect(compareGpsDiary(points, start, end, 0, 0, null).state).toBe('INSUFFICIENT');
    expect(compareGpsDiary(points, start, end, 0, 0, 60).state).toBe('VIOLATION');
  });
});
