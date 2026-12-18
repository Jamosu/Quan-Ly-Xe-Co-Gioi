import { RefObject, useLayoutEffect, useState } from 'react';

export const tablePixels = (value?: string | number) => typeof value === 'number' ? value : /^\d+(\.\d+)?(px)?$/.test(value || '') ? parseFloat(value!) : 0;
export const useTableLayout = (containerRef: RefObject<HTMLDivElement>, preferredWidth: number) => {
  const [stacked, setStacked] = useState(false);
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => { const width = container.getBoundingClientRect().width; if (width > 0) setStacked(width < preferredWidth); };
    measure();
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure); }
    const observer = new ResizeObserver(measure); observer.observe(container);
    return () => observer.disconnect();
  }, [containerRef, preferredWidth]);
  return stacked;
};
