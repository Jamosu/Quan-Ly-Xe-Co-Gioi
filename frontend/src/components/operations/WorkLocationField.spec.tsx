import { fireEvent, render, screen } from '@testing-library/react';
import { WorkLocationField } from './WorkLocationField';
const choices = [
  { id: 'p1', code: 'TECH-1', name: 'Thửa 4', label: 'Lô 20 Thửa 04', farmName: 'Nông trường DP1.3' },
  { id: 'p2', code: 'TECH-2', name: 'Thửa 4', label: 'Lô 20 Thửa 04', farmName: 'Nông trường DP1.4' },
];
it('shows the farm in the selected value and saves the complete readable location with its ID', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 20, y: 20, top: 20, left: 20, right: 340, bottom: 56, width: 320, height: 36, toJSON: () => ({}) });
  const change = vi.fn();
  render(<WorkLocationField choices={choices} value="Lô 20 Thửa 04" locationId="p1" onChange={change} />);
  const input = screen.getByRole('combobox', { name: 'Vị trí làm việc' });
  expect(input).toHaveValue('Lô 20 Thửa 04 DP1.3');
  fireEvent.focus(input); fireEvent.click(input);
  fireEvent.click(await screen.findByRole('option', { name: /Lô 20 Thửa 04 DP1.4/ }));
  expect(change).toHaveBeenCalledWith('Lô 20 Thửa 04 DP1.4', { workLocationId: 'p2', proposeWorkLocation: false });
});
