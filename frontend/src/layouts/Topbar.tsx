import { usePhoneLayout } from '../hooks/usePhoneLayout';
import { useScopeCatalog } from '../hooks/useScopeCatalog';
import { useNotifications } from '../hooks/NotificationContext';
import React, { useState, useEffect, useRef } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  Plus,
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
  Menu,
} from 'lucide-react';
import { useAppStore, HeaderAlert, AlertItem } from '../store/useAppStore';
import { apiClient } from '../api/client';
import { rememberAccount } from '../pages/auth/rememberedLogin';
import { canUsePath, usePermissions } from '../store/usePermissions';
import { REPAIR_STAFF_GROUP, usesFixedUnitScope } from '../../../backend/src/permissions/permission-catalog';
import { compareOperationalAlerts, requiresFollowUp, resolveAlertTarget } from '../utils/alertNavigation';

import { KlhHeaderFilter } from '../components/filters/KlhHeaderFilter';
import { RegionHeaderFilter } from '../components/filters/RegionHeaderFilter';
import { WorkflowNotice, OverdueDiaryNoticeDetails } from '../components/fleet/OverdueDiaryNotice';

import { Modal } from '../components/common/Modal';
const Notifications = React.lazy(() => import('../pages/alerts/NotificationsPage'));

export const Topbar: React.FC = () => {
  const {
    selectedKLH,
    selectedRegion,
    selectedManagementUnit,
    isGlobalRefreshing,
    setGlobalRefreshing,
    headerAlert,
    setHeaderAlert,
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
  const [showUserMenu, setShowUserMenu] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const access = usePermissions(state => state.access);
  const permissionUserId = usePermissions(state => state.userId);
  const showScopeFilters = !!access && permissionUserId === String(currentUser?.id) && !usesFixedUnitScope(access.groupCode) && access.groupCode !== REPAIR_STAFF_GROUP;
  const feed = useNotifications();
  const workflowAlerts = feed?.items || [];
  const unread = workflowAlerts.filter(item => !item.isRead).length;
  const pendingCount = workflowAlerts.filter(requiresFollowUp).length;
  const [inboxOpen, toggleInbox] = useState(false);
  const collapseKey = `thaco_notices_collapsed:${currentUser?.id}`;
  const [collapseChoice, setCollapseChoice] = useState<{ key: string; collapsed: boolean }>();
  const noticesCollapsed = React.useMemo(() => {
    if (collapseChoice?.key === collapseKey) return collapseChoice.collapsed;
    try { return localStorage.getItem(collapseKey) === '1'; }
    catch { return false; }
  }, [collapseKey, collapseChoice]);
  const setNoticesCollapsed = (collapsed: boolean) => {
    setCollapseChoice({ key: collapseKey, collapsed });
    try {
      if (collapsed) localStorage.setItem(collapseKey, '1');
      else localStorage.removeItem(collapseKey);
    } catch { /* Keep the choice in memory when browser storage is unavailable. */ }
  };
  useEffect(() => { toggleInbox(false); }, [location.pathname, location.search, currentUser?.id]);
  const [overdueDetailsId, setOverdueDetailsId] = useState<AlertItem['id']>();
  const overdueDetails = workflowAlerts.find(alert => alert.id === overdueDetailsId && alert.overdueDiary && !alert.overdueDiary.canExplain);
  const openBorrowingId = location.pathname === '/doi-xe/tiep-nhan'
    ? new URLSearchParams(location.search).get('borrowingId') : null;
  const notices = workflowAlerts.filter(alert => {
    if (feed?.isDeferred(alert) || (alert.isRead && !requiresFollowUp(alert))) return false;
    if (alert.status === 'RESOLVED' || alert.status === 'DISMISSED') return false;
    if (alert.overdueDiary) return location.pathname !== '/giai-trinh-ngoai-le';
    if (alert.pendingDiary) return !location.pathname.startsWith('/nhap-bao-cao-ngay');
    const target = resolveAlertTarget(alert);
    if (!target || !canUsePath(target) || target === location.pathname + location.search) return false;
    return alert.sourceType !== 'FLEET_BORROWING_REMINDER' || alert.sourceId !== openBorrowingId;
  }).sort((a, b) => Number(b.alertType === 'BORROWING_REVIEW') - Number(a.alertType === 'BORROWING_REVIEW')
    || Number(!!b.overdueDiary) - Number(!!a.overdueDiary) || compareOperationalAlerts(a, b));
  useEffect(() => { setOverdueDetailsId(undefined); }, [feed?.key]);

  // Đóng dropdown khi click bên ngoài
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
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
    setShowUserMenu(false);
  }, [location.pathname]);

  const openAlert = async (alert: AlertItem) => {
    if (alert.overdueDiary && !alert.overdueDiary.canExplain) {
      feed?.defer([alert]);
      setOverdueDetailsId(alert.id);
      return;
    }
    const path = resolveAlertTarget(alert);
    if (path && canUsePath(path)) navigate(path);
    else if (feed?.workflow) toggleInbox(true);
    else return;
    await feed?.markSeen(alert).catch(() => undefined);
  };

  const handleLogout = async () => {
    setShowUserMenu(false);
    rememberAccount();
    try {
      await apiClient.post('/auth/logout', {}, { timeout: 3000 });
    } catch {
      // Leave the local session even if the server cannot be reached.
    } finally {
      logout();
      navigate('/login', { replace: true, state: { manualLogin: true } });
    }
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
      // M_ID is absent from Fleet bundles. Keep browser diagnostics and any rejection involving Fleet code.
      if (message === "Cannot read properties of undefined (reading 'M_ID')") {
        const stack = typeof reason?.stack === 'string' ? reason.stack : '';
        if (!stack.includes(window.location.origin + '/')) return;
      }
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

      {/* Tài khoản */}
      <div className="flex items-center gap-1 md:gap-2.5 shrink-0">

        {feed?.workflow && <>
          {noticesCollapsed && notices.length > 0 && (
            <button type="button" title="Mở rộng thông báo" aria-label={`Mở rộng thông báo (${notices.length})`}
              onClick={() => setNoticesCollapsed(false)}
              className="flex h-11 shrink-0 items-center gap-1 rounded-xl border border-emerald-200 bg-emerald-50 px-2 text-sm font-semibold tabular-nums text-emerald-800 hover:bg-emerald-100 md:h-9">
              <Plus size={16} /><span className="hidden xl:inline">Thông báo</span>
              <span>{notices.length}</span>
            </button>
          )}
          <button type="button" aria-label="Thông báo" aria-haspopup="dialog" aria-expanded={inboxOpen}
            title={unread ? 'Thông báo chưa đọc (' + unread + ')' : pendingCount ? pendingCount + ' việc chờ xử lý' : 'Thông báo'} onClick={() => toggleInbox(!inboxOpen)}
            className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 md:h-9 md:w-9">
            <Bell size={20} />
            {!unread && pendingCount > 0 && <span title="Còn việc cần xử lý" className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white" />}
            {unread > 0 && <span className="absolute -right-1 -top-1 min-w-5 rounded-full border-2 border-white bg-rose-600 px-1 text-[10px] font-bold leading-4 text-white">{unread > 99 ? '99+' : unread}</span>}
          </button>
          {inboxOpen && <Modal isOpen title="Thông báo" size="3xl" onClose={() => toggleInbox(false)} hideFooter>
            <React.Suspense fallback={<p role="status">Đang tải thông báo…</p>}><Notifications /></React.Suspense>
          </Modal>}
        </>}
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

      {!noticesCollapsed && !inboxOpen && !overdueDetails && notices.length > 0 && <WorkflowNotice
        onCollapse={() => setNoticesCollapsed(true)}
        notices={notices} onClose={items => feed?.defer(items)} onOpen={alert => void openAlert(alert)}
        onInbox={() => toggleInbox(true)} />}
      {overdueDetails && <OverdueDiaryNoticeDetails key={overdueDetails.id} notice={overdueDetails} onClose={() => {
        setOverdueDetailsId(undefined);
        void feed?.markSeen(overdueDetails).catch(() => undefined);
      }} />}
    </header>
  );
};
