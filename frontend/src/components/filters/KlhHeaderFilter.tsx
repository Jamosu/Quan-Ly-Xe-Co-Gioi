import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import { driverManagementApi } from '../../api/driverManagementApi';

export interface KlhItem {
  id: string;
  name: string;
  code: string;
}

const DEFAULT_KLH_LIST: KlhItem[] = [
  { id: 'ALL', name: 'Tất cả Khu liên hợp', code: 'ALL' },
];

export const KlhHeaderFilter: React.FC = () => {
  const { selectedKLH, setSelectedKLH, setSelectedRegion, currentUser } = useAppStore();
  const catalog = useScopeCatalog('COMPLEX');
  const [scope, setScope] = useState<{ userId: string; complexes: string[] } | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const unrestricted = !currentUser || ['SUPER_ADMIN', 'DISPATCHER'].includes(currentUser.role) && currentUser.application !== 'UNIT_DISPATCH';
  const useUnitScope = !unrestricted && currentUser?.role === 'FARM_MANAGER';
  const accountComplex = catalog?.find(row => row.code === currentUser?.complexCode || row.code === currentUser?.unit || row.name === currentUser?.unit);
  const grantedCodes = unrestricted ? null : useUnitScope
    ? scope?.userId === String(currentUser?.id) ? scope.complexes : undefined
    : accountComplex ? [accountComplex.code] : [];

  useEffect(() => {
    if (!useUnitScope || !currentUser) return;
    let active = true;
    const userId = String(currentUser.id);
    const load = () => {
      driverManagementApi.getUnits({ status: 'ACTIVE', headerScope: 'reference' }).then(units => {
        if (active) setScope({ userId, complexes: [...new Set(units.map(unit => unit.complexCode))] });
      }).catch(() => { if (active) setScope({ userId, complexes: [] }); });
    };
    load();
    window.addEventListener('thaco_refresh_current_page', load);
    window.addEventListener('thaco_fleet_catalog_changed', load);
    return () => {
      active = false;
      window.removeEventListener('thaco_refresh_current_page', load);
      window.removeEventListener('thaco_fleet_catalog_changed', load);
    };
  }, [useUnitScope, currentUser?.id]);

  const visible = catalog?.filter(row => grantedCodes === null || grantedCodes?.includes(row.code)) ?? [];
  const klhList = [...DEFAULT_KLH_LIST, ...visible.map(({ id, code, name }) => ({ id, code, name }))];
  const validSelection = visible.some(row => row.code === selectedKLH);
  const singleScope = !unrestricted && visible.length === 1 ? visible[0].code : undefined;
  const target = singleScope || (validSelection ? selectedKLH : 'ALL');
  useEffect(() => {
    if (!catalog || grantedCodes === undefined || target === selectedKLH) return;
    setSelectedKLH(target); setSelectedRegion('ALL'); setIsOpen(false);
    window.dispatchEvent(new CustomEvent('thaco_klh_changed', { detail: { klh: target } }));
    window.dispatchEvent(new CustomEvent('thaco_region_changed', { detail: { region: 'ALL', klh: target } }));
  }, [catalog, grantedCodes, target, selectedKLH, setSelectedKLH, setSelectedRegion]);

  // Handle outside click & Esc
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const currentItem = klhList.find(item => item.code === selectedKLH) || DEFAULT_KLH_LIST[0];

  const handleSelect = ({ code }: KlhItem) => {
    setSelectedKLH(code);
    setSelectedRegion('ALL');
    setIsOpen(false);

    // Dispatch custom window events so all pages can immediately re-fetch
    window.dispatchEvent(new CustomEvent('thaco_klh_changed', { detail: { klh: code } }));
    window.dispatchEvent(new CustomEvent('thaco_region_changed', { detail: { region: 'ALL', klh: code } }));
  };

  if (!unrestricted && visible.length <= 1) return null;

  return (
    <div className="relative inline-block min-w-0 max-w-full text-left" ref={dropdownRef}>
      {/* Trigger Button - Exactly matching user screenshot */}
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        title={currentItem.name}
        className="flex w-full max-w-full items-center justify-between md:justify-start gap-1.5 sm:gap-2.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-[#f0f6f2] hover:bg-[#e6f1e9] border border-[#d2e4d8] text-slate-900 font-bold text-xs sm:text-[13px] tracking-tight cursor-pointer shadow-2xs select-none transition-all duration-150"
      >
        {/* Hierarchy / Sitemap Organization Tree Icon */}
        <svg
          className="w-4 h-4 text-emerald-700 shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="9" y="3" width="6" height="4" rx="1" />
          <rect x="3" y="17" width="6" height="4" rx="1" />
          <rect x="15" y="17" width="6" height="4" rx="1" />
          <path d="M12 7v5" />
          <path d="M6 17v-3a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v3" />
        </svg>

        {/* Selected Label */}
        <span className="min-w-0 flex-1 truncate text-left md:flex-initial md:whitespace-nowrap">{currentItem.name}</span>

        {/* Chevron Dropdown Icon */}
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-700 transition-transform duration-200 shrink-0 ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {/* Dropdown Menu - Exactly matching user screenshot */}
      {isOpen && (
        <div
          role="listbox"
          className="absolute left-0 top-full mt-1.5 min-w-[210px] w-max max-w-[calc(100vw-24px)] bg-white rounded-lg shadow-xl border border-slate-200/90 py-1 z-50 animate-in fade-in zoom-in-95 duration-100"
        >
          {klhList.map((item) => {
            const isSelected = item.code === currentItem.code;

            return (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => handleSelect(item)}
                className={`w-full text-left px-3.5 py-2 text-[13px] sm:text-sm transition-colors cursor-pointer block ${
                  isSelected
                    ? 'bg-[#1976d2] text-white font-medium'
                    : 'text-slate-800 hover:bg-slate-100 font-normal'
                }`}
              >
                {item.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
