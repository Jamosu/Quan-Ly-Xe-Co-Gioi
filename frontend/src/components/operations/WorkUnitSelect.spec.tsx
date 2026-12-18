import React, { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { WorkUnitSelect } from './WorkUnitSelect';

it('chọn ĐVT từ công việc và giữ giá trị cũ không còn trong danh mục', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 20, y: 20, top: 20, left: 20, right: 340, bottom: 56, width: 320, height: 36, toJSON: () => ({}) });
  const jobs = [{ metadataJson: { targetUnit: 'ha' } }, { metadataJson: { targetUnit: 'm3' } }, { metadataJson: { targetUnit: 'ha' } }];
  function Example() {
    const [value, setValue] = useState('đơn vị cũ');
    return <WorkUnitSelect label="ĐVT" jobs={jobs} value={value} onChange={setValue} />;
  }
  render(<Example />);
  const input = screen.getByRole('combobox', { name: 'ĐVT' });
  expect(input).toHaveValue('đơn vị cũ');
  await userEvent.click(input);
  expect(screen.getAllByRole('option', { name: 'ha' })).toHaveLength(1);
  await userEvent.click(screen.getByRole('option', { name: 'm3' }));
  expect(input).toHaveValue('m3');
});

it('khóa chọn khi đơn vị kế thừa từ đợt', () => {
  render(<WorkUnitSelect label="ĐVT" jobs={[]} value="ha" disabled onChange={vi.fn()} />);
  expect(screen.getByRole('combobox', { name: 'ĐVT' })).toBeDisabled();
});

