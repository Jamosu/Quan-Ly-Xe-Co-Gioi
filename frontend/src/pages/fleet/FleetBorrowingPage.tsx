import { PhoneDisclosure } from '../../components/common/PhoneDisclosure';
import { CountNavigationCard } from '../../components/data-display/CountNavigationCard';
import { FleetDocuments } from '../../components/fleet/FleetDocuments';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { ExcelExportButton } from '../../components/common/ExcelExportButton';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { BORROWING_STAGES, BorrowingContext, FleetBorrowing, fleetBorrowingsApi, borrowingError, borrowingStageLabel } from '../../api/fleetBorrowingsApi';
import { BorrowingRequestModal } from '../../components/fleet/BorrowingRequestModal';
import { BorrowingConfirmation } from '../../components/fleet/BorrowingConfirmation';
import { BorrowingQuickApproval } from '../../components/fleet/BorrowingQuickApproval';
import { BORROWING_STATUSES, borrowingStatus, borrowingYearRange, currentBorrowingYear, borrowingCurrentMilestone, borrowingDateTime } from '../../utils/fleetBorrowingView';
import { Calendar, CheckCheck, Files, Plus, RotateCcw, Search, Send, SlidersHorizontal, Truck, UserCheck } from 'lucide-react';
import { apiClient } from '../../api/client';
import type { AllocationAsset } from '../../api/fleetTransfersApi';
import type { DriverManagementUnit } from '../../api/driverManagementApi';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { Badge } from '../../components/common/Badge';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { useAppStore } from '../../store/useAppStore';
import { normalizeMasterDataKey } from '../../utils/masterDataNormalization';

const STATUS_CARD_STYLES = {
  ALL: { icon: Files, color: 'bg-emerald-50 text-emerald-700' },
  SENT: { icon: Send, color: 'bg-sky-50 text-sky-700' },
  ACCEPTED: { icon: UserCheck, color: 'bg-amber-50 text-amber-700' },
  APPROVED: { icon: Truck, color: 'bg-indigo-50 text-indigo-700' },
  RETURNED: { icon: RotateCcw, color: 'bg-purple-50 text-purple-700' },
  RETURN_CONFIRMED: { icon: CheckCheck, color: 'bg-teal-50 text-teal-700' },
};

const blankForm = { fromUnitId: '', toUnitId: '', assetKey: '', startDate: '', endDate: '', purpose: '' };
// OWNER còn chứa đơn vị cũ; chỉ loại hồ sơ đã được đặt tên là cấp Khu vực.
const isRegionUnit = (unit: DriverManagementUnit) => unit.level === 'OWNER' && normalizeMasterDataKey(unit.name).startsWith('khu vực ');
interface BorrowingPreview {
  record: FleetBorrowing;
  id: string; code: string; form: typeof blankForm; asset: AllocationAsset;
  fromUnitName: string; toUnitName: string; groupName: string;
  createdAt: string; updatedAt: string; createdBy: string; updatedBy: string; approvedAt?: string;
}
const blankFilters = { search: '', fromUnitId: 'ALL', toUnitId: 'ALL', group: 'ALL', assetKey: 'ALL', approval: 'ALL', status: 'ALL', creator: '', createdFrom: '', createdTo: '', approvedFrom: '', approvedTo: '', borrowFrom: '', borrowTo: '', stage: 'ALL', overdue: 'ALL', waiting: 'ALL' };
const defaultFilters = () => ({ ...blankFilters, ...borrowingYearRange(currentBorrowingYear()) });
const asPreview = (record: FleetBorrowing, assets: AllocationAsset[]): BorrowingPreview => ({
  record, id: String(record.id), code: record.code,
  form: { fromUnitId: String(record.fromUnitId), toUnitId: String(record.toUnitId), assetKey: `${record.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${record.vehicleId || record.implementId}`, startDate: timestampDay(record.startAt), endDate: timestampDay(new Date(new Date(record.endAt).getTime() - 1).toISOString()), purpose: record.purpose },
  asset: assets.find(a => a.assetType === (record.vehicleId ? 'VEHICLE' : 'IMPLEMENT') && a.id === (record.vehicleId || record.implementId)) || { key: '', id: record.vehicleId || record.implementId!, assetType: record.vehicleId ? 'VEHICLE' : 'IMPLEMENT', code: record.assetCode, name: record.assetName, plate: record.assetSnapshot.plate, typeName: '', group: record.assetSnapshot.group || '', complexCode: record.complexCode, status: '', profileUrl: '' },
  fromUnitName: record.fromUnitName, toUnitName: record.toUnitName, groupName: record.assetSnapshot.group || 'Chưa phân nhóm', createdAt: record.createdAt, updatedAt: record.updatedAt, approvedAt: record.approvedAt,
  createdBy: record.events[0]?.actorSnapshot.fullName || '—', updatedBy: record.events[record.events.length - 1]?.actorSnapshot.fullName || '—',
});
const displayDate = (value: string) => value.split('-').reverse().join('/');
const timestampDate = (value?: string) => value ? new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Saigon', year: 'numeric', month: '2-digit', day: '2-digit' }) : '—';
const timestampDay = (value?: string) => value ? new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Saigon', year: 'numeric', month: '2-digit', day: '2-digit' }) : '';
const withinDates = (date: string, from: string, to: string) => (!from && !to) || (!!date && (!from || date >= from) && (!to || date <= to));

export const FleetBorrowingPage: React.FC = () => {
  const access = usePermissions(state => state.access);
  const complex = useAppStore((state) => state.selectedKLH);
  const canCompose = useAppStore((state) => ['SUPER_ADMIN', 'FARM_MANAGER'].includes(state.currentUser?.role || ''))
    && canUseScreen('borrowing', 'create');
  const [params, setParams] = useSearchParams();
  const [linkedRequestId, setLinkedRequestId] = useState<number>();
  const [catalog, setCatalog] = useState<BorrowingContext | null>(null);
  const [canApproveCg, setCanApproveCg] = useState(false);
  const [batchKeys, setBatchKeys] = useState<string[]>([]);
  const [units, setUnits] = useState<DriverManagementUnit[]>([]);
  const [assets, setAssets] = useState<AllocationAsset[]>([]);
  const [groups, setGroups] = useState<Array<{ code: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(false);
  const [previews, setPreviews] = useState<BorrowingPreview[]>([]);
  const [confirmationFooter, setConfirmationFooter] = useState<HTMLDivElement | null>(null);
  const [selectedPreview, setSelectedPreview] = useState<BorrowingPreview | null>(null);
  const [filters, setFilters] = useState(defaultFilters);
  const [showFilters, setShowFilters] = useState(false);
  const request = useRef(0);
  const load = useCallback(async () => {
    const sequence = ++request.current;
    setLoading(true); setLoadError('');
    try {
      const complexCode = complex === 'ALL' ? undefined : complex;
      const [catalog, records, groupResponse] = await Promise.all([
        fleetBorrowingsApi.context(complexCode), fleetBorrowingsApi.list({ complexCode }),
        apiClient.get('/catalogs', { params: { type: 'VEHICLE_GROUP' } }),
      ]);
      // Scoped accounts default to the borrower side; include their lender records in the combined view.
      const lentRecords = catalog.manageableUnitIds === null ? [] : await fleetBorrowingsApi.list({ complexCode, direction: 'LENT' });
      if (sequence !== request.current) return;
      setUnits(catalog.units); setAssets(catalog.assets); setCatalog(catalog); setCanApproveCg(catalog.canApproveCg);
      const entries = [...new Map([...records, ...lentRecords].map(row => [row.id, row])).values()].map(row => asPreview(row, catalog.assets));
      setPreviews(previous => entries.map(entry => previous.find(row => row.id === entry.id && row.record.version > entry.record.version) ?? entry));
      setSelectedPreview(previous => previous ? entries.find(entry => entry.id === previous.id && entry.record.version >= previous.record.version) ?? previous : null);
      setGroups(groupResponse.data?.data ?? groupResponse.data);
    } catch (error) { if (sequence === request.current) { setCatalog(null); setOpen(false); setUnits([]); setAssets([]); setLoadError(borrowingError(error)); } }
    finally { if (sequence === request.current) setLoading(false); }
  }, [complex]);
  useEffect(() => { setOpen(false); setPreviews([]); setSelectedPreview(null); setFilters(previous => ({ ...blankFilters, borrowFrom: previous.borrowFrom, borrowTo: previous.borrowTo })); void load(); }, [load]);
  useEffect(() => {
    const refresh = () => void load();
    const refreshOnFocus = () => { if (!open) void load(); };
    window.addEventListener('thaco_refresh_current_page', refresh); window.addEventListener('focus', refreshOnFocus);
    return () => { window.removeEventListener('thaco_refresh_current_page', refresh); window.removeEventListener('focus', refreshOnFocus); };
  }, [load, open]);
  useEffect(() => {
    if (loading || loadError || !catalog || !canCompose || !params.has('compose')) return;
    const keys = (params.get('assets') || '').split(',').filter(Boolean);
    if (params.has('requestId') && ['A04', 'A05'].includes(access?.groupCode || '')) return;
    setLinkedRequestId(Number(params.get('requestId')) || undefined); setBatchKeys(keys); setPreview(false); setOpen(true); setParams({}, { replace: true });
  }, [loading, loadError, catalog, canCompose, params, access?.groupCode]);
  const operationalUnits = units.filter((unit) => !isRegionUnit(unit) && (complex === 'ALL' || unit.complexCode === complex));
  const unitOptions = operationalUnits.map((unit) => ({ value: String(unit.id), label: unit.name, searchText: unit.code }));
  const openDetails = async (row: BorrowingPreview) => {
    try { const entry = asPreview(await fleetBorrowingsApi.detail(Number(row.id)), assets); setPreviews(rows => rows.map(item => item.id === entry.id ? entry : item)); setSelectedPreview(entry); setPreview(true); setOpen(true); }
    catch (error) { setLoadError(borrowingError(error)); }
  };
  const updateRecord = (record: FleetBorrowing) => {
    const entry = asPreview(record, assets);
    setPreviews(rows => rows.map(row => row.id === entry.id ? entry : row));
    setSelectedPreview(previous => previous?.id === entry.id ? entry : previous);
    window.dispatchEvent(new Event('thaco_alerts_refresh'));
  };
  const linkedBorrowing = params.get('borrowingId');
  const closePreview = () => {
    setOpen(false);
    if (linkedBorrowing) {
      const next = new URLSearchParams(params);
      next.delete('borrowingId');
      setParams(next, { replace: true });
    }
  };
  const locationKey = useLocation().key;
  useEffect(() => {
    if (!linkedBorrowing || !/^\d+$/.test(linkedBorrowing) || loading) return;
    let active = true;
    void fleetBorrowingsApi.detail(Number(linkedBorrowing)).then(record => {
      if (active) { setSelectedPreview(asPreview(record, assets)); setPreview(true); setOpen(true); }
    }).catch(error => { if (active) setLoadError(borrowingError(error)); });
    return () => { active = false; };
  }, [linkedBorrowing, locationKey, loading, assets]);
  const currentYear = currentBorrowingYear();
  const fromYear = filters.borrowFrom.slice(0, 4);
  const yearRange = borrowingYearRange(fromYear);
  const selectedYear = filters.borrowFrom === yearRange.borrowFrom && filters.borrowTo === yearRange.borrowTo ? fromYear : '';
  const years = new Set([currentYear, String(Number(currentYear) - 1), String(Number(currentYear) + 1)]);
  if (selectedYear) years.add(selectedYear);
  for (const { form } of previews) {
    for (let year = Number(form.startDate.slice(0, 4)); year <= Number(form.endDate.slice(0, 4)); year++) years.add(String(year));
  }
  const activeFilterCount = Object.entries(filters).filter(([key, value]) => !['search', 'borrowFrom', 'borrowTo'].includes(key) && value !== '' && value !== 'ALL').length;
  const invalidDateRange = [['createdFrom', 'createdTo'], ['approvedFrom', 'approvedTo'], ['borrowFrom', 'borrowTo']].some(([from, to]) => filters[from] && filters[to] && filters[from] > filters[to]);
  const matchingPreviews = previews.filter((row) => {
    if (invalidDateRange) return false;
    if (filters.search && !normalizeMasterDataKey([row.code, row.asset.code, row.asset.name, row.asset.plate, row.groupName, row.fromUnitName, row.toUnitName, row.form.purpose].join(' ')).includes(normalizeMasterDataKey(filters.search))) return false;
    if (filters.fromUnitId !== 'ALL' && filters.fromUnitId !== row.form.fromUnitId) return false;
    if (filters.toUnitId !== 'ALL' && filters.toUnitId !== row.form.toUnitId) return false;
    if (filters.group !== 'ALL' && filters.group !== row.asset.group) return false;
    if (filters.assetKey !== 'ALL' && filters.assetKey !== row.asset.key) return false;
    if (filters.approval === 'unapproved' && row.approvedAt || filters.approval === 'approved' && !row.approvedAt) return false;
    if (filters.stage !== 'ALL' && row.record.stage !== filters.stage || filters.overdue === 'yes' && !row.record.overdue || filters.waiting === 'mine' && !row.record.allowedActions.length) return false;
    if (filters.creator && !normalizeMasterDataKey(row.createdBy).includes(normalizeMasterDataKey(filters.creator))) return false;
    return withinDates(timestampDay(row.createdAt), filters.createdFrom, filters.createdTo) && withinDates(timestampDay(row.approvedAt), filters.approvedFrom, filters.approvedTo)
      && (!filters.borrowFrom || row.form.endDate >= filters.borrowFrom) && (!filters.borrowTo || row.form.startDate <= filters.borrowTo);
  });
  const statusCards = [{ key: 'ALL', label: 'Tổng số phiếu' } as const, ...BORROWING_STATUSES.filter(status => status.key !== 'REJECTED')];
  const filteredPreviews = matchingPreviews.filter(row => filters.status === 'ALL' || borrowingStatus(row.record.stage)?.key === filters.status);
  const vehicleFilters = [
    { key: 'fromUnitId', label: 'Đơn vị cho mượn', options: unitOptions },
    { key: 'toUnitId', label: 'Đơn vị mượn', options: unitOptions },
    { key: 'group', label: 'Nhóm Xe/MMTB', options: groups.map((group) => ({ value: group.code, label: group.name })) },
    { key: 'assetKey', label: 'Xe / MMTB', options: assets.map((asset) => ({ value: asset.key, label: `${asset.code} · ${asset.name}`, subLabel: asset.plate || '' })) },
  ];
  const processingFilters = [
    { key: 'approval', label: 'Trạng thái duyệt', options: [{ value: 'unapproved', label: 'Chưa duyệt' }, { value: 'approved', label: 'Đã duyệt' }] },
    { key: 'status', label: 'Trạng thái phiếu', options: BORROWING_STATUSES.map(status => ({ value: status.key, label: status.label })) },
    { key: 'stage', label: 'Bước xử lý', options: Object.entries(BORROWING_STAGES).map(([value, label]) => ({ value, label })) },
    { key: 'overdue', label: 'Quá hạn', options: [{ value: 'yes', label: 'Đã quá hạn' }] },
    { key: 'waiting', label: 'Cần xác nhận', options: [{ value: 'mine', label: 'Chờ tôi / đơn vị xử lý' }] },
  ];
  const renderFilter = ({ key, label, options }: typeof vehicleFilters[number]) => (
    <div key={key} className="min-w-0">
      <label className="mb-1 block text-xs font-semibold text-slate-600">{label}</label>
      <SearchableSelect ariaLabel={`Lọc ${label}`} value={filters[key]} onChange={value => setFilters({ ...filters, [key]: value })}
        options={options} placeholder="Tất cả" emptyOptionLabel="Tất cả" emptyValue="ALL" heightClass="h-9" />
    </div>
  );
  const columns: Column<BorrowingPreview>[] = [
    {
      key: 'code', title: 'Phiếu / Xe', primaryRender: row => <div><p className="font-bold text-primary">{row.code}</p><p>{row.asset.code} · {row.asset.name}</p>{row.record.annualBorrowingHistory && <p className="text-xs text-slate-600">{row.record.annualBorrowingHistory.count} phiếu đã mượn năm {row.record.annualBorrowingHistory.year}</p>}</div>, render: (row) => <div className="min-w-0 space-y-0.5">
        <p className="truncate font-bold text-primary" title={row.code}>{row.code}</p>
        <p className="truncate font-semibold" title={`${row.asset.code} · ${row.asset.name}`}>{row.asset.code} · {row.asset.name}</p>
        {row.record.annualBorrowingHistory && <p className="text-xs text-slate-600">{row.record.annualBorrowingHistory.count} phiếu đã mượn năm {row.record.annualBorrowingHistory.year}</p>}
        <p className="truncate text-[10px] text-slate-500" title={`${row.groupName} · ${row.asset.plate || 'Chưa gắn biển'}`}>{row.groupName}</p>
        <p className="truncate text-[10px] text-slate-500" title={row.form.purpose}>{row.form.purpose}</p>
        <p className="truncate text-[10px] text-slate-500 md:hidden" title={`${row.fromUnitName} → ${row.toUnitName}`}>{row.fromUnitName} → {row.toUnitName}</p>
        <p className="text-[10px] text-slate-500 lg:hidden">{displayDate(row.form.startDate)} – {displayDate(row.form.endDate)}</p>
        <p className="text-[10px] text-slate-500 sm:hidden">Lập: {timestampDate(row.createdAt)}</p>
      </div>
    },
    { key: 'units', title: 'Cho mượn → Mượn', width: '20%', render: (row) => <div className="min-w-0 space-y-1"><p className="truncate text-slate-500" title={row.fromUnitName}>{row.fromUnitName}</p><p className="truncate font-semibold" title={row.toUnitName}>→ {row.toUnitName}</p></div> },
    { key: 'period', title: 'Thời gian mượn', width: '14%', render: (row) => <div className="text-[11px]"><p>{displayDate(row.form.startDate)}</p><p className="text-slate-500">đến {displayDate(row.form.endDate)}</p>{row.record.term && <p className="font-semibold">{row.record.term === 'LONG' ? 'Dài hạn' : 'Ngắn hạn'}</p>}</div> },
    { key: 'createdAt', title: 'Ngày lập phiếu', width: '80px', render: (row) => <span className="text-[11px]">{timestampDate(row.createdAt)}</span> },
    { key: 'approvedAt', title: 'Ngày duyệt', width: '80px', render: row => <span>{timestampDate(row.approvedAt)}</span> },
    { key: 'status', title: 'Trạng thái', width: '120px', align: 'center', render: row => {
      const milestone = borrowingCurrentMilestone(row.record);
      const stKey = borrowingStatus(row.record.stage)?.key;
      const variant = row.record.stage === 'REJECTED'
        ? 'red'
        : stKey === 'RETURN_CONFIRMED'
        ? 'green'
        : stKey === 'APPROVED'
        ? 'green'
        : stKey === 'SENT'
        ? 'blue'
        : stKey === 'RETURNED'
        ? 'purple'
        : 'amber';
      return <div className="space-y-1"><Badge size="sm" dot variant={variant}>{borrowingStatus(row.record.stage)?.label || borrowingStageLabel(row.record)}</Badge><small className="block text-slate-500">{borrowingStageLabel(row.record)}</small><time className="block text-[10px] text-slate-500" dateTime={milestone?.at || undefined}>{borrowingDateTime(milestone?.at)}</time>{row.record.overdue && <Badge variant="red">Quá hạn · Chưa trả xe</Badge>}</div>;
    } },
    { key: 'user', title: 'User', width: '70px', align: 'center', render: (row) => <AuditUserPopover createdDate={timestampDate(row.createdAt)} createdUser={row.createdBy} updatedDate={timestampDate(row.updatedAt)} updatedUser={row.updatedBy} title={`Thông tin phiếu ${row.code}`} /> },
    { key: 'actions', title: 'Tác vụ', width: '145px', align: 'center', render: (row) => <div className="flex flex-wrap items-center justify-center gap-1.5"><TableRowActions onView={() => openDetails(row)} viewTitle={`Xem chi tiết ${row.code}`} /><BorrowingQuickApproval iconOnly record={row.record} onChanged={updateRecord} /></div> },
  ];
  return <div className="space-y-4">
    <h1 className="sr-only">Mượn và cho mượn Xe/MMTB</h1>
    {loadError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{loadError}</p>}
    <section aria-label="Bộ lọc Danh sách mượn xe" className="space-y-3.5 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <label className="col-span-2 min-w-0 text-xs font-semibold text-slate-600 sm:col-span-1">
          <span className="mb-1.5 flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5 text-emerald-700" />Năm mượn</span>
          <select aria-label="Năm mượn" value={selectedYear}
            onChange={event => setFilters({ ...filters, ...borrowingYearRange(event.target.value) })}
            className="h-10 w-full rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-sm font-semibold text-emerald-900 focus:ring-2 focus:ring-emerald-500/20">
            {!selectedYear && <option value="" disabled>Tùy chỉnh</option>}
            {[...years].sort().reverse().map(year => <option key={year} value={year}>{year}</option>)}
          </select>
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-700 flex flex-col">
          <span className="flex items-center gap-1.5 mb-1.5 text-slate-600">
            <Calendar className="w-3.5 h-3.5 text-emerald-700" />
            Từ ngày
          </span>
          <input
            aria-label="Lọc từ ngày"
            type="date"
            value={filters.borrowFrom}
            onChange={event => setFilters({ ...filters, borrowFrom: event.target.value })}
            className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-white focus:bg-white px-3 font-medium text-slate-800 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-xs sm:text-sm"
          />
        </label>
        <label className="min-w-0 text-xs font-semibold text-slate-700 flex flex-col">
          <span className="flex items-center gap-1.5 mb-1.5 text-slate-600">
            <Calendar className="w-3.5 h-3.5 text-emerald-700" />
            Đến ngày
          </span>
          <input
            aria-label="Lọc đến ngày"
            type="date"
            value={filters.borrowTo}
            min={filters.borrowFrom || undefined}
            onChange={event => setFilters({ ...filters, borrowTo: event.target.value })}
            className="h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50/60 hover:bg-white focus:bg-white px-3 font-medium text-slate-800 transition-colors focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 text-xs sm:text-sm"
          />
        </label>
      </div>
      <p className="text-xs text-slate-500">Hiển thị phiếu có ít nhất một ngày mượn trong khoảng đã chọn.</p>
      {invalidDateRange && <p role="alert" className="text-xs font-semibold text-rose-700">Ngày kết thúc của khoảng lọc phải từ ngày bắt đầu trở đi.</p>}
      <div className="mobile-search-row flex flex-wrap items-end justify-end gap-2">
        <label className="relative block min-w-0 flex-[1_1_9rem] sm:basis-52">
          <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
          <input
            aria-label="Tìm Danh sách mượn xe"
            placeholder="Tìm phiếu, xe, biển số, đơn vị, công việc..."
            value={filters.search}
            onChange={(event) => setFilters({ ...filters, search: event.target.value })}
            className="h-10 w-full rounded-xl border border-slate-200 pl-9 pr-3 text-xs"
          />
        </label>
        <Button
          size="sm"
          variant="outline"
          className="advanced-filter-toggle h-10 shrink-0 whitespace-nowrap"
          icon={<SlidersHorizontal className="h-4 w-4" />}
          onClick={() => setShowFilters(!showFilters)}
          aria-expanded={showFilters}
        >
          Bộ lọc nâng cao
          {activeFilterCount > 0 && (
            <span className="rounded-full bg-emerald-100 px-1.5 text-emerald-800">
              {activeFilterCount}
            </span>
          )}
        </Button>
        {(activeFilterCount > 0 || filters.search || selectedYear !== currentYear) && (
          <Button
            size="sm"
            variant="ghost"
            icon={<RotateCcw className="h-3.5 w-3.5" />}
            onClick={() => setFilters(defaultFilters())}
          >
            Đặt lại
          </Button>
        )}
        
      </div>
      {showFilters && <div className="space-y-4 border-t border-slate-100 pt-3">
        <fieldset className="min-w-0">
          <legend className="mb-2 text-sm font-semibold text-emerald-900">Đơn vị và phương tiện</legend>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{vehicleFilters.map(renderFilter)}</div>
        </fieldset>
        <fieldset className="min-w-0">
          <legend className="mb-2 text-sm font-semibold text-emerald-900">Xử lý phiếu</legend>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
            {processingFilters.map(renderFilter)}
            <label className="text-xs font-semibold text-slate-600">Người lập phiếu<input aria-label="Lọc người lập phiếu" value={filters.creator} onChange={(event) => setFilters({ ...filters, creator: event.target.value })} placeholder="Tìm tên người lập..." className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3 font-normal" /></label>
          </div>
        </fieldset>
        <div className="grid gap-3 md:grid-cols-2">
          {[{ label: 'Ngày lập phiếu', from: 'createdFrom', to: 'createdTo' }, { label: 'Ngày duyệt', from: 'approvedFrom', to: 'approvedTo' }].map(({ label, from, to }) => <fieldset key={label} className="min-w-0 rounded-xl border border-slate-200 px-3 pb-3"><legend className="px-1 text-xs font-semibold text-slate-600">{label}</legend><div className="grid grid-cols-2 gap-2"><label className="min-w-0 text-[11px] text-slate-500">Từ<input aria-label={`${label} từ`} type="date" value={filters[from]} onChange={(event) => setFilters({ ...filters, [from]: event.target.value })} className="mt-1 h-9 min-w-0 w-full rounded-lg border border-slate-200 px-1 text-xs" /></label><label className="min-w-0 text-[11px] text-slate-500">Đến<input aria-label={`${label} đến`} type="date" min={filters[from] || undefined} value={filters[to]} onChange={(event) => setFilters({ ...filters, [to]: event.target.value })} className="mt-1 h-9 min-w-0 w-full rounded-lg border border-slate-200 px-1 text-xs" /></label></div></fieldset>)}
        </div>
      </div>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {canUseScreen('borrowing', 'export') && <ExcelExportButton size="sm" variant="outline"
          disabled={loading || !!loadError || !filteredPreviews.length} onExport={async () => {
            const { writeExcelRows } = await import('../../utils/excelFile');
            writeExcelRows(filteredPreviews.map(({ record, form }) => ({
              'Số phiếu': record.code, 'Đơn vị cho mượn': record.fromUnitName, 'Đơn vị mượn': record.toUnitName,
              'Mã xe / MMTB': record.assetCode, 'Tên xe / MMTB': record.assetName,
              'Từ ngày': displayDate(form.startDate), 'Đến ngày': displayDate(form.endDate),
              'Công việc': record.purpose, 'Trạng thái': borrowingStageLabel(record),
            })), 'muon-cho-muon.xlsx', 'Mượn và cho mượn');
          }} />}
        {canCompose && <Button
          size="sm"
          icon={<Plus className="h-4 w-4" />}
          disabled={loading || !!loadError}
          onClick={() => {
            setBatchKeys([]);
            setSelectedPreview(null);
            setPreview(false);
            setOpen(true);
          }}
        >
          Lập phiếu mượn Xe/MMTB
        </Button>}</div>
    </section>
    <PhoneDisclosure label={`Tình trạng phiếu mượn · ${statusCards.find(status => status.key === filters.status)?.label || 'Tất cả'}`}>
    <section aria-label="Tổng hợp phiếu mượn" className="grid auto-rows-fr grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-6">
      {statusCards.map(({ key, label }) => {
        const style = STATUS_CARD_STYLES[key];
        const count = key === 'ALL' ? matchingPreviews.length : matchingPreviews.filter(row => borrowingStatus(row.record.stage)?.key === key).length;
        return <CountNavigationCard key={key} label={label} ariaLabel={`Lọc trạng thái: ${label}`} value={count}
          {...style} selected={filters.status === key} onClick={() => setFilters(previous => ({ ...previous, status: key }))} />;
      })}
    </section>
    </PhoneDisclosure>
    <DataTable isLoading={loading} title="Danh sách mượn và cho mượn Xe/MMTB" subtitle="Bấm vào dòng hoặc biểu tượng xem để mở đầy đủ thông tin." columns={columns} data={filteredPreviews} onRowClick={openDetails} showSearch={false} showExport={false} useGlobalFilters={false} compact />
    <BorrowingRequestModal requestId={linkedRequestId} isOpen={canCompose && open && !preview} context={catalog} assetKeys={batchKeys} groups={groups} onClose={() => setOpen(false)} onCreated={load} />
    <Modal isOpen={open && preview} onClose={closePreview} title={`Phiếu mượn Xe/MMTB: ${selectedPreview?.code || ''}`} size="xl" footer={<>
      <Button variant="outline" onClick={closePreview}>Đóng</Button>
      <div ref={setConfirmationFooter} className="contents" />
    </>}>
      <article className="space-y-4 text-sm leading-relaxed">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-emerald-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-bold uppercase tracking-wide">Phiếu mượn xe phục vụ công việc</p>
            <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">{selectedPreview?.code}</span>
          </div>
          <p className="mt-1 text-xs text-emerald-900">Đơn vị <strong>{selectedPreview?.toUnitName}</strong> mượn xe từ đơn vị <strong>{selectedPreview?.fromUnitName}</strong>.</p>
        </div>
        <DetailSection title="Thông tin Xe/MMTB & Thời hạn" columns={2}>
          <DetailField label="Xe mượn" value={`${selectedPreview?.asset.code} · ${selectedPreview?.asset.name}`} />
          <DetailField label="Biển số" value={selectedPreview?.asset.plate || 'Chưa gắn biển'} mono />
          <DetailField label="Nhóm Xe/MMTB" value={selectedPreview?.groupName} />
          <DetailField label="Chủng loại" value={selectedPreview?.asset.typeName || '—'} />
          <DetailField label="Từ ngày" value={displayDate(selectedPreview?.form.startDate || '')} />
          <DetailField label="Đến ngày" value={displayDate(selectedPreview?.form.endDate || '')} />
          <DetailField label="Ngày lập phiếu" value={timestampDate(selectedPreview?.createdAt)} />
          <DetailField label="Ngày duyệt" value={timestampDate(selectedPreview?.approvedAt)} />
          <DetailField label="Người lập phiếu" value={selectedPreview?.createdBy} className="sm:col-span-2" />
        </DetailSection>
        <DetailSection title="Nội dung phục vụ" columns={2}>
          <DetailField label="Công việc cần phục vụ" value={<span className="whitespace-pre-wrap">{selectedPreview?.form.purpose}</span>} className="sm:col-span-2" />
        </DetailSection>
        {selectedPreview && <FleetDocuments path={"/fleet-borrowings/" + selectedPreview.id + "/documents"} documents={selectedPreview.record.documents} />}
        {selectedPreview && <BorrowingConfirmation footer={confirmationFooter} key={selectedPreview.id} record={selectedPreview.record} onChanged={updateRecord} />}
      </article>
    </Modal>
  </div>;
};
