import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  BookOpen,
  LayoutDashboard,
  Briefcase,
  Navigation,
  Truck,
  FileSpreadsheet,
  Wrench,
  ClipboardCheck,
  BarChart3,
  Database,
  ShieldCheck,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  History,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { canUsePath, MECHANICAL_PERSONNEL_PATH, usePermissions } from '../store/usePermissions';
import { WORKSHOP_ROUTES } from '../config/workshopRoutes';
import { isFleetAdmin, showsDailyWorkMenu, WORKSHOP_TICKET_TRACKING_ENABLED } from '../../../backend/src/permissions/permission-catalog';
import { fleetCatalogLinks } from '../config/fleetCatalogs';

interface NavSubItem {
  label: string;
  path: string;
}

interface NavItem {
  label: string;
  path: string;
  children?: NavSubItem[];
}

export interface NavGroup {
  id: string;
  icon: React.ReactNode;
  title: string;
  path?: string;
  badge?: number;
  badgeColor?: string;
  children?: NavItem[];
}

const UserGuide = React.lazy(() => import('./UserGuide'));

export const Sidebar: React.FC = () => {
  const isSidebarCollapsed = useAppStore(state => state.isSidebarCollapsed);
  const toggleSidebar = useAppStore(state => state.toggleSidebar);
  const currentUser = useAppStore(state => state.currentUser);
  const setSidebarCollapsed = useAppStore(state => state.setSidebarCollapsed);
  const [guideOpen, setGuideOpen] = useState(false);
  const loadedId = usePermissions(state => state.userId);
  const sidebarRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (isSidebarCollapsed || !window.matchMedia('(max-width: 767px)').matches) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusable = () => Array.from(sidebarRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled])') || []).filter(element => element.getClientRects().length);
    focusable()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSidebarCollapsed(true);
      if (event.key !== 'Tab') return;
      const items = focusable(), first = items[0], last = items.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', onKey); previousFocus?.focus(); };
  }, [isSidebarCollapsed, setSidebarCollapsed]);
  const access = usePermissions(state => state.access);
  const location = useLocation();

  const NAV_MODULES: NavGroup[] = [
    { id: 'dashboard', icon: <LayoutDashboard className="w-4 h-4" />, title: 'Dashboard', path: '/dashboard' },
    { id: 'workplace', icon: <Briefcase className="w-4 h-4" />, title: 'Workplace', path: '/workplace' },
    { id: 'fleet', icon: <Truck className="w-4 h-4" />, title: 'Quản lý Xe & MMTB', path: '/doi-xe' },
    { id: 'rental', icon: <Truck className="w-4 h-4" />, title: 'Quản lý Xe & MMTB thuê', path: '/doi-xe/xe-thue' },
    ...([{
      id: 'allocation', icon: <FileSpreadsheet className="w-4 h-4" />, title: 'Phân bổ & Mượn Xe/MMTB', children: [
        { label: 'Phân xe', path: '/doi-xe/phan-xe' },
        { label: 'Lịch sử biến động xe', path: '/doi-xe/lich-su' },
        { label: 'Nhu cầu bổ sung xe', path: '/doi-xe/nhu-cau-bo-sung' },
        { label: 'Mượn xe MMTB', path: '/doi-xe/tiep-nhan' },
      ]
    }]),
    {
      id: 'daily-work', icon: <ClipboardCheck className="w-4 h-4" />, title: 'Công việc hằng ngày', children: [
        { label: 'Kế hoạch đơn vị', path: '/ke-hoach-xi-nghiep' },
        { label: 'Giao công việc', path: '/giao-cong-viec' },
        { label: 'Nhập báo cáo ngày', path: '/nhap-bao-cao-ngay' },
        { label: 'Đợt & Lũy kế', path: '/giao-cong-viec/dot-cong-viec' },
        { label: 'Ngoại lệ vận hành', path: '/ngoai-le-van-hanh' },
        { label: 'Kiểm tra hiện trường', path: '/kiem-tra-hien-truong' },
        { label: 'Giải trình ngoại lệ', path: '/giai-trinh-ngoai-le' },
      ],
    },
    {
      id: 'gps', icon: <Navigation className="w-4 h-4" />, title: 'GPS & Giám sát', children: [
        { label: 'Bản đồ Xe/MMTB', path: '/gps/realtime' },
        { label: 'Lịch sử hành trình', path: '/gps/playback' },
        { label: 'Thiết bị GPS & Cảm biến', path: '/doi-xe/gps-cam-bien' },
        { label: 'Vùng giám sát', path: '/gps/geofence' },
        { label: 'Cảnh báo tốc độ & Vùng', path: '/gps/speed-alert' },
        { label: 'Nhật ký mất kết nối', path: '/gps/offline-logs' },
      ]
    },
    {
      id: 'workshop', icon: <Wrench className="w-4 h-4" />, title: 'Theo dõi trạng thái xe', children: [
        { label: 'Đăng kiểm', path: WORKSHOP_ROUTES.inspection },
        ...(WORKSHOP_TICKET_TRACKING_ENABLED ? [
          { label: 'Sửa chữa', path: WORKSHOP_ROUTES.repairTracking },
          { label: 'Bảo dưỡng', path: WORKSHOP_ROUTES.maintenanceTracking },
        ] : []),
      ]
    },
    {
      id: 'reports', icon: <BarChart3 className="w-4 h-4" />, title: 'Báo cáo', children: [
        { label: 'Tổng hợp', path: '/bao-cao/so-sanh-klh' },
        { label: 'Báo cáo ngày tổng hợp', path: '/bao-cao/danh-sach-lenh-dieu-xe' },
        { label: 'Hiệu quả, năng suất & nhu cầu', path: '/bao-cao/hieu-qua-van-hanh' },
        { label: 'Nhật ký hoạt động xe', path: '/bao-cao/xe-ngay' },
        { label: 'Bảng kê nhiên liệu xe', path: '/bao-cao/nhien-lieu-theo-xe' },
        { label: 'Lịch sử từng xe', path: '/bao-cao/lich-su-xe' },
      ]
    },
    {
      id: 'master-data', icon: <Database className="w-4 h-4" />, title: 'Danh mục', children: [
        ...fleetCatalogLinks(canUsePath).map(item => ({ label: item.title, path: item.path })),
        ...(!canUsePath('/danh-muc/co-cau-don-vi') && canUsePath(MECHANICAL_PERSONNEL_PATH)
          ? [{ label: 'Nhân sự phụ trách', path: MECHANICAL_PERSONNEL_PATH }] : []),
      ]
    },
    {
      id: 'alerts', icon: <History className="w-4 h-4" />, title: 'Lịch sử cảnh báo', path: '/canh-bao/lich-su'
    },
    {
      id: 'permissions', icon: <ShieldCheck className="w-4 h-4" />, title: 'Quản trị hệ thống', children: [
        { label: 'Người dùng & Tài khoản', path: '/phan-quyen/nguoi-dung' },
        { label: 'Nhóm quyền & Nhân sự nhập liệu', path: '/phan-quyen/nhom-quyen' },
        { label: 'Nhật ký hệ thống', path: '/phan-quyen/audit' },
      ]
    },
  ];
  const visibleModules = NAV_MODULES
    .filter(module => module.id !== 'daily-work' || isFleetAdmin(currentUser) || showsDailyWorkMenu(access?.groupCode))
    .map(module => ({ ...module, children: module.children?.map(child => ({ ...child, children: child.children?.filter(sub => canUsePath(sub.path)) })).filter(child => child.children ? !!child.children.length : canUsePath(child.path) && (child.path !== '/kiem-tra-hien-truong' || currentUser?.role === 'SUPER_ADMIN' || !!access?.groupId)) })).filter(module => module.path ? canUsePath(module.path) : !!module.children?.length);
  const showGuide = !!currentUser && loadedId === String(currentUser.id) && !!access && (access.isActive || isFleetAdmin(currentUser)) && visibleModules.length > 0;
  const isActivePath = (path: string) => {
    const basePath = path.split('?')[0];
    return location.pathname === basePath ||
      (basePath === '/nhap-bao-cao-ngay' && location.pathname === '/nhap-bao-cao-ngay/tao-moi') ||
      (basePath === '/doi-xe/phan-xe' && location.pathname === '/doi-xe/giao-nhan') ||
      (basePath === '/doi-xe' && ['/doi-xe/mau', '/doi-xe/ho-so-xe', '/doi-xe/mmtb', '/doi-xe/thiet-bi', '/doi-xe/tai-san-khac'].includes(location.pathname)) ||
      (basePath === WORKSHOP_ROUTES.repairTracking && location.pathname === WORKSHOP_ROUTES.damagedAssets) ||
      (basePath === WORKSHOP_ROUTES.maintenanceTracking && location.pathname === WORKSHOP_ROUTES.maintenancePlan);
  };

  // Accordion state - auto collapses when navigating to dashboard
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    if (location.pathname === '/danh-muc') return { 'master-data': true };
    if (location.pathname === '/dashboard' || location.pathname === '/workplace' || location.pathname === '/') {
      return {};
    }
    const initial: Record<string, boolean> = {};
    visibleModules.forEach((mod) => {
      const isChildActive = mod.children?.some(
        (c) =>
          isActivePath(c.path) ||
          (c.path !== '/dashboard' && c.path !== '/danh-muc' && c.path !== '/doi-xe' && location.pathname.startsWith(c.path)) ||
          c.children?.some((sub) => location.pathname === sub.path || location.pathname.startsWith(sub.path))
      );
      if (isChildActive) initial[mod.id] = true;
    });
    return initial;
  });

  // Sub-accordion state for items with sub-children.
  const [openSubGroups, setOpenSubGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    visibleModules.forEach((mod) => {
      mod.children?.forEach((child) => {
        if (child.children && child.children.length > 0) {
          const isSubActive = child.children.some(
            (sub) => location.pathname === sub.path || location.pathname.startsWith(sub.path)
          );
          if (isSubActive) {
            initial[child.path] = true;
          }
        }
      });
    });
    return initial;
  });

  // Sync menu state with active route
  React.useEffect(() => {
    if (location.pathname === '/danh-muc') {
      setOpenGroups({ 'master-data': true });
      setOpenSubGroups({});
    } else if (location.pathname === '/dashboard' || location.pathname === '/workplace' || location.pathname === '/') {
      setOpenGroups({});
      setOpenSubGroups({});
    } else {
      const activeGroup = visibleModules.find((mod) =>
        mod.children?.some(
          (c) =>
            isActivePath(c.path) ||
            (c.path.split('?')[0] !== '/dashboard' && c.path.split('?')[0] !== '/danh-muc' && c.path.split('?')[0] !== '/doi-xe' && location.pathname.startsWith(c.path.split('?')[0])) ||
            c.children?.some((sub) => location.pathname === sub.path || location.pathname.startsWith(sub.path))
        )
      );

      if (activeGroup) {
        setOpenGroups({ [activeGroup.id]: true });

        // Tự động gộp (collapse) các sub-group không thuộc trang đang xem
        const newSubState: Record<string, boolean> = {};
        activeGroup.children?.forEach((child) => {
          if (child.children && child.children.length > 0) {
            const isSubActive = child.children.some(
              (sub) => location.pathname === sub.path || location.pathname.startsWith(sub.path)
            );
            if (isSubActive) {
              newSubState[child.path] = true;
            }
          }
        });
        setOpenSubGroups(newSubState);
      } else {
        setOpenSubGroups({});
      }
    }
  }, [location.pathname, location.search, access, currentUser?.id]);

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => {
      const willOpen = !prev[id];
      if (willOpen) {
        return { [id]: true };
      }
      return {};
    });
  };

  return (
    <>
      {!isSidebarCollapsed && <button type="button" aria-label="Đóng menu" onClick={() => setSidebarCollapsed(true)} className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[2px] md:hidden" />}
      <aside
        ref={sidebarRef}
        id="main-navigation"
        aria-label="Menu chính"
        onClick={event => { if ((event.target as Element).closest('a[href]') && window.matchMedia('(max-width: 767px)').matches) setSidebarCollapsed(true); }}
        className={`fixed inset-y-0 left-0 z-50 md:z-30 flex-col bg-[#1D513E] text-slate-200 transition-all duration-250 ease-in-out border-r border-[#346550] ${isSidebarCollapsed ? 'hidden md:flex w-[80px]' : 'flex w-[var(--fleet-sidebar-width,252px)] max-w-[85vw]'
          }`}
      >
        {/* Brand Header */}
        {isSidebarCollapsed ? (
          <div className="h-16 relative flex items-center justify-center border-b border-white/10 shrink-0 bg-[#184936] px-2">
            <NavLink
              to="/dashboard"
              onClick={() => setOpenGroups({})}
              className="flex items-center justify-center p-1.5 rounded-xl hover:bg-white/5 transition-all group focus:outline-none"
              title="THACO AGRI - Về trang chủ"
            >
              <img
                src="/favicon.png"
                alt="THACO AGRI"
                className="h-10 w-auto max-h-[42px] object-contain drop-shadow transition-transform group-hover:scale-105"
              />
            </NavLink>

            <button
              onClick={toggleSidebar}
              className="absolute -right-3.5 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-full bg-[#32684F] hover:bg-[#39795C] text-white border border-[#52836B] shadow-md transition-all hover:scale-110 z-30 focus:outline-none cursor-pointer"
              title="Mở rộng menu"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="h-16 flex items-center px-3.5 border-b border-white/10 shrink-0 justify-between bg-[#184936]">
            <NavLink
              to="/dashboard"
              onClick={() => setOpenGroups({})}
              className="flex items-center gap-2 overflow-hidden text-decoration-none"
            >
              <img
                src="/logo-white-fix.png"
                alt="THACO AGRI"
                className="h-6 max-w-[185px] w-auto object-contain block shrink-0"
              />
            </NavLink>

            <button
              onClick={toggleSidebar}
              className="w-7 h-7 flex items-center justify-center rounded-lg bg-white/5 hover:bg-white/15 text-emerald-50/90 hover:text-white transition-colors shrink-0 cursor-pointer"
              title="Thu gọn menu"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>
        )}

        {!isSidebarCollapsed && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[min(36%,260px)] overflow-hidden">
            <div
              className="absolute -right-6 w-[220px] max-w-full aspect-[76/61] bg-[#A5D487] opacity-[0.14]"
              style={{
                bottom: showGuide ? 48 : -12,
                mask: 'url(/favicon.png) center / contain no-repeat',
                WebkitMask: 'url(/favicon.png) center / contain no-repeat',
              }}
            />
          </div>
        )}
        {/* Navigation Links Scrollable Area */}
        <nav className="flex-1 overflow-y-auto sidebar-scrollbar px-2 py-2.5 space-y-0.5">
          {visibleModules.map((group) => {
            // Direct Link (e.g. Dashboard, Fleet)
            if (!group.children || group.children.length === 0) {
              const isDirectActive = group.path ? isActivePath(group.path) : location.pathname === '/dashboard';

              return (
                <div key={group.id} className="mb-0.5">
                  <NavLink
                    end
                    to={group.path || '/dashboard'}
                    onClick={() => {
                      setOpenGroups({});
                    }}
                    title={isSidebarCollapsed ? group.title : undefined}
                    className={`flex items-center rounded-lg text-[13px] leading-[18px] font-semibold transition-all focus:outline-none ${isSidebarCollapsed
                      ? 'w-11 h-11 mx-auto justify-center'
                      : 'w-full justify-between px-3 py-2'
                      } ${isDirectActive
                        ? 'bg-[#32684F] text-[#E1F4AA] font-bold shadow-sm'
                        : 'text-emerald-50/90 hover:bg-white/5 hover:text-white'
                      }`}
                  >
                    <div className={`flex items-center min-w-0 ${isSidebarCollapsed ? 'justify-center' : 'gap-2.5'}`}>
                      <span className={`shrink-0 ${isDirectActive ? 'text-[#E1F4AA]' : 'text-emerald-50/90'} ${isSidebarCollapsed ? '[&>svg]:w-5 [&>svg]:h-5' : ''}`}>
                        {group.icon}
                      </span>
                      {!isSidebarCollapsed && <span className="whitespace-nowrap">{group.title}</span>}
                    </div>

                    {!isSidebarCollapsed && group.badge !== undefined && (
                      <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${group.badgeColor || 'bg-slate-700 text-white'}`}>
                        {group.badge}
                      </span>
                    )}
                  </NavLink>
                </div>
              );
            }

            // Expandable Group with Sub-items
            const isGroupOpen = !!openGroups[group.id];
            const hasActiveChild = (group.id === 'master-data' && location.pathname === '/danh-muc') || group.children.some(
              (c) =>
                isActivePath(c.path) ||
                (c.path.split('?')[0] !== '/dashboard' && c.path.split('?')[0] !== '/danh-muc' && c.path.split('?')[0] !== '/doi-xe' && location.pathname.startsWith(c.path.split('?')[0])) ||
                c.children?.some((sub) => location.pathname === sub.path || location.pathname.startsWith(sub.path))
            );

            return (
              <div key={group.id} className="mb-0.5">
                <div
                  className={`flex items-center rounded-lg text-[13px] leading-[18px] font-semibold transition-all ${isSidebarCollapsed
                    ? 'w-11 h-11 mx-auto justify-center'
                    : 'w-full justify-between'
                    } ${hasActiveChild
                      ? 'bg-[#32684F] text-[#E1F4AA] font-bold shadow-sm'
                      : isGroupOpen
                        ? 'bg-white/[0.06] text-white'
                        : 'text-emerald-50/90 hover:bg-white/5 hover:text-white'
                    }`}
                >
                  <button
                    type="button"
                    title={isSidebarCollapsed ? group.title : undefined}
                    onClick={() => {
                      if (isSidebarCollapsed) toggleSidebar();
                      toggleGroup(group.id);
                    }}
                    className={`flex min-w-0 items-center focus:outline-none ${isSidebarCollapsed
                      ? 'w-full h-full justify-center p-0'
                      : 'flex-1 gap-2 px-2.5 py-2 text-left'
                      }`}
                  >
                    <span className={`shrink-0 ${hasActiveChild ? 'text-[#E1F4AA]' : 'text-emerald-50/90'} ${isSidebarCollapsed ? '[&>svg]:w-5 [&>svg]:h-5' : ''}`}>
                      {group.icon}
                    </span>
                    {!isSidebarCollapsed && <span className="whitespace-nowrap">{group.title}</span>}
                  </button>


                  {!isSidebarCollapsed && (
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        toggleGroup(group.id);
                      }}
                      aria-label={`Mở menu ${group.title}`}
                      className="flex items-center gap-1.5 shrink-0 px-2 py-2 focus:outline-none"
                    >
                      {group.badge !== undefined && (
                        <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-extrabold ${group.badgeColor || 'bg-slate-700 text-white'}`}>
                          {group.badge}
                        </span>
                      )}
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-emerald-50/90 transition-transform duration-200 ${isGroupOpen ? 'rotate-180 text-white' : ''
                          }`}
                      />
                    </button>
                  )}
                </div>

                {/* Sub-items */}
                {!isSidebarCollapsed && isGroupOpen && (
                  <div className="ml-5 pl-3 pr-1 py-1 border-l border-white/15 space-y-0.5 animate-in fade-in slide-in-from-top-1 duration-150">
                    {group.children.map((child) => {
                      if (child.children && child.children.length > 0) {
                        const isSubGroupActive =
                          location.pathname === child.path ||
                          child.children.some(
                            (sub) => location.pathname === sub.path || location.pathname.startsWith(sub.path)
                          );
                        const isSubGroupOpen = !!openSubGroups[child.path];

                        return (
                          <div key={child.path} className="space-y-0.5 my-0.5">
                            <NavLink
                              to={child.path}
                              onClick={() => {
                                setOpenSubGroups((prev) => ({
                                  ...prev,
                                  [child.path]: !prev[child.path],
                                }));
                              }}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[13px] leading-[18px] font-semibold transition-all focus:outline-none ${isSubGroupActive
                                ? 'text-[#E1F4AA] font-bold bg-white/10 border border-white/20 shadow-xs'
                                : 'text-emerald-50/90 hover:text-white hover:bg-white/5 border border-transparent'
                                }`}
                            >
                              <span className="truncate">{child.label}</span>
                              <ChevronDown
                                className={`w-3.5 h-3.5 text-emerald-50/90 transition-transform duration-200 ${isSubGroupOpen ? 'rotate-180 text-[#E1F4AA]' : ''
                                  }`}
                              />
                            </NavLink>

                            {/* Sub-children list — chỉ hiển thị khi sub-group được mở */}
                            {isSubGroupOpen && (
                              <div className="pl-3 ml-2 border-l border-white/15 space-y-0.5 py-0.5 animate-in fade-in slide-in-from-top-1 duration-150">
                                {child.children.map((sub) => {
                                  const isSubActive =
                                    location.pathname === sub.path ||
                                    `${location.pathname}${location.search}` === sub.path;
                                  return (
                                    <NavLink
                                      key={sub.path}
                                      to={sub.path}
                                      className={`block px-2.5 py-1 rounded-md text-[13px] leading-[18px] transition-all relative focus:outline-none ${isSubActive
                                        ? 'text-white font-bold bg-white/15 before:content-[""] before:absolute before:left-[-15px] before:top-1/2 before:-translate-y-1/2 before:w-1.5 before:h-1.5 before:rounded-full before:bg-[#E1F4AA]'
                                        : 'text-emerald-50/90 hover:text-white hover:bg-white/5 font-normal'
                                        }`}
                                    >
                                      {sub.label}
                                    </NavLink>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      }

                      const isChildActive =
                        isActivePath(child.path) ||
                        (child.path.split('?')[0] === '/doi-xe/tai-san-khac' && location.pathname.startsWith('/doi-xe/tai-san-khac'));
                      return (
                        <Link
                          key={child.path}
                          aria-current={isChildActive ? 'page' : false}
                          to={child.path}
                          className={`block px-2.5 py-1.5 rounded-lg text-[13px] leading-[18px] font-semibold transition-all relative focus:outline-none ${isChildActive
                            ? 'text-[#E1F4AA] font-bold bg-white/10 border border-white/20 shadow-xs before:content-[""] before:absolute before:left-[-15px] before:top-1/2 before:-translate-y-1/2 before:w-1.5 before:h-1.5 before:rounded-full before:bg-[#E1F4AA]'
                            : 'text-emerald-50/90 hover:text-white hover:bg-white/5 border border-transparent'
                            }`}
                        >
                          {child.label}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {showGuide && <div className="shrink-0 p-3 border-t border-white/10">
          <button type="button" aria-label="Hướng dẫn sử dụng" title="Hướng dẫn sử dụng" aria-haspopup="dialog"
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-white/10 text-white hover:bg-white/20 py-3 text-sm font-semibold"
            onClick={() => {
              if (window.matchMedia('(max-width: 767px)').matches) setSidebarCollapsed(true);
              setGuideOpen(true);
            }}>
            <BookOpen size={18} />{!isSidebarCollapsed && 'Hướng dẫn sử dụng'}
          </button>
        </div>}
      </aside>
      {showGuide && guideOpen && <React.Suspense fallback={<div role="status" className="fixed inset-0 z-50 grid place-items-center bg-white">Đang tải hướng dẫn…</div>}>
        <UserGuide modules={visibleModules} onClose={() => setGuideOpen(false)} />
      </React.Suspense>}
    </>
  );
};
