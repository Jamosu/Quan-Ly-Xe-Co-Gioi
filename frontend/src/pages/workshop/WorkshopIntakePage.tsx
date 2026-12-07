import { PhoneDisclosure } from '../../components/common/PhoneDisclosure';
import { ListToolbar } from '../../components/filters/ListToolbar';
import { useFleetStatusCatalog } from '../../store/useFleetStatusCatalog';
import { assetOperatingState, fleetOperatingLabels } from '../../utils/fleetSummary';
import { SelectText } from '../../components/common/SelectText';
import { PageSizeSelect } from '../../components/data-display/PageSizeSelect';
import { ResponsiveTable } from '../../components/data-display/ResponsiveTable';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Loader2, Search } from 'lucide-react';
import { apiClient } from '../../api/client';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { WorkshopNavigation } from '../../components/workshop/WorkshopNavigation';
import { useAppStore } from '../../store/useAppStore';
import { inspectionDaysRemaining, inspectionStatus } from './inspectionStatus';

type Domain = 'repair' | 'maintenance' | 'inspection';
type Tone = 'red' | 'amber' | 'gray' | 'purple';
interface Asset {
  id: number; code: string; plate?: string; name: string; unit?: string; assignedUnitCode?: string;
  complexCode?: string; conditionStatus?: string; technicalCondition?: string; status?: string;
  currentLocationName?: string; gatheringLocation?: string; managerName?: string; managerPhone?: string;
  totalMachineHours?: number | null; odoKm?: number | null;
  inspectionDate?: string; inspectionExpiryDate?: string; nextInspectionDate?: string; notes?: string;
  attachmentLogs?: { endWearMm: number; detachedAt?: string }[];
}
interface IntakeRow {
  id: string; asset: Asset; assetType: 'VEHICLE' | 'IMPLEMENT'; label: string; tone: Tone;
  content: string; reference: string; occurrence?: any; candidate?: any;
}
const unwrap = (response: any) => response.data?.data ?? response.data ?? {};
const date = (value?: string) => value ? new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa ghi nhận';
const number = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 1 });
const meterUnit = (metric?: string) => metric === 'ODOMETER_KM' ? 'km' : 'giờ máy';
const titles = { repair: 'Tiếp nhận báo hỏng', maintenance: 'Tiếp nhận bảo dưỡng', inspection: 'Tiếp nhận kiểm định' };
const field = 'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm';

export function inspectionIntakeRow(asset: Asset, windowDays = 30, now = new Date()): IntakeRow {
  const status = inspectionStatus(asset.inspectionExpiryDate, windowDays, now);
  const days = inspectionDaysRemaining(asset.inspectionExpiryDate, now);
  return { id: `V-${asset.id}`, asset, assetType: 'VEHICLE',
    tone: status === 'overdue' ? 'red' : status === 'expiring' ? 'amber' : 'gray',
    label: status === 'overdue' ? 'Tới hạn / Quá hạn' : status === 'expiring' ? 'Sắp tới hạn' : status === 'valid' ? 'Chưa tới hạn' : 'Chưa có hạn',
    content: asset.notes?.includes('[VÍ DỤ KIỂM ĐỊNH]') ? 'Giấy tờ kiểm định · Ví dụ gần hạn' : 'Giấy tờ đăng kiểm / kiểm định',
    reference: days === null ? 'Chưa ghi nhận ngày hết hạn' : `${date(asset.inspectionExpiryDate)} · ${days < 0 ? `Quá ${Math.abs(days)} ngày` : days === 0 ? 'Tới hạn hôm nay' : `Còn ${days} ngày`}`,
  };
}

export function implementIntakeRow(asset: Asset): IntakeRow {
  const wear = asset.attachmentLogs?.[0];
  const state = assetOperatingState({ ...asset, status: asset.status || '' });
  return { id: `I-${asset.id}`, asset, assetType: 'IMPLEMENT',
    tone: state === 'REPAIR' ? 'red' : state === 'MAINTENANCE' ? 'amber' : state === 'WORKSHOP' ? 'purple' : 'gray',
    label: fleetOperatingLabels[state],
    content: wear ? `Hao mòn ghi nhận: ${number(wear.endWearMm)} mm` : 'Chưa có số đo hao mòn',
    reference: wear ? `Ngày ghi nhận: ${date(wear.detachedAt)}` : 'Chờ đánh giá từ phần mềm điều xe',
  };
}

export const WorkshopIntakePage: React.FC<{ domain: Domain }> = ({ domain }) => {
  const statusNames = useFleetStatusCatalog(state => state.names);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const occurrenceId = Number(params.get('occurrenceId'));
  const openedOccurrence = useRef(0);
  const complex = useAppStore(state => state.selectedKLH);
  const user = useAppStore(state => state.currentUser);
  const canEdit = ['SUPER_ADMIN', 'WORKSHOP_MANAGER'].includes(user?.role || '');
  const [rows, setRows] = useState<IntakeRow[]>([]);
  const [inspectionAssets, setInspectionAssets] = useState<Asset[]>([]);
  const [periods, setPeriods] = useState<any[]>([]);
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false);
  const [error, setError] = useState(''), [formError, setFormError] = useState(''), [notice, setNotice] = useState('');
  const [search, setSearch] = useState(''), [assetType, setAssetType] = useState(''), [unit, setUnit] = useState(''), [status, setStatus] = useState('');
  const [windowDays, setWindowDays] = useState(30), [page, setPage] = useState(1);
  const [selected, setSelected] = useState<IntakeRow | null>(null), [checked, setChecked] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [meters, setMeters] = useState({ hours: '', km: '' });
  const sequence = useRef(0);
  const load = useCallback(async () => {
    const current = ++sequence.current;
    setLoading(true); setError(''); setChecked([]); setSelected(null);
    const allPages = async (path: string, params: Record<string, any> = {}) => {
      const items: any[] = []; let pages = 1;
      for (let nextPage = 1; nextPage <= pages; nextPage++) {
        const data = unwrap(await apiClient.get(path, { params: { ...params, page: nextPage, limit: 500 } }));
        if (sequence.current !== current) return [];
        items.push(...(data.items || [])); pages = data.pagination?.totalPages || 1;
      }
      return items;
    };
    try {
      let nextRows: IntakeRow[] = [];
      if (domain === 'inspection') {
        const assets = await allPages('/vehicles', { complexCode: complex !== 'ALL' ? complex : undefined });
        if (sequence.current === current) setInspectionAssets(assets);
      } else if (domain === 'repair') {
        const items = await allPages('/workshop/candidates', { type: 'REPAIR', unit: complex !== 'ALL' ? complex : undefined });
        nextRows = items.map(candidate => ({ id: `${candidate.assetType}-${candidate.assetId}`, asset: candidate.asset, assetType: candidate.assetType, label: candidate.assetType === 'IMPLEMENT' ? implementIntakeRow(candidate.asset).label : 'Hư hỏng', tone: 'red', content: candidate.reason, reference: candidate.asset.currentLocationName || candidate.asset.gatheringLocation || 'Chưa ghi nhận vị trí', candidate }));
      } else {
        const [response, implementsList] = await Promise.all([
          apiClient.get('/maintenance/upcoming-schedule'),
          allPages('/implements', { unit: complex !== 'ALL' ? complex : undefined }),
        ]);
        const data = unwrap(response);
        if (sequence.current === current) setPeriods(data.occurrences || []);
        nextRows = (data.occurrences || []).filter((item: any) => item.vehicle && (complex === 'ALL' || item.vehicle.complexCode === complex || item.vehicle.unit === complex)).map((item: any) => {
          const metric = item.standard?.metric; const currentMeter = metric === 'ODOMETER_KM' ? item.vehicle.odoKm : item.vehicle.totalMachineHours;
          return { id: `O-${item.id}`, asset: item.vehicle, assetType: 'VEHICLE', tone: item.alertTier === 'RED' ? 'red' : item.alertTier === 'AMBER' ? 'amber' : 'gray', label: item.alertTier === 'RED' ? 'Tới hạn / Quá hạn' : item.alertTier === 'AMBER' ? 'Sắp tới hạn' : 'Chưa tới hạn', content: item.milestone?.label || `Kỳ ${number(item.dueMeter)} ${meterUnit(metric)}`, reference: `${currentMeter == null ? 'Chưa có số đo' : number(currentMeter)} / ${number(item.dueMeter)} ${meterUnit(metric)} · ${number(item.progressPercent)}%`, occurrence: item };
        });
        nextRows.push(...(data.legacy || []).filter((asset: Asset) => complex === 'ALL' || asset.complexCode === complex || asset.unit === complex).map((asset: any) => ({ id: `L-${asset.id}`, asset, assetType: 'VEHICLE' as const, tone: asset.alertTier === 'RED' ? 'red' as const : asset.alertTier === 'AMBER' ? 'amber' as const : 'gray' as const, label: asset.alertTier === 'RED' ? 'Tới hạn / Quá hạn' : asset.alertTier === 'AMBER' ? 'Sắp tới hạn' : 'Chưa tới hạn', content: 'Bảo dưỡng theo chu kỳ tương thích', reference: `${number(asset.hoursSinceLastService || 0)} / ${number(asset.vehicleType?.defaultMaintenanceHours || 250)} giờ máy` })));
        nextRows.push(...implementsList.map(implementIntakeRow));
      }
      if (sequence.current === current) setRows(nextRows);
    } catch (err: any) {
      if (sequence.current === current) { setRows([]); setInspectionAssets([]); setError(err.response?.data?.message || 'Không tải được danh sách tiếp nhận. Vui lòng thử lại.'); }
    } finally { if (sequence.current === current) setLoading(false); }
  }, [domain, complex]);
  useEffect(() => { void load(); return () => { ++sequence.current; }; }, [load]);
  useEffect(() => {
    const handlePageRefresh = () => {
      void load();
    };
    window.addEventListener('thaco_refresh_current_page', handlePageRefresh);
    return () => window.removeEventListener('thaco_refresh_current_page', handlePageRefresh);
  }, [load]);
  useEffect(() => { setPage(1); setChecked([]); }, [search, assetType, unit, status, windowDays, domain, complex]);
  const allRows = useMemo(() => domain === 'inspection' ? inspectionAssets.map(asset => inspectionIntakeRow(asset, windowDays)) : rows.map(row => row.assetType === 'IMPLEMENT' ? { ...row, label: fleetOperatingLabels[assetOperatingState({ ...row.asset, status: row.asset.status || '' })] } : row), [domain, rows, inspectionAssets, windowDays, statusNames]);
  const units = useMemo(() => [...new Set(allRows.map(row => row.asset.assignedUnitCode).filter(Boolean))].sort(), [allRows]);
  const filtered = useMemo(() => allRows.filter(row => (!assetType || row.assetType === assetType) && (!unit || row.asset.assignedUnitCode === unit) && (!status || row.tone === status || status === 'unknown' && row.label === 'Chưa có hạn' || status === 'unassigned' && !row.asset.assignedUnitCode) && `${row.asset.code} ${row.asset.plate || ''} ${row.asset.name} ${row.asset.assignedUnitCode || ''} ${row.content}`.toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi'))).sort((a, b) => ({ red: 0, amber: 1, gray: 2 }[a.tone] - { red: 0, amber: 1, gray: 2 }[b.tone]) || a.asset.code.localeCompare(b.asset.code)), [allRows, assetType, unit, status, search]);
  const [pageSize, setPageSize] = useState(30);
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages), visible = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const open = useCallback((row: IntakeRow) => {
    setSelected(row); setNotes(''); setFormError('');
    setMeters({ hours: row.asset.totalMachineHours?.toString() || '', km: row.asset.odoKm?.toString() || '' });
  }, []);
  useEffect(() => {
    if (domain !== 'maintenance' || !occurrenceId || loading || error || openedOccurrence.current === occurrenceId) return;
    const period = allRows.find(row => row.occurrence?.id === occurrenceId);
    const implement = periods.find(row => row.id === occurrenceId && row.implementId);
    const item = period ?? allRows.find(row => row.assetType === 'IMPLEMENT' && row.asset.id === implement?.implementId);
    openedOccurrence.current = occurrenceId;
    if (item) open(item);
    else setNotice('Kỳ bảo dưỡng đã kết thúc hoặc ngoài phạm vi đang xem.');
  }, [domain, occurrenceId, loading, error, allRows, periods, open]);
  const create = async (period?: any) => {
    if (!selected || !canEdit || saving || !notes.trim()) return;
    setSaving(true); setFormError('');
    try {
      const occurrence = period || selected.occurrence;
      const data = unwrap(domain === 'maintenance' && occurrence ? await apiClient.post('/maintenance/records', {
        occurrenceId: occurrence.id,
        vehicleId: selected.assetType === 'VEHICLE' ? selected.asset.id : undefined,
        implementId: selected.assetType === 'IMPLEMENT' ? selected.asset.id : undefined,
        currentHours: (occurrence.vehicle || occurrence.implement)?.totalMachineHours ?? undefined,
        currentKm: (occurrence.vehicle || occurrence.implement)?.odoKm ?? undefined,
        issueDescription: notes.trim(),
      }) : await apiClient.post('/workshop/requests', {
        type: domain === 'inspection' ? 'INSPECTION' : domain === 'repair' ? 'REPAIR' : 'MAINTENANCE',
        source: occurrence ? 'MAINTENANCE_PLAN' : domain === 'inspection' ? 'MANUAL' : 'ASSET_CONDITION',
        vehicleId: selected.assetType === 'VEHICLE' ? selected.asset.id : undefined,
        implementId: selected.assetType === 'IMPLEMENT' ? selected.asset.id : undefined,
        maintenanceOccurrenceId: occurrence?.id, issueDescription: notes.trim(),
      }));
      navigate(domain === 'inspection' ? `/xuong-btsc/dang-kiem?requestId=${data.id}` : `/xuong-btsc/${domain === 'repair' ? 'sua-chua' : 'bao-duong'}?requestId=${data.id}`);
    } catch (err: any) { setFormError(err.response?.data?.message || 'Không tạo được phiếu.'); }
    finally { setSaving(false); }
  };
  const createMany = async () => {
    const candidates = allRows.filter(row => checked.includes(row.id)).map(row => row.candidate).filter(Boolean);
    if (!canEdit || !candidates.length || saving) return;
    setSaving(true); setError('');
    try {
      const data = unwrap(await apiClient.post('/workshop/candidates/confirm', { candidates: candidates.map(({ assetType: kind, assetId, type }: any) => ({ assetType: kind, assetId, type })) }));
      setNotice(`Đã tạo ${data.created?.length || 0} phiếu. Bỏ qua ${data.skipped?.length || 0} tài sản đã có phiếu.`); await load();
    } catch (err: any) { setError(err.response?.data?.message || 'Không tạo được các phiếu đã chọn.'); }
    finally { setSaving(false); }
  };
  const saveMeters = async () => {
    if (!selected || user?.role !== 'SUPER_ADMIN' || !meters.hours.trim() && !meters.km.trim()) return;
    setSaving(true); setFormError('');
    try {
      await apiClient.patch(`/maintenance/implements/${selected.asset.id}/meters`, { totalMachineHours: meters.hours.trim() ? Number(meters.hours) : undefined, odoKm: meters.km.trim() ? Number(meters.km) : undefined });
      await load();
    } catch (err: any) { setFormError(err.response?.data?.message || 'Không cập nhật được chỉ số.'); }
    finally { setSaving(false); }
  };
  const stats = [
    { id: '', label: 'Tổng hồ sơ tiếp nhận', value: allRows.length, tone: 'gray' as Tone, icon: CalendarDays },
    { id: 'amber', label: domain === 'repair' ? 'Nông cụ hư hỏng' : domain === 'maintenance' ? 'Sắp tới hạn / Hao mòn' : 'Sắp tới hạn', value: domain === 'repair' ? allRows.filter(row => row.assetType === 'IMPLEMENT').length : allRows.filter(row => row.tone === 'amber').length, tone: 'amber' as Tone, icon: AlertTriangle },
    { id: 'red', label: domain === 'repair' ? 'Xe hư hỏng' : domain === 'maintenance' ? 'Tới hạn / Cần sửa' : 'Tới hạn / Quá hạn', value: domain === 'repair' ? allRows.filter(row => row.assetType === 'VEHICLE').length : allRows.filter(row => row.tone === 'red').length, tone: 'red' as Tone, icon: AlertTriangle },
    { id: domain === 'inspection' ? 'unknown' : domain === 'repair' ? 'unassigned' : 'gray', label: domain === 'inspection' ? 'Chưa có ngày hết hạn' : domain === 'repair' ? 'Chưa phân bổ đơn vị' : 'Chưa tới hạn / Tình trạng tốt', value: allRows.filter(row => domain === 'inspection' ? row.label === 'Chưa có hạn' : domain === 'repair' ? !row.asset.assignedUnitCode : row.tone === 'gray').length, tone: 'gray' as Tone, icon: CheckCircle2 },
  ];
  const alreadyPlanned = selected?.occurrence && ['SCHEDULED', 'IN_SERVICE'].includes(selected.occurrence.status);
  return <div className="space-y-5">
    <WorkshopNavigation domain={domain} section="intake" />
    <h1 className="sr-only">{titles[domain]}Xe/MMTB</h1>
    <PhoneDisclosure label={`Tổng quan tiếp nhận · ${allRows.length} hồ sơ`}>
    <div className="mobile-summary-grid grid auto-rows-fr grid-cols-2 gap-2.5 xl:grid-cols-4">{stats.map(stat => <button key={stat.id} onClick={() => { if (domain === 'repair' && ['amber', 'red'].includes(stat.id)) { setAssetType(stat.id === 'amber' ? 'IMPLEMENT' : 'VEHICLE'); setStatus(''); } else { setStatus(stat.id); setAssetType(''); } }} className={`flex h-full flex-col justify-between gap-1 rounded-xl border border-b-[3px] bg-white px-3.5 py-2.5 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm ${stat.tone === 'red' ? 'border-rose-400' : stat.tone === 'amber' ? 'border-amber-400' : 'border-slate-300'} ${status === stat.id ? 'ring-2 ring-emerald-600 bg-emerald-50/30' : ''}`}><div className="flex items-start justify-between gap-2"><span className="text-xs font-semibold text-slate-600">{stat.label}</span><span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${stat.tone === 'red' ? 'bg-rose-50 text-rose-600' : stat.tone === 'amber' ? 'bg-amber-50 text-amber-600' : 'bg-slate-100 text-slate-500'}`}><stat.icon className="h-3.5 w-3.5" /></span></div><p className={`mt-1 text-xl font-extrabold tabular-nums ${stat.tone === 'red' ? 'text-rose-700' : stat.tone === 'amber' ? 'text-amber-700' : 'text-slate-900'}`}>{stat.value.toLocaleString('vi-VN')}</p></button>)}</div>
    </PhoneDisclosure>
    <ListToolbar
    search={<>
      <label className="relative min-w-0"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><input aria-label="Tìm hồ sơ tiếp nhận" className={`${field} pl-9`} placeholder="Mã tài sản, biển số, tên, đơn vị..." value={search} onChange={event => setSearch(event.target.value)} /></label>
    </>}
    filters={<>
      {domain !== 'inspection' && <SelectText aria-label="Loại tài sản" className={`${field} sm:w-auto`} value={assetType} onChange={value => setAssetType(value)}><option value="">Tất cả tài sản</option><option value="VEHICLE">Xe / Máy</option><option value="IMPLEMENT">Nông cụ</option></SelectText>}
      <SelectText aria-label="Đơn vị sử dụng" className={`${field} sm:max-w-52`} value={unit} onChange={value => setUnit(value)}><option value="">Tất cả đơn vị</option>{units.map(value => <option key={value} value={value}>{value}</option>)}</SelectText>
      <SelectText aria-label="Mức theo dõi" className={`${field} sm:w-auto`} value={status} onChange={value => setStatus(value)}><option value="">Tất cả tình trạng</option>{domain !== 'repair' && <option value="amber">{domain === 'maintenance' ? 'Sắp tới hạn / Hao mòn' : 'Sắp tới hạn'}</option>}<option value="red">{domain === 'repair' ? 'Hư hỏng' : 'Tới hạn / Cần xử lý'}</option>{domain !== 'repair' && <option value="gray">Chưa cần xử lý / Chưa có hạn</option>}{domain === 'inspection' && <option value="unknown">Chưa có ngày hết hạn</option>}{domain === 'repair' && <option value="unassigned">Chưa phân bổ đơn vị</option>}</SelectText>
      {domain === 'inspection' && <SelectText aria-label="Khoảng sắp tới hạn" className={`${field} sm:w-auto`} value={windowDays} onChange={value => setWindowDays(Number(value))}>{[30, 45, 60].map(days => <option key={days} value={days}>Sắp tới hạn trong {days} ngày</option>)}</SelectText>}
    </>}
    actions={domain === 'repair' && canEdit && <Button size="sm" disabled={!checked.length || saving} onClick={() => void createMany()}>Tạo phiếu cho {checked.length} tài sản</Button>}
  />
    {domain === 'maintenance' && <p className="text-xs text-slate-500">Hao mòn nông cụ chỉ hiển thị đánh giá/số đo đã ghi nhận; không quy đổi giờ máy/km thành mức hao mòn. Đánh giá mới sẽ thực hiện tại phần mềm điều xe.</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">{notice}</p>}{error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <section aria-label="Danh sách tiếp nhận" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3"><h3 className="text-sm font-extrabold text-slate-800">Danh sách tiếp nhận <span className="ml-2 text-xs font-normal text-slate-500">{filtered.length} hồ sơ</span></h3>{}</div>
      <ResponsiveTable primaryColumns={domain === 'repair' && canEdit ? [0, 1, 3] : [0, 2]} paginate={false} className="w-full table-fixed text-left text-xs"><thead className="bg-slate-50 text-[11px] uppercase text-slate-500"><tr>{domain === 'repair' && canEdit && <th className="w-8 p-2"><input aria-label="Chọn trang hiện tại" type="checkbox" checked={visible.length > 0 && visible.every(row => checked.includes(row.id))} onChange={event => setChecked(event.target.checked ? [...new Set([...checked, ...visible.map(row => row.id)])] : checked.filter(id => !visible.some(row => row.id === id)))} /></th>}<th className="w-[26%] p-3">Tài sản / Đơn vị</th><th className="w-[23%] p-3">Nội dung tiếp nhận</th><th className="w-[31%] p-3">{domain === 'inspection' ? 'Ngày hết hạn / Còn lại' : domain === 'maintenance' ? 'Mốc / Ghi nhận' : 'Vị trí'}</th><th className="p-3">Tình trạng</th></tr></thead><tbody className="divide-y divide-slate-100">{loading ? <tr><td colSpan={5} className="py-12 text-center text-slate-500"><Loader2 className="mr-2 inline h-5 w-5 animate-spin" />Đang tải...</td></tr> : visible.map(row => <tr key={row.id} className="hover:bg-slate-50">{domain === 'repair' && canEdit && <td className="p-2"><input aria-label={`Chọn ${row.asset.code}`} type="checkbox" checked={checked.includes(row.id)} onChange={event => setChecked(event.target.checked ? [...checked, row.id] : checked.filter(id => id !== row.id))} /></td>}<td className="break-words p-3"><button className="text-left font-extrabold text-primary underline-offset-2 hover:underline" onClick={() => open(row)}>{row.asset.plate || row.asset.code}</button><p className="mt-1 text-slate-500">{row.asset.name}</p><p className="mt-1 text-[11px] text-slate-400">{row.asset.assignedUnitCode || 'Chưa phân bổ'} · {row.assetType === 'IMPLEMENT' ? 'Nông cụ' : 'Xe / Máy'}</p></td><td className="break-words p-3 text-slate-700">{row.content}</td><td className="break-words p-3 text-slate-600">{row.reference}</td><td className="p-3"><Badge variant={row.tone} size="sm">{row.label}</Badge>{row.occurrence && ['SCHEDULED', 'IN_SERVICE'].includes(row.occurrence.status) && <p className="mt-1 text-[11px] text-slate-500">Đã có phiếu xử lý</p>}</td></tr>)}{!loading && !visible.length && <tr><td colSpan={5} className="py-12 text-center text-slate-400">Không có hồ sơ phù hợp.</td></tr>}</tbody></ResponsiveTable>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 p-3 text-xs text-slate-500"><span>Trang {currentPage}/{totalPages} · Nhấn vào tài sản để xem chi tiết</span><PageSizeSelect value={pageSize} disabled={loading} onChange={size => { setPageSize(size); setPage(1); }} /><div className="flex gap-2"><Button variant="outline" size="sm" disabled={currentPage <= 1 || loading} icon={<ChevronLeft className="h-4 w-4" />} onClick={() => setPage(currentPage - 1)}>Trước</Button><Button variant="outline" size="sm" disabled={currentPage >= totalPages || loading} icon={<ChevronRight className="h-4 w-4" />} onClick={() => setPage(currentPage + 1)}>Sau</Button></div></div>
    </section>
    {selected && <Modal hideFooter size="lg" isOpen onClose={() => { if (!saving) setSelected(null); }} title={`${titles[domain]} · ${selected.asset.plate || selected.asset.code}`}><form onSubmit={event => { event.preventDefault(); void create(); }} className="space-y-4">
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm"><p className="font-bold">{selected.asset.code} · {selected.asset.name}</p><p className="mt-1 text-slate-500">Đơn vị: {selected.asset.assignedUnitCode || 'Chưa phân bổ'}</p><div className="my-2"><Badge variant={selected.tone}>{selected.label}</Badge></div><p>{selected.content}</p><p className="mt-1 font-semibold">{selected.reference}</p>{domain === 'inspection' && <p className="mt-2 text-slate-500">Ngày kiểm định: {date(selected.asset.inspectionDate)} · Lịch dự kiến: {date(selected.asset.nextInspectionDate)}</p>}{selected.assetType === 'IMPLEMENT' && <p className="mt-2 text-slate-500">Đánh giá mới tại phần mềm điều xe; số đo ở đây lấy từ lịch sử đã ghi nhận.</p>}<p className="mt-2 text-slate-500">Người phụ trách: {selected.asset.managerName || 'Chưa phân công'} {selected.asset.managerPhone || ''}</p></div>
      {formError && <p role="alert" className="text-sm text-rose-600">{formError}</p>}
      {canEdit && <><label className="block text-sm font-semibold">Nội dung tiếp nhận / yêu cầu xử lý <span className="text-rose-600">*</span><textarea required disabled={saving} className={`${field} mt-2`} rows={3} placeholder="Ghi thông tin cần xử lý để lập phiếu..." value={notes} onChange={event => setNotes(event.target.value)} /></label><p className="text-xs text-slate-500">Phiếu bắt đầu ở Tiếp nhận. Nhân sự điều hành ghi nhận thủ công từng bước tiếp theo.</p></>}
      {selected.assetType === 'IMPLEMENT' && domain === 'maintenance' && <details className="rounded-xl border p-3 text-sm"><summary className="cursor-pointer font-semibold">Chỉ số kỹ thuật / Các kỳ đã cấu hình</summary><p className="my-2 text-xs text-slate-500">Chỉ số giờ/km dùng cho các kỳ đã cấu hình, không phải đánh giá hao mòn.</p>{user?.role === 'SUPER_ADMIN' && <div className="space-y-2"><label className="block">Giờ máy<input aria-label="Giờ máy" type="number" min={selected.asset.totalMachineHours ?? 0} step="0.01" className={field} value={meters.hours} onChange={event => setMeters({ ...meters, hours: event.target.value })} /></label><label className="block">Km<input aria-label="Km" type="number" min={selected.asset.odoKm ?? 0} step="0.01" className={field} value={meters.km} onChange={event => setMeters({ ...meters, km: event.target.value })} /></label><Button type="button" variant="outline" disabled={saving || !meters.hours.trim() && !meters.km.trim()} onClick={() => void saveMeters()}>Lưu chỉ số</Button></div>}{periods.filter(period => period.implementId === selected.asset.id).map(period => <div key={period.id} className="mt-3 flex items-center justify-between gap-3 border-t pt-2"><span>{period.milestone?.label} · {number(period.progressPercent)}%</span>{canEdit && <Button type="button" size="sm" disabled={saving || !notes.trim() || ['SCHEDULED', 'IN_SERVICE'].includes(period.status)} onClick={() => void create(period)}>Tạo phiếu từ kỳ này</Button>}</div>)}</details>}
      <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={saving} onClick={() => setSelected(null)}>Đóng</Button>{canEdit && <Button type="submit" disabled={saving || !notes.trim() || alreadyPlanned}>{saving ? 'Đang tạo...' : alreadyPlanned ? 'Đã có phiếu xử lý' : 'Ghi nhận & Tạo phiếu'}</Button>}</div>
    </form></Modal>}
  </div>;
};
