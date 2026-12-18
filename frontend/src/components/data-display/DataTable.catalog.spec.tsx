import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DataTable } from './DataTable';
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

it('combines accent-insensitive quick search and field filters, then resets them', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, top: 0, left: 0, bottom: 40, right: 300, width: 300, height: 40, toJSON: () => ({}) });
  const rows = [{ code: 'KM1', name: 'Máy đào', status: 'Còn sử dụng' }, { code: 'KM2', name: 'Máy đào', status: 'Ngưng sử dụng' }, { code: 'KM3', name: 'Xe lu', status: 'Còn sử dụng' }];
  render(<DataTable data={rows} useGlobalFilters={false} showExport={false} columns={[{ key: 'code', title: 'Mã' }, { key: 'name', title: 'Tên' }]} catalogFields={[{ key: 'name', label: 'Tên', text: true }, { key: 'status', label: 'Trạng thái' }]} />);
  const clear = () => screen.queryByRole('button', { name: 'Xóa bộ lọc' });
  expect(clear()).toBeNull();
  fireEvent.change(screen.getByLabelText('Tìm kiếm nhanh danh mục'), { target: { value: '   ' } });
  expect(clear()).toBeNull();
  fireEvent.change(screen.getByLabelText('Tìm kiếm nhanh danh mục'), { target: { value: 'may dao' } });
  expect(clear()).toBeVisible();
  expect(screen.getByText('Hiển thị 2 / 3 bản ghi')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Bộ lọc nâng cao/i }));
  fireEvent.click(screen.getByLabelText('Lọc Trạng thái'));
  fireEvent.click(await screen.findByText('Còn sử dụng'));
  expect(screen.getByText('KM1')).toBeTruthy();
  expect(screen.queryByText('KM2')).toBeNull();
  fireEvent.click(screen.getByText('Xóa bộ lọc'));
  expect(clear()).toBeNull();
  expect(screen.queryByText('Hiển thị 3 / 3 bản ghi')).toBeNull();
  expect(screen.getByText('KM3')).toBeVisible();
});

it('hides catalog filter fields by default and toggles visibility when clicking filter button', () => {
  const rows = [{ code: 'KM1', name: 'Máy đào', status: 'Còn sử dụng' }];
  render(
    <DataTable
      data={rows}
      useGlobalFilters={false}
      showExport={false}
      columns={[{ key: 'code', title: 'Mã' }]}
      catalogFields={[{ key: 'name', label: 'Tên chủng loại', text: true }]}
    />
  );

  // By default, filter fields are hidden
  expect(screen.queryByLabelText('Lọc Tên chủng loại')).toBeNull();
  expect(screen.getByRole('button', { name: /Bộ lọc nâng cao/i })).toBeTruthy();

  // Clicking the button opens the filter fields
  fireEvent.click(screen.getByRole('button', { name: /Bộ lọc nâng cao/i }));
  expect(screen.getByLabelText('Lọc Tên chủng loại')).toBeTruthy();
  expect(screen.getByRole('button', { name: /Ẩn bộ lọc/i })).toBeTruthy();

  // Clicking again hides the filter fields
  fireEvent.click(screen.getByRole('button', { name: /Ẩn bộ lọc/i }));
  expect(screen.queryByLabelText('Lọc Tên chủng loại')).toBeNull();
});
