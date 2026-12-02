import { expect, it } from 'vitest';
import { gpsFollowOffset, nextGpsFollowState } from './gpsFollow';

it.each([[0, 0, -150], [90, 200, 0], [180, 0, 150], [270, -200, 0], [360, 0, -150], [45, 200 / Math.SQRT2, -150 / Math.SQRT2]])('places heading %s toward the requested screen quarter on both axes', (heading, x, y) => {
  const offset = gpsFollowOffset(heading, 800, 600);
  expect(offset.x).toBeCloseTo(x); expect(offset.y).toBeCloseTo(y);
});

it.each([null, undefined, -1, 361, NaN])('defaults to 25px below center when direction is unavailable: %s', heading => {
  expect(gpsFollowOffset(heading, 800, 600)).toEqual({ x: 0, y: 25 });
});

it('starts 25px below center, switches only after movement, and resets on selection or re-pinning', () => {
  const point = { id: 1, lat: 13, lng: 106, headingDegrees: 90 };
  const initial = nextGpsFollowState(undefined, point, true);
  expect(initial.headingDegrees).toBeNull();
  const moved = nextGpsFollowState(initial, { ...point, lng: 106.1 }, true);
  expect(moved.headingDegrees).toBe(90);
  expect(nextGpsFollowState(moved, { ...point, lng: 106.1, headingDegrees: 180 }, true).headingDegrees).toBe(90);
  expect(nextGpsFollowState(moved, { ...point, id: 2 }, true).headingDegrees).toBeNull();
  const unpinned = nextGpsFollowState(moved, point, false);
  expect(nextGpsFollowState(unpinned, point, true).headingDegrees).toBeNull();
});
