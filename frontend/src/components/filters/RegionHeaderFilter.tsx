import { matchesCatalogRegionOwner } from '../../../../backend/src/common/utils/catalog-region-owner';
import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { MapPin, Building2, Search, X } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import type { CatalogItem } from '../../data/catalogData';
import { driverManagementApi, DriverManagementUnit, isRegionalManagementUnit } from '../../api/driverManagementApi';

export const RegionHeaderFilter: React.FC<{ onUnitLabel?: (label: string) => void }> = ({ onUnitLabel }) => {
  const { selectedKLH, selectedRegion, selectedManagementUnit, setSelectedRegion, setSelectedKLH, setSelectedManagementUnit, currentUser } = useAppStore();
  const [isOpen, setIsOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [menuLeft, setMenuLeft] = useState(12);
  const [menuTop, setMenuTop] = useState(0);
  const regions = useScopeCatalog('REGION');
  const complexCatalog = useScopeCatalog('COMPLEX');
  const [units, setUnits] = useState<DriverManagementUnit[] | null>(null);
  const [unitsError, setUnitsError] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const result = await driverManagementApi.getUnits({ headerScope: 'reference', status: 'ACTIVE' });
        if (active) { setUnits(result); setUnitsError(false); }
      } catch {
        if (active) { setUnits([]); setUnitsError(true); }
      }
    };
    void load();
    window.addEventListener('thaco_refresh_current_page', load);
    return () => { active = false; window.removeEventListener('thaco_refresh_current_page', load); };
  }, [currentUser?.id]);
  useEffect(() => {
    const outside = (event: MouseEvent | TouchEvent) => { if (!dropdownRef.current?.contains(event.target as Node)) setIsOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setIsOpen(false); };
    if (isOpen) {
      document.addEventListener('mousedown', outside);
      document.addEventListener('touchstart', outside);
      document.addEventListener('keydown', escape);
    }
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('touchstart', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [isOpen]);
  useLayoutEffect(() => {
    const position = () => {
      const anchor = dropdownRef.current?.getBoundingClientRect();
      if (!anchor) return;
      setMenuLeft(Math.max(12, Math.min(anchor.left, window.innerWidth - 12 - Math.min(315, window.innerWidth - 24))));
      setMenuTop(anchor.bottom + 6);
    };
    if (isOpen) position();
    window.addEventListener('resize', position);
    return () => window.removeEventListener('resize', position);
  }, [isOpen]);
  const activeRegions = regions ?? [];
  const filteredRegions = activeRegions.filter(row => (selectedKLH === 'ALL' || row.parentCode === selectedKLH)
    && (currentUser?.role !== 'FARM_MANAGER' || units?.some(unit => unit.complexCode === row.parentCode)));
  const regionCode = (row: CatalogItem) => row.metadataJson?.vehicleRegionCode || row.code;
  const validRegion = filteredRegions.some(row => regionCode(row) === selectedRegion);
  useEffect(() => {
    if (regions && (currentUser?.role !== 'FARM_MANAGER' || units?.length) && selectedRegion !== 'ALL' && selectedKLH !== 'ALL' && !validRegion) setSelectedRegion('ALL');
  }, [regions, currentUser?.role, units?.length, selectedKLH, selectedRegion, validRegion, setSelectedRegion]);
  const currentRegion = filteredRegions.find(row => regionCode(row) === selectedRegion);
  const unitsById = new Map(units?.map(unit => [unit.id, unit]));
  const availableUnits = (units ?? []).filter(unit => {
    if (unit.status !== 'ACTIVE' || isRegionalManagementUnit(unit) || /^\[mẫu(?:\s|\])/iu.test(unit.name.normalize('NFC').trim())) return false;
    if (unit.parentId == null) return true;
    const parent = unitsById.get(unit.parentId);
    if (parent) return isRegionalManagementUnit(parent);
    const parentRef = unit.parent;
    return !!parentRef && activeRegions.some(region => region.parentCode === unit.complexCode && matchesCatalogRegionOwner(parentRef, region));
  });
  const currentUnit = availableUnits.find(row => String(row.id) === selectedManagementUnit);
  const currentUnitName = currentUnit?.name || '';
  useEffect(() => { onUnitLabel?.(currentUnitName); }, [onUnitLabel, currentUnitName]);
  const previousParentId = unitsById.get(Number(selectedManagementUnit))?.parentId;
  const parentUnitId = availableUnits.find(unit => unit.id === previousParentId)?.id;
  useEffect(() => {
    if (units && !unitsError && regions && selectedManagementUnit !== 'ALL' && !currentUnit) {
      setSelectedManagementUnit(parentUnitId == null ? 'ALL' : String(parentUnitId));
    }
  }, [units, unitsError, regions, selectedManagementUnit, currentUnit, parentUnitId, setSelectedManagementUnit]);
  const currentLabel = selectedManagementUnit !== 'ALL' ? currentUnit?.name || 'Đang tải đơn vị...' : selectedRegion !== 'ALL' ? currentRegion?.name || 'Tất cả Khu vực' : 'Tất cả Khu vực';
  const unitsInRegion = (region: CatalogItem) => availableUnits.filter(unit => unit.complexCode === region.parentCode
    && (unit.managementRegion ? unit.managementRegion.code === region.code : unit.regions?.some(row => row.code === region.code)));
  const select = (region: CatalogItem | undefined, unit?: DriverManagementUnit) => {
    const complex = unit?.complexCode || region?.parentCode;
    if (complex && complex !== selectedKLH) setSelectedKLH(complex);
    setSelectedRegion(region ? regionCode(region) : 'ALL');
    setSelectedManagementUnit(unit ? String(unit.id) : 'ALL');
    setIsOpen(false); setSearchText(''); setSearchQuery('');
    window.dispatchEvent(new CustomEvent('thaco_region_changed', { detail: { region: region ? regionCode(region) : 'ALL', klh: complex || selectedKLH, managementUnitId: unit?.id } }));
  };
  const optionClass = (selected: boolean) => `block w-full text-left px-3.5 py-2 text-[13px] sm:text-sm cursor-pointer ${selected ? 'bg-[#1976d2] text-white font-medium' : 'text-slate-800 hover:bg-slate-100'}`;
  const renderUnits = (rows: DriverManagementUnit[], region?: CatalogItem) => rows.map(unit => (
    <button key={unit.id} type="button" role="option" aria-selected={selectedManagementUnit === String(unit.id)}
      title={unit.code} onClick={() => select(region, unit)} className={`${optionClass(selectedManagementUnit === String(unit.id))} pl-7`}>
      <span className="flex items-start gap-2"><Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-60" /><span className="min-w-0 break-words">{unit.name}</span></span>
    </button>
  ));
  const names = new Map(complexCatalog?.map(row => [row.code, row.name]));
  const complexes = [...new Map([
    ...filteredRegions.flatMap(row => row.parentCode ? [[row.parentCode, names.get(row.parentCode) || row.parentName || row.parentCode] as const] : []),
    ...availableUnits.filter(row => selectedKLH === 'ALL' || row.complexCode === selectedKLH)
      .map(row => [row.complexCode, names.get(row.complexCode) || filteredRegions.find(region => region.parentCode === row.complexCode)?.parentName || row.complexCode] as const),
  ]).entries()];
  const searchKey = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/gi, 'd').toLocaleLowerCase('vi-VN').trim();
  const query = searchKey(searchQuery);
  const matches = (...values: string[]) => values.some(value => searchKey(value).includes(query));
  const searchUnits = (rows: DriverManagementUnit[]) => rows.filter(row => matches(row.name, row.code));
  const groups = complexes.map(([code, name]) => {
    const wholeComplex = !query || matches(code, name);
    const groupRegions = filteredRegions.filter(row => row.parentCode === code).map(region => {
      const all = unitsInRegion(region);
      const wholeRegion = wholeComplex || matches(region.name, region.code, regionCode(region));
      return { region, rows: wholeRegion ? all : searchUnits(all), wholeRegion };
    }).filter(group => group.wholeRegion || group.rows.length > 0);
    const allUnassigned = availableUnits.filter(row => row.complexCode === code && !activeRegions.some(region => unitsInRegion(region).some(unit => unit.id === row.id)));
    return { code, name, groupRegions, unassigned: wholeComplex ? allUnassigned : searchUnits(allUnassigned) };
  }).filter(group => group.groupRegions.length > 0 || group.unassigned.length > 0);
  return <div className="relative inline-block min-w-0 max-w-full text-left" ref={dropdownRef}>
    <button type="button" aria-label={`Khu vực / Xí nghiệp / Đơn vị: ${currentLabel}`} aria-haspopup="listbox" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} title={currentLabel}
      className="flex w-full max-w-full items-center justify-between md:justify-start gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl bg-[#f0f6f2] hover:bg-[#e6f1e9] border border-[#d2e4d8] text-slate-900 font-bold text-xs sm:text-[13px] tracking-tight cursor-pointer shadow-2xs select-none transition-all duration-150">
      <MapPin className="w-4 h-4 text-emerald-700 shrink-0" /><span className="min-w-0 flex-1 truncate text-left md:flex-initial md:max-w-[260px]">{currentLabel}</span>
    </button>
    {isOpen && <div data-scope-menu style={{ left: menuLeft, top: menuTop, maxHeight: `min(70vh, 480px, calc(100dvh - ${menuTop + 12}px))` }} className="fixed w-[315px] max-w-[calc(100vw-24px)] max-h-[min(70vh,480px)] overflow-y-auto bg-white rounded-lg shadow-xl border border-slate-200/90 py-1 z-50">
      <form className="sticky top-0 z-10 flex items-center gap-1 border-b border-slate-200 bg-white p-2" onSubmit={event => { event.preventDefault(); setSearchQuery(searchText.trim()); }}>
        <input autoFocus type="search" aria-label="Tìm khu vực, xí nghiệp, đơn vị" placeholder="Tên hoặc mã..." value={searchText} onChange={event => setSearchText(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-2 text-base outline-none focus:border-emerald-600 sm:text-sm" />
        <button type="submit" aria-label="Tìm kiếm phạm vi" className="flex min-h-10 items-center gap-1 rounded-lg bg-emerald-700 px-2 text-xs font-semibold text-white hover:bg-emerald-800"><Search className="h-4 w-4" />Tìm kiếm</button>
        {searchQuery && <button type="button" aria-label="Xóa tìm kiếm phạm vi" onClick={() => { setSearchText(''); setSearchQuery(''); }} className="flex h-10 w-8 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"><X className="h-4 w-4" /></button>}
      </form>
      <div role="listbox" aria-label="Khu vực, Xí nghiệp và Đơn vị">
      <button type="button" role="option" aria-selected={selectedRegion === 'ALL' && selectedManagementUnit === 'ALL'} onClick={() => select(undefined)} className={optionClass(selectedRegion === 'ALL' && selectedManagementUnit === 'ALL')}>Tất cả Khu vực</button>
      {groups.map(({ code, name, groupRegions, unassigned }) => {
        return <div key={code} className="border-t border-slate-100">
          <div className="px-3.5 py-2 text-[11px] font-bold text-slate-400 uppercase bg-slate-50">{name}</div>
          {groupRegions.map(({ region, rows }) => <React.Fragment key={region.id}>
            <button type="button" role="option" aria-selected={selectedManagementUnit === 'ALL' && regionCode(region) === selectedRegion && code === selectedKLH} onClick={() => select(region)} className={optionClass(selectedManagementUnit === 'ALL' && regionCode(region) === selectedRegion && code === selectedKLH)}>{region.name}</button>
            {renderUnits(rows, region)}
          </React.Fragment>)}
          {unassigned.length > 0 && <><div className="px-3.5 py-1 text-[11px] text-slate-500">Đơn vị chưa gắn khu vực</div>{renderUnits(unassigned)}</>}
        </div>;
      })}
      </div>
      {query && groups.length === 0 && <div role="status" className="px-3.5 py-3 text-sm text-slate-500">Không tìm thấy phạm vi phù hợp.</div>}
      {unitsError && <div role="status" className="px-3.5 py-2 text-xs text-amber-800">Không tải được đơn vị. Bấm Làm mới để thử lại.</div>}
    </div>}
  </div>;
};
