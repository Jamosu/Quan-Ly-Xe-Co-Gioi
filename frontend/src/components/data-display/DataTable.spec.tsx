import { chooseSelect, openSelect } from '../../test/selectText';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DataTable } from './DataTable';
afterEach(cleanup);

describe('DataTable server pagination', () => {
  it('renders only records or one status row for an empty or loading page', () => {
    const data = [{ id: 1, name: 'Xe A' }, { id: 2, name: 'Xe B' }];
    const visible = vi.fn();
    const props = { columns: [{ key: 'name', title: 'Xe' }], data, onVisibleDataChange: visible, showSearch: false, showExport: false, useGlobalFilters: false };
    const { container, rerender } = render(<DataTable {...props} />);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(visible).toHaveBeenLastCalledWith(data);
    expect(container.querySelector('.data-table-pagination')).toHaveTextContent('1–2 / 2 bản ghi');
    fireEvent.click(screen.getByRole('switch', { name: 'Sắp xếp giảm dần' }));
    expect(visible).toHaveBeenLastCalledWith([...data].reverse());
    expect(container.querySelector('tbody tr:last-child')).toHaveTextContent('Xe A');
    rerender(<DataTable {...props} data={[]} />);
    expect(screen.getByText('Không có bản ghi phù hợp')).toBeVisible();
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    rerender(<DataTable {...props} isLoading />);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(screen.getByText('Đang tải dữ liệu...')).toBeVisible();
  });
  it('passes only the current sorted page to header controls and visible-data callbacks', () => {
    const data = Array.from({ length: 65 }, (_, index) => ({ id: index + 1, name: `Xe ${String(index + 1).padStart(2, '0')}` }));
    const visible = vi.fn();
    const selectPage = vi.fn();
    render(<DataTable columns={[{ key: 'name', title: 'Xe', sortable: true }]} renderColumnHeader={(_column, rows) => <button onClick={event => { event.stopPropagation(); selectPage(rows); }}>Chọn trang</button>} data={data} onVisibleDataChange={visible} showSearch={false} showExport={false} useGlobalFilters={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Chọn trang' }));
    expect(selectPage).toHaveBeenLastCalledWith(data.slice(0, 30));
    fireEvent.click(screen.getByTitle('Trang sau'));
    fireEvent.click(screen.getByRole('button', { name: 'Chọn trang' }));
    expect(selectPage).toHaveBeenLastCalledWith(data.slice(30, 60));
    expect(visible).toHaveBeenLastCalledWith(data.slice(30, 60));
    chooseSelect(screen.getByRole('combobox', { name: 'Số dòng/trang' }), '15');
    fireEvent.click(screen.getByRole('button', { name: 'Chọn trang' }));
    expect(selectPage).toHaveBeenLastCalledWith(data.slice(0, 15));
  });
  it('renders the server page unchanged and delegates the next page', async () => {
    const onPageChange = vi.fn();
    render(
      <DataTable
        columns={[{ key: 'name', title: 'Tên' }]}
        data={[{ id: 31, name: 'Chuyến trang hai' }]}
        serverSide
        controlledPage={2}
        pageSize={30}
        totalItems={65}
        onPageChange={onPageChange}
        showSearch={false}
        showExport={false}
        useGlobalFilters={false}
      />,
    );
    expect(screen.getByText('Chuyến trang hai')).toBeInTheDocument();
    expect(screen.getAllByText('31').length).toBeGreaterThan(0);
    await userEvent.click(screen.getByTitle('Trang sau'));
    expect(onPageChange).toHaveBeenCalledWith(3);
  });
  it('defaults to 30 and supports every requested page size, resetting the page', () => {
    const data = Array.from({ length: 230 }, (_, i) => ({ id: i + 1, name: `Xe ${i + 1}` }));
    render(<DataTable columns={[{ key: 'name', title: 'Xe' }]} data={data} showSearch={false} showExport={false} useGlobalFilters={false} />);
    const select = screen.getByRole('combobox', { name: 'Số dòng/trang' });
    expect(select).toHaveValue('30');
    expect(openSelect(select).getAllByRole('option').map(option => option.dataset.value)).toEqual(['1', '5', '10', '15', '30', '50', '100', '200']);
    fireEvent.click(screen.getByTitle('Trang sau'));
    expect(screen.getByText('Xe 31')).toBeInTheDocument();
    for (const size of [15, 30, 50, 100, 200]) {
      chooseSelect(select, String(size));
      expect(screen.getByText('Xe 1')).toBeInTheDocument();
      expect(document.querySelectorAll('tbody tr')).toHaveLength(size);
    }
  });
  it('treats a page size without a change handler as an editable initial size', () => {
    const data = Array.from({ length: 65 }, (_, id) => ({ id, name: `Xe ${id + 1}` }));
    render(<DataTable columns={[{ key: 'name', title: 'Xe' }]} data={data} pageSize={15} showSearch={false} showExport={false} useGlobalFilters={false} />);
    expect(document.querySelectorAll('tbody tr')).toHaveLength(15);
    fireEvent.click(screen.getByTitle('Trang sau'));
    chooseSelect(screen.getByRole('combobox', { name: 'Số dòng/trang' }), '50');
    expect(document.querySelectorAll('tbody tr')).toHaveLength(50);
    expect(screen.getByText('Xe 1')).toBeInTheDocument();
  });
  it('delegates server page-size changes and does not slice already paginated rows', () => {
    const changeSize = vi.fn();
    const data = Array.from({ length: 50 }, (_, id) => ({ id, name: `Record ${id}` }));
    const { rerender } = render(<DataTable columns={[{ key: 'name', title: 'Tên' }]} data={data} serverSide controlledPage={2} totalItems={500} pageSize={50} onPageSizeChange={changeSize} showSearch={false} showExport={false} />);
    chooseSelect(screen.getByRole('combobox', { name: 'Số dòng/trang' }), '200');
    expect(changeSize).toHaveBeenCalledWith(200);
    rerender(<DataTable columns={[{ key: 'name', title: 'Tên' }]} data={data} showPagination={false} showSearch={false} showExport={false} useGlobalFilters={false} />);
    expect(document.querySelectorAll('tbody tr')).toHaveLength(50);
  });
});
