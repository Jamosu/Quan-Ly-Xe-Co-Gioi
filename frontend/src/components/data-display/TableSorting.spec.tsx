import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DataTable } from './DataTable';
import { ResponsiveTable } from './ResponsiveTable';

afterEach(cleanup);
const toggle = () => fireEvent.click(screen.getByRole('switch', { name: 'Sắp xếp giảm dần' }));
const visibleRows = (container: HTMLElement) => Array.from(container.querySelectorAll('tbody tr:not([hidden])'));

it('reverses all filtered client results before paging, resets page and exports the same order', async () => {
  const data = Array.from({ length: 65 }, (_, id) => ({ id, name: `Xe ${id + 1}` }));
  const onExport = vi.fn();
  const { container } = render(<DataTable data={data} columns={[{ key: 'name', title: 'Tên xe', sortable: true }]} useGlobalFilters={false} onExport={onExport} />);
  expect(visibleRows(container)[0]).toHaveTextContent('Xe 1');
  fireEvent.click(screen.getByRole('button', { name: '2' }));
  expect(visibleRows(container)[0]).toHaveTextContent('Xe 31');
  toggle();
  expect(visibleRows(container)[0].querySelector('td')).toHaveTextContent('65');
  expect(visibleRows(container)[0]).toHaveTextContent('Xe 65');
  fireEvent.click(screen.getByRole('button', { name: 'Xuất file' }));
  await waitFor(() => expect(onExport).toHaveBeenCalledOnce());
  expect(onExport.mock.calls[0][0].map((row: { id: number }) => row.id)).toEqual(data.map(row => row.id).reverse());
  fireEvent.change(screen.getByPlaceholderText('Tìm kiếm dữ liệu...'), { target: { value: 'Xe 6' } });
  expect(visibleRows(container)).toHaveLength(7);
  expect(visibleRows(container)[0]).toHaveTextContent('Xe 65');
  toggle(); expect(visibleRows(container)[0]).toHaveTextContent('Xe 6');
});

it('delegates server ordering and resets the server page without reversing a partial page', () => {
  const change = vi.fn(), page = vi.fn();
  const { container, rerender } = render(<DataTable data={[{ name: 'Xe 31' }]} columns={[{ key: 'name', title: 'Tên' }]} serverSide totalItems={65} controlledPage={2} onPageChange={page} sortDirection="asc" onSortDirectionChange={change} showExport={false} />);
  toggle(); expect(change).toHaveBeenCalledWith('desc'); expect(page).toHaveBeenCalledWith(1);
  expect(visibleRows(container)[0]).toHaveTextContent('Xe 31');
  rerender(<DataTable data={[{ name: 'Xe 65' }]} columns={[{ key: 'name', title: 'Tên' }]} serverSide totalItems={65} controlledPage={1} sortDirection="desc" showExport={false} />);
  expect(visibleRows(container)[0].querySelector('td')).toHaveTextContent('65');
});

it('normalizes numbered rows, keeps row-span groups and their actions together, and resets pagination', () => {
  const open = vi.fn();
  const { container } = render(<ResponsiveTable><thead><tr><th>STT</th><th>Tên xe</th><th>Tác vụ</th></tr></thead><tbody>{Array.from({ length: 35 }, (_, index) => 35 - index).map(id => <React.Fragment key={id}><tr><td rowSpan={2}>{id}</td><td>Xe {id}</td><td><button onClick={() => open(id)}>Xem {id}</button></td></tr><tr><td colSpan={2}>Chi tiết {id}</td></tr></React.Fragment>)}</tbody></ResponsiveTable>);
  expect(visibleRows(container)[0]).toHaveTextContent('Xe 1');
  fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
  expect(visibleRows(container)[0]).toHaveTextContent('Xe 31');
  toggle();
  expect(visibleRows(container)[0]).toHaveTextContent('Xe 35');
  expect(visibleRows(container)[1]).toHaveTextContent('Chi tiết 35');
  expect(visibleRows(container)).toHaveLength(60);
  fireEvent.click(screen.getByRole('button', { name: 'Xem 35' })); expect(open).toHaveBeenCalledWith(35);
  toggle(); expect(visibleRows(container)[0]).toHaveTextContent('Xe 1');
});

it('preserves section rows and never sorts or adds a toggle to entry forms', () => {
  const { container, rerender } = render(<ResponsiveTable><thead><tr><th>STT</th><th>Tên</th></tr></thead><tbody><tr><td colSpan={2}>Nhóm A</td></tr><tr><td>2</td><td>A2</td></tr><tr><td>1</td><td>A1</td></tr><tr><td colSpan={2}>Nhóm B</td></tr><tr><td>2</td><td>B2</td></tr><tr><td>1</td><td>B1</td></tr></tbody></ResponsiveTable>);
  toggle();
  expect(Array.from(container.querySelectorAll('tbody tr')).map(row => row.textContent)).toEqual(['Nhóm A', '2A2', '1A1', 'Nhóm B', '2B2', '1B1']);
  rerender(<ResponsiveTable><thead><tr><th>STT</th><th>Nhập</th></tr></thead><tbody><tr><td>2</td><td><input aria-label="Dòng 2" defaultValue="giữ nguyên" /></td></tr><tr><td>1</td><td><input aria-label="Dòng 1" /></td></tr></tbody></ResponsiveTable>);
  expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  expect(visibleRows(container)[0].querySelector('td')).toHaveTextContent('2');
  expect(screen.getByLabelText('Dòng 2')).toHaveValue('giữ nguyên');
});
