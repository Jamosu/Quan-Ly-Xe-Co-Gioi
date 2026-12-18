import { usePhoneLayout } from '../hooks/usePhoneLayout';
import { useScopeCatalog } from '../hooks/useScopeCatalog';
import { useWorkflowAlerts } from '../hooks/useWorkflowAlerts';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  User,
  Shield,
  LogOut,
  RefreshCw,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  MapPin,
  Menu,
  ClipboardList,
  Wrench,
  ArrowRightLeft,
  KeyRound,
} from 'lucide-react';
import { useAppStore, HeaderAlert, AlertItem } from '../store/useAppStore';
import { apiClient } from '../api/client';
import { canUseScreen, usePermissions } from '../store/usePermissions';
import { usesFixedUnitScope } from '../../../backend/src/permissions/permission-catalog';
import { ALERT_PURPOSE_LABELS, AlertPurpose, compareOperationalAlerts, groupAlertPurposes, navigateToAlert, resolveAlertTarget } from '../utils/alertNavigation';

import { KlhHeaderFilter } from '../components/filters/KlhHeaderFilter';
import { RegionHeaderFilter } from '../components/filters/RegionHeaderFilter';

const alertDisplayDate = (alert: { category?: string; metadataJson?: { expiryDate?: string } | null; createdAt?: string | Date }) => {
  if (alert.category === 'COMPLIANCE' && alert.metadataJson?.expiryDate) {
    const [year, month, day] = alert.metadataJson.expiryDate.split('-');
    return `${day}/${month}/${year}`;
  }
  return alert.createdAt
    ? new Date(alert.createdAt).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })
    : '';
};

const purposeIcons = {
  SOS: AlertCircle, MAINTENANCE: Wrench, DIARY: ClipboardList, SCHEDULE: ClipboardList,
  HANDOVER: ArrowRightLeft, BORROWING: KeyRound, GPS: MapPin,
} as const;

export const Topbar: React.FC = () => {
  const {
    systemAlerts,
    selectedKLH,
    selectedRegion,
    selectedManagementUnit,
    isGlobalRefreshing,
    setGlobalRefreshing,
    headerAlert,
    setHeaderAlert,
    setSystemAlerts,
    markAlertRead,
    currentUser,
    logout,
    isSidebarCollapsed,
    setSidebarCollapsed,
  } = useAppStore();
  const phone = usePhoneLayout();
  const complexes = useScopeCatalog('COMPLEX');
  const regions = useScopeCatalog('REGION');
  const klhLabel = complexes?.find(row => row.code === selectedKLH)?.name ?? (selectedKLH === 'ALL' ? 'Tất cả' : selectedKLH);
  const regionLabel = regions?.find(row => (row.metadataJson?.vehicleRegionCode || row.code) === selectedRegion)?.name;
  const [unitLabel, setUnitLabel] = useState('');
  const scopeLabel = [klhLabel, selectedManagementUnit !== 'ALL' ? unitLabel || 'Đơn vị đã chọn' : regionLabel].filter(Boolean).join(' · ');
  const [scopeOpen, setScopeOpen] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [selectedPurpose, setSelectedPurpose] = useState<AlertPurpose>();
  const [systemUnreadTotal, setSystemUnreadTotal] = useState(0);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const notificationRef = useRef<HTMLDivElement>(null);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const access = usePermissions(state => state.access);
  const permissionUserId = usePermissions(state => state.userId);
  const showScopeFilters = !!access && permissionUserId === String(currentUser?.id) && !usesFixedUnitScope(access.groupCode);
  const canReadAlerts = !!access && permissionUserId === String(currentUser?.id) && canUseScreen('alerts') && canUseScreen('menuAlertsOpen');
  const { items: workflowAlerts, markSeen, compliance: canReadComplianceReminders, explanations: canReadExplanationReminders } = useWorkflowAlerts();
  const complianceReportUrl = '/bao-cao/hieu-qua-van-hanh?report=tuan-thu';

  // Đóng dropdown khi click bên ngoài
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (
        notificationRef.current &&
        !notificationRef.current.contains(event.target as Node)
      ) {
        setShowNotifications(false);
      }
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(event.target as Node)
      ) {
        setShowUserMenu(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  // Tự động đóng dropdown khi chuyển trang
  useEffect(() => {
    setShowNotifications(false);
    setShowUserMenu(false);
  }, [location.pathname]);

  // ── Fetch real alerts from /alerts API ──────────────────────────────────
  const fetchAlerts = useCallback(async () => {
    if (!canReadAlerts) return;
    try {
      const complexParam = selectedKLH !== 'ALL' ? selectedKLH : undefined;
      const res = await apiClient.get('/alerts', { params: { bell: '1', limit: 8, complexCode: complexParam } });
      const payload = res.data?.data || res.data;
      const items = Array.isArray(payload) ? payload : payload?.items || [];
      if (Array.isArray(items)) {
        const current = useAppStore.getState();
        if (current.currentUser?.id === currentUser?.id && current.selectedKLH === selectedKLH && canUseScreen('alerts') && canUseScreen('menuAlertsOpen')) {
          setSystemAlerts(items);
          setSystemUnreadTotal(payload?.summary?.unread ?? items.filter(item => !item.isRead).length);
        }
      }
    } catch {
      // Silent fail – bell badge stays at 0 if API unreachable
    }
  }, [selectedKLH, setSystemAlerts, canReadAlerts, currentUser?.id]);

  useEffect(() => {
    if (!canReadAlerts) { setSystemAlerts([]); setSystemUnreadTotal(0); return; }
    void fetchAlerts();
    // Re-poll every 60 seconds to keep badge fresh
    const timer = setInterval(() => void fetchAlerts(), 60_000);
    const refresh = () => void fetchAlerts();
    const refreshGpsAlert = (event: Event) => { if ((event as CustomEvent<{ entityType?: string }>).detail?.entityType === 'GpsGeofenceSpeed') void fetchAlerts(); };
    window.addEventListener('thaco_alerts_refresh', refresh);
    window.addEventListener('operational-data-updated', refreshGpsAlert);
    return () => {
      clearInterval(timer);
      window.removeEventListener('thaco_alerts_refresh', refresh);
      window.removeEventListener('operational-data-updated', refreshGpsAlert);
    };
  }, [fetchAlerts, canReadAlerts, setSystemAlerts]);

  const unreadSystem = canReadAlerts ? systemAlerts.filter(item => !item.isRead) : [];
  const transferNotices = new Set(workflowAlerts.filter(alert => alert.sourceType === 'FLEET_ALLOCATION_NOTICE').map(alert => `${alert.sourceId}|${alert.title}`));
  const unreadAlerts = [
    ...unreadSystem.filter(alert => alert.alertType !== 'ALLOCATION_WORKFLOW' || !transferNotices.has(`${alert.sourceId}|${alert.title}`)),
    ...workflowAlerts.filter(alert => !alert.isRead),
  ].sort(compareOperationalAlerts);
  const alertGroups = groupAlertPurposes(unreadAlerts);
  const purposes = (Object.keys(ALERT_PURPOSE_LABELS) as AlertPurpose[]).filter(key =>
    alertGroups.has(key) || key === 'MAINTENANCE' && canReadAlerts || key === 'DIARY' && canReadComplianceReminders);
  const activePurpose = selectedPurpose && purposes.includes(selectedPurpose) ? selectedPurpose
    : purposes.find(purpose => alertGroups.has(purpose)) ?? purposes[0];
  const activeAlerts = activePurpose ? alertGroups.get(activePurpose) ?? [] : [];
  const unreadLabel = `${unreadAlerts.length}${canReadAlerts && systemUnreadTotal > unreadSystem.length ? '+' : ''}`;
  const openAlert = async (alert: (typeof systemAlerts)[number]) => {
    setShowNotifications(false);
    if (workflowAlerts.some(item => item.sourceType === alert.sourceType && item.id === alert.id)) {
      navigate(resolveAlertTarget(alert));
      try { await markSeen(alert); } catch { /* Keep the reminder until its receipt can be saved. */ }
      return;
    }
    await navigateToAlert(alert, navigate, markAlertRead, () => setSystemUnreadTotal(total => Math.max(0, total - 1)));
  };

  const handleLogout = () => {
    setShowUserMenu(false);
    logout();
    navigate('/login');
  };

  const getRoleBadge = (role?: string) => {
    switch (role) {
      case 'SUPER_ADMIN':
        return { label: 'Admin', color: 'bg-purple-100 text-purple-800' };
      case 'DISPATCHER':
        return { label: 'Người quản lý', color: 'bg-blue-100 text-blue-800' };
      case 'FARM_MANAGER':
        return { label: 'NS quản lý cơ giới', color: 'bg-emerald-100 text-emerald-800' };
      case 'WORKSHOP_MANAGER':
      case 'FUEL_STOREKEEPER':
        return { label: 'Nhân sự quản lý', color: 'bg-emerald-100 text-emerald-800' };
      case 'DRIVER':
        return { label: 'Tài xế', color: 'bg-amber-100 text-amber-800' };
      default:
        return { label: 'Người dùng', color: 'bg-slate-100 text-slate-800' };
    }
  };

  const roleInfo = getRoleBadge(currentUser?.role);
  if (access?.groupName && permissionUserId === String(currentUser?.id)) roleInfo.label = access.groupName;
  const displayName = currentUser?.role === 'SUPER_ADMIN' && currentUser?.username === 'admin' ? 'Admin' : currentUser?.fullName || currentUser?.username || 'Người dùng';
  const displayEmail = currentUser?.email || `${currentUser?.username || 'user'}@thacoagri.com.vn`;
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .slice(-2)
    .join('')
    .toUpperCase() || 'QL';

  const klhName = currentUser?.role === 'SUPER_ADMIN'
    ? 'Toàn bộ KLH'
    : currentUser?.complexName || currentUser?.assignedUnit || currentUser?.complexCode || currentUser?.unit || 'Chưa xác định KLH';

  // Listen to custom header alert events from any page / component
  useEffect(() => {
    const handleCustomAlert = (event: Event) => {
      const customEvent = event as CustomEvent<HeaderAlert>;
      if (customEvent.detail) {
        setHeaderAlert(customEvent.detail);
      }
    };
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason;
      // Do not duplicate if already handled by axios interceptor
      if (reason?.isAxiosError) return;
      const message = reason?.message || (typeof reason === 'string' ? reason : 'Lỗi không xác định khi tải dữ liệu');
      setHeaderAlert({
        type: 'error',
        message: `Lỗi hệ thống: ${message}`,
      });
    };

    window.addEventListener('thaco_header_alert', handleCustomAlert);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    return () => {
      window.removeEventListener('thaco_header_alert', handleCustomAlert);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    };
  }, [setHeaderAlert]);

  // Tự động xóa cảnh báo cũ khi chuyển trang
  useEffect(() => {
    setHeaderAlert(null);
  }, [location.pathname, setHeaderAlert]);

  // Tự động ẩn thông báo: success/info sau 4s, error/warning sau 5s (người dùng không cần bấm tắt thủ công)
  useEffect(() => {
    if (headerAlert) {
      const duration = headerAlert.type === 'error' || headerAlert.type === 'warning' ? 5000 : 4000;
      const timer = setTimeout(() => {
        setHeaderAlert(null);
      }, duration);
      return () => clearTimeout(timer);
    }
  }, [headerAlert, setHeaderAlert]);

  const handleGlobalRefresh = () => {
    setGlobalRefreshing(true);

    // 1. Phát sự kiện làm mới dữ liệu cho các trang/component lắng nghe
    window.dispatchEvent(
      new CustomEvent('thaco_refresh_current_page', {
        detail: { pathname: location.pathname },
      })
    );

    // Let the active page reload its data without restarting the whole app.
    setTimeout(() => setGlobalRefreshing(false), 350);
  };

  return (
    <header className="min-h-16 bg-white border-b border-slate-200 sticky top-0 z-20 px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-1 md:gap-0 min-w-0">
      <div className="flex items-center gap-2 md:hidden">
        <button type="button" aria-label="Mở menu chính" aria-controls="main-navigation" aria-expanded={!isSidebarCollapsed} onClick={() => setSidebarCollapsed(false)} className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-emerald-900"><Menu className="h-5 w-5" /></button>
        <span className="hidden min-[360px]:inline text-xs font-extrabold tracking-tight text-emerald-900">THACO AGRI</span>
      </div>
      {/* Left / Center: Global Complex Filter + Global Refresh Button + Header Alert */}
      <div className="contents md:flex md:items-center md:gap-2.5 min-w-0 md:flex-1 md:mr-4">
        {showScopeFilters && (
          <details open={!phone || scopeOpen} onToggle={event => { if (phone && event.target === event.currentTarget) setScopeOpen(event.currentTarget.open); }}
            className="fleet-mobile-scope order-last w-full rounded-xl text-xs font-semibold text-emerald-900 md:contents">
            <summary className="md:hidden">Phạm vi · {scopeLabel}</summary>
            <div id="header-scope-filters" aria-label="Phạm vi dữ liệu toàn hệ thống" className="flex w-full flex-wrap items-center gap-1.5 sm:gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-1.5 sm:p-2 md:w-auto">
              <span className="sr-only md:not-sr-only md:px-1 text-[11px] font-bold uppercase tracking-wide text-emerald-800 whitespace-nowrap">Phạm vi dữ liệu</span>
              <KlhHeaderFilter />
              <RegionHeaderFilter onUnitLabel={setUnitLabel} />
            </div>
          </details>
        )}

        {/* Nút Load lại dữ liệu đặt cạnh ô chọn Khu liên hợp, vừa làm mới dữ liệu và làm mới trang luôn */}
        <button
          type="button"
          onClick={handleGlobalRefresh}
          disabled={isGlobalRefreshing}
          aria-label="Làm mới dữ liệu và làm mới trang"
          title="Làm mới dữ liệu và làm mới trang"
          className="inline-flex h-11 w-11 md:h-9 md:w-9 items-center justify-center rounded-xl border border-[#d2e4d8] bg-[#f0f6f2] hover:bg-[#e6f1e9] text-emerald-800 transition-all cursor-pointer shadow-2xs active:scale-95 disabled:opacity-50 shrink-0"
        >
          <RefreshCw
            className={`h-4 w-4 text-emerald-700 transition-transform ${
              isGlobalRefreshing ? 'animate-spin text-emerald-600' : ''
            }`}
          />
        </button>

        {/* Thông báo lỗi / không có data / trạng thái ngay trên Header kế bên nút Refresh */}
        {headerAlert && (
          <div
            className={`order-last w-full md:order-none md:w-auto flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold shadow-xs animate-in fade-in slide-in-from-left-2 duration-200 min-w-0 md:max-w-md lg:max-w-xl ${
              headerAlert.type === 'error'
                ? 'bg-rose-50 border-rose-300 text-rose-800 shadow-rose-100'
                : headerAlert.type === 'warning'
                ? 'bg-amber-50 border-amber-300 text-amber-900 shadow-amber-100'
                : headerAlert.type === 'success'
                ? 'bg-emerald-50 border-emerald-300 text-emerald-900 shadow-emerald-100'
                : 'bg-blue-50 border-blue-300 text-blue-900 shadow-blue-100'
            }`}
          >
            {headerAlert.type === 'error' && (
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-600"></span>
              </span>
            )}
            {headerAlert.type === 'error' && <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />}
            {headerAlert.type === 'warning' && <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />}
            {headerAlert.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
            {headerAlert.type === 'info' && <Info className="w-4 h-4 text-blue-600 shrink-0" />}

            <span
              role={headerAlert.type === 'error' ? 'alert' : 'status'}
              className="min-w-0 break-words select-text"
              title={headerAlert.detail ? `${headerAlert.message} (${headerAlert.detail})` : headerAlert.message}
            >
              {headerAlert.message}
            </span>

            {headerAlert.type === 'error' && (
              <button
                type="button"
                onClick={handleGlobalRefresh}
                className="px-2 py-0.5 rounded-md bg-rose-200/80 hover:bg-rose-300 text-rose-900 font-bold text-[11px] shrink-0 transition-colors cursor-pointer ml-auto"
                title="Tải lại trang"
              >
                Tải lại
              </button>
            )}

            <button
              type="button"
              onClick={() => setHeaderAlert(null)}
              className={`p-1 rounded-md hover:bg-black/10 cursor-pointer shrink-0 transition-colors ${
                headerAlert.type === 'error'
                  ? 'text-rose-600 hover:text-rose-900'
                  : 'text-slate-400 hover:text-slate-700'
              }`}
              title="Đóng thông báo"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Right Actions: Notification & User */}
      <div className="flex items-center gap-1 md:gap-2.5 shrink-0">

        {/* SOS Emergency Bell */}
        <div className="relative" ref={notificationRef}>
          <button
            onClick={() => setShowNotifications(!showNotifications)}
            className="w-11 h-11 md:w-8 md:h-8 flex items-center justify-center rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 relative transition-colors"
            title="Thông báo & Cảnh báo"
            aria-label="Thông báo & Cảnh báo"
            aria-expanded={showNotifications}
            aria-controls={showNotifications ? 'topbar-alerts' : undefined}
          >
            <Bell className="w-4 h-4 text-slate-600" aria-hidden="true" />
            {unreadAlerts.length > 0 && (
              <span className="absolute -top-1 -right-1 bg-rose-600 text-white font-bold text-[9px] min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center border-2 border-white">
                {unreadLabel}
              </span>
            )}
          </button>

          {/* Notifications Dropdown */}
          {showNotifications && (
            <div id="topbar-alerts" className="fixed left-3 right-3 top-16 md:absolute md:left-auto md:top-auto md:right-0 mt-2 md:w-[420px] bg-white rounded-xl shadow-xl border border-slate-200 z-50 animate-in fade-in zoom-in-95 overflow-hidden">
              {/* Header */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 bg-slate-50/80">
                <div className="flex items-center gap-1.5">
                  <Bell className="w-3.5 h-3.5 text-slate-600" aria-hidden="true" />
                  <span className="font-bold text-xs text-slate-900">{canReadAlerts ? 'Thông báo & Cảnh báo' : 'Thông báo của tôi'}</span>
                </div>
                {(canReadAlerts || canReadComplianceReminders || canReadExplanationReminders) && (
                  <NavLink
                    to={canReadAlerts ? '/canh-bao/chua-xu-ly' : complianceReportUrl}
                    onClick={() => setShowNotifications(false)}
                    className="text-[11px] font-semibold text-emerald-700 hover:underline"
                  >
                    {canReadAlerts ? 'Xem tất cả' : 'Báo cáo tuân thủ'}
                  </NavLink>
                )}
              </div>

              <div className="max-h-[min(65dvh,26rem)] overflow-y-auto">
                {purposes.length > 0 && (
                  <div className="grid grid-cols-2 gap-1.5 border-b border-slate-100 p-2.5" role="group" aria-label="Loại cảnh báo">
                    {purposes.map(purpose => {
                      const Icon = purposeIcons[purpose as keyof typeof purposeIcons] ?? Bell;
                      const selected = purpose === activePurpose;
                      const hasUnread = alertGroups.has(purpose);
                      return <button type="button" key={purpose} aria-pressed={selected} onClick={() => setSelectedPurpose(purpose)}
                        className={`flex min-h-11 min-w-0 items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-xs font-semibold ${selected ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
                        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 flex-1 break-words">{ALERT_PURPOSE_LABELS[purpose]}</span>
                        {hasUnread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose-600" aria-label="Có mục chưa đọc" />}
                      </button>;
                    })}
                  </div>
                )}
                {activeAlerts.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-10 gap-2 text-center">
                    <CheckCircle2 className="w-8 h-8 text-emerald-600" aria-hidden="true" />
                    <p className="text-xs font-semibold text-slate-600">{activePurpose ? 'Mục này không có thông báo chưa đọc' : 'Không có thông báo chưa đọc'}</p>
                  </div>
                ) : (
                  <section aria-label={activePurpose ? ALERT_PURPOSE_LABELS[activePurpose] : undefined} className="divide-y divide-slate-100">
                    {activeAlerts.map((alert) => {
                      const isCrit = alert.severity === 'CRITICAL';
                      const isWarn = alert.severity === 'WARNING';
                      return (
                        <button
                          type="button"
                          key={`${alert.sourceType ?? ''}:${alert.id}`}
                          className="block w-full px-3 py-2.5 text-left hover:bg-slate-50 transition-colors sm:px-4"
                          onClick={() => void openAlert(alert)}
                        >
                          <div className="flex items-start gap-2.5">
                            <div className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 text-[10px] font-black border ${
                              alert.category === 'SOS' ? 'bg-rose-600 text-white border-rose-700'
                              : isCrit ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : isWarn ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-blue-50 text-blue-700 border-blue-200'
                            }`} aria-label={alert.category === 'SOS' ? 'SOS' : isCrit ? 'Khẩn cấp' : isWarn ? 'Cảnh báo' : 'Thông tin'}>
                              {alert.category === 'SOS' ? 'SOS' : isCrit ? '!' : isWarn ? '⚠' : 'i'}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">{alert.title}</p>
                              {(alert.vehicle?.plate || alert.vehicle?.code || alert.location) && (
                                <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                                  {(alert.vehicle?.plate || alert.vehicle?.code) && <span className="font-mono font-semibold text-slate-700">{alert.vehicle.plate || alert.vehicle.code}</span>}
                                  {alert.location && <><MapPin className="w-2.5 h-2.5 text-slate-400" /><span className="truncate">{alert.location}</span></>}
                                </p>
                              )}
                            </div>
                            <span className="text-[10px] text-slate-400 shrink-0 font-medium">{alertDisplayDate(alert)}</span>
                          </div>
                        </button>
                      );
                    })}
                  </section>
                )}
              </div>

              {/* Footer */}
              {activePurpose === 'DIARY' && canReadAlerts && canReadComplianceReminders && (
                <div className="px-4 py-2 border-t border-slate-100 text-center">
                  <NavLink to={complianceReportUrl} onClick={() => setShowNotifications(false)}
                    className="text-[11px] font-semibold text-emerald-700 hover:underline">
                    Mở báo cáo tuân thủ
                  </NavLink>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="h-6 w-px bg-slate-200 hidden sm:block" />

        {/* User Profile */}
        <div className="relative" ref={userMenuRef}>
          <button
            onClick={() => setShowUserMenu(!showUserMenu)}
            aria-label={`Tài khoản ${displayName}`}
            aria-expanded={showUserMenu}
            className="flex min-h-11 items-center gap-2.5 px-1 md:pl-1.5 md:pr-2 py-1 rounded-xl hover:bg-slate-50 transition-all text-left border border-transparent hover:border-slate-200"
          >
            <div className="w-8 h-8 rounded-full bg-emerald-100 text-emerald-800 font-bold text-xs flex items-center justify-center shrink-0 border border-emerald-200">
              {initials}
            </div>
            <div className="hidden md:block">
              <div className="text-xs font-bold text-slate-800 leading-tight flex items-center gap-1.5">
                {displayName} <span className="font-normal">({currentUser?.username})</span>
              </div>
              <div className="flex items-center gap-1 mt-0.5">
                <span className={`text-[9px] font-bold px-1.5 py-0.2 rounded ${roleInfo.color}`}>
                  {roleInfo.label}
                </span>
                <span className="text-[9px] font-semibold text-emerald-800 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                  {klhName}
                </span>
              </div>
            </div>
            <ChevronDown className="w-3 h-3 text-slate-400 hidden sm:block" />
          </button>

          {/* User Profile Dropdown Menu */}
          {showUserMenu && (
            <div className="absolute right-0 mt-2 w-60 bg-white rounded-xl shadow-xl border border-slate-200 p-2 z-50 animate-in fade-in zoom-in-95">
              <div className="px-3 py-2 border-b border-slate-100 mb-1">
                <div className="text-xs font-bold text-slate-800">{displayName}</div>
                <div className="text-[10px] text-slate-400 truncate">{displayEmail}</div>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${roleInfo.color}`}>
                    {roleInfo.label}
                  </span>
                  <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    {klhName}
                  </span>
                </div>
              </div>
              <NavLink
                to="/phan-quyen/nguoi-dung"
                onClick={() => setShowUserMenu(false)}
                className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 rounded-lg"
              >
                <User className="w-3.5 h-3.5 text-slate-400" />
                Quản lý người dùng
              </NavLink>
              <div className="border-t border-slate-100 my-1"></div>
              <button
                onClick={handleLogout}
                className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 rounded-lg text-left cursor-pointer transition-colors"
              >
                <LogOut className="w-3.5 h-3.5 text-rose-500" />
                Đăng xuất
              </button>
            </div>
          )}
        </div>
      </div>

    </header>
  );
};
