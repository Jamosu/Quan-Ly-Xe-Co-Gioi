import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useTableZoom } from './useTableZoom';

afterEach(cleanup);
function Table() {
  const { zoomRef, zoom, zoomStyle, resetZoom } = useTableZoom();
  return <div ref={zoomRef} style={zoomStyle}><div aria-label="Bộ lọc">Bộ lọc</div><div className="data-table-scroll"><table><tbody><tr><td>Dữ liệu</td></tr></tbody></table></div><output>{zoom}%</output><button onClick={resetZoom}>Đặt lại</button></div>;
}
it('consumes Ctrl-wheel only in the table and keeps page/header styling unchanged', () => {
  const { container } = render(<Table />);
  const pageZoom = document.documentElement.style.zoom, filter = screen.getByLabelText('Bộ lọc');
  const initialFilterZoom = filter.style.zoom;
  const root = container.firstElementChild as HTMLElement;
  const wheel = (node: Element, ctrlKey = true, deltaY = -100) => fireEvent(node, new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey, deltaY }));
  expect(wheel(screen.getByRole('cell'))).toBe(false);
  expect(screen.getByText('110%')).toBeVisible();
  expect(root.style.getPropertyValue('--data-table-zoom')).toBe('1.1');
  expect(wheel(filter)).toBe(true);
  expect(wheel(screen.getByRole('cell'), false)).toBe(true);
  expect(document.documentElement.style.zoom).toBe(pageZoom);
  expect(filter.style.zoom).toBe(initialFilterZoom);
  fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' })); expect(screen.getByText('100%')).toBeVisible();
  for (let index = 0; index < 20; index++) wheel(screen.getByRole('cell'));
  expect(screen.getByText('150%')).toBeVisible();
  for (let index = 0; index < 20; index++) wheel(screen.getByRole('cell'), true, 100);
  expect(screen.getByText('50%')).toBeVisible();
});
