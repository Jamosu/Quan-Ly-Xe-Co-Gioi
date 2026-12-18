import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ImportReviewTable } from './ImportReview';
it('puts the reason and suggestion in the failed cell, leaves the row and other cells unchanged, and clears after correction', () => {
  const fields = [{ key: 'code', label: 'Mã xe' }, { key: 'date', label: 'Ngày làm việc' }];
  const rows = [{ line: 2, values: { code: '00001', date: '31/02/2026' }, errors: ['Ngày không tồn tại.'], fieldErrors: { date: ['Ngày không tồn tại.'] } }];
  const { rerender } = render(<ImportReviewTable rows={rows} fields={fields} />);
  screen.getByText('Xem các dòng lỗi').closest('details')!.open = true;
  const date = screen.getByText('31/02/2026').closest('[aria-invalid]')!;
  expect(date).toHaveAttribute('aria-invalid', 'true');
  expect(within(date as HTMLElement).getByText('Ngày không tồn tại.')).toBeVisible();
  expect(within(date as HTMLElement).getByText(/Gợi ý:/)).toBeVisible();
  expect(screen.getByText('00001').closest('[aria-invalid]')).toBeNull();
  expect(date.closest('tr')).not.toHaveClass('import-error-row');
  expect(screen.queryByRole('columnheader', { name: 'Mô tả lỗi / Gợi ý' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Tải kết quả kiểm tra' })).toBeEnabled();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(screen.getByText('Ngày không tồn tại.')).toBeVisible();
  rerender(<ImportReviewTable fields={fields} rows={[{ ...rows[0], values: { code: '00001', date: '10/12/2026' }, errors: [], fieldErrors: {} }]} />);
  expect(screen.queryByText('Ngày không tồn tại.')).toBeNull();
  expect(screen.queryByText(/Gợi ý:/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Tải kết quả kiểm tra' })).toBeNull();
});
it('keeps permission and other general errors outside data cells', () => {
  render(<ImportReviewTable fields={[{ key: 'code', label: 'Mã xe' }]} rows={[{ line: 2, values: { code: 'XE01' }, errors: ['Chưa được cấp quyền nhập.'], fieldErrors: {} }]} />);
  screen.getByText('Xem các dòng lỗi').closest('details')!.open = true;
  expect(screen.getByRole('alert')).toHaveTextContent('Chưa được cấp quyền nhập.');
  expect(screen.getByText('XE01').closest('[aria-invalid]')).toBeNull();
});
