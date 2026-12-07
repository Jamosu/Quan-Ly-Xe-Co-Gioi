import { PhoneDisclosure } from '../../components/common/PhoneDisclosure';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';
import { ListToolbar } from '../../components/filters/ListToolbar';
import { useGpsManagementAccess } from '../../store/usePermissions';
import { SelectText } from '../../components/common/SelectText';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Link2, Radio, Search, Settings2 } from 'lucide-react';
import { gpsApi, GpsAddress, GpsAddressParts, GpsLive, GpsVehicle, GpsFence, GpsFenceSpeedAlert, gpsStateLabels } from '../../api/gpsApi';
import { useAppStore } from '../../store/useAppStore';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { GpsConnectionModal } from '../../components/fleet/GpsConnectionModal';
import { GpsVehicleSettingsModal } from '../../components/fleet/GpsVehicleSettingsModal';
import { GpsSourceDetails } from '../../components/fleet/GpsSourceDetails';
import { FleetGpsMap } from '../../components/maps/FleetGpsMap';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { GpsFenceSpeedModal } from '../../components/fleet/GpsFenceSpeedModal';
import { useGpsFences } from './useGpsFences';
import { GpsHistorySettings } from './GpsHistorySettings';
import { fencePopupHtml, fenceKindLabel } from '../../utils/gpsGeofences';
import { GpsMotion, gpsMotion, gpsMotionStyles, xmlEscape } from '../../utils/gpsPresentation';
import {
  VehicleIcon,
  resolveVehicleIconType,
} from '../../utils/vehicleIcons';

const displayTime = (value?: string | null) => (value ? new Date(value).toLocaleString('vi-VN') : 'Chưa nhận dữ liệu');

export const validGpsPoint = (vehicle?: GpsVehicle) =>
  !!vehicle?.gpsImei &&
  !!vehicle.lastGpsUpdate &&
  vehicle.currentLat != null &&
  vehicle.currentLng != null &&
  Number.isFinite(vehicle.currentLat) &&
  Number.isFinite(vehicle.currentLng) &&
  Math.abs(vehicle.currentLat) <= 90 &&
  Math.abs(vehicle.currentLng) <= 180 &&
  !(vehicle.currentLat === 0 && vehicle.currentLng === 0);

const managerLabel = (vehicle: GpsVehicle) => {
  const manager = vehicle.managerName ? vehicle : vehicle.managementUnit;
  return manager?.managerName ? `${manager.managerName}${manager.managerPhone ? ` (${manager.managerPhone})` : ''}` : '—';
};

const gpsAddress = (vehicle: GpsVehicle) => validGpsPoint(vehicle) ? vehicle.currentLocationName?.trim() || 'Chưa có địa chỉ' : 'Chưa có vị trí GPS';
const googleMapsUrl = (vehicle: GpsVehicle) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${vehicle.currentLat},${vehicle.currentLng}`)}`;
const addressFields = [['road', 'Đường'], ['commune', 'Xã / Phường'], ['district', 'Huyện / Quận'], ['province', 'Tỉnh / Thành phố'], ['country', 'Quốc gia']] as const;

const buildVehiclePopupHtml = (vehicle: GpsVehicle, mStyle: { label: string; color: string }, address?: string, googleAddress = false, parts?: GpsAddressParts | null) => {
  const plateOrCode = vehicle.plate || vehicle.code;
  const name = vehicle.name || vehicle.code;
  const unit = vehicle.managementUnit?.name || vehicle.assignedUnitCode || vehicle.assignedUnit || 'Chưa gán đơn vị';
  const region = vehicle.managementUnit?.parent?.name || '—';
  const complex = vehicle.complexName || vehicle.complexCode || '—';
  const typeName = vehicle.vehicleType?.name || vehicle.category || '—';
  const speed = vehicle.lastGpsUpdate && vehicle.currentSpeedKmH != null ? `${vehicle.currentSpeedKmH} km/h` : '—';
  const time = displayTime(vehicle.lastGpsUpdate);
  const driver = vehicle.defaultDriver
    ? `${vehicle.defaultDriver.fullName} ${vehicle.defaultDriver.phone ? `(${vehicle.defaultDriver.phone})` : ''}`
    : '—';
  const manager = managerLabel(vehicle);

  return `
    <div style="font-family: system-ui, -apple-system, sans-serif; width: 260px; max-width: 100%;">
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; margin-bottom: 6px;">
        <div>
          <div style="font-size: 14px; font-weight: 800; color: #0f172a; font-family: ui-monospace, monospace; letter-spacing: -0.02em;">${xmlEscape(plateOrCode)}</div>
          <div style="font-size: 10px; color: #64748b; margin-top: 1px;">${xmlEscape(name)}</div>
        </div>
        <span style="display: inline-block; flex-shrink: 0; padding: 2px 6px; border-radius: 9999px; font-size: 10px; font-weight: 700; background: ${mStyle.color}15; color: ${mStyle.color}; border: 1px solid ${mStyle.color};">
          ${mStyle.label}
        </span>
      </div>
      ${vehicle.offlineOver7Days ? '<div style="margin-bottom: 6px; color: #b91c1c; font-size: 11px; font-weight: 700;">⚠ Mất kết nối GPS quá 7 ngày</div>' : ''}
      <table style="width: 100%; font-size: 10.5px; border-collapse: collapse; line-height: 1.3; table-layout: fixed; overflow-wrap: anywhere;">
        <tbody>
          <tr>
            <td style="color: #64748b; padding: 2px 0; width: 36%;">🏢 Đơn vị:</td>
            <td style="font-weight: 700; color: #047857; padding: 2px 0;">${xmlEscape(unit)}</td>
          </tr>
          <tr>
            <td style="color: #64748b; padding: 2px 0;">🏭 Xí nghiệp:</td>
            <td style="font-weight: 700; color: #1e293b; padding: 2px 0;">${xmlEscape(region)}</td>
          </tr>
          <tr>
            <td style="color: #64748b; padding: 2px 0;">🌐 Khu liên hợp:</td>
            <td style="font-weight: 500; color: #334155; padding: 2px 0;">${xmlEscape(complex)}</td>
          </tr>
          <tr>
            <td style="color: #64748b; padding: 2px 0;">🚜 Chủng loại:</td>
            <td style="font-weight: 600; color: #1e293b; padding: 2px 0;">${xmlEscape(typeName)}</td>
          </tr>
          <tr>
            <td style="color: #64748b; padding: 2px 0;">⚡ Vận tốc:</td>
            <td style="font-weight: 700; color: ${vehicle.currentSpeedKmH ? '#059669' : '#475569'}; padding: 2px 0;">${xmlEscape(speed)}</td>
          </tr>
          <tr>
            <td style="color: #64748b; padding: 2px 0;">👨‍✈️ Tài xế:</td>
            <td style="font-weight: 600; color: ${vehicle.defaultDriver ? '#0f172a' : '#94a3b8'}; padding: 2px 0;">${xmlEscape(driver)}</td>
          </tr>
          <tr>
            <td style="color: #64748b; padding: 2px 0;">👔 Nhân sự QL:</td>
            <td style="font-weight: 700; color: #0f172a; padding: 2px 0;">${xmlEscape(manager)}</td>
          </tr>
          <tr>
            <td style="color: #64748b; padding: 2px 0;">🕒 GPS gần nhất:</td>
            <td style="color: #64748b; padding: 2px 0; font-size: 10px;">${xmlEscape(time)}</td>
          </tr>
          <tr>
            <td style="color: #64748b; padding: 2px 0; vertical-align: top;">📍 Địa chỉ:</td>
            <td style="font-weight: 600; color: #1e293b; padding: 2px 0;">${xmlEscape(address || gpsAddress(vehicle))}${googleAddress ? '<br/><a href="https://maps.google.com/" target="_blank" rel="noopener noreferrer" style="font-size: 10px; color: #5f6368;">Google Maps</a>' : ''}</td>
          </tr>
          ${parts ? addressFields.map(([key, label]) => `<tr><td style="color: #64748b; padding: 2px 0; vertical-align: top;">${label}:</td><td style="padding: 2px 0;">${xmlEscape(parts[key] || '—')}</td></tr>`).join('') : ''}
        </tbody>
      </table>
      <div style="margin-top: 6px; padding-top: 4px; border-top: 1px solid #f1f5f9; display: flex; justify-content: space-between; align-items: center; gap: 4px; flex-wrap: wrap;">
        <span style="font-size: 10px; color: #94a3b8;">${vehicle.gpsImei ? `IMEI: ${xmlEscape(vehicle.gpsImei)}` : 'Chưa ghép GPS'}</span>
        <a href="/gps/playback?vehicleId=${vehicle.id}" style="font-size: 11px; font-weight: 700; color: #0284c7; text-decoration: none;">Xem hành trình →</a>
        <a href="${googleMapsUrl(vehicle)}" target="_blank" rel="noopener noreferrer" style="font-size: 10px; font-weight: 600; color: #0284c7; text-decoration: none;">Mở vị trí trên Google Maps ↗</a>
      </div>
    </div>
  `;
};

export const TracksolidGPSPage: React.FC = () => {
  const selectedKLH = useAppStore((state) => state.selectedKLH);
  const selectedRegion = useAppStore((state) => state.selectedRegion);
  const user = useAppStore((state) => state.currentUser);
  const canConnect = useGpsManagementAccess();
  const [params] = useSearchParams();
  const [data, setData] = useState<GpsLive | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [savingPolling, setSavingPolling] = useState(false);
  const [search, setSearch] = useState('');
  const [motion, setMotion] = useState<GpsMotion | 'ALL'>('ALL');
  const [unit, setUnit] = useState('ALL');
  const [vehicleCategory, setVehicleCategory] = useState('ALL');
  const [follow, setFollow] = useState(true);
  const [popupSide, setPopupSide] = useState<'right' | 'left'>(() => {
    return (localStorage.getItem('thaco_gps_popup_side') as 'right' | 'left') || 'right';
  });
  const [selectedId, setSelectedId] = useState<number | null>(Number(params.get('vehicleId')) || null);
  const canEdit = ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER', 'WORKSHOP_MANAGER'].includes(user?.role || '');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(params.get('connect') === '1');
  const [connectionVehicleId, setConnectionVehicleId] = useState<number | undefined>();
  const { fences, error: fenceError } = useGpsFences(selectedKLH, selectedRegion, data?.pollIntervalMs || 60000);
  const [showFences, setShowFences] = useState(true);
  const [fenceSearch, setFenceSearch] = useState(''), [fenceIds, setFenceIds] = useState<string[]>([]);
  const [selectedFenceId, setSelectedFenceId] = useState(params.get('fenceId') || '');
  const [focusRegion, setFocusRegion] = useState<{ id: string; request: number }>();
  const [speedFence, setSpeedFence] = useState<GpsFence | null>(null);
  const [eventAlert, setEventAlert] = useState<GpsFenceSpeedAlert | null>(null);
  const [eventFocusId, setEventFocusId] = useState<number | null>(null);
  const [eventError, setEventError] = useState('');
  const requestVersion = useRef(0);
  const pendingLoad = useRef<number | null>(null);
  const refreshRequested = useRef(false);
  const googleMapRequired = useRef(false);
  useEffect(() => { setFenceIds([]); setFenceSearch(''); setSelectedFenceId(params.get('fenceId') || ''); setSpeedFence(null); setEventAlert(null); }, [selectedKLH, selectedRegion]);
  useEffect(() => {
    const vehicleId = Number(params.get('vehicleId'));
    if (vehicleId) setSelectedId(vehicleId);
    const fenceId = params.get('fenceId');
    if (fenceId) { setShowFences(true); setSelectedFenceId(fenceId); }
  }, [params]);

  const handleSetPopupSide = (side: 'right' | 'left') => {
    setPopupSide(side);
    localStorage.setItem('thaco_gps_popup_side', side);
  };

  const load = useCallback(async (linkedOnly = false): Promise<void> => {
    if (pendingLoad.current !== null) { if (!linkedOnly) refreshRequested.current = true; return; }
    const version = ++requestVersion.current;
    pendingLoad.current = version;
    try {
      const result = linkedOnly ? await gpsApi.live(selectedKLH, selectedRegion, true) : await gpsApi.live(selectedKLH, selectedRegion);
      if (version !== requestVersion.current) return;
      setData(previous => linkedOnly && previous ? { ...result, vehicles: [...result.vehicles, ...previous.vehicles.filter(vehicle => !vehicle.gpsImei && !result.vehicles.some(current => current.id === vehicle.id))] } : result);
      setError('');
    } catch (err: any) {
      if (version === requestVersion.current) {
        setError(err?.response?.data?.message || 'Không tải được GPS. Dùng Làm mới trên header để thử lại.');
      }
    } finally {
      if (pendingLoad.current === version) pendingLoad.current = null;
      if (version === requestVersion.current) {
        setLoading(false);
        if (refreshRequested.current) { refreshRequested.current = false; void load(); }
      }
    }
  }, [selectedKLH, selectedRegion]);

  useEffect(() => {
    setLoading(true);
    setData(null);
    void load();
    const refresh = () => {
      void load();
    };
    window.addEventListener('thaco_refresh_current_page', refresh);
    window.addEventListener('operational-data-updated', refresh);
    window.addEventListener('gps-vehicle-icons-updated', refresh);
    window.addEventListener('gps-geofences-updated', refresh);
    return () => {
      ++requestVersion.current;
      pendingLoad.current = null;
      refreshRequested.current = false;
      window.removeEventListener('thaco_refresh_current_page', refresh);
      window.removeEventListener('operational-data-updated', refresh);
      window.removeEventListener('gps-vehicle-icons-updated', refresh);
      window.removeEventListener('gps-geofences-updated', refresh);
    };
  }, [load]);

  const pollIntervalMs = data?.pollIntervalMs || 60000;
  const [historySettingsOpen, setHistorySettingsOpen] = useState(false);
  const refreshIntervalMs = data?.nextPollDelayMs || pollIntervalMs;
  useEffect(() => {
    const timer = window.setInterval(() => { void load(true); }, refreshIntervalMs);
    return () => window.clearInterval(timer);
  }, [load, refreshIntervalMs]);

  const savePolling = async (seconds: number) => {
    setSavingPolling(true);
    try {
      const result = await gpsApi.savePolling(seconds);
      setData(previous => previous ? { ...previous, ...result } : previous);
      setError('');
    } catch (err: any) { setError(err?.response?.data?.message || 'Không lưu được chu kỳ GPS. Cấu hình hiện tại được giữ nguyên.'); }
    finally { setSavingPolling(false); }
  };

  const allVehicles = data?.vehicles || [];
  const vehicles = useMemo(() => allVehicles.filter(vehicle => !!vehicle.gpsImei), [data?.vehicles]);
  const syncError = error || (data?.rateLimited ? null : data?.error);
  const icons = data?.icons || [];
  const editing = vehicles.find(vehicle => vehicle.id === editingId);

  const categoryOptions = [...new Map(vehicles.map(vehicle => [
    vehicle.vehicleType ? String(vehicle.vehicleType.id) : vehicle.category,
    vehicle.vehicleType?.name || vehicle.category,
  ] as const).filter(([key]) => !!key)).entries()].map(([key, label]) => ({
    key: key!, label, count: vehicles.filter(vehicle => (vehicle.vehicleType ? String(vehicle.vehicleType.id) : vehicle.category) === key).length,
  }));

  const filtered = useMemo(() => {
    return vehicles
      .filter((vehicle) => {
        if (unit !== 'ALL' && (vehicle.managementUnit ? String(vehicle.managementUnit.id) : vehicle.assignedUnitCode || vehicle.assignedUnit) !== unit) {
          return false;
        }
        if (vehicleCategory !== 'ALL' && (vehicle.vehicleType ? String(vehicle.vehicleType.id) : vehicle.category) !== vehicleCategory) return false;
        if (motion !== 'ALL' && gpsMotion(vehicle) !== motion) {
          return false;
        }
        if (search.trim()) {
          const term = search.trim().toLowerCase();
          const target = `${vehicle.code} ${vehicle.plate || ''} ${vehicle.name} ${vehicle.gpsImei || ''} ${
            vehicle.managementUnit?.name || vehicle.assignedUnitCode || ''
          } ${vehicle.regionName || vehicle.regionCode || ''}`.toLowerCase();
          return target.includes(term);
        }
        return true;
      })
      .sort((a, b) => Number(!!b.gpsImei) - Number(!!a.gpsImei));
  }, [vehicles, search, motion, unit, vehicleCategory]);

  const selected = filtered.find((vehicle) => vehicle.id === selectedId);
  const hasPoint = validGpsPoint(selected);
  const addressKey = `${selectedKLH}:${selectedRegion}:${selected?.id}:${selected?.gpsImei}:${selected?.currentLat}:${selected?.currentLng}`;
  const [addressResult, setAddressResult] = useState<{ key: string; value: GpsAddress | null; error: string; loading: boolean }>();
  useEffect(() => {
    let active = true, version = 0;
    if (!selected || !hasPoint) { setAddressResult(undefined); return; }
    const loadAddress = async () => {
      const request = ++version;
      setAddressResult({ key: addressKey, value: null, error: '', loading: true });
      try {
        const value = await gpsApi.address(selected.id, selectedKLH, selectedRegion);
        if (active && request === version) {
          const matches = value.vehicleId === selected.id && value.imei === selected.gpsImei && value.lat === selected.currentLat && value.lng === selected.currentLng;
          if (matches && value.source === 'GOOGLE') googleMapRequired.current = true;
          setAddressResult({ key: addressKey, value: matches ? value : null, error: matches ? value.error || '' : '', loading: false });
        }
      } catch (error: any) { if (active && request === version) setAddressResult({ key: addressKey, value: null, error: error?.response?.data?.message || 'Chưa tra được địa chỉ. Dùng Làm mới trên header để thử lại.', loading: false }); }
    };
    void loadAddress(); const refresh = () => { void loadAddress(); };
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => { active = false; window.removeEventListener('thaco_refresh_current_page', refresh); };
  }, [addressKey, selected?.currentLocationName, hasPoint]);
  const currentAddress = addressResult?.key === addressKey ? addressResult : undefined;
  const selectedAddress = currentAddress?.value?.address || (hasPoint ? selected?.currentLocationName?.trim() : null) || currentAddress?.error || (currentAddress?.loading ? 'Đang tra địa chỉ…' : selected ? gpsAddress(selected) : 'Chưa có vị trí GPS');
  const isGoogleAddress = currentAddress?.value?.source === 'GOOGLE';
  const addressParts = currentAddress?.value?.parts;
  const visibleFences = useMemo(() => fences.filter(fence => fence.active !== false && (!fenceIds.length || fenceIds.includes(fence.id)) && `${fence.name} ${fence.id}`.toLowerCase().includes(fenceSearch.trim().toLowerCase())), [fences, fenceIds, fenceSearch]);
  const regions = useMemo(() => showFences ? visibleFences.map(fence => ({ id: fence.id, type: fence.type, color: fence.color, label: fence.name, points: fence.points, radius: fence.type === 'circle' ? fence.radius : null, popupHtml: fencePopupHtml(fence) })) : [], [showFences, visibleFences]);
  const selectedFence = visibleFences.find(fence => fence.id === selectedFenceId);
  const speedAlerts = data?.speedAlerts || [];
  const linkedAlert = eventAlert || speedAlerts.find(alert => alert.vehicleId === Number(params.get('vehicleId')) && alert.sourceId === params.get('fenceId'));
  const showSpeedAlert = (alert: GpsFenceSpeedAlert) => { setEventAlert(alert); setEventFocusId(alert.id); setFollow(false); setSelectedId(alert.vehicleId); setUnit('ALL'); setVehicleCategory('ALL'); setMotion('ALL'); setSearch(''); setShowFences(true); setFenceSearch(''); setFenceIds([alert.sourceId]); setSelectedFenceId(alert.sourceId); };
  useEffect(() => { if (params.get('fenceId') && linkedAlert) { setEventFocusId(linkedAlert.id); setFollow(false); } }, [params, linkedAlert?.id]);
  useEffect(() => {
    let active = true; const id = Number(params.get('alertId')); setEventError('');
    if (Number.isSafeInteger(id) && id > 0) void gpsApi.speedAlert(id, selectedKLH, selectedRegion).then(alert => { if (active) showSpeedAlert(alert); }).catch(() => { if (active) setEventError('Không tải được sự kiện tốc độ trong phạm vi đang xem.'); });
    else { setEventAlert(null); setEventFocusId(null); }
    return () => { active = false; };
  }, [params, selectedKLH, selectedRegion]);

  // Markers for the map
  const markers = useMemo(() => {
    const result = filtered.filter(validGpsPoint).map((vehicle) => {
      const mStyle = gpsMotionStyles[gpsMotion(vehicle)];
      const iconType = resolveVehicleIconType(vehicle);
      const popupHtml = buildVehiclePopupHtml(vehicle, mStyle, vehicle.id === selected?.id ? selectedAddress : undefined, vehicle.id === selected?.id && isGoogleAddress, vehicle.id === selected?.id ? addressParts : undefined);

      return {
        id: vehicle.id,
        lat: vehicle.currentLat!,
        lng: vehicle.currentLng!,
        headingDegrees: vehicle.headingDegrees,
        label: vehicle.plate || vehicle.code,
        detail: `${mStyle.label} · ${vehicle.assignedUnitCode || vehicle.assignedUnit || ''}`,
        color: mStyle.color,
        iconType,
        imageDataUrl: icons.find(icon => icon.code === vehicle.gpsIcon)?.imageDataUrl,
        popupHtml,
      };
    });
    const evidence = linkedAlert?.metadataJson;
    if (evidence && Number.isFinite(evidence.lat) && Number.isFinite(evidence.lng) && Math.abs(evidence.lat) <= 90 && Math.abs(evidence.lng) <= 180 && !(evidence.lat === 0 && evidence.lng === 0)) result.push({ id: -linkedAlert!.id, lat: evidence.lat, lng: evidence.lng, headingDegrees: null, label: 'Vị trí sự kiện tốc độ', detail: `${linkedAlert!.title} · ${displayTime(linkedAlert!.occurredAt)}`, color: '#d97706', iconType: 'tracker', imageDataUrl: null, popupHtml: `<div>${xmlEscape(linkedAlert!.message)}<br/>${xmlEscape(displayTime(linkedAlert!.occurredAt))}</div>` });
    return result;
  }, [filtered, data?.icons, linkedAlert, selected?.id, selectedAddress, isGoogleAddress, addressParts]);

  const phone = usePhoneLayout();
  const [phoneGps, setPhoneGps] = useState<'map' | 'list'>('map');
  const gpsSwitch = phone ? <div className="gps-phone-switch" aria-label="Cách xem GPS">
    <button type="button" aria-pressed={phoneGps === 'map'} onClick={() => setPhoneGps('map')}>Bản đồ</button>
    <button type="button" aria-pressed={phoneGps === 'list'} onClick={() => setPhoneGps('list')}>Danh sách</button>
  </div> : null;
  return (
    <div className="space-y-4">
      {/* Page Title & Actions */}
      <h1 className="sr-only">GPS &amp; Giám sát phương tiện thời gian thực</h1>

      {syncError && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          {syncError}
        </p>
      )}
      {!syncError && data?.rateLimited && vehicles.length > 0 && (
        <p role="status" className="px-1 text-sm text-slate-600">
          {vehicles.some(validGpsPoint) ? 'Đang hiển thị vị trí GPS gần nhất.' : 'Đang chờ dữ liệu vị trí GPS.'}
        </p>
      )}

      {data && !data.configured && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          Chưa cấu hình kết nối Tracksolid. Liên hệ quản trị viên cấu hình backend.
        </p>
      )}

      {/* KPI Stat Cards by Operational Motion */}
      <PhoneDisclosure label={`Tổng quan GPS · ${vehicles.length} xe`}>
      <div className="mobile-summary-grid grid auto-rows-fr grid-cols-2 gap-2.5 lg:grid-cols-3 xl:grid-cols-6">
        <button
          onClick={() => setMotion('ALL')}
          className={`flex h-full flex-col justify-between gap-1 rounded-xl border border-b-[3px] border-emerald-500 bg-white px-3 py-2.5 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm ${motion === 'ALL' ? 'ring-2 ring-emerald-600 bg-emerald-50/40' : ''}`}
        >
          <p className="flex w-full items-start justify-between gap-1.5 text-[11px] font-semibold text-slate-600"><span>Tổng số thiết bị</span><span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700"><Radio className="h-3.5 w-3.5" /></span></p>
          <div>
            <p className="text-xl font-extrabold tabular-nums tracking-tight text-emerald-800">{loading || !data ? '—' : new Set(vehicles.map(vehicle => vehicle.gpsImei)).size}</p>
            <p className="mt-0.5 text-[10px] text-slate-500">Đã ghép xe trong phạm vi</p>
          </div>
        </button>
        {(['MOVING', 'IDLE', 'STOPPED', 'OFFLINE', 'OFFLINE_LONG'] as GpsMotion[]).map((state) => (
          <button
            key={state}
            onClick={() => setMotion(motion === state ? 'ALL' : state)}
            style={{ borderColor: gpsMotionStyles[state].color }}
            className={`flex h-full flex-col justify-between gap-1 rounded-xl border border-b-[3px] bg-white px-3 py-2.5 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm ${
              motion === state ? 'ring-2 ring-emerald-600 bg-emerald-50/30' : ''
            }`}
          >
            <p className="flex w-full items-start justify-between gap-1.5 text-[11px] font-semibold text-slate-600">
              <span>{gpsMotionStyles[state].label}</span>
              <span className="mt-0.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: gpsMotionStyles[state].color }} />
            </p>
            <div>
              <p className="text-xl font-extrabold tabular-nums tracking-tight" style={{ color: gpsMotionStyles[state].color }}>
                {loading || !data ? '—' : vehicles.filter((vehicle) => gpsMotion(vehicle) === state).length}
              </p>
              {state === 'OFFLINE_LONG' && <p className="mt-0.5 text-[10px] text-rose-700">Mất kết nối quá 7 ngày</p>}
            </div>
          </button>
        ))}
      </div>

      </PhoneDisclosure>

      {/* Filter Bar with Vehicle Type Selection */}
      <ListToolbar
    search={<>
      <label className="relative block">
            <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <input
              aria-label="Tìm xe GPS"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Biển số, mã MMTB, đơn vị hoặc IMEI"
              className="h-10 w-full rounded-xl border pl-9 pr-3 text-xs"
            />
          </label>
    </>}
    filters={<>
      <label className="min-w-[180px] flex-1 font-semibold text-slate-600">
          Đơn vị sử dụng
          <SelectText
            aria-label="Lọc đơn vị GPS"
            value={unit}
            onChange={value => setUnit(value)}
            className="mt-1 block h-9 w-full rounded-lg border px-2 text-xs"
          >
            <option value="ALL">Tất cả đơn vị trong phạm vi</option>
            {[...new Map(vehicles.map(vehicle => [
              vehicle.managementUnit ? String(vehicle.managementUnit.id) : vehicle.assignedUnitCode || vehicle.assignedUnit,
              vehicle.managementUnit?.name || vehicle.assignedUnitCode || vehicle.assignedUnit,
            ] as const).filter(([key]) => !!key)).entries()].map(([key, label]) => <option key={key!} value={key!}>{label}</option>)}
          </SelectText>
        </label>
      <label className="min-w-[200px] flex-1 font-semibold text-slate-600">
          Loại xe / Chủng loại
          <SelectText
            aria-label="Lọc loại xe GPS"
            value={vehicleCategory}
            onChange={value => setVehicleCategory(value)}
            className="mt-1 block h-9 w-full rounded-lg border px-2 text-xs font-medium"
          >
            <option value="ALL">Tất cả loại xe ({vehicles.length})</option>
            {categoryOptions.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label} ({opt.count})
              </option>
            ))}
          </SelectText>
        </label>
      <label className="min-w-[170px] flex-1 font-semibold text-slate-600">
          Trạng thái xe
          <SelectText
            aria-label="Lọc trạng thái GPS"
            value={motion}
            onChange={value => setMotion(value as GpsMotion | 'ALL')}
            className="mt-1 block h-9 w-full rounded-lg border px-2 text-xs"
          >
            <option value="ALL">Tất cả xe đã ghép</option>
            {Object.entries(gpsMotionStyles).filter(([value]) => value !== 'UNLINKED').map(([value, style]) => (
              <option key={value} value={value}>
                {style.label}
              </option>
            ))}
          </SelectText>
        </label>
      <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setMotion('ALL');
            setUnit('ALL');
            setVehicleCategory('ALL');
            setSearch('');
          }}
        >
          Xóa bộ lọc
        </Button>
      <label className="flex cursor-pointer items-center gap-2 select-none text-slate-700">
          <input
            type="checkbox"
            className="rounded border-slate-300 text-primary focus:ring-primary"
            checked={follow}
            onChange={(event) => setFollow(event.target.checked)}
          />
          Ghim theo dõi xe đang chọn
        </label>
    </>}
    actions={<PhoneDisclosure label="Cài đặt GPS">
      <div className="flex flex-wrap items-center gap-3">
          {user?.role === 'SUPER_ADMIN' && (
            <label className="flex items-center gap-2 text-xs text-slate-600">
              Chu kỳ cập nhật GPS
              <SelectText aria-label="Chu kỳ cập nhật GPS" title="Áp dụng chung cho hệ thống GPS. Khi Tracksolid giới hạn, thời gian chờ có thể lâu hơn." className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" value={pollIntervalMs / 1000} disabled={savingPolling || !data} onChange={value => { void savePolling(Number(value)); }}>
                {[30, 45, 60, 120].map(seconds => <option key={seconds} value={seconds}>{seconds} giây</option>)}
              </SelectText>
              {savingPolling && <span role="status">Đang lưu…</span>}
            </label>
          )}
          {user?.role === 'SUPER_ADMIN' && <Button variant="outline" disabled={!data} onClick={() => setHistorySettingsOpen(true)}>Lưu trữ hành trình</Button>}
          {canConnect && (
            <Button icon={<Link2 className="h-4 w-4" />} onClick={() => { setConnectionVehicleId(undefined); setConnecting(true); }}>
              Kết nối xe mới
            </Button>
          )}
        </div>
    </PhoneDisclosure>}
  />
      {historySettingsOpen && data && <GpsHistorySettings
        value={{ historyFullResolutionDays: data.historyFullResolutionDays ?? 7, historyReductionPercent: data.historyReductionPercent ?? 30 }}
        onSave={policy => {
          setData(previous => previous && { ...previous, ...policy });
          setHistorySettingsOpen(false);
        }}
        onClose={() => setHistorySettingsOpen(false)}
      />}

      {/* Main GPS Content: Vehicle List & Map */}
      <PhoneDisclosure label="Vùng giám sát">
      <section className="space-y-3 rounded-xl border bg-white p-3 text-xs">
        <div className="flex flex-wrap items-center gap-4"><label className="flex items-center gap-2 font-semibold"><input type="checkbox" checked={showFences} onChange={event => setShowFences(event.target.checked)} />Hiện vùng giám sát</label><Link to="/gps/geofence" className="font-semibold text-primary">Quản lý vùng →</Link></div>
        {fenceError && <p role="alert" className="text-amber-800">{fenceError}</p>}
        {showFences && <>
          <div className="grid gap-3 md:grid-cols-2"><label>Tìm vùng<input aria-label="Tìm vùng trên bản đồ" value={fenceSearch} onChange={event => setFenceSearch(event.target.value)} placeholder="Tên hoặc mã vùng" className="mt-1 h-9 w-full rounded-lg border px-3" /></label><label>Vùng hiển thị<SearchableSelect multiple ariaLabel="Chọn vùng trên bản đồ" value={fenceIds} onChange={setFenceIds} options={fences.filter(fence => fence.active !== false).map(fence => ({ value: fence.id, label: fence.name }))} placeholder="Tất cả vùng trong phạm vi" /></label></div>
          <p className="text-slate-500">{visibleFences.length} vùng hoạt động · bỏ trống lựa chọn để hiện tất cả.</p>
          {visibleFences.length > 0 && <div className="flex flex-wrap gap-2">{visibleFences.map(fence => <button type="button" key={fence.id} aria-pressed={selectedFenceId === fence.id} onClick={() => setSelectedFenceId(fence.id)} className={`rounded-lg border px-3 py-2 ${selectedFenceId === fence.id ? 'border-violet-600 bg-violet-50 text-violet-800' : ''}`}>{fence.name}</button>)}</div>}
          {selectedFence && <div className="flex flex-wrap items-center gap-3 rounded-lg bg-violet-50 p-3"><b>{selectedFence.name}</b><span>{fenceKindLabel(selectedFence)} · Hoạt động</span><Button size="sm" variant="outline" onClick={() => { setFollow(false); setFocusRegion({ id: selectedFence.id, request: Date.now() }); }}>Xem toàn vùng</Button>{canConnect && selectedFence.canDelete && <><Link to={`/gps/geofence?fenceId=${encodeURIComponent(selectedFence.id)}`} className="font-semibold text-primary">Điều chỉnh vùng →</Link>{selectedFence.vehicles.length > 0 && <Button size="sm" variant="outline" onClick={() => setSpeedFence(selectedFence)}>Giới hạn tốc độ</Button>}</>}</div>}
        </>}
      </section>
      </PhoneDisclosure>
      {eventError && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-xs">{eventError}</p>}
      {(data?.speedError || speedAlerts.length > 0) && <section className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs"><b>Thông báo tốc độ theo vùng · {speedAlerts.length} chưa xử lý</b>{data?.speedError && <p role="alert">{data.speedError}</p>}{speedAlerts.map(alert => <button key={alert.id} type="button" onClick={() => showSpeedAlert(alert)} className="block w-full rounded-lg bg-white p-3 text-left"><b>{alert.title}</b><span className="block">{alert.message}</span><span className="text-slate-500">{displayTime(alert.occurredAt)} · Xem xe và vùng →</span></button>)}</section>}
      {gpsSwitch}
      <div data-gps-view={phone ? phoneGps : undefined} className="gps-realtime-stage grid gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        {/* Left Side: Vehicle List */}
        <section className="gps-phone-list min-w-0 rounded-2xl border bg-white p-3 shadow-sm">
          
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
            <span>
              {search.trim() || vehicleCategory !== 'ALL' || unit !== 'ALL' || motion !== 'ALL'
                ? `${filtered.length} xe phù hợp bộ lọc`
                : `${filtered.length} xe trong danh sách`}
            </span>
            <span className="font-semibold text-emerald-700">{filtered.filter(validGpsPoint).length} xe có tọa độ</span>
          </div>

          <div className="mt-3 max-h-[360px] lg:max-h-[620px] space-y-2 overflow-y-auto pr-1">
            {filtered.map((vehicle) => {
              const mState = gpsMotion(vehicle);
              const mStyle = gpsMotionStyles[mState];
              const iconType = resolveVehicleIconType(vehicle);
              const isCurrent = vehicle.id === selected?.id;

              return (
                <div key={vehicle.id} className="relative">
                <button
                  onClick={() => { setSelectedId(vehicle.id); setEventFocusId(null); if (phone) setPhoneGps('map'); }}
                  className={`w-full rounded-xl border p-3 text-left transition-all ${
                    isCurrent
                      ? 'border-primary bg-emerald-50/50 ring-2 ring-primary/40 shadow-sm'
                      : 'border-slate-100 hover:border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <div
                          className="flex h-6 w-6 items-center justify-center rounded-full border bg-white shadow-xs"
                          style={{ borderColor: mStyle.color }}
                        >
                          <VehicleIcon imageDataUrl={icons.find(icon => icon.code === vehicle.gpsIcon)?.imageDataUrl} type={iconType} color={mStyle.color} size={14} />
                        </div>
                        <b className="font-mono text-sm font-extrabold text-slate-900">
                          {vehicle.plate || vehicle.code}
                        </b>
                      </div>
                      <span className="mt-1 block break-words text-xs text-slate-600">
                        {vehicle.name}
                      </span>
                    </div>
                    <Badge variant={mStyle.variant} className="text-[10px] shrink-0">
                      {mStyle.label}
                    </Badge>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-600">
                      {vehicle.managementUnit?.name || vehicle.assignedUnitCode || vehicle.assignedUnit || 'Chưa gán ĐV'}
                    </span>
                    {vehicle.regionCode && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-500">
                        {vehicle.regionName || vehicle.regionCode}
                      </span>
                    )}
                    {vehicle.currentSpeedKmH != null && vehicle.currentSpeedKmH > 0 && (
                      <span className="font-bold text-emerald-700">{vehicle.currentSpeedKmH} km/h</span>
                    )}
                  </div>

                  {vehicle.offlineOver7Days && <span className="mt-1 block text-[11px] font-bold text-rose-700">⚠ Mất kết nối GPS quá 7 ngày</span>}
                  <span className="mt-1.5 block pr-24 font-mono text-[10px] text-slate-400">
                    GPS: {displayTime(vehicle.lastGpsUpdate)}
                  </span>
                </button>
                <button type="button" aria-label={`Điều chỉnh ${vehicle.plate || vehicle.code}`} onClick={() => setEditingId(vehicle.id)} className="absolute bottom-2 right-2 flex items-center gap-1 rounded-lg border bg-white px-2 py-1 text-[11px] font-semibold text-primary"><Settings2 className="h-3 w-3" />Điều chỉnh</button>
                </div>
              );
            })}

            {!filtered.length && (
              <p className="p-4 text-center text-xs text-slate-500">
                {loading
                  ? 'Đang tải danh sách xe…'
                  : error
                  ? 'Không tải được danh sách xe.'
                  : 'Không tìm thấy xe trong phạm vi lọc.'}
              </p>
            )}
          </div>
        </section>

        {/* Right Side: Map & Detailed Table */}
        <section className="gps-phone-map min-w-0 overflow-hidden rounded-2xl border bg-white shadow-sm">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b p-4">
            <div className="flex items-center gap-2.5">
              {selected && (
                <div
                  className="flex h-8 w-8 items-center justify-center rounded-full border bg-slate-50"
                  style={{ borderColor: gpsMotionStyles[gpsMotion(selected)].color }}
                >
                  <VehicleIcon
                    type={resolveVehicleIconType(selected)}
                    imageDataUrl={icons.find(icon => icon.code === selected.gpsIcon)?.imageDataUrl}
                    color={gpsMotionStyles[gpsMotion(selected)].color}
                    size={20}
                  />
                </div>
              )}
              <div>
                <h2 className="font-bold text-slate-900">
                  {selected ? `${selected.plate ? `${selected.plate} · ` : ''}${selected.name} (${selected.code})` : 'Vị trí xe'}
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">Đồng bộ máy chủ Tracksolid: {displayTime(data?.lastSyncedAt)}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Left / Right Position Selector for Vehicle Info Card */}
              <div className="flex items-center rounded-lg border bg-slate-50 p-0.5 text-xs shadow-2xs">
                <span className="px-1.5 text-[11px] font-semibold text-slate-500">Vị trí thẻ:</span>
                <button
                  type="button"
                  title="Đặt bảng chi tiết xe ngang bên trái xe"
                  onClick={() => handleSetPopupSide('left')}
                  className={`rounded px-2 py-1 font-semibold transition-all ${
                    popupSide === 'left'
                      ? 'bg-primary text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                  }`}
                >
                  ◧ Bên trái
                </button>
                <button
                  type="button"
                  title="Đặt bảng chi tiết xe ngang bên phải xe"
                  onClick={() => handleSetPopupSide('right')}
                  className={`rounded px-2 py-1 font-semibold transition-all ${
                    popupSide === 'right'
                      ? 'bg-primary text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-white'
                  }`}
                >
                  ◨ Bên phải
                </button>
              </div>

              {selected?.gpsImei && (
                <Link
                  to={`/gps/playback?vehicleId=${selected.id}`}
                  className="inline-flex items-center rounded-lg border bg-white px-3 py-1.5 text-xs font-semibold text-primary hover:bg-slate-50"
                >
                  Xem lại hành trình →
                </Link>
              )}
              {selected && <Button size="sm" variant="outline" icon={<Settings2 className="h-4 w-4" />} onClick={() => setEditingId(selected.id)}>Điều chỉnh xe</Button>}
              {selected && canConnect && (
                <Button size="sm" variant="outline" onClick={() => { setConnectionVehicleId(selected.id); setConnecting(true); }}>
                  {selected.gpsImei ? 'Quản lý kết nối' : 'Ghép thiết bị GPS'}
                </Button>
              )}
            </div>
          </div>

          {/* Interactive Map */}
          <FleetGpsMap
            requireGoogleMap={googleMapRequired.current}
            markers={markers}
            regions={regions}
            selectedRegionId={selectedFenceId}
            onRegionSelect={setSelectedFenceId}
            focusRegion={focusRegion}
            preserveViewport
            selectedId={eventFocusId && linkedAlert ? -eventFocusId : selected?.id}
            followSelected={follow}
            popupSide={popupSide}
            onSelect={(id) => { if (Number(id) < 0) setEventFocusId(-Number(id)); else { setSelectedId(Number(id)); setEventFocusId(null); } }}
            fitKey={`${selectedKLH}:${xmlEscape(unit)}:${motion}:${vehicleCategory}:${search}:${popupSide}`}
          />

          {/* Map Legend */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t p-3 text-[11px] text-slate-600 bg-slate-50/50">
            <div className="flex flex-wrap gap-3">
              {Object.entries(gpsMotionStyles)
                .filter(([key]) => key !== 'UNLINKED')
                .map(([key, style]) => (
                  <span key={key} className="flex items-center gap-1.5 font-medium">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: style.color }} />
                    {style.label}
                  </span>
                ))}
            </div>
            <span className="text-[10px] text-slate-400">
              Biểu tượng xe theo cấu hình đã lưu; màu theo trạng thái GPS
            </span>
          </div>

          {!hasPoint && (
            <p className="border-t bg-slate-50 p-3 text-xs text-slate-500">
              {selected?.gpsImei ? 'Chưa có tọa độ GPS hợp lệ để hiển thị.' : 'Ghép thiết bị GPS để xem vị trí thật của xe.'}
            </p>
          )}

          {/* Detailed Vehicle Information Table */}
          {selected && (
            <div className="border-t bg-slate-50/40 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div
                    className="flex h-6 w-6 items-center justify-center rounded-full border bg-white shadow-xs"
                    style={{ borderColor: gpsMotionStyles[gpsMotion(selected)].color }}
                  >
                    <VehicleIcon
                      type={resolveVehicleIconType(selected)}
                    imageDataUrl={icons.find(icon => icon.code === selected.gpsIcon)?.imageDataUrl}
                      color={gpsMotionStyles[gpsMotion(selected)].color}
                      size={14}
                    />
                  </div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Bảng thông tin chi tiết: {selected.plate ? `${selected.plate} (${selected.code})` : selected.code}
                  </h3>
                  <Badge variant={gpsMotionStyles[gpsMotion(selected)].variant} className="text-[11px]">
                    {gpsMotionStyles[gpsMotion(selected)].label}
                  </Badge>
                  {selected.offlineOver7Days && <Badge variant="red">Mất kết nối GPS quá 7 ngày</Badge>}
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border bg-white shadow-xs">
                <table className="min-w-full divide-y divide-slate-200 text-xs">
                  <tbody className="divide-y divide-slate-100">
                    {/* Section 1: Đơn vị & Chủng loại xe */}
                    <tr className="bg-slate-100/60 font-semibold text-slate-700">
                      <td colSpan={4} className="px-3 py-1.5 text-[11px] uppercase tracking-wider text-slate-500">
                        1. Phân bổ Đơn vị & Chủng loại MMTB
                      </td>
                    </tr>
                    <tr>
                      <td className="w-1/4 px-3 py-2 text-slate-500">Biển số / Mã MMTB</td>
                      <td className="w-1/4 px-3 py-2 font-mono font-bold text-slate-900">
                        {selected.plate || 'Chưa gắn biển'} · <span className="font-normal text-slate-500">{selected.code}</span>
                      </td>
                      <td className="w-1/4 px-3 py-2 text-slate-500">Tên MMTB / Phương tiện</td>
                      <td className="w-1/4 px-3 py-2 font-medium text-slate-900">{selected.name}</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 text-slate-500">Đơn vị sử dụng (Phạm vi phụ trách)</td>
                      <td className="px-3 py-2 font-semibold text-emerald-800">
                        {selected.managementUnit?.name || selected.assignedUnitCode || selected.assignedUnit || 'Chưa gán đơn vị'}
                      </td>
                      <td className="px-3 py-2 text-slate-500">Xí nghiệp / Phân khu cấp trên</td>
                      <td className="px-3 py-2 font-semibold text-slate-800">
                        {selected.managementUnit?.parent?.name || '—'}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 text-slate-500">Khu liên hợp (KLH)</td>
                      <td className="px-3 py-2 font-medium text-slate-900">{selected.complexName || selected.complexCode || '—'}</td>
                      <td className="px-3 py-2 text-slate-500">Chủng loại phương tiện</td>
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        <div className="flex items-center gap-1.5">
                          <VehicleIcon
                            type={resolveVehicleIconType(selected)}
                    imageDataUrl={icons.find(icon => icon.code === selected.gpsIcon)?.imageDataUrl}
                            color={gpsMotionStyles[gpsMotion(selected)].color}
                            size={16}
                          />
                          <span>{selected.vehicleType?.name || selected.category || '—'}</span>
                        </div>
                      </td>
                    </tr>

                    {/* Section 2: Vận hành & Giám sát GPS */}
                    <tr className="bg-slate-100/60 font-semibold text-slate-700">
                      <td colSpan={4} className="px-3 py-1.5 text-[11px] uppercase tracking-wider text-slate-500">
                        2. Giám sát GPS & Vận hành thời gian thực
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 text-slate-500">Trạng thái vận hành</td>
                      <td className="px-3 py-2">
                        <Badge variant={gpsMotionStyles[gpsMotion(selected)].variant}>
                          {gpsMotionStyles[gpsMotion(selected)].label}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-slate-500">Vận tốc tại mẫu GPS</td>
                      <td className="px-3 py-2 font-bold text-slate-900">
                        {selected.lastGpsUpdate && selected.currentSpeedKmH != null ? `${selected.currentSpeedKmH} km/h` : '—'}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 text-slate-500">Tọa độ GPS</td>
                      <td className="px-3 py-2 font-mono text-slate-800">
                        {hasPoint ? `${selected.currentLat!.toFixed(6)}, ${selected.currentLng!.toFixed(6)}` : 'Chưa có tọa độ'}
                      </td>
                      <td className="px-3 py-2 text-slate-500">Khóa điện ACC / Vệ tinh</td>
                      <td className="px-3 py-2 text-slate-800">
                        {selected.accOn === null ? 'Chưa có ACC' : selected.accOn ? '🟢 BẬT (Đang nổ máy)' : '⚪ TẮT máy'} ·{' '}
                        {selected.satellites ?? '—'} vệ tinh
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 text-slate-500">Cập nhật vị trí gần nhất</td>
                      <td className="px-3 py-2 font-medium text-slate-800">{displayTime(selected.lastGpsUpdate)}</td>
                      <td className="px-3 py-2 text-slate-500">Tín hiệu thiết bị (Heartbeat)</td>
                      <td className="px-3 py-2 text-slate-800">{displayTime(selected.heartbeatTime)}</td>
                    </tr>

                    <tr>
                      <td className="px-3 py-2 align-top text-slate-500">Địa chỉ tại mẫu GPS</td>
                      <td colSpan={3} className="break-words px-3 py-2 font-medium text-slate-800">{selectedAddress}{isGoogleAddress && <a href="https://maps.google.com/" target="_blank" rel="noopener noreferrer" className="mt-1 block text-[10px] font-normal text-slate-500">Google Maps</a>}{currentAddress?.error && selected.currentLocationName && <p className="mt-1 text-xs font-normal text-amber-700">{currentAddress.error}</p>}{hasPoint && <a href={googleMapsUrl(selected)} target="_blank" rel="noopener noreferrer" className="mt-1 block text-xs font-semibold text-primary">Mở vị trí trên Google Maps ↗</a>}</td>
                    </tr>
                    {addressFields.map(([key, label]) => <tr key={key}><td className="px-3 py-2 align-top text-slate-500">{label}</td><td colSpan={3} className="break-words px-3 py-2 text-slate-800">{addressParts?.[key] || '—'}</td></tr>)}

                    {/* Section 3: Nhân sự & Thông số kỹ thuật */}
                    <tr className="bg-slate-100/60 font-semibold text-slate-700">
                      <td colSpan={4} className="px-3 py-1.5 text-[11px] uppercase tracking-wider text-slate-500">
                        3. Tài xế, Quản lý & Thông số kỹ thuật
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 text-slate-500">Tài xế phụ trách</td>
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        {selected.defaultDriver
                          ? `${selected.defaultDriver.fullName} ${selected.defaultDriver.phone ? `(${selected.defaultDriver.phone})` : ''}`
                          : <span className="font-normal text-slate-400">— (Để trống / Chưa phân công)</span>}
                      </td>
                      <td className="px-3 py-2 text-slate-500">Nhân sự quản lý MMTB</td>
                      <td className="px-3 py-2 font-semibold text-slate-900">
                        {managerLabel(selected)}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 text-slate-500">Hãng sản xuất / Model</td>
                      <td className="px-3 py-2 text-slate-800">
                        {selected.manufacturer
                          ? `${selected.manufacturer} ${selected.modelName ? `- ${selected.modelName}` : ''}`
                          : selected.modelName || 'Chưa có dữ liệu'}
                      </td>
                      <td className="px-3 py-2 text-slate-500">Bình nhiên liệu / Định mức</td>
                      <td className="px-3 py-2 text-slate-800">
                        {selected.fuelTankCapacity != null ? `${selected.fuelTankCapacity} lít` : '—'} ·{' '}
                        {(selected.effectiveFuelQuotaRate ?? selected.fuelQuotaRate) != null ? `${selected.effectiveFuelQuotaRate ?? selected.fuelQuotaRate} ${(selected.effectiveFuelQuotaUnit ?? selected.fuelQuotaUnit) === 'L_PER_HOUR' ? 'L/h' : (selected.effectiveFuelQuotaUnit ?? selected.fuelQuotaUnit) === 'L_PER_KM' ? 'L/100km' : (selected.effectiveFuelQuotaUnit ?? selected.fuelQuotaUnit) === 'L_PER_HA' ? 'L/ha' : '(chưa có đơn vị)'}` : '—'}
                      </td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 text-slate-500">Thiết bị GPS (IMEI)</td>
                      <td className="px-3 py-2 font-mono font-semibold text-slate-900">
                        {selected.gpsImei || 'Chưa ghép thiết bị'} {selected.deviceModel ? `(${selected.deviceModel})` : ''}
                      </td>
                      <td className="px-3 py-2 text-slate-500">Trạng thái thiết bị</td>
                      <td className="px-3 py-2 font-medium text-slate-800">
                        {gpsStateLabels[selected.connectionState]}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <GpsSourceDetails device={selected.tracksolidDevice} location={selected.tracksolidLocation} />
            </div>
          )}
        </section>
      </div>

      <p className="flex items-start gap-2 text-xs text-slate-500">
        <Radio className="h-4 w-4 shrink-0" />
        Trạng thái trên bản đồ dựa trên kết nối, tốc độ và khóa điện ACC của mẫu GPS Tracksolid Pro. Bản đồ vệ tinh hiển thị vị trí thực địa của phương tiện trên các nông trường THACO AGRI.
      </p>

      {editing && <GpsVehicleSettingsModal key={editing.id} vehicle={editing} icons={icons} canEditIcon={canEdit} onClose={() => setEditingId(null)} onSaved={() => {
        setEditingId(null);
        window.dispatchEvent(new Event('operational-data-updated'));
      }} />}
      {speedFence && <GpsFenceSpeedModal key={speedFence.id} fence={speedFence} onClose={() => setSpeedFence(null)} onSaved={() => setSpeedFence(null)} />}
      {connecting && canConnect && (
        <GpsConnectionModal
          key={connectionVehicleId || 'new'}
          vehicles={allVehicles}
          initialVehicleId={connectionVehicleId}
          onClose={() => setConnecting(false)}
          onConnected={(id) => {
            setSelectedId(id);
            window.dispatchEvent(new Event('operational-data-updated'));
          }}
        />
      )}
    </div>
  );
};
