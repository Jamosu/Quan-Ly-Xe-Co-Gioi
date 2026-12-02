import { expect, it } from 'vitest';
import { MapLabelRect, placeMapLabels } from './gpsMapLabels';

const overlaps = (a: MapLabelRect, b: MapLabelRect) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
it('spreads nested region names around vehicle plates without overlap and stays inside the map', () => {
  const labels = Array.from({ length: 4 }, (_, index) => ({ id: String(index), x: 250 + index * 8, y: 200 + index * 4, width: 130, height: 28 }));
  const vehicles = [{ x: 220, y: 150, width: 90, height: 60 }];
  const placed = placeMapLabels(labels, vehicles, 600, 420);
  expect(placed.size).toBe(4);
  const boxes = [...placed.values()];
  boxes.forEach((box, index) => {
    expect(box.x).toBeGreaterThanOrEqual(8); expect(box.y).toBeGreaterThanOrEqual(8);
    expect(box.x + box.width).toBeLessThanOrEqual(592); expect(box.y + box.height).toBeLessThanOrEqual(412);
    expect(vehicles.some(vehicle => overlaps(box, vehicle))).toBe(false);
    expect(boxes.slice(index + 1).some(other => overlaps(box, other))).toBe(false);
  });
  expect(placeMapLabels([...labels].reverse(), vehicles, 600, 420)).toEqual(placed);
});
it('repositions at the map edge and prioritizes a hovered region when there is only room for one name', () => {
  const labels = [{ id: 'a', x: 160, y: 40, width: 130, height: 28 }, { id: 'b', x: 160, y: 40, width: 130, height: 28, hovered: true }];
  const placed = placeMapLabels(labels, [], 180, 80);
  expect([...placed.keys()]).toEqual(['b']);
  expect(placed.get('b')!.x).toBeLessThan(160);
  expect(placeMapLabels([{ ...labels[0], x: -10 }], [], 180, 80).size).toBe(0);
});
it('uses the space above or below a center dot on a narrow map', () => {
  const box = placeMapLabels([{ id: 'office', x: 100, y: 160, width: 130, height: 28 }], [], 200, 320).get('office');
  expect(box).toBeDefined();
  expect(box!.x).toBeGreaterThanOrEqual(8);
  expect(box!.x + box!.width).toBeLessThanOrEqual(192);
  expect(overlaps(box!, { x: 95, y: 155, width: 10, height: 10 })).toBe(false);
});
it('moves a label when a new vehicle occupies its previous position', () => {
  const labels = [{ id: 'office', x: 200, y: 160, width: 100, height: 28 }];
  const before = placeMapLabels(labels, [], 600, 400).get('office')!;
  const after = placeMapLabels(labels, [before], 600, 400).get('office')!;
  expect(after).not.toEqual(before);
  expect(overlaps(before, after)).toBe(false);
});
it('keeps the chosen position through GPS refreshes, hover changes and vehicle departure', () => {
  const labels = [{ id: 'office', x: 200, y: 160, width: 100, height: 28 }, { id: 'dp2', x: 205, y: 160, width: 100, height: 28 }];
  const offsets = new Map<string, { x: number; y: number }>();
  const first = placeMapLabels(labels, [], 600, 400, offsets);
  const car = first.get('office')!;
  const shifted = placeMapLabels(labels, [car], 600, 400, offsets);
  expect(shifted.get('office')).not.toEqual(first.get('office'));
  expect(shifted.get('dp2')).toEqual(first.get('dp2'));
  for (let refresh = 0; refresh < 10; refresh++) {
    expect(placeMapLabels([...labels].reverse().map(label => ({ ...label, hovered: refresh % 2 === 0 })), [], 600, 400, offsets)).toEqual(shifted);
  }
  const panned = placeMapLabels(labels.map(label => ({ ...label, x: label.x + 20, y: label.y + 10 })), [], 600, 400, offsets);
  for (const [id, box] of shifted) expect(panned.get(id)).toEqual({ ...box, x: box.x + 20, y: box.y + 10 });
});
