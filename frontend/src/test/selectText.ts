import { fireEvent, within } from '@testing-library/react';

export function openSelect(control: HTMLElement) {
  const menu = () => document.getElementById(control.getAttribute('aria-controls') || '');
  if (!menu()) {
    const wrapper = control.closest('.searchable-select-form')!;
    const rect = vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 240, 40));
    fireEvent.mouseDown(control);
    fireEvent.click(control);
    rect.mockRestore();
  }
  return within(menu()!);
}

export function chooseSelect(control: HTMLElement, value: string) {
  const option = openSelect(control).getAllByRole('option').find(item => item.dataset.value === value);
  if (!option) throw new Error(`Không tìm thấy lựa chọn "${value}".`);
  fireEvent.click(option);
}

export function selectedValue(control: HTMLElement) {
  const value = openSelect(control).getAllByRole('option', { selected: true })[0]?.dataset.value;
  fireEvent.keyDown(control, { key: 'Escape' });
  return value;
}
