import { gpsVietnamTime } from './gpsPresentation';

export function playbackTimeLabel(value: string) {
  const time = document.createElement('time');
  time.dateTime = value;
  time.className = 'block text-center tabular-nums leading-tight';
  const [date, clock] = gpsVietnamTime(value).split(' ');
  const hour = document.createElement('strong');
  hour.className = 'block text-[15px] font-bold text-slate-900';
  hour.textContent = clock;
  const day = document.createElement('span');
  day.className = 'block text-[12px] font-medium text-slate-600';
  day.textContent = date;
  time.append(hour, day);
  return time;
}

export interface MapLabelRect { x: number; y: number; width: number; height: number }
export interface MapLabelAnchor { id: string; x: number; y: number; width: number; height: number; hovered?: boolean }

export function placeMapLabels(labels: MapLabelAnchor[], obstacles: MapLabelRect[], width: number, height: number, offsets = new Map<string, { x: number; y: number }>()) {
  const placed = new Map<string, MapLabelRect>(), occupied = [...obstacles, ...labels.map(label => ({ x: label.x - 5, y: label.y - 5, width: 10, height: 10 }))];
  const fits = (box: MapLabelRect) => box.x >= 8 && box.y >= 8 && box.x + box.width <= width - 8 && box.y + box.height <= height - 8 && !occupied.some(other => box.x < other.x + other.width + 8 && box.x + box.width + 8 > other.x && box.y < other.y + other.height + 8 && box.y + box.height + 8 > other.y);
  // Reserve previous placements before finding room for moved or newly visible labels.
  for (const label of [...labels].sort((a, b) => a.id.localeCompare(b.id))) {
    const offset = offsets.get(label.id);
    if (!offset || label.x < 0 || label.y < 0 || label.x > width || label.y > height) continue;
    const box = { x: label.x + offset.x, y: label.y + offset.y, width: label.width, height: label.height };
    if (fits(box)) { placed.set(label.id, box); occupied.push(box); }
  }
  for (const label of [...labels].sort((a, b) => Number(!!b.hovered) - Number(!!a.hovered) || a.id.localeCompare(b.id))) {
    if (placed.has(label.id) || label.x < 0 || label.y < 0 || label.x > width || label.y > height) continue;
    let found = false;
    // shortcut: Search within 168 px of each dot; expand if dense maps must show every name at once.
    for (const dy of [0, -28, 28, -56, 56, -84, 84, -112, 112, -140, 140, -168, 168]) {
      for (const side of [1, -1]) {
        const preferredX = side === 1 ? label.x + 14 : label.x - label.width - 14;
        const box = { x: Math.max(8, Math.min(width - label.width - 8, preferredX)), y: label.y - label.height / 2 + dy, width: label.width, height: label.height };
        if (!fits(box)) continue;
        placed.set(label.id, box); offsets.set(label.id, { x: box.x - label.x, y: box.y - label.y }); occupied.push(box); found = true; break;
      }
      if (found) break;
    }
  }
  return placed;
}
