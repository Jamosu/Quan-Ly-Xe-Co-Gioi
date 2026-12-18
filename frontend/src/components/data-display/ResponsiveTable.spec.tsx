import { chooseSelect } from '../../test/selectText';
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ResponsiveTable } from './ResponsiveTable';

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it('allows a diary to start with all columns while keeping the primary view available', () => {
  render(<ResponsiveTable defaultColumnView="all" primaryColumns={[0]}><thead><tr><th>Mã</th><th>Ghi chú</th></tr></thead><tbody><tr><td>XE1</td><td>Nội dung đủ</td></tr></tbody></ResponsiveTable>);
  expect(screen.getByRole('tab', { name: 'Hiện tất cả' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByRole('cell', { name: 'Nội dung đủ' })).toBeVisible();
  fireEvent.click(screen.getByRole('tab', { name: 'Cột chính' }));
  expect(screen.queryByRole('cell', { name: 'Nội dung đủ' })).toBeNull();
});
it('does not rewrite unchanged table attributes on parent rerenders', () => {
  const sheet = () => <ResponsiveTable primaryColumns={[0, 2]}><thead><tr><th>Mã</th><th>Đơn vị</th><th>Tên</th></tr></thead><tbody>{Array.from({ length: 200 }, (_, index) => <tr key={index}><td>{index}</td><td>Cơ giới {index}</td><td>Xe {index}</td></tr>)}</tbody></ResponsiveTable>;
  const { container, rerender } = render(sheet());
  expect(screen.getByRole('columnheader', { name: 'Đơn vị' })).toBeVisible();
  expect(screen.getByRole('cell', { name: 'Cơ giới 0' })).toBeVisible();
  const observer = new MutationObserver(() => {});
  observer.observe(container.querySelector('table')!, { subtree: true, attributes: true, attributeFilter: ['class', 'colspan', 'hidden', 'data-label', 'data-column'] });
  rerender(sheet());
  expect(observer.takeRecords()).toHaveLength(0);
  observer.disconnect();
});
it('preserves controls and labels for merged cells when resizing', () => {
  let width = 400;
  let resize = () => {};
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ width, height: 200, top: 0, left: 0, right: width, bottom: 200, x: 0, y: 0, toJSON: () => ({}) }));
  vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { resize = callback; } observe() {} disconnect() {} });
  const selectAll = vi.fn(); const view = vi.fn();
  const { container, rerender } = render(<ResponsiveTable><thead><tr><th><input aria-label="Chọn tất cả" type="checkbox" onChange={selectAll} /></th><th>Xe</th><th>Đơn vị</th><th>Trạng thái</th><th>Tác vụ</th></tr></thead><tbody><tr><td rowSpan={2}>1</td><td rowSpan={2}>XE1</td><td>Đơn vị A</td><td>Đang hoạt động</td><td><button onClick={view}>Xem</button></td></tr><tr><td colSpan={2}>Thông tin bổ sung</td><td><button>Chỉnh sửa</button></td></tr></tbody></ResponsiveTable>);
  expect(container.querySelector('.data-table')).toHaveAttribute('data-layout', 'stacked');
  expect(container.querySelector('.data-table')).toHaveAttribute('data-header-controls', 'true');
  expect(screen.getByText('XE1')).toHaveAttribute('data-label', 'Xe');
  expect(screen.getByText('Thông tin bổ sung')).toHaveAttribute('data-label', 'Đơn vị / Trạng thái');
  expect(screen.getByRole('button', { name: 'Chỉnh sửa' }).parentElement).toHaveAttribute('data-column', 'actions');
  fireEvent.click(screen.getByLabelText('Chọn tất cả')); expect(selectAll).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Xem' })); expect(view).toHaveBeenCalledTimes(1);
  act(() => { width = 1200; resize(); });
  expect(container.querySelector('.data-table')).toHaveAttribute('data-layout', 'table');
  expect(screen.getAllByLabelText('Chọn tất cả')).toHaveLength(1);
  rerender(<ResponsiveTable><thead><tr><th>Xe</th><th>Tác vụ</th></tr></thead><tbody><tr><td colSpan={2}>Không có dữ liệu</td></tr></tbody></ResponsiveTable>);
  expect(screen.getByText('Không có dữ liệu')).toHaveAttribute('data-label', '');
});
it('pages complete row-span groups, keeps inputs mounted and resets page size', () => {
  const { container } = render(<ResponsiveTable><thead><tr><th>Mã</th><th>Chi tiết</th></tr></thead><tbody>{Array.from({ length: 65 }, (_, id) => <React.Fragment key={id}><tr><td rowSpan={2}>{id + 1}</td><td>Dòng {id + 1}</td></tr><tr><td>Chi tiết {id + 1}</td></tr></React.Fragment>)}</tbody></ResponsiveTable>);
  const select = screen.getByRole('combobox', { name: 'Số dòng/trang' });
  expect(select).toHaveValue('30');
  expect(container.querySelectorAll('tbody tr:not([hidden])')).toHaveLength(60);
  fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
  expect(container.querySelector('tbody tr:nth-child(61)')).not.toHaveAttribute('hidden');
  chooseSelect(select, '200');
  expect(container.querySelectorAll('tbody tr:not([hidden])')).toHaveLength(130);
  expect(container.querySelectorAll('tbody tr')).toHaveLength(130);
});
it('does not add a second pager or hide entry-form fields', () => {
  const { rerender } = render(<ResponsiveTable paginate={false}><tbody><tr><td>Manual pagination</td></tr></tbody></ResponsiveTable>);
  expect(screen.queryByRole('combobox', { name: 'Số dòng/trang' })).not.toBeInTheDocument();
  rerender(<ResponsiveTable><tbody>{Array.from({ length: 40 }, (_, id) => <tr key={id}><td><input aria-label={`Giá trị ${id}`} required /></td></tr>)}</tbody></ResponsiveTable>);
  expect(screen.queryByRole('combobox', { name: 'Số dòng/trang' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('textbox')).toHaveLength(40);
});
