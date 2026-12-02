import { fireEvent, render, screen } from '@testing-library/react';
import { chooseSelect, openSelect } from '../../test/selectText';
import { SelectText } from './SelectText';

it('searches by text but submits only the selected option value and respects required and disabled choices', () => {
  const change = vi.fn();
  render(<form aria-label="Báo cáo">
    <label>Phạm vi
      <SelectText name="scope" className="h-10 w-full" defaultValue="" required onChange={change}>
        <option value="">Chọn phạm vi</option>
        <option value="ALL">Tất cả đơn vị</option>
        <optgroup label="Koun Mom">
          <option value={42}>XN Chuối LP2</option>
          <option value={43} disabled>Đơn vị đã ngưng</option>
        </optgroup>
      </SelectText>
    </label>
  </form>);
  const form = screen.getByRole<HTMLFormElement>('form');
  const control = screen.getByRole('combobox', { name: 'Phạm vi' });
  expect(form.querySelector('select')).toBeNull();
  expect(control).toBeInvalid();
  expect(openSelect(control).getByRole('option', { name: /Đơn vị đã ngưng/ })).toHaveAttribute('aria-disabled', 'true');
  fireEvent.change(control, { target: { value: 'Chuối' } });
  expect(openSelect(control).getAllByRole('option')).toHaveLength(1);
  expect(change).not.toHaveBeenCalled();
  expect(new FormData(form).get('scope')).toBe('');
  expect(control).toBeInvalid();
  fireEvent.keyDown(control, { key: 'Enter' });
  expect(control).toHaveValue('XN Chuối LP2');
  expect(control).toBeValid();
  expect(new FormData(form).get('scope')).toBe('42');
  expect(change).toHaveBeenCalledTimes(1);
  expect(change).toHaveBeenCalledWith('42');
  chooseSelect(control, 'ALL');
  expect(new FormData(form).get('scope')).toBe('ALL');
  fireEvent.reset(form);
  expect(new FormData(form).get('scope')).toBe('');
});
