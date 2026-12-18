import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { tablePixels, useTableLayout } from './useTableLayout';
import { DEFAULT_PAGE_SIZE, PageSizeSelect } from './PageSizeSelect';
import { TableColumnTabs } from './TableColumnTabs';
import { compactTableColumn, isTableActionColumn, primaryTableColumns } from './tableColumns';
import { SortDirection, TableSortToggle } from './TableSortToggle';

type TableNode = React.ReactElement<{ children?: React.ReactNode; rowSpan?: number; colSpan?: number; 'aria-hidden'?: boolean | 'true' | 'false' }>;
const elements = (children: React.ReactNode): TableNode[] => React.Children.toArray(children).flatMap(child =>
  React.isValidElement(child) ? child.type === React.Fragment ? elements((child as TableNode).props.children).map(row => React.cloneElement(row, { key: `${child.key}/${row.key}` })) : [child as TableNode] : []);
const cellText = (children: React.ReactNode): string => React.Children.toArray(children).map(child =>
  React.isValidElement(child) ? cellText((child as TableNode).props.children) : String(child)).join('');

function sortedBody(children: React.ReactNode, direction: SortDirection) {
  const result: TableNode[] = [], groups: TableNode[][] = [];
  let remaining = 0;
  const flush = () => {
    const numbered = groups.every(group => /^\d+$/.test(cellText(elements(group[0].props.children)[0]?.props.children).trim()));
    if (numbered) groups.sort((a, b) => Number(cellText(elements(a[0].props.children)[0].props.children)) - Number(cellText(elements(b[0].props.children)[0].props.children)));
    if (direction === 'desc') groups.reverse();
    result.push(...groups.flat()); groups.length = 0;
  };
  for (const row of elements(children)) {
    const cells = elements(row.props.children);
    if (!remaining && (row.type !== 'tr' || String(row.props['aria-hidden']) === 'true' || cells.length === 1 && (cells[0].props.colSpan || 1) > 1)) {
      flush(); result.push(row); continue;
    }
    if (!remaining) groups.push([]);
    groups[groups.length - 1].push(row);
    remaining = Math.max(remaining, 1, ...cells.map(cell => cell.props.rowSpan || 1)) - 1;
  }
  flush();
  return result;
}

// Preserve existing table fields and controls; labels come from its own headers.
export const ResponsiveTable: React.FC<React.TableHTMLAttributes<HTMLTableElement> & { defaultColumnView?: 'primary' | 'all'; primaryColumns?: number[]; showColumnTabs?: boolean; paginate?: boolean; sortable?: boolean; sortDirection?: SortDirection; onSortDirectionChange?: (direction: SortDirection) => void; onPaginationChange?: (pagination: { page: number; pageSize: number; total: number }) => void }> = ({ children, className, primaryColumns, defaultColumnView = 'primary', showColumnTabs = true, paginate = true, sortable = true, sortDirection: controlledSortDirection, onSortDirectionChange, onPaginationChange, ...props }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const [preferredWidth, setPreferredWidth] = useState(0);
  const [headerControls, setHeaderControls] = useState(false);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [page, setPage] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const [canPaginate, setCanPaginate] = useState(false);
  const minimumWidth = useRef(0);
  const [allColumns, setAllColumns] = useState(defaultColumnView === 'all');
  const [columnViews, setColumnViews] = useState(true);
  const [localSortDirection, setLocalSortDirection] = useState<SortDirection>('asc');
  const sortDirection = controlledSortDirection ?? localSortDirection;
  const displayChildren = useMemo(() => columnViews && sortable && !onSortDirectionChange
    ? React.Children.map(children, child => React.isValidElement(child) && child.type === 'tbody'
      ? React.cloneElement(child as TableNode, {}, sortedBody((child as TableNode).props.children, sortDirection)) : child)
    : children, [children, columnViews, sortable, sortDirection, onSortDirectionChange]);
  const spans = useRef(new WeakMap<HTMLTableCellElement, { original: number; applied: number }>());
  const stacked = useTableLayout(containerRef, columnViews ? Math.min(preferredWidth, 640) : preferredWidth);
  useLayoutEffect(() => {
    const table = tableRef.current;
    if (!table) return;
    for (const cell of Array.from(table.querySelectorAll<HTMLTableCellElement>('th, td'))) {
      const previous = spans.current.get(cell);
      const original = !previous || cell.colSpan !== previous.applied ? cell.colSpan : previous.original;
      spans.current.set(cell, { original, applied: cell.colSpan });
    }
    const originalSpan = (cell: HTMLTableCellElement) => spans.current.get(cell)!.original;
    minimumWidth.current = Math.max(minimumWidth.current, tablePixels(getComputedStyle(table).minWidth));
    const grid: HTMLTableCellElement[][] = [];
    const headerRanges = new Map<HTMLTableCellElement, number[]>();
    Array.from(table.tHead?.rows || []).filter(row => row.getAttribute('aria-hidden') !== 'true').forEach((row, rowIndex) => {
      grid[rowIndex] ||= [];
      let index = 0;
      for (const cell of Array.from(row.cells)) {
        while (grid[rowIndex][index]) index++;
        const range = Array.from({ length: originalSpan(cell) }, (_, offset) => index + offset);
        headerRanges.set(cell, range);
        for (let offset = 0; offset < cell.rowSpan; offset++) {
          grid[rowIndex + offset] ||= [];
          for (const column of range) grid[rowIndex + offset][column] = cell;
        }
        index += originalSpan(cell);
      }
    });
    const headers = Array.from({ length: Math.max(0, ...grid.map(row => row.length)) }, (_, index) => grid.map(row => row[index]).filter(cell => cell && (cell.textContent?.trim() || cell.querySelector('input[type="checkbox"], input[type="radio"]'))).at(-1) || grid[0][index]);
    for (const row of Array.from(table.tHead?.rows || []).filter(row => row.getAttribute('aria-hidden') === 'true')) {
      let index = 0;
      for (const cell of Array.from(row.cells)) {
        headerRanges.set(cell, Array.from({ length: originalSpan(cell) }, (_, offset) => index + offset));
        index += originalSpan(cell);
      }
    }
    const setCompactColumn = (cell: HTMLTableCellElement, range: number[]) => {
      const compact = range.length === 1 && compactTableColumn(headers[range[0]]?.textContent || '');
      if (compact) cell.dataset.compactColumn = compact;
      else delete cell.dataset.compactColumn;
    };
    for (const [cell, range] of headerRanges) {
      setCompactColumn(cell, range);
      if (range.length === 1 && isTableActionColumn('', headers[range[0]]?.textContent || '')) cell.dataset.column = 'actions';
      else if (cell.dataset.column === 'actions') delete cell.dataset.column;
    }
    const enabled = headers.length > 0 && !table.querySelector('tbody input:not([type="checkbox"]):not([type="radio"]), tbody select, tbody textarea');
    setColumnViews(enabled);
    const primary = new Set(primaryTableColumns(headers.map((cell, index) => ({ key: cell.querySelector('input[type="checkbox"], input[type="radio"]') ? 'selection' : String(index), title: cell.textContent?.trim() || '', index })), primaryColumns?.map(String)).map(column => column.index));
    // Measure before changing visibility so the browser can batch layout work.
    const width = enabled && !allColumns ? 640 : Math.max(minimumWidth.current, headers.reduce((sum, cell) => sum + (tablePixels(getComputedStyle(cell).minWidth) || 135), 0));
    const applyColumns = (cell: HTMLTableCellElement, range: number[]) => {
      const count = range.filter(index => primary.has(index)).length;
      const hidden = enabled && !allColumns && count === 0;
      const span = enabled && !allColumns && count > 0 ? count : originalSpan(cell);
      if (cell.hidden !== hidden) cell.hidden = hidden;
      if (cell.colSpan !== span) cell.colSpan = span;
      spans.current.get(cell)!.applied = cell.colSpan;
    };
    for (const [cell, range] of headerRanges) applyColumns(cell, range);
    setPreferredWidth(width);
    setHeaderControls(!!table.tHead?.querySelector('button, input, select, a'));
    for (const body of Array.from(table.tBodies)) {
      const occupied: number[] = [];
      for (const row of Array.from(body.rows)) {
        if (!row.classList.contains('data-table-row')) row.classList.add('data-table-row');
        occupied.forEach((value, index) => { occupied[index] = Math.max(0, value - 1); });
        let index = 0;
        for (const cell of Array.from(row.cells)) {
          while (occupied[index]) index++;
          const span = originalSpan(cell);
          const label = headers.slice(index, index + span).map(header => header.textContent?.trim() || '').filter(Boolean).join(' / ');
          const cellLabel = row.cells.length === 1 && span > 1 ? '' : label;
          if (cell.dataset.label !== cellLabel) cell.dataset.label = cellLabel;
          const normalized = label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd');
          const column = isTableActionColumn('', cellLabel) ? 'actions' : /^user(?: nhap)?$/.test(normalized) ? 'user' : String(index);
          if (cell.dataset.column !== column) cell.dataset.column = column;
          for (let offset = 0; offset < span; offset++) occupied[index + offset] = cell.rowSpan;
          const range = Array.from({ length: span }, (_, offset) => index + offset);
          setCompactColumn(cell, range);
          applyColumns(cell, range);
          index += span;
        }
      }
    }
  }, [displayChildren, className, allColumns, primaryColumns]);
  useLayoutEffect(() => {
    const table = tableRef.current;
    if (!table) return;
    // Entry forms keep every input mounted and visible for native validation.
    const enabled = paginate && !table.querySelector('tbody input:not([type="checkbox"]):not([type="radio"]), tbody select, tbody textarea');
    setCanPaginate(enabled);
    const groups: HTMLTableRowElement[][] = [];
    for (const body of Array.from(table.tBodies)) {
      let remaining = 0;
      for (const row of Array.from(body.rows)) {
        if (row.getAttribute('aria-hidden') === 'true' || !remaining && row.cells.length === 1 && (spans.current.get(row.cells[0])?.original || row.cells[0].colSpan) > 1) continue;
        if (!remaining) groups.push([]);
        groups[groups.length - 1].push(row);
        remaining = Math.max(remaining, ...Array.from(row.cells).map(cell => cell.rowSpan)) - 1;
      }
    }
    setTotalRows(groups.length);
    const active = Math.max(1, Math.min(page, Math.ceil(groups.length / pageSize) || 1));
    if (active !== page) setPage(active);
    groups.forEach((group, index) => group.forEach(row => {
      const hidden = enabled && (index < (active - 1) * pageSize || index >= active * pageSize);
      if (row.hidden !== hidden) row.hidden = hidden;
    }));
  }, [displayChildren, paginate, page, pageSize]);
  const totalPages = Math.ceil(totalRows / pageSize) || 1;
  useEffect(() => { onPaginationChange?.({ page, pageSize, total: totalRows }); }, [page, pageSize, totalRows, onPaginationChange]);
  return <div ref={containerRef} className="data-table data-plain-table w-full min-w-0 max-w-full" data-layout={stacked ? 'stacked' : 'table'} data-view={columnViews && !allColumns ? 'primary' : 'all'} data-column-views={columnViews} data-header-controls={headerControls}>
    {columnViews && showColumnTabs && <div className="data-table-toolbar flex flex-wrap items-center justify-end gap-2 border-b border-slate-200/80 bg-white px-3 py-2 sm:px-4"><TableColumnTabs all={allColumns} onChange={setAllColumns} />{sortable && <TableSortToggle direction={sortDirection} onChange={direction => { setLocalSortDirection(direction); setPage(1); onSortDirectionChange?.(direction); }} />}</div>}
    <div role="tabpanel" aria-label={allColumns ? 'Hiện tất cả' : 'Cột chính'} className="data-table-scroll max-w-full overflow-x-auto"><table ref={tableRef} {...props} className={`data-table-grid ${className || ''}`} role={props.role || 'table'}>{displayChildren}</table></div>
    {canPaginate && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
      <span>{totalRows ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, totalRows)} / {totalRows} bản ghi</span>
      <PageSizeSelect value={pageSize} onChange={size => { setPageSize(size); setPage(1); }} />
      <div className="flex items-center gap-2"><button type="button" disabled={page <= 1} onClick={() => setPage(value => value - 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 disabled:opacity-40">Trang trước</button><span>Trang {page}/{totalPages}</span><button type="button" disabled={page >= totalPages} onClick={() => setPage(value => value + 1)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 disabled:opacity-40">Trang sau</button></div>
    </div>}
  </div>;
};
