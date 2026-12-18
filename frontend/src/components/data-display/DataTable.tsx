import { SelectText } from '../common/SelectText';
import React, { useEffect, useRef, useState, useMemo } from 'react';
import { Search, ChevronLeft, ChevronRight, ArrowUpDown, Download, Filter } from 'lucide-react';
import { Button } from '../common/Button';
import { AdvanceExcelExport, ExcelExportButton } from '../common/ExcelExportButton';
import { useFilterStore } from '../../store/useFilterStore';
import { useAppStore } from '../../store/useAppStore';
import { canUsePath, usePermissions } from '../../store/usePermissions';

import { SearchableSelect } from '../common/SearchableSelect';
import { filterItems } from '../../utils/filterUtils';
import { useTableLayout } from './useTableLayout';
import { DEFAULT_PAGE_SIZE, PageSizeSelect } from './PageSizeSelect';
import { TableColumnTabs } from './TableColumnTabs';
import { SortDirection, TableSortToggle } from './TableSortToggle';
import { compactTableColumn, isTableActionColumn, pinnedTableColumn, primaryTableColumns } from './tableColumns';
import { TableActionCell } from './TableActionCell';
import { ListToolbar } from '../filters/ListToolbar';

const titleText = (title: React.ReactNode): string => React.Children.toArray(title).map(node =>
  React.isValidElement<{ children?: React.ReactNode }>(node) ? titleText(node.props.children) : typeof node === 'string' || typeof node === 'number' ? String(node) : ''
).join('');

export interface Column<T> {
  key: string;
  title: React.ReactNode;
  render?: (row: T) => React.ReactNode;
  primaryRender?: (row: T) => React.ReactNode;
  sortable?: boolean;
  align?: 'left' | 'center' | 'right';
  width?: string;
  minWidth?: string;
  className?: string;
  filterElement?: React.ReactNode;
}

export interface CatalogFilterField<T> { key: string; label: string; value?: (row: T) => unknown; text?: boolean; filter?: boolean }

export interface DataTableProps<T> {
  catalogFields?: CatalogFilterField<T>[];
  defaultShowFilters?: boolean;
  filterControls?: React.ReactNode;
  filterSearch?: React.ReactNode;
  filterSearchTerm?: string;
  filterCount?: number;
  columns: Column<T>[];
  renderColumnHeader?: (column: Column<T>, rows: T[]) => React.ReactNode;
  primaryColumns?: string[];
  defaultAllColumns?: boolean;
  data: T[];
  rowKey?: (row: T) => string | number;
  rowClassName?: (row: T) => string;
  searchPlaceholder?: string;
  filterSearchLabel?: string;
  searchKeys?: (keyof T)[];
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  pageSize?: number;
  onPageSizeChange?: (size: number) => void;
  onRowClick?: (row: T) => void;
  isLoading?: boolean;
  showSearch?: boolean;
  showExport?: boolean;
  onExport?: (rows: T[], advance: AdvanceExcelExport) => void | Promise<void>;
  exportHasDownloadStep?: boolean;
  onFilteredDataChange?: (rows: T[], filters: { searchTerm: string; fieldFilters: Record<string, string> }) => void;
  onVisibleDataChange?: (rows: T[]) => void;
  filterSummaryContent?: React.ReactNode;
  renderAfterFilters?: (rows: T[]) => React.ReactNode;
  rowFilter?: (row: T) => boolean;
  onResetFilters?: () => void;
  exportLabel?: string;
  showPagination?: boolean;
  useGlobalFilters?: boolean;
  serverSide?: boolean;
  controlledPage?: number;
  totalItems?: number;
  onPageChange?: (page: number) => void;
  sortDirection?: SortDirection;
  onSortDirectionChange?: (direction: SortDirection) => void;
  minWidth?: string | number;
  compact?: boolean;
  tableClassName?: string;
  clampCellText?: boolean;
}

export function DataTable<T extends Record<string, any>>({
  columns: suppliedColumns,
  renderColumnHeader,
  primaryColumns,
  defaultAllColumns = false,
  data,
  rowKey,
  rowClassName,
  catalogFields,
  defaultShowFilters = false,
  filterControls,
  filterSearch,
  filterSearchTerm = '',
  filterCount = 0,
  searchPlaceholder = 'Tìm kiếm dữ liệu...',
  filterSearchLabel = 'Tìm kiếm nhanh danh mục',
  searchKeys,
  title,
  subtitle,
  actions,
  pageSize: controlledPageSize,
  onPageSizeChange,
  onRowClick,
  isLoading = false,
  showSearch = true,
  showExport = true,
  onExport,
  exportHasDownloadStep,
  onFilteredDataChange,
  onVisibleDataChange,
  filterSummaryContent,
  renderAfterFilters,
  rowFilter,
  onResetFilters,
  exportLabel = 'Xuất file',
  showPagination = true,
  useGlobalFilters = true,
  serverSide = false,
  controlledPage,
  totalItems,
  onPageChange,
  sortDirection: controlledSortDirection,
  onSortDirectionChange,
  minWidth,
  compact = false,
  tableClassName,
  clampCellText = false,
}: DataTableProps<T>) {
  const [localPageSize, setLocalPageSize] = useState(controlledPageSize ?? DEFAULT_PAGE_SIZE);
  useEffect(() => { setLocalPageSize(controlledPageSize ?? DEFAULT_PAGE_SIZE); }, [controlledPageSize]);
  const pageSize = onPageSizeChange ? controlledPageSize ?? localPageSize : localPageSize;
  const containerRef = useRef<HTMLDivElement>(null);
  const columns = useMemo<Column<T>[]>(() => suppliedColumns.map(column =>
    isTableActionColumn(column.key, titleText(column.title)) ? { ...column, title: 'Tác vụ', align: 'center' } : column,
  ), [suppliedColumns]);
  const [allColumns, setAllColumns] = useState(defaultAllColumns);
  const primaryKeys = primaryTableColumns(columns.map(column => ({ key: column.key, title: titleText(column.title) })), primaryColumns).map(column => column.key);
  const visibleColumns = allColumns ? columns : columns.filter(column => primaryKeys.includes(column.key));
  const stacked = useTableLayout(containerRef, 640);
  const columnStyle = (column: Column<T>) => allColumns ? { width: column.width, minWidth: column.minWidth } : { width: pinnedTableColumn(column.key, titleText(column.title)) ? column.width : 'auto', minWidth: 0 };
  const [searchTerm, setSearchTerm] = useState('');
  const [fieldFilters, setFieldFilters] = useState<Record<string, string>>({});
  const advancedFields = useMemo(() => catalogFields?.filter(field => field.filter !== false) ?? ((showSearch || filterSearch) && !serverSide ? columns
    .filter(column => !column.filterElement && !isTableActionColumn(column.key, titleText(column.title)) &&
      (data.length ? data.some(row => ['string', 'number'].includes(typeof row[column.key])) : !column.render || searchKeys?.includes(column.key as keyof T)))
    .map(column => ({ key: column.key, label: titleText(column.title), text: true })) : []), [catalogFields, columns, data, searchKeys, showSearch, filterSearch, serverSide]);
  const normalize = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase('vi');
  const fieldValues = (row: T, field: CatalogFilterField<T>) => { const value = field.value ? field.value(row) : row[field.key]; return (Array.isArray(value) ? value : [value ?? '']).map(String); };
  const fieldValue = (row: T, field: CatalogFilterField<T>) => fieldValues(row, field).join(', ');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [localSortDirection, setLocalSortDirection] = useState<SortDirection>('asc');
  const sortDirection = controlledSortDirection ?? localSortDirection;
  const [currentPage, setCurrentPage] = useState(1);

  const globalSearchTerm = useFilterStore((state) => state.searchTerm);
  const selectedStatus = useFilterStore((state) => state.selectedStatus);
  const dateRange = useFilterStore((state) => state.dateRange);
  const permissionAccess=usePermissions(s=>s.access);

  const matchesFields = (row: T) => advancedFields.every((field) => {
    const selected = fieldFilters[field.key];
    return !selected || (field.text ? normalize(fieldValue(row, field)).includes(normalize(selected.trim())) : fieldValues(row, field).includes(selected));
  });
  const matchingData = useMemo(() => {
    if (serverSide) return data;
    if (catalogFields) return data.filter((row) => {
      const values = catalogFields.map((field) => fieldValue(row, field));
      const searchable = [...values, ...(searchKeys || []).map(key => row[key])];
      return (!searchTerm || normalize(searchable.join(' ')).includes(normalize(searchTerm.trim()))) && matchesFields(row);
    });
    const activeSearch = searchTerm || (useGlobalFilters ? globalSearchTerm : '');
    return filterItems(data, {
      searchTerm: activeSearch,
      selectedKLH: 'ALL',
      selectedStatus: useGlobalFilters ? selectedStatus : 'ALL',
      dateRange: useGlobalFilters ? dateRange : undefined,
      searchKeys: searchKeys as string[],
    }).filter(matchesFields);
  }, [catalogFields, advancedFields, fieldFilters, data, searchTerm, globalSearchTerm, selectedStatus, dateRange, searchKeys, useGlobalFilters, serverSide]);
  const filteredData = useMemo(() => !serverSide && rowFilter ? matchingData.filter(rowFilter) : matchingData,
    [matchingData, rowFilter, serverSide]);
  useEffect(() => { setCurrentPage(1); }, [rowFilter]);

  // Sort data
  const sortedData = useMemo(() => {
    if (serverSide) return filteredData;
    if (!sortKey) return sortDirection === 'asc' ? filteredData : [...filteredData].reverse();
    return [...filteredData].sort((a, b) => {
      const valA = a[sortKey];
      const valB = b[sortKey];
      if (valA === valB) return 0;
      if (valA === null || valA === undefined) return 1;
      if (valB === null || valB === undefined) return -1;
      
      const comparison = valA > valB ? 1 : -1;
      return sortDirection === 'asc' ? comparison : -comparison;
    });
  }, [filteredData, sortKey, sortDirection, serverSide]);

  useEffect(() => { onFilteredDataChange?.(sortedData, { searchTerm, fieldFilters }); }, [sortedData, searchTerm, fieldFilters, onFilteredDataChange]);

  // Pagination
  const rawPage = controlledPage ?? currentPage;
  const resolvedTotal = serverSide ? (totalItems ?? data.length) : sortedData.length;
  const totalPages = Math.ceil(resolvedTotal / pageSize) || 1;
  const activePage = (isLoading && controlledPage) ? controlledPage : Math.max(1, Math.min(rawPage, totalPages));

  useEffect(() => {
    if (!isLoading && resolvedTotal > 0) {
      setCurrentPage((page) => Math.min(page, totalPages));
    }
  }, [totalPages, isLoading, resolvedTotal]);

  const paginatedData = useMemo(() => {
    const start = (activePage - 1) * pageSize;
    if (serverSide || !showPagination) return sortedData;
    return sortedData.slice(start, start + pageSize);
  }, [sortedData, activePage, pageSize, serverSide, showPagination]);
  useEffect(() => { onVisibleDataChange?.(paginatedData); }, [paginatedData, onVisibleDataChange]);

  const changePage = (page: number) => {
    const next = Math.max(1, Math.min(page, totalPages));
    if (onPageChange) onPageChange(next);
    else setCurrentPage(next);
  };
  useEffect(() => {
    const resetScope = (event: Event) => {
      if (!(event as CustomEvent).detail?.scopeChanged) return;
      setCurrentPage(1); onPageChange?.(1);
    };
    window.addEventListener('thaco_refresh_current_page', resetScope);
    return () => window.removeEventListener('thaco_refresh_current_page', resetScope);
  }, [onPageChange]);

  // Compute page numbers list: 1 2 3 ... totalPages
  const pageNumbers = useMemo(() => {
    if (totalPages <= 7) {
      return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    if (activePage <= 4) {
      return [1, 2, 3, 4, 5, '...', totalPages];
    }
    if (activePage >= totalPages - 3) {
      return [1, '...', totalPages - 4, totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
    }
    return [1, '...', activePage - 1, activePage, activePage + 1, '...', totalPages];
  }, [activePage, totalPages]);

  const setSortDirection = (direction: SortDirection) => {
    setLocalSortDirection(direction);
    setCurrentPage(1);
    onPageChange?.(1);
    onSortDirectionChange?.(direction);
  };
  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortKey(key);
      setSortDirection('asc');
    }
  };

  const handleExportCSV = () => {
    if (!sortedData.length) return;
    const exportColumns = catalogFields ? catalogFields.map((field) => ({ key: field.key, title: field.label, field })) : columns.map((column) => ({ ...column, field: undefined }));
    const headers = exportColumns.map(c => `"${c.title}"`).join(',');
    const rows = sortedData.map(row => 
      exportColumns.map(c => `"${String(c.field ? fieldValue(row, c.field) : row[c.key] ?? '').replace(/"/g, '""')}"`).join(',')
    );
    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers, ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `xuat-du-lieu-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };
  const fieldFilterCount = Object.values(fieldFilters).filter(value => value.trim()).length;
  const canClearFilters = filterCount + fieldFilterCount > 0 || !!(filterSearchTerm.trim() || searchTerm.trim());
  const exportAllowed = showExport && (!permissionAccess?.groupId || canUsePath(window.location.pathname, 'export'));
  const hasColumnFilters = useMemo(
    () => columns.some((c) => c.filterElement !== undefined && c.filterElement !== null),
    [columns]
  );

  return (
    <div className="data-table w-full min-w-0 max-w-full bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden" data-layout={stacked ? 'stacked' : 'table'} data-view={allColumns ? 'all' : 'primary'}>
      {(filterSearch || filterControls || showSearch || catalogFields || exportAllowed || actions || canClearFilters) && <ListToolbar
        className="data-table-filters min-w-0 space-y-3 border-b border-slate-200 px-3 py-3 sm:px-4"
        defaultExpanded={defaultShowFilters}
        activeCount={filterCount + fieldFilterCount}
        search={filterSearch || ((showSearch || catalogFields) && <label className="relative block min-w-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
          <input aria-label={catalogFields ? filterSearchLabel : searchPlaceholder} type="text" value={searchTerm}
            placeholder={catalogFields && searchPlaceholder === "Tìm kiếm dữ liệu..." ? "Tìm kiếm nhanh theo thông tin danh mục…" : searchPlaceholder}
            onChange={event => { setSearchTerm(event.target.value); setCurrentPage(1); }}
            className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-100" />
        </label>)}
        filters={(filterControls || advancedFields.length > 0) && <>
          {filterControls}
          {advancedFields.map(field => {
            const options = field.text ? [] : [...new Set(data.flatMap(row => fieldValues(row, field)).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
            const select = (value: string) => { setFieldFilters(previous => ({ ...previous, [field.key]: value })); setCurrentPage(1); };
            return <div key={field.key} className="min-w-0"><label className="mb-2 block text-xs font-semibold text-slate-500">{field.label}</label>{field.text
              ? <input aria-label={"Lọc " + field.label} placeholder={"Nhập " + field.label.toLocaleLowerCase("vi")} value={fieldFilters[field.key] || ""} onChange={event => select(event.target.value)} className="h-10 w-full min-w-0 rounded-xl border border-slate-200 px-3 text-xs" />
              : <SearchableSelect placeholder={"Tất cả " + field.label.toLocaleLowerCase("vi") + " (" + options.length + ")"} ariaLabel={"Lọc " + field.label} heightClass="h-10" bgClass="bg-white" value={fieldFilters[field.key] || ""} emptyValue="" emptyOptionLabel={"Tất cả " + field.label.toLocaleLowerCase("vi") + " (" + options.length + ")"} options={options.map(value => ({ value, label: value }))} onChange={select} />}</div>;
          })}
        </>}
        actions={(exportAllowed || actions || canClearFilters) && <>
          {canClearFilters &&
            <Button type="button" size="sm" variant="outline" onClick={() => { setSearchTerm(''); setFieldFilters({}); setCurrentPage(1); onResetFilters?.(); }}>Xóa bộ lọc</Button>}
          {actions}
          {exportAllowed && (onExport
            ? <ExcelExportButton variant="outline" size="sm" hasDownloadStep={exportHasDownloadStep} onExport={advance => onExport(sortedData, advance)}>{exportLabel}</ExcelExportButton>
            : <Button variant="outline" size="sm" icon={<Download className="h-4 w-4" />} onClick={handleExportCSV}>{exportLabel}</Button>)}
        </>}
      >
        {catalogFields && (filterSummaryContent || filteredData.length !== data.length) && <div className="data-table-filter-summary flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          {filterSummaryContent}
          {filteredData.length !== data.length && <span>Hiển thị {filteredData.length.toLocaleString("vi-VN")} / {data.length.toLocaleString("vi-VN")} bản ghi</span>}
        </div>}
      </ListToolbar>}
      {renderAfterFilters?.(matchingData)}
      {columns.length > 0 && <div className="data-table-toolbar flex flex-wrap items-center justify-end gap-2 border-b border-slate-200/80 px-3 py-2 sm:px-4">
        <TableColumnTabs all={allColumns} onChange={setAllColumns} />
        <TableSortToggle direction={sortDirection} onChange={setSortDirection} disabled={isLoading} />
      </div>}
      {/* Table Content */}
      {stacked && columns.some(column => column.sortable) && <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3 text-xs"><label>Sắp xếp <SelectText aria-label="Sắp xếp bảng" value={sortKey || ''} onChange={value => { setSortKey(value || null); setSortDirection('asc'); }} className="ml-2 max-w-full rounded-lg border border-slate-200 p-2"><option value="">Theo danh sách</option>{columns.filter(column => column.sortable).map(column => <option key={column.key} value={column.key}>{titleText(column.title) || column.key}</option>)}</SelectText></label></div>}
      {stacked && hasColumnFilters && <div className="grid gap-3 border-b border-slate-200 p-3 sm:grid-cols-2">{columns.filter(column => column.filterElement).map(column => <div key={column.key}><p className="mb-1 text-xs font-semibold text-slate-500">{titleText(column.title)}</p>{column.filterElement}</div>)}</div>}
      <div ref={containerRef} role="tabpanel" aria-label={allColumns ? 'Hiện tất cả' : 'Cột chính'} className="data-table-content max-w-full" id="dispatch-table-container">
        <table
          className={`data-table-grid w-full text-left text-xs min-w-full ${compact ? 'table-fixed' : ''} ${tableClassName || ''}`}
          style={{ minWidth: allColumns && !stacked && minWidth ? (typeof minWidth === 'number' ? `${minWidth}px` : minWidth) : undefined }}
        >
          {(title || subtitle) && <caption className="sr-only">{[title, subtitle].filter(Boolean).join(' · ')}</caption>}
          <thead className="bg-slate-50/75 border-b border-slate-200/80 text-slate-600 font-bold uppercase tracking-wider text-[10px]">
            <tr>
              <th data-compact-column="rowNumber" className={`${compact ? 'py-1.5' : 'py-2'} whitespace-nowrap text-center`}>
                STT
              </th>
              {columns.map((col) => (
                <th
                  key={col.key}
                  data-column={isTableActionColumn(col.key, titleText(col.title)) ? 'actions' : col.key}
                  data-compact-column={compactTableColumn(titleText(col.title))}
                  hidden={!allColumns && !primaryKeys.includes(col.key)}
                  className={`${compact ? 'py-1.5 px-1 sm:px-1.5' : 'py-2 px-2'} text-center ${col.sortable ? 'cursor-pointer hover:text-slate-900 select-none' : ''} ${col.className || ''}`}
                  style={columnStyle(col)}
                  onClick={() => col.sortable && handleSort(col.key)}
                >
                  <div className="inline-flex max-w-full items-center justify-center gap-1 text-center">
                    <span title={titleText(col.title)} className="table-cell-value min-w-0 leading-tight">{renderColumnHeader ? renderColumnHeader(col, paginatedData) : col.title}</span>
                    {col.sortable && (
                      <ArrowUpDown className={`w-3 h-3 shrink-0 ${sortKey === col.key ? 'text-primary' : 'text-slate-300'}`} />
                    )}
                  </div>
                </th>
              ))}
            </tr>
            {hasColumnFilters && !stacked && (
              <tr className="bg-slate-100/90 border-t border-slate-200/80 text-slate-700 font-normal">
                <th className={`${compact ? 'py-1 px-0.5' : 'py-1.5 px-1.5'} text-center font-normal`} data-compact-column="rowNumber">
                  <Filter className="w-3 h-3 text-slate-400 mx-auto" />
                </th>
                {columns.map((col) => (
                  <th key={`filter-${col.key}`} data-compact-column={compactTableColumn(titleText(col.title))} hidden={!allColumns && !primaryKeys.includes(col.key)} className={`${compact ? 'py-1 px-1 sm:px-1.5' : 'py-1.5 px-2'} font-normal ${col.className || ''}`} style={columnStyle(col)}>
                    {col.filterElement || null}
                  </th>
                ))}
              </tr>
            )}
          </thead>
          <tbody className="divide-y divide-slate-100">
            {isLoading ? (
              <tr>
                <td colSpan={visibleColumns.length + 1} className="py-10 text-center text-slate-400">
                  <div className="inline-flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                    <span>Đang tải dữ liệu...</span>
                  </div>
                </td>
              </tr>
            ) : paginatedData.length === 0 ? (
              <tr>
                <td colSpan={visibleColumns.length + 1} className="py-10 text-center text-slate-400">
                  Không có bản ghi phù hợp
                </td>
              </tr>
            ) : (
              paginatedData.map((row, idx) => (
                <tr
                  key={rowKey?.(row) ?? (row.id || idx)}
                  id={row.id ? `datatable-row-${row.id}` : undefined}
                  data-order-id={row.id || undefined}
                  data-order-code={row.code || undefined}
                  onClick={event => { if (onRowClick && !(event.target as Element).closest('button, a, input, select, textarea, label, [role="button"]')) onRowClick(row); }}
                  className={`data-table-row hover:bg-slate-50/70 transition-colors ${onRowClick ? 'cursor-pointer' : ''} ${rowClassName?.(row) || ''}`}
                >
                  <td data-column="rowNumber" data-compact-column="rowNumber" className={`${compact ? 'py-1.5 px-0.5 text-[11px]' : 'py-2 px-1.5 text-xs'} text-center text-slate-400 font-medium whitespace-nowrap`}>
                    {stacked && <span className="data-table-label">STT</span>}
                    {sortDirection === 'desc' ? resolvedTotal - (activePage - 1) * pageSize - idx : (activePage - 1) * pageSize + idx + 1}
                  </td>
                  {columns.map(col => {
                    const title = titleText(col.title);
                    const actions = isTableActionColumn(col.key, title);
                    const content = !allColumns && col.primaryRender ? col.primaryRender(row) : col.render ? col.render(row) : row[col.key] ?? '—';
                    const limitText = clampCellText && !['user', 'status'].includes(col.key);
                    const plainText = typeof content === 'string' || typeof content === 'number';
                    return (
                      <td
                        key={col.key}
                        hidden={!allColumns && !primaryKeys.includes(col.key)}
                        data-column={actions ? 'actions' : col.key}
                        data-compact-column={compactTableColumn(title)}
                        className={`${compact ? 'py-1.5 px-1 sm:px-1.5' : 'py-2 px-2'} text-slate-800 ${col.align === 'left' ? 'text-left' : col.align === 'right' ? 'text-right' : 'text-center'} ${col.className || ''}`}
                        style={stacked ? undefined : columnStyle(col)}
                      >
                        {stacked && <span className="data-table-label">{title}</span>}
                        {actions ? <TableActionCell>{content}</TableActionCell> : limitText || plainText
                          ? <div className={limitText ? 'table-cell-text' : 'table-cell-value'} title={titleText(content)}>{content}</div> : content}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      {showPagination && (
        <div className="data-table-pagination p-3 border-t border-slate-200/80 bg-slate-50/70 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
          <div className="font-medium">
            <span className="font-bold text-slate-900">{paginatedData.length > 0 ? (activePage - 1) * pageSize + 1 : 0}</span>–<span className="font-bold text-slate-900">{Math.min((activePage - 1) * pageSize + paginatedData.length, resolvedTotal)}</span> /{' '}
            <span className="font-bold text-slate-900">{resolvedTotal}</span> bản ghi
          </div>

          <PageSizeSelect value={pageSize} disabled={isLoading} onChange={size => {
            setLocalPageSize(size);
            setCurrentPage(1);
            if (onPageSizeChange) onPageSizeChange(size);
            else onPageChange?.(1);
          }} />
          <div className="flex items-center gap-1.5 flex-wrap">
            {/* Nút Về Trang Trước */}
            <button
              onClick={() => changePage(activePage - 1)}
              disabled={activePage === 1}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-2xs hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              aria-label="Trang trước" title="Trang trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {/* Các nút số trang: 1 2 3 ... 15 */}
            {pageNumbers.map((page, index) => {
              if (page === '...') {
                return (
                  <span key={`ellipsis-${index}`} className="px-1 text-slate-400 font-bold select-none">
                    ...
                  </span>
                );
              }
              const pageNum = Number(page);
              const isActive = pageNum === activePage;
              return (
                <button
                  key={`page-${pageNum}`}
                  onClick={() => changePage(pageNum)}
                  className={`inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg px-2 text-xs font-mono font-bold transition-all ${
                    isActive
                      ? 'bg-[#1B4D20] text-white shadow-sm ring-1 ring-[#1B4D20]'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  {pageNum}
                </button>
              );
            })}

            {/* Nút Trang Sau */}
            <button
              onClick={() => changePage(activePage + 1)}
              disabled={activePage === totalPages}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-2xs hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              aria-label="Trang sau" title="Trang sau"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {/* Nút Trang Cuối */}
            {activePage < totalPages && totalPages > 5 && (
              <button
                onClick={() => changePage(totalPages)}
                className="ml-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 hover:text-[#1B4D20] transition-colors"
                title="Đến trang cuối cùng"
              >
                Trang cuối ({totalPages})
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
