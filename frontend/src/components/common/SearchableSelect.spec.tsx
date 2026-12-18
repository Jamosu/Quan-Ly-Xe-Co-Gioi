import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { SearchableSelect } from './SearchableSelect';

describe('SearchableSelect', () => {
  it('keeps spreadsheet cells flat and opens suggestions only on typing or the keyboard', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 20, y: 20, top: 20, left: 20, right: 340, bottom: 56, width: 320, height: 36, toJSON: () => ({}) });
    const onChange = vi.fn();
    render(<SearchableSelect appearance="cell" ariaLabel="Ô xe" value="" emptyValue="" placeholder="" onChange={onChange} options={[{ value: 'A', label: 'Máy đào' }]} />);
    const input = screen.getByRole('textbox', { name: 'Ô xe' });
    await userEvent.click(input);
    expect(screen.queryByText('Máy đào')).not.toBeInTheDocument();
    expect(input.parentElement).toHaveStyle({ border: '0', borderRadius: '0', background: 'transparent' });
    await userEvent.type(input, ' ');
    await userEvent.click(await screen.findByText('Máy đào'));
    expect(onChange).toHaveBeenCalledWith('A');
    await userEvent.click(input); await userEvent.keyboard('{ArrowDown}');
    expect(await screen.findByText('Máy đào')).toBeVisible();
  });
  it('keeps unavailable options visible but prevents selecting them', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 20, y: 20, top: 20, left: 20, right: 340, bottom: 56, width: 320, height: 36,
      toJSON: () => ({}),
    });
    const onChange = vi.fn();
    render(
      <SearchableSelect
        value=""
        onChange={onChange}
        allowCustomInput={false}
        options={[
          { value: 'BUSY', label: '🔴 Xe đang bận', disabled: true, title: 'Trùng lệnh LDX-01' },
          { value: 'FREE', label: '🟢 Xe sẵn sàng' },
        ]}
      />,
    );

    await userEvent.click(screen.getByRole('textbox'));
    const busy = await screen.findByText('🔴 Xe đang bận');
    expect(busy.closest('[aria-disabled="true"]')).toBeInTheDocument();
    await userEvent.click(busy);
    expect(onChange).not.toHaveBeenCalledWith('BUSY');

    await userEvent.click(screen.getByText('🟢 Xe sẵn sàng'));
    expect(onChange).toHaveBeenCalledWith('FREE');
  });

  it('toggles several options, keeps the dropdown open, and clears all selections', async () => {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 20, y: 20, top: 20, left: 20, right: 340, bottom: 56, width: 320, height: 36, toJSON: () => ({}) });
    const Field = () => {
      const [values, setValues] = useState<string[]>([]);
      return <SearchableSelect multiple ariaLabel="Loại xe" value={values} onChange={setValues} options={[{ value: 'A', label: 'Máy đào' }, { value: 'B', label: 'Máy ủi' }]} />;
    };
    render(<Field />);
    await userEvent.click(screen.getByRole('textbox', { name: 'Loại xe' }));
    await userEvent.click(screen.getByRole('option', { name: 'Máy đào' }));
    await userEvent.click(screen.getByRole('option', { name: 'Máy ủi' }));
    expect(screen.getByRole('textbox', { name: 'Loại xe' })).toHaveValue('Máy đào, Máy ủi');
    await userEvent.click(screen.getByRole('option', { name: /^Máy đào/ }));
    expect(screen.getByRole('textbox', { name: 'Loại xe' })).toHaveValue('Máy ủi');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Xóa lựa chọn / xóa text')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mở danh sách' })).not.toBeInTheDocument();
    await userEvent.clear(screen.getByRole('textbox', { name: 'Loại xe' }));
    expect(screen.getByRole('textbox', { name: 'Loại xe' })).toHaveValue('');
  });
});
