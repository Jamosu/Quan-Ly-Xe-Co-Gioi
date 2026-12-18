type PopupPosition = { id: string; x: number; y: number };

export function bindGpsPopupDrag(map: HTMLElement, frameFor: (root: HTMLElement) => HTMLElement | null) {
  const offsets = new WeakMap<HTMLElement, { x: number; y: number }>();
  let movedFrame: HTMLElement | undefined;
  let position: PopupPosition | undefined;
  let drag: { id: string; pointerId: number; grabX: number; grabY: number } | undefined;
  let suppressClick = false;

  function restore() {
    const saved = position;
    if (!saved) return false;
    const root = [...map.querySelectorAll<HTMLElement>('[data-gps-popup-id]')].reverse()
      .find(item => item.dataset.gpsPopupId === saved.id);
    const frame = root && frameFor(root);
    if (!frame) return false;
    const bounds = map.getBoundingClientRect(), rect = frame.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;
    const current = offsets.get(frame) ?? { x: 0, y: 0 };
    const inset = 8;
    const x = Math.min(saved.x, bounds.width - rect.width - inset);
    const y = Math.min(saved.y, bounds.height - rect.height - inset);
    const next = {
      x: Math.max(inset, x) - (rect.left - bounds.left - current.x),
      y: Math.max(inset, y) - (rect.top - bounds.top - current.y),
    };
    frame.style.translate = `${next.x}px ${next.y}px`;
    offsets.set(frame, next);
    movedFrame = frame;
    return true;
  }

  function target(event: Event) {
    const root = event.target instanceof Element
      ? event.target.closest('[data-gps-popup-handle]')?.closest<HTMLElement>('[data-gps-popup-id]')
      : undefined;
    const id = root?.dataset.gpsPopupId;
    const frame = root && frameFor(root);
    return id && frame ? { id, rect: frame.getBoundingClientRect() } : undefined;
  }

  function start(event: PointerEvent) {
    if (drag || event.button !== 0) return;
    suppressClick = false;
    const card = target(event);
    if (!card) return;
    suppressClick = true;
    event.preventDefault();
    event.stopPropagation();
    drag = { id: card.id, pointerId: event.pointerId, grabX: event.clientX - card.rect.left, grabY: event.clientY - card.rect.top };
    map.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return;
    const bounds = map.getBoundingClientRect();
    position = { id: drag.id, x: event.clientX - bounds.left - drag.grabX, y: event.clientY - bounds.top - drag.grabY };
    restore();
    event.stopPropagation();
  }

  function end(event: PointerEvent) {
    if (drag?.pointerId !== event.pointerId) return;
    drag = undefined;
    event.stopPropagation();
  }

  function click(event: MouseEvent) {
    if (!suppressClick) return;
    suppressClick = false;
    if (event.target !== map && !target(event)) return;
    event.preventDefault();
    event.stopPropagation();
  }

  function nudge(event: KeyboardEvent) {
    const steps: Record<string, [number, number]> = { ArrowUp: [0, -16], ArrowDown: [0, 16], ArrowLeft: [-16, 0], ArrowRight: [16, 0] };
    const step = steps[event.key];
    const card = step && target(event);
    if (!card) return;
    const bounds = map.getBoundingClientRect();
    position = { id: card.id, x: card.rect.left - bounds.left + step[0], y: card.rect.top - bounds.top + step[1] };
    restore();
    event.preventDefault();
    event.stopPropagation();
  }

  const events = { pointerdown: start, pointermove: move, pointerup: end, pointercancel: end, lostpointercapture: end, keydown: nudge, click } as const;
  for (const [name, listener] of Object.entries(events)) map.addEventListener(name, listener as EventListener, true);
  const reset = () => {
    if (movedFrame) {
      movedFrame.style.removeProperty('translate');
      offsets.delete(movedFrame);
      movedFrame = undefined;
    }
    position = undefined;
    drag = undefined;
    suppressClick = false;
  };
  return { restore, reset, dispose: () => {
    reset();
    for (const [name, listener] of Object.entries(events)) map.removeEventListener(name, listener as EventListener, true);
  } };
}
