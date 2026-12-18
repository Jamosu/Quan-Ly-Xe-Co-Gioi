import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { SearchableSelect } from './SearchableSelect';
afterEach(cleanup);
const options = [{ value: 'Máy đào KOBELCO', label: 'Máy đào KOBELCO' }, { value: 'Máy đào KOMATSU', label: 'Máy đào KOMATSU' }];
function Form({ enabled = true }: { enabled?: boolean }) {
 const [name, setName] = useState('');
 return <><SearchableSelect ariaLabel="Tên xe" appearance="form" allowCustomInput selectOnTab={enabled} options={options} value={name} onChange={setName} /><input aria-label="Mã xe" /><p data-testid="value">{name}</p></>;
}
it('accepts the first matching name on Tab and continues to the next field', async () => {
 const user = userEvent.setup();render(<Form />);
 await user.click(screen.getByRole('combobox', { name: 'Tên xe' }));
 await user.type(screen.getByRole('combobox', { name: 'Tên xe' }), 'KOB');
 await user.tab();
 expect(screen.getByTestId('value')).toHaveTextContent('Máy đào KOBELCO');
 expect(screen.getByLabelText('Mã xe')).toHaveFocus();
});
it('uses the highlighted choice and keeps custom text when there is no match', () => {
 render(<Form />);const input=screen.getByRole('combobox', { name: 'Tên xe' });
 fireEvent.change(input, { target: { value: 'Máy đào' } });
 fireEvent.keyDown(input, { key: 'ArrowDown' });fireEvent.keyDown(input, { key: 'ArrowDown' });fireEvent.keyDown(input, { key: 'Tab' });
 expect(screen.getByTestId('value')).toHaveTextContent('Máy đào KOMATSU');
 fireEvent.change(input, { target: { value: 'Xe mới QA' } });fireEvent.keyDown(input, { key: 'Tab' });
 expect(screen.getByTestId('value')).toHaveTextContent('Xe mới QA');
});
it('keeps normal typing and Shift+Tab behavior unless forward Tab selection is enabled', () => {
 const change=vi.fn();const view=render(<SearchableSelect ariaLabel="Tên xe" appearance="form" allowCustomInput options={options} value="" onChange={change} />);
 let input=screen.getByRole('combobox', { name: 'Tên xe' });fireEvent.change(input, { target: { value: 'KOB' } });change.mockClear();fireEvent.keyDown(input, { key: 'Tab' });expect(change).not.toHaveBeenCalled();
 view.rerender(<SearchableSelect ariaLabel="Tên xe" appearance="form" allowCustomInput selectOnTab options={options} value="" onChange={change} />);
 input=screen.getByRole('combobox', { name: 'Tên xe' });fireEvent.change(input, { target: { value: 'KOB' } });change.mockClear();fireEvent.keyDown(input, { key: 'Tab', shiftKey: true });expect(change).not.toHaveBeenCalled();
});
