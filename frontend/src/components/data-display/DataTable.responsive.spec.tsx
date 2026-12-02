import { chooseSelect } from '../../test/selectText';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DataTable } from './DataTable';

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it('keeps the enterprise and executing unit in the main columns', () => {
  const data = [{ id: 1, title: 'Cày đất đợt 1', sender: 'XN trồng trọt', executor: 'Đội cơ giới', unit: 'ha' }];
  render(<DataTable data={data} primaryColumns={['title']} showSearch={false} showExport={false} columns={[
    { key: 'title', title: 'Đợt công việc' },
    { key: 'sender', title: 'KLH / Xí nghiệp giao' },
    { key: 'executor', title: 'Đơn vị thực hiện' },
    { key: 'unit', title: 'Đơn vị tính' },
  ]} />);
  for (const label of ['KLH / Xí nghiệp giao', 'Đơn vị thực hiện']) expect(screen.getByRole('columnheader', { name: label })).toBeVisible();
  expect(screen.getByRole('cell', { name: 'XN trồng trọt' })).toBeVisible();
  expect(screen.getByRole('cell', { name: 'Đội cơ giới' })).toBeVisible();
  expect(screen.queryByRole('columnheader', { name: 'Đơn vị tính' })).toBeNull();
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(screen.getByRole('columnheader', { name: 'Đơn vị tính' })).toBeVisible();
});
it('keeps every field, filters and actions when the container shrinks, and preserves sorting', () => {
  let width = 1200;
  let resize = () => {};
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ width, height: 200, top: 0, left: 0, right: width, bottom: 200, x: 0, y: 0, toJSON: () => ({}) }));
  vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { resize = callback; } observe() {} disconnect() {} });
  const view = vi.fn(); const rowClick = vi.fn();
  const columns = [
    { key: 'code', title: 'Mã xe', minWidth: '300px', sortable: true, filterElement: <input aria-label="Lọc mã" /> },
    { key: 'name', title: <span>Tên xe</span>, minWidth: '300px' },
    { key: 'status', title: 'Trạng thái', width: '120px' },
    { key: 'user', title: 'User', width: '70px' },
    { key: 'actions', title: 'Tác vụ', width: '110px', render: (row: { code: string }) => <button onClick={() => view(row.code)}>Xem {row.code}</button> },
  ];
  const { container } = render(<DataTable data={[{ id: 1, code: 'XE2', name: 'Tên đầy đủ rất dài', status: 'Đang hoạt động', user: 'Admin' }, { id: 2, code: 'XE1', name: 'Xe thứ hai', status: 'Tạm dừng', user: 'Admin' }]} columns={columns} minWidth={1000} useGlobalFilters={false} onRowClick={rowClick} />);
  expect(container.querySelector('.data-table')).toHaveAttribute('data-layout', 'table');
  act(() => { width = 430; resize(); });
  expect(container.querySelector('.data-table')).toHaveAttribute('data-layout', 'stacked');
  expect(screen.getByRole('table').style.minWidth).toBe('');
  const row = screen.getAllByRole('row')[1];
  expect(within(row).getByText('Tên đầy đủ rất dài')).toBeTruthy();
  expect(within(row).getByText('Tác vụ')).toBeTruthy();
  expect(within(row).getByText('Tên xe')).toBeTruthy();
  expect(screen.getAllByLabelText('Lọc mã')).toHaveLength(1);
  fireEvent.click(within(row).getByRole('button', { name: 'Xem XE2' }));
  expect(view).toHaveBeenCalledWith('XE2'); expect(rowClick).not.toHaveBeenCalled();
  fireEvent.click(within(row).getByText('Tên đầy đủ rất dài')); expect(rowClick).toHaveBeenCalledTimes(1);
  chooseSelect(screen.getByLabelText('Sắp xếp bảng'), 'code');
  expect(screen.getAllByRole('row')[1]).toHaveTextContent('XE1');
  fireEvent.click(screen.getByRole('switch', { name: 'Sắp xếp giảm dần' }));
  expect(screen.getAllByRole('row')[1]).toHaveTextContent('XE2');
  act(() => { width = 1200; resize(); });
  expect(container.querySelector('.data-table')).toHaveAttribute('data-layout', 'table');
  expect(screen.getAllByLabelText('Lọc mã')).toHaveLength(1);
});
