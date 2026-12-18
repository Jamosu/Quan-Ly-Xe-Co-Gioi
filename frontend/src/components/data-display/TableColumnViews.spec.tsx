import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DataTable } from './DataTable';
import { ResponsiveTable } from './ResponsiveTable';

afterEach(cleanup);

it.each([3, 4, 5, 6])('shows all %i row actions on one line', count => {
  const runAction = vi.fn();
  const openRow = vi.fn();
  const { container } = render(<DataTable data={[{ id: 1, code: 'XE-1' }]} onRowClick={openRow}
    columns={[
      { key: 'code', title: 'Mã' },
      { key: 'actions', title: 'Thao tác', render: () => Array.from({ length: count }, (_, index) => (
        <button key={index} onClick={() => runAction(index)}>Tác vụ {index + 1}</button>
      )) },
    ]} />);
  expect(screen.getByRole('columnheader', { name: 'Tác vụ' })).toHaveClass('text-center');
  expect(container.querySelector('td[data-column="actions"]')).toHaveClass('text-center');
  const lines = container.querySelectorAll('td[data-column="actions"] .table-action-line');
  expect(lines).toHaveLength(1);
  expect(lines[0].querySelectorAll('button')).toHaveLength(count);
  fireEvent.click(screen.getByRole('button', { name: `Tác vụ ${count}` }));
  expect(runAction).toHaveBeenCalledWith(count - 1);
  expect(openRow).not.toHaveBeenCalled();
});

it('defaults to key columns, preserves terminal controls and exports full filtered records', async () => {
  const view = vi.fn(); const exportRows = vi.fn();
  const rows = [{ id: 1, code: 'XE-1', name: 'Máy đào', extra: 'Thông số phụ', status: 'Hoạt động' }];
  const { container } = render(<DataTable data={rows} title="Danh sách xe" subtitle="Phạm vi được cấp quyền" useGlobalFilters={false} primaryColumns={['code', 'name']} onExport={exportRows} columns={[
    { key: 'code', title: 'Mã' }, { key: 'name', title: 'Tên' }, { key: 'extra', title: 'Thông số' },
    { key: 'status', title: 'Trạng thái' }, { key: 'user', title: 'User', render: () => <button>User nhập</button> },
    { key: 'actions', title: 'Tác vụ', render: () => <button onClick={view}>Xem chi tiết</button> },
  ]} />);
  expect(screen.getByRole('table', { name: 'Danh sách xe · Phạm vi được cấp quyền' }).querySelector('caption')).toHaveClass('sr-only');
  const toolbar = container.querySelector('.data-table-toolbar');
  expect(toolbar).toHaveClass('justify-end');
  expect(toolbar).toHaveTextContent('Cột chính');
  expect(toolbar).not.toHaveTextContent(/Danh sách xe|Phạm vi được cấp quyền/);
  expect(screen.getByText('Thông số phụ')).not.toBeVisible();
  expect(screen.getAllByRole('columnheader').map(cell => cell.textContent)).toEqual(['STT', 'Mã', 'Tên', 'Trạng thái', 'User', 'Tác vụ']);
  fireEvent.click(screen.getByRole('button', { name: 'Xem chi tiết' })); expect(view).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Xuất file' }));
  expect(screen.getByRole('button', { name: 'Đang xuất Excel…' })).toBeDisabled();
  await waitFor(() => expect(exportRows).toHaveBeenCalledWith(rows, expect.any(Function)));
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Cột chính' }), { key: 'ArrowRight' });
  expect(screen.getByText('Thông số phụ')).toBeVisible();
  expect(screen.getByRole('tab', { name: 'Hiện tất cả' })).toHaveFocus();
  fireEvent.keyDown(screen.getByRole('tab', { name: 'Hiện tất cả' }), { key: 'Home' });
  expect(screen.getByText('Thông số phụ')).not.toBeVisible();
});

it('selects four main columns by default while always keeping status, user and actions', () => {
  render(<DataTable data={[]} showSearch={false} showExport={false} columns={[
    ...['a', 'b', 'c', 'd', 'e'].map(key => ({ key, title: key })),
    { key: 'status', title: 'Trạng thái' }, { key: 'user', title: 'User' }, { key: 'actions', title: 'Tác vụ' },
  ]} />);
  expect(screen.queryByRole('columnheader', { name: 'e' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('columnheader').slice(-3).map(cell => cell.textContent)).toEqual(['Trạng thái', 'User', 'Tác vụ']);
  fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
  expect(screen.getByRole('columnheader', { name: 'e' })).toBeVisible();
});

it('restores merged header/body spans when switching views repeatedly', () => {
  const { container } = render(<ResponsiveTable primaryColumns={[0, 2]}><thead>
    <tr><th rowSpan={2}>STT</th><th colSpan={2}>Tài sản</th><th rowSpan={2}>Hành động</th></tr>
    <tr><th>Mã phụ</th><th>Tên</th></tr>
  </thead><tbody><tr><td rowSpan={2}>1</td><td>Phụ 1</td><td>Tên xe</td><td><button>Xem</button></td></tr>
    <tr><td colSpan={2}>Ghi nhận</td><td><button>Sửa</button></td></tr></tbody></ResponsiveTable>);
  const merged = screen.getByText('Ghi nhận');
  const header = screen.getByRole('columnheader', { name: 'Tài sản' });
  for (let i = 0; i < 2; i++) {
    expect(header).toHaveAttribute('colspan', '1'); expect(merged).toHaveAttribute('colspan', '1');
    expect(screen.getByText('Phụ 1')).not.toBeVisible();
    expect(screen.getByRole('button', { name: 'Sửa' })).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Hiện tất cả' }));
    expect(header).toHaveAttribute('colspan', '2'); expect(merged).toHaveAttribute('colspan', '2');
    expect(screen.getByText('Phụ 1')).toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Cột chính' }));
  }
  expect(container.querySelector('tbody td')).toHaveAttribute('rowspan', '2');
});

it('keeps every required entry input visible instead of applying column views', () => {
  render(<ResponsiveTable primaryColumns={[0]}><thead><tr><th>Tên</th><th>Giá trị</th></tr></thead><tbody><tr><td>Nhập liệu</td><td><input required aria-label="Giá trị" /></td></tr></tbody></ResponsiveTable>);
  expect(screen.getByRole('textbox', { name: 'Giá trị' })).toBeVisible();
  expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
});
