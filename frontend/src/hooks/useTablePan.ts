import { useRef, useState, type PointerEvent } from 'react';

export function useTablePan() {
  const drag = useRef<{ pane: HTMLElement; x: number; left: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const stop = (event: PointerEvent<HTMLDivElement>) => {
    drag.current = null; setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  return { dragging, panHandlers: {
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 || event.pointerType !== 'mouse') return;
      const target = event.target as HTMLElement;
      const pane = target.closest<HTMLElement>('.data-table-scroll, .data-table-content');
      if (!pane || pane.scrollWidth <= pane.clientWidth || target.closest('button, a, input, select, textarea, label, [role="button"], [role="tab"]')) return;
      drag.current = { pane, x: event.clientX, left: pane.scrollLeft };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault(); setDragging(true);
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => { if (drag.current) drag.current.pane.scrollLeft = drag.current.left + drag.current.x - event.clientX; },
    onPointerUp: stop, onPointerCancel: stop,
    onLostPointerCapture: () => { drag.current = null; setDragging(false); },
  } };
}
