import { NotificationProvider } from '../hooks/NotificationContext';
import React, { Suspense, useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { useAppStore } from '../store/useAppStore';
import { PermissionBoundary } from '../components/auth/PermissionBoundary';
import './mobile.css';

export const MainLayout: React.FC = () => {
  const isSidebarCollapsed = useAppStore(state => state.isSidebarCollapsed);
  const setSidebarCollapsed = useAppStore(state => state.setSidebarCollapsed);
  const { pathname } = useLocation();
  const selectedKLH = useAppStore(state => state.selectedKLH);
  const selectedRegion = useAppStore(state => state.selectedRegion);
  const selectedManagementUnit = useAppStore(state => state.selectedManagementUnit);
  const previousScope = useRef(`${selectedKLH}:${selectedRegion}:${selectedManagementUnit}`);
  useEffect(() => {
    const scope = `${selectedKLH}:${selectedRegion}:${selectedManagementUnit}`;
    if (previousScope.current === scope) return;
    previousScope.current = scope;
    window.dispatchEvent(new CustomEvent('thaco_refresh_current_page', { detail: { scopeChanged: true } }));
  }, [selectedKLH, selectedRegion, selectedManagementUnit]);
  useEffect(() => {
    if (window.matchMedia('(max-width: 767px)').matches) setSidebarCollapsed(true);
  }, [pathname, setSidebarCollapsed]);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const collapseOnSmallScreen = () => { if (media.matches) setSidebarCollapsed(true); };
    collapseOnSmallScreen();
    media.addEventListener('change', collapseOnSmallScreen);
    return () => media.removeEventListener('change', collapseOnSmallScreen);
  }, [setSidebarCollapsed]);

  return (
    <NotificationProvider><div className="fleet-app [--fleet-sidebar-width:252px] min-h-screen bg-[#F4F6F5] text-slate-800 flex flex-col antialiased">
      {/* Dynamic Left Sidebar */}
      <Sidebar />

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ease-in-out ${
          isSidebarCollapsed ? 'md:pl-[80px]' : 'md:pl-[var(--fleet-sidebar-width)]'
        }`}
      >
        {/* Sticky Topbar */}
        <Topbar />

        <main className="flex-1 p-3 sm:p-5 lg:p-6 w-full max-w-[1680px] mx-auto min-w-0">
          <Suspense fallback={<div className="flex min-h-[40vh] items-center justify-center text-sm text-slate-500" role="status">Đang tải màn hình...</div>}>
            <PermissionBoundary recordVisits><Outlet /></PermissionBoundary>
          </Suspense>
        </main>

        {/* Footer info */}
        <footer className="py-3.5 px-6 border-t border-slate-200/80 text-center text-xs text-slate-400 bg-white/60 shrink-0">
          © 2026 THACO AGRI
        </footer>
      </div>
    </div></NotificationProvider>
  );
};
