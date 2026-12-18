import { expect, it, vi } from 'vitest';
import { bindGpsPopupDrag } from './gpsPopupDrag';

it('restores a dragged card during redraw and clears its translation when closed', () => {
  const map = document.createElement('div');
  map.setPointerCapture = vi.fn();
  map.getBoundingClientRect = () => new DOMRect(10, 20, 360, 500);
  const makePopup = () => {
    const frame = document.createElement('div');
    frame.innerHTML = '<div data-gps-popup-id="42"><button data-gps-popup-handle></button></div>';
    frame.getBoundingClientRect = () => {
      const [x = 0, y = 0] = frame.style.translate.split(' ').filter(Boolean).map(parseFloat);
      return new DOMRect(65 + x, 95 + y, 260, 280);
    };
    map.replaceChildren(frame);
    return frame;
  };
  const pointer = (type: string, clientX: number, clientY: number) =>
    Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY }), { pointerId: 1 });

  let popup = makePopup();
  const drag = bindGpsPopupDrag(map, root => root.parentElement);
  try {
    expect(popup.querySelector('button')!.dispatchEvent(pointer('pointerdown', 80, 105))).toBe(false);
    expect(map.setPointerCapture).toHaveBeenCalledWith(1);
    map.dispatchEvent(pointer('pointermove', 500, 650));
    map.dispatchEvent(pointer('pointerup', 500, 650));
    expect(popup.getBoundingClientRect()).toMatchObject({ left: 102, top: 232 });

    popup = makePopup();
    expect(drag.restore()).toBe(true);
    expect(popup.getBoundingClientRect()).toMatchObject({ left: 102, top: 232 });
    popup.querySelector('button')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    expect(popup.getBoundingClientRect().left).toBe(86);
    drag.reset();
    expect(drag.restore()).toBe(false);
    expect(popup.getBoundingClientRect()).toMatchObject({ left: 65, top: 95 });
    popup = makePopup();
    expect(drag.restore()).toBe(false);
    expect(popup.style.translate).toBe('');
  } finally {
    drag.dispose();
  }
});
