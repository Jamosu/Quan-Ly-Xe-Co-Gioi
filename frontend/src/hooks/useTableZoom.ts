import { useEffect, useRef, useState, type CSSProperties } from 'react';

export function useTableZoom() {
  const zoomRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(100);
  useEffect(() => {
    const root = zoomRef.current;
    if (!root) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey || !event.deltaY || !(event.target instanceof Element) || !event.target.closest('.data-table-scroll, .data-table-content')) return;
      // Native wheel listener must be non-passive to prevent browser/page zoom.
      event.preventDefault(); event.stopPropagation();
      setZoom(value => Math.max(50, Math.min(150, value + (event.deltaY < 0 ? 10 : -10))));
    };
    root.addEventListener('wheel', wheel, { passive: false });
    return () => root.removeEventListener('wheel', wheel);
  });
  return { zoomRef, zoom, resetZoom: () => setZoom(100), zoomStyle: { '--data-table-zoom': zoom / 100 } as CSSProperties };
}
