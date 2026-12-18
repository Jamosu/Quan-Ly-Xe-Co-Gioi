import { ListToolbar } from '../../components/filters/ListToolbar';
import { useDeferredValue, useEffect, useRef, useState } from 'react';
import { ArrowRightLeft, ClipboardList, History, KeyRound, Search, Truck } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { ALLOCATION_STAGES, type AllocationRecord } from '../../api/allocationWorkflowApi';
import { BORROWING_STAGES, fleetBorrowingsApi, type FleetBorrowing } from '../../api/fleetBorrowingsApi';
import { TRANSFER_ACTIONS, TRANSFER_STAGES } from '../../api/fleetTransfersApi';
import { enterpriseHistoryApi, type EnterpriseHistoryKind, type EnterpriseHistoryQuery, type EnterpriseHistoryResult, type EnterpriseHistoryRow, type EnterpriseTransferDetail } from '../../api/enterpriseHistoryApi';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { TableRowActions } from '../../components/common/TableRowActions';
import { DataTable, type Column } from '../../components/data-display/DataTable';
import { AllocationWorkspace } from '../../components/fleet/AllocationWorkspace';
import { BorrowingConfirmation } from '../../components/fleet/BorrowingConfirmation';
import { FleetDocuments } from '../../components/fleet/FleetDocuments';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';

const formatDate = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const formatTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const numbers = new Intl.NumberFormat('vi-VN');
const displayDate = (value?: string | null, withTime = false) =>
  value && Number.isFinite(Date.parse(value)) ? (withTime ? formatTime : formatDate).format(new Date(value)) : '—';
const borrowEnd = (value?: string | null) => value && Number.isFinite(Date.parse(value))
  ? formatDate.format(new Date(Date.parse(value) - 1)) : '—';
const labels = { ALLOCATION: 'Phân xe', TRANSFER: 'Điều chuyển', BORROWING: 'Mượn xe', ADMIN_BASELINE: 'Biên bản mặc định' };
const filters = [
  { key: 'ALL', label: 'Tất cả', icon: ClipboardList, color: 'bg-slate-100 text-slate-700', border: 'border-slate-300', valueColor: 'text-slate-900' },
  { key: 'ALLOCATION', label: labels.ALLOCATION, icon: Truck, color: 'bg-emerald-50 text-emerald-700', border: 'border-emerald-500', valueColor: 'text-emerald-800' },
  { key: 'TRANSFER', label: labels.TRANSFER, icon: ArrowRightLeft, color: 'bg-sky-50 text-sky-700', border: 'border-sky-400', valueColor: 'text-sky-800' },
  { key: 'ADMIN_BASELINE', label: labels.ADMIN_BASELINE, icon: History, color: 'bg-slate-100 text-slate-700', border: 'border-slate-300', valueColor: 'text-slate-900' },
  { key: 'BORROWING', label: labels.BORROWING, icon: KeyRound, color: 'bg-amber-50 text-amber-700', border: 'border-amber-400', valueColor: 'text-amber-800' },
] as const;
const transferStages = { ...TRANSFER_STAGES, ...ALLOCATION_STAGES };
const stageOptions = Object.entries({
  ...transferStages, ...BORROWING_STAGES,
  HANDED_OVER: 'Đã bàn giao · Chờ tiếp nhận',
  COMPLETED: 'Đã tiếp nhận / Đã đóng phiếu',
});
const primaryColumns = ['createdAt', 'code', 'assetCode', 'fromUnitName', 'toUnitName', 'stage', 'actions'];
const fieldStyle = 'min-h-11 w-full min-w-0 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100';
const emptyFields = { search: '', unit: '', stage: '', from: '', to: '' };
const operationLabel = (row: EnterpriseHistoryRow) => row.operation === 'RECALL' ? 'Thu hồi' : labels[row.kind];
const stageLabel = (row: EnterpriseHistoryRow) =>
  row.operation === 'ADMIN_BASELINE' ? 'Nháp ban đầu' : (row.source === 'borrowing' ? BORROWING_STAGES : row.workflowVersion === 1 ? ALLOCATION_STAGES : TRANSFER_STAGES)[row.stage] || row.stage;
const sourceUnit = (row: EnterpriseHistoryRow) => row.fromUnitName || (row.kind === 'ALLOCATION' ? 'Chưa phân bổ' : '—');
const targetUnit = (row: EnterpriseHistoryRow) => row.toUnitName || (row.operation === 'RECALL' ? 'Chưa phân bổ' : '—');
const numericId = (value: string | null) => /^\d+$/.test(value || '') && Number(value) > 0 && Number(value) <= 2147483647 ? Number(value) : undefined;

type HistoryDetail = { source: 'transfer'; payload: EnterpriseTransferDetail } | { source: 'borrowing'; record: FleetBorrowing };

function downloadHistory(rows: EnterpriseHistoryRow[]) {
  const headings = ['Ngày lập', 'Mã phiếu', 'Nghiệp vụ', 'Mã xe/MMTB', 'Tên xe/MMTB', 'Biển số', 'Đơn vị giao', 'Đơn vị nhận', 'Trạng thái', 'Ngày giao / Mượn từ', 'Mượn đến', 'Xác nhận nhận', 'Trả xe', 'Người lập', 'Căn cứ / Mục đích'];
  const escape = (value: string) => '"' + (/^\s*[=+@-]/.test(value) ? "'" : '') + value.replace(/"/g, '""') + '"';
  const records = rows.map(row => [
    displayDate(row.createdAt, true), row.code, operationLabel(row), row.assetCode, row.assetName,
    row.plate || '', sourceUnit(row), targetUnit(row), stageLabel(row), displayDate(row.periodStart),
    borrowEnd(row.periodEnd), displayDate(row.receivedAt, true), displayDate(row.returnedAt, true), row.author, row.note,
  ]);
  const csv = [headings, ...records].map(record => record.map(escape).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'lich-su-xe-theo-xi-nghiep.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function AllocationHistoryPage() {
  const [params, setParams] = useSearchParams();
  const vehicleId = numericId(params.get('vehicleId'));
  const transferId = numericId(params.get('transferId'));
  const borrowingId = numericId(params.get('borrowingId'));
  const accessUser = usePermissions(state => state.userId);
  const showTransfers = usePermissions(() => canUseScreen('allocation') && canUseScreen('menuAllocationHistory'));
  const showBorrowings = usePermissions(() => canUseScreen('borrowing'));
  const complex = useAppStore(state => state.selectedKLH);
  const region = useAppStore(state => state.selectedRegion);
  const headerUnit = useAppStore(state => state.selectedManagementUnit);

  const [fields, setFields] = useState(emptyFields);
  const [kind, setKind] = useState<EnterpriseHistoryKind>();
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(30);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<EnterpriseHistoryResult>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<HistoryDetail>();
  const [detailError, setDetailError] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const exportRequest = useRef<AbortController | null>(null);
  const deferredSearch = useDeferredValue(fields.search);
  const dateError = !!fields.from && !!fields.to && fields.from > fields.to;
  const query: EnterpriseHistoryQuery = {
    kind, sortDirection, page, limit, vehicleId, search: deferredSearch.trim() || undefined,
    unitId: numericId(fields.unit), stage: fields.stage || undefined,
    from: fields.from || undefined, to: fields.to || undefined,
  };
  const queryKey = JSON.stringify(query);

  useEffect(() => {
    const refresh = () => setRevision(value => value + 1);
    window.addEventListener('thaco_refresh_current_page', refresh);
    window.addEventListener('operational-data-updated', refresh);
    return () => {
      window.removeEventListener('thaco_refresh_current_page', refresh);
      window.removeEventListener('operational-data-updated', refresh);
      exportRequest.current?.abort();
    };
  }, []);

  useEffect(() => {
    setPage(1);
    setFields(previous => previous.unit ? { ...previous, unit: '' } : previous);
  }, [complex, region, headerUnit, accessUser]);

  useEffect(() => {
    const controller = new AbortController();
    exportRequest.current?.abort();
    setExportError('');
    setLoading(!dateError);
    setError('');
    if (dateError) {
      setResult(previous => previous && { ...previous, items: [], total: 0, counts: { ALLOCATION: 0, TRANSFER: 0, BORROWING: 0, ADMIN_BASELINE: 0 } });
      return;
    }
    const filters: EnterpriseHistoryQuery = JSON.parse(queryKey);
    void enterpriseHistoryApi.list(filters, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      if (filters.page > 1 && (filters.page - 1) * filters.limit >= data.total) {
        setPage(Math.max(1, Math.ceil(data.total / filters.limit)));
      }
      setResult(data);
    }).catch(() => {
      if (controller.signal.aborted) return;
      setResult(undefined);
      setError('Không tải được lịch sử. Dùng nút Làm mới trên thanh đầu trang để thử lại.');
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [queryKey, dateError, revision, complex, region, headerUnit, accessUser, showTransfers, showBorrowings]);

  useEffect(() => {
    setDetail(undefined);
    setDetailError('');
    if (!transferId && !borrowingId) return;
    if (transferId ? !showTransfers : !showBorrowings) {
      setDetailError('Tài khoản chưa được cấp quyền xem phiếu này.');
      return;
    }
    const controller = new AbortController();
    const request: Promise<HistoryDetail> = transferId
      ? enterpriseHistoryApi.transfer(transferId, controller.signal).then(payload => ({ source: 'transfer', payload }))
      : fleetBorrowingsApi.detail(borrowingId!, controller.signal).then(record => ({ source: 'borrowing', record }));
    void request.then(data => {
      if (!controller.signal.aborted) setDetail(data);
    }).catch(() => {
      if (!controller.signal.aborted) setDetailError('Không tìm thấy phiếu hoặc tài khoản chưa được cấp quyền xem.');
    });
    return () => controller.abort();
  }, [transferId, borrowingId, accessUser, showTransfers, showBorrowings]);

  const updateField = (key: keyof typeof fields, value: string) => {
    setFields(previous => ({ ...previous, [key]: value }));
    setPage(1);
  };
  const clear = () => {
    setFields(emptyFields);
    setKind(undefined);
    setPage(1);
    setParams(previous => { const next = new URLSearchParams(previous); next.delete('vehicleId'); return next; }, { replace: true });
  };
  const openDetail = (row: EnterpriseHistoryRow) => {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      next.delete('transferId');
      next.delete('borrowingId');
      next.set(row.source === 'transfer' ? 'transferId' : 'borrowingId', String(row.recordId));
      return next;
    }, { replace: true });
  };
  const closeDetail = () => {
    setParams(previous => {
      const next = new URLSearchParams(previous);
      next.delete('transferId');
      next.delete('borrowingId');
      return next;
    }, { replace: true });
  };
  const changed = () => setRevision(value => value + 1);
  const exportCsv = async () => {
    if (exporting || loading || error || dateError || !result?.total) return;
    const controller = new AbortController();
    exportRequest.current = controller;
    setExportError('');
    setExporting(true);
    try {
      const rows: EnterpriseHistoryRow[] = [];
      let total = result.total;
      for (let page = 1; (page - 1) * 250 < total; page++) {
        const part = await enterpriseHistoryApi.list({ ...query, page, limit: 250 }, controller.signal);
        rows.push(...part.items);
        total = part.total;
      }
      if (!controller.signal.aborted && rows.length) downloadHistory(rows);
    } catch {
      if (!controller.signal.aborted) setExportError('Không xuất được danh sách lịch sử. Vui lòng thử lại.');
    } finally {
      if (exportRequest.current === controller) {
        exportRequest.current = null;
        setExporting(false);
      }
    }
  };

  const columns: Column<EnterpriseHistoryRow>[] = [
    { key: 'createdAt', title: 'Ngày lập', render: row => displayDate(row.createdAt, true) },
    { key: 'code', title: 'Nghiệp vụ', render: row => <div><b>{operationLabel(row)}</b><p className="text-xs text-slate-500">{row.code}</p></div> },
    { key: 'assetCode', title: 'Xe/MMTB', render: row => <div><b>{row.assetCode}</b><p className="text-xs text-slate-600">{row.assetName}{row.plate && ' · ' + row.plate}</p></div> },
    { key: 'fromUnitName', title: 'Đơn vị giao', render: sourceUnit },
    { key: 'toUnitName', title: 'Đơn vị nhận', render: targetUnit },
    { key: 'periodStart', title: 'Ngày giao / Thời hạn mượn', render: row => displayDate(row.periodStart) + (row.periodEnd ? ' – ' + borrowEnd(row.periodEnd) : '') },
    { key: 'receivedAt', title: 'Xác nhận nhận', render: row => displayDate(row.receivedAt, true) },
    { key: 'returnedAt', title: 'Ngày trả', render: row => displayDate(row.returnedAt, true) },
    { key: 'note', title: 'Căn cứ / Mục đích' },
    { key: 'stage', title: 'Trạng thái', render: row => <Badge variant={row.stage === 'COMPLETED' ? 'green' : ['RETURNED', 'REJECTED', 'DISCREPANCY'].includes(row.stage) ? 'red' : 'blue'}>{stageLabel(row)}</Badge> },
    { key: 'author', title: 'Người lập' },
    { key: 'actions', title: 'Tác vụ', align: 'center', render: row => <TableRowActions onView={() => openDetail(row)} viewTitle={'Xem chi tiết ' + row.code} /> },
  ];
  const totalCount = result ? Object.values(result.counts).reduce((total, count) => total + count, 0) : 0;
  const unitOptions = result?.units.filter(unit => unit.unitType === 'XI_NGHIEP' || String(unit.id) === fields.unit) ?? [];
  const stages = kind === 'BORROWING' || !showTransfers ? Object.entries(BORROWING_STAGES) :
    kind || !showBorrowings ? Object.entries(transferStages) : stageOptions;
  const cards = filters.filter(({ key }) => key === 'ALL' || (key === 'BORROWING' ? showBorrowings : showTransfers));

  return <section className="min-w-0 space-y-3 sm:space-y-4">
    <h1 className="sr-only"><History className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />Lịch sử biến động xe</h1>
    <div role="group" aria-label="Loại biến động xe" className="-mx-0.5 grid grid-flow-col auto-cols-[minmax(8rem,1fr)] gap-2 overflow-x-auto p-0.5 sm:gap-2.5">
      {cards.map(({ key, label, icon: Icon, color, border, valueColor }) => {
        const active = (kind || 'ALL') === key;
        const count = key === 'ALL' ? totalCount : result?.counts[key] || 0;
        return <button type="button" key={key} aria-pressed={active} onClick={() => { setKind(key === 'ALL' ? undefined : key); setPage(1); }}
          className={`flex h-full min-w-0 flex-col justify-between gap-1 rounded-xl border border-b-[3px] px-3 py-2.5 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-emerald-700 ${border} ${active ? 'bg-emerald-50/40 ring-2 ring-emerald-600' : 'bg-white'}`}>
          <div className="flex w-full items-start justify-between gap-2"><span className="text-xs font-semibold text-slate-600">{label}</span><span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${color}`}><Icon className="h-3.5 w-3.5" aria-hidden="true" /></span></div>
          <strong className={`block text-xl font-extrabold leading-tight tabular-nums ${valueColor}`}>{loading || error || dateError ? '—' : numbers.format(count)}</strong>
        </button>;
      })}
    </div>
    <ListToolbar
      search={<label className="min-w-0 space-y-1 text-xs font-semibold text-slate-700"><span>Mã phiếu, mã xe hoặc biển số</span>
          <span className="relative block"><Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400" aria-hidden="true" /><input className={fieldStyle + ' pl-9'} type="search" maxLength={120} value={fields.search} onChange={event => updateField('search', event.target.value)} placeholder="Tìm phiếu hoặc xe/MMTB" /></span>
        </label>}
      filters={<>
        <div className="min-w-0 space-y-1 text-xs font-semibold text-slate-700"><span>Xí nghiệp</span>
          <SearchableSelect ariaLabel="Xí nghiệp" appearance="form" emptyOptionLabel="Tất cả xí nghiệp" className={fieldStyle} value={fields.unit} onChange={value => updateField('unit', value)}
            options={unitOptions.map(unit => ({ value: String(unit.id), label: unit.name }))} />
        </div>
        <div className="min-w-0 space-y-1 text-xs font-semibold text-slate-700"><span>Trạng thái</span>
          <SearchableSelect ariaLabel="Trạng thái" appearance="form" emptyOptionLabel="Tất cả trạng thái" className={fieldStyle} value={fields.stage} onChange={value => updateField('stage', value)}
            options={(fields.stage && !stages.some(([value]) => value === fields.stage) ? [...stages, ...stageOptions.filter(([value]) => value === fields.stage)] : stages).map(([value, label]) => ({ value, label }))} />
        </div>
        <label className="min-w-0 space-y-1 text-xs font-semibold text-slate-700"><span>Ngày lập từ</span><input type="date" className={fieldStyle} value={fields.from} onChange={event => updateField('from', event.target.value)} /></label>
        <label className="min-w-0 space-y-1 text-xs font-semibold text-slate-700"><span>Ngày lập đến</span><input type="date" className={fieldStyle} value={fields.to} onChange={event => updateField('to', event.target.value)} /></label>
        <Button type="button" variant="outline" className="min-h-11" onClick={clear}>Bỏ lọc</Button>
      </>}
      actions={<>
        <Button variant="outline" type="button" disabled={!result?.total || exporting || loading || !!error || dateError} onClick={() => void exportCsv()}>{exporting ? 'Đang xuất…' : 'Xuất CSV'}</Button>
      </>}
    >
      {vehicleId && <p className="mt-2 text-sm text-emerald-800">Đang lọc theo xe từ liên kết hồ sơ.</p>}
        {dateError && <p role="alert" className="mt-2 text-sm text-rose-700">Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.</p>}
    </ListToolbar>
    {(error || exportError) && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{error || exportError}</p>}
    <DataTable title="Danh sách phiếu" primaryColumns={primaryColumns} columns={columns}
      data={loading || error || dateError ? [] : result?.items ?? []} isLoading={loading} serverSide
      controlledPage={page} onPageChange={setPage} totalItems={loading || error ? 0 : result?.total ?? 0}
      pageSize={limit} onPageSizeChange={size => { setLimit(size); setPage(1); }} sortDirection={sortDirection}
      onSortDirectionChange={direction => { setSortDirection(direction); setPage(1); }}
      showSearch={false} showExport={false} useGlobalFilters={false} compact onRowClick={openDetail}
    />
    {(transferId || borrowingId) && !detail && <Modal isOpen onClose={closeDetail} title="Chi tiết phiếu" footer={null}>
      <p role={detailError ? 'alert' : 'status'} className="text-sm">{detailError || 'Đang tải chi tiết phiếu…'}</p>
    </Modal>}
    {detail?.source === 'transfer' && detail.payload.record.workflowVersion === 1 &&
      <AllocationWorkspace key={detail.payload.record.id} mode="history" historyDetail={{
        record: detail.payload.record as AllocationRecord, units: detail.payload.units, onClose: closeDetail,
        onChanged: () => { closeDetail(); changed(); },
      }} />}
    {detail?.source === 'transfer' && detail.payload.record.workflowVersion !== 1 && (() => {
      const { record } = detail.payload;
      return <Modal isOpen onClose={closeDetail} size="xl" title={'GN-' + record.id + ' · ' + record.assetCode} subtitle={record.assetName} footer={<div className="flex w-full flex-wrap items-center justify-between gap-2">{(record.vehicleId || record.implementId) ? <Link className="text-sm font-semibold text-emerald-800 underline hover:text-emerald-900" to={(record.vehicleId ? '/doi-xe/ho-so-xe?assetType=VEHICLE&assetId=' + record.vehicleId : '/doi-xe/mmtb?assetType=IMPLEMENT&assetId=' + record.implementId)}>Mở hồ sơ Xe/MMTB</Link> : <span />}<Button variant="outline" onClick={closeDetail}>Đóng</Button></div>}>
        <div className="space-y-4 text-sm">
          <DetailSection title="Thông tin điều chuyển / bàn giao" columns={2}>
            <DetailField label="Tài sản" value={record.assetName} />
            <DetailField label="Trạng thái" badge={<span className="inline-flex items-center rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">{TRANSFER_STAGES[record.stage] || record.stage}</span>} />
            <DetailField label="Điều chuyển đơn vị" value={`${record.fromUnitName || 'Chưa phân bổ'} → ${record.toUnitName || 'Chưa phân bổ'}`} className="sm:col-span-2" />
            <DetailField label="Ngày trên hồ sơ" value={displayDate(record.requestedDate)} />
            <DetailField label="Xác nhận nhận" value={displayDate(record.receivedAt, true)} />
            <DetailField label="Người lập" value={`${record.createdBy?.fullName || '—'} · ${displayDate(record.createdAt, true)}`} />
            <DetailField label="Người giao → Người nhận" value={`${record.handoverPerson || '—'} → ${record.receiverPerson || '—'}`} />
            {[record.reason, record.notes, record.checkResult, record.returnReason, record.documentRef].filter(Boolean).length > 0 && <DetailField label="Nội dung & Chứng từ" value={<span className="whitespace-pre-wrap">{[record.reason, record.notes, record.checkResult, record.returnReason, record.documentRef].filter(Boolean).join('\n')}</span>} className="sm:col-span-2" />}
          </DetailSection>
          <FleetDocuments path={'/fleet-transfers/' + record.id + '/documents'} documents={record.documents} />
          {(record.events || []).length > 0 && <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Lịch sử cập nhật</h4>
            <div className="space-y-2.5">{(record.events || []).map((event, index) => <div key={index} className="border-l-2 border-emerald-400 pl-3 text-xs">
              <p className="font-semibold text-slate-800">{TRANSFER_ACTIONS[event.action] || 'Cập nhật hồ sơ'} <span className="font-normal text-slate-500">· {event.actorName || '—'} · {displayDate(event.at, true)}</span></p>
              {event.note && <p className="mt-0.5 whitespace-pre-wrap break-words text-slate-700">{event.note}</p>}
            </div>)}</div>
          </div>}
        </div>
      </Modal>;
    })()}
    {detail?.source === 'borrowing' && <Modal isOpen onClose={closeDetail} size="xl" title={'Phiếu mượn ' + detail.record.code} subtitle={`${detail.record.assetCode} · ${detail.record.assetName}`}>
      <div className="space-y-4 text-sm">
        <DetailSection title="Thông tin phiếu mượn" columns={2}>
          <DetailField label="Tài sản" value={`${detail.record.assetCode} · ${detail.record.assetName}`} />
          <DetailField label="Thời hạn" value={`${displayDate(detail.record.startAt)} – ${borrowEnd(detail.record.endAt)}`} />
          <DetailField label="Đơn vị cho mượn → Mượn" value={`${detail.record.fromUnitName} → ${detail.record.toUnitName}`} className="sm:col-span-2" />
          <DetailField label="Mục đích / Công việc" value={<span className="whitespace-pre-wrap">{detail.record.purpose}</span>} className="sm:col-span-2" />
        </DetailSection>
        <FleetDocuments path={'/fleet-borrowings/' + detail.record.id + '/documents'} documents={detail.record.documents} />
        <BorrowingConfirmation record={detail.record} onChanged={record => { setDetail({ source: 'borrowing', record }); changed(); }} />
      </div>
    </Modal>}
  </section>;
}

