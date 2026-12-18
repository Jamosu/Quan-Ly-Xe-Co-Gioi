import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MobileSheet } from './MobileSheet';

const worksheet = (invalid = false) => <MobileSheet editable>
  <table>
    <thead><tr><th>Xe/MMTB</th><th>Khối lượng</th></tr></thead>
    <tbody>
      <tr><td rowSpan={2}><input aria-label="Xe dùng chung" defaultValue="Xe 01" /></td><td><input aria-label="Khối lượng dòng 1" /></td></tr>
      <tr><td><input aria-label="Khối lượng dòng 2" aria-invalid={invalid} /></td></tr>
    </tbody>
  </table>
</MobileSheet>;

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});

it('keeps the same fields and values across rows and the Excel view', () => {
  render(worksheet());
  fireEvent.click(screen.getByRole('button', { name: 'Dòng sau' }));
  const quantity = screen.getByLabelText('Khối lượng dòng 2');
  expect(quantity.closest('tr')).toHaveAttribute('data-mobile-active', 'true');
  expect(quantity.closest('td')).toHaveAttribute('data-mobile-label', 'Khối lượng');
  const vehicle = screen.getByLabelText('Xe dùng chung');
  expect(vehicle.closest('td')).toHaveAttribute('data-mobile-shared', 'true');
  fireEvent.change(quantity, { target: { value: '15.5' } });

  fireEvent.click(screen.getByRole('button', { name: 'Bảng Excel' }));
  expect(vehicle.closest('[data-sheet-mode]')).toHaveAttribute('data-sheet-mode', 'excel');
  expect(screen.getByLabelText('Khối lượng dòng 2')).toBe(quantity);
  expect(quantity).toHaveValue('15.5');
});

it('opens the row containing the field marked invalid', async () => {
  const { rerender } = render(worksheet());
  const quantity = screen.getByLabelText('Khối lượng dòng 2');
  expect(quantity.closest('tr')).toHaveAttribute('data-mobile-active', 'false');
  rerender(worksheet(true));
  await waitFor(() => expect(quantity.closest('tr')).toHaveAttribute('data-mobile-active', 'true'));
  await waitFor(() => expect(quantity).toHaveFocus());
});
