import { chooseSelect, selectedValue } from '../../test/selectText';
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { FilterBar } from './FilterBar';
import { useFilterStore } from '../../store/useFilterStore';

afterEach(cleanup);

it('opens and closes advanced filters without clearing their values', () => {
  render(<FilterBar />);
  const toggle = screen.getByRole('button', { name: 'Bộ lọc nâng cao' });
  expect(toggle).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByLabelText('Khu liên hợp')).not.toBeInTheDocument();
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  chooseSelect(screen.getByLabelText('Trạng thái'), 'active');
  fireEvent.click(toggle);
  expect(screen.queryByLabelText('Trạng thái')).not.toBeInTheDocument();
  fireEvent.click(toggle);
  expect(selectedValue(screen.getByLabelText('Trạng thái'))).toBe('active');
  fireEvent.click(screen.getByRole('button', { name: 'Đặt lại' }));
  expect(useFilterStore.getState().selectedStatus).toBe('ALL');
});
