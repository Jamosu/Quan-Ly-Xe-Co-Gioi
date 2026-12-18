// Screen offsets from the center: north/west at 25%, south/east at 75%.
export function gpsFollowOffset(heading: number | null | undefined, width: number, height: number) {
  if (heading == null || !Number.isFinite(heading) || heading < 0 || heading > 360) return { x: 0, y: 25 };
  const radians = heading * Math.PI / 180;
  return { x: Math.sin(radians) * width / 4, y: -Math.cos(radians) * height / 4 };
}

export interface GpsFollowState { id: string | number; lat: number; lng: number; headingDegrees?: number | null; enabled: boolean }

export function nextGpsFollowState(previous: GpsFollowState | undefined, point: Omit<GpsFollowState, 'enabled'>, enabled: boolean): GpsFollowState {
  const sameVehicle = enabled && previous?.enabled && previous.id === point.id;
  const moved = sameVehicle && (previous.lat !== point.lat || previous.lng !== point.lng);
  return { ...point, enabled, headingDegrees: !sameVehicle ? null : moved ? point.headingDegrees : previous.headingDegrees };
}
