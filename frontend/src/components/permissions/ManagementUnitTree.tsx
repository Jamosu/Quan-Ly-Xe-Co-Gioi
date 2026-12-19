import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import { useState } from 'react';
import { ChevronDown, ChevronRight, Building2 } from 'lucide-react';
import { DriverManagementUnit, isRegionalManagementUnit } from '../../api/driverManagementApi';

type Props = {
  units: DriverManagementUnit[];
  value: number[];
  onChange: (ids: number[]) => void;
  selectableIds?: number[];
  multiple?: boolean;
  allowWholeComplex?: boolean;
  disabled?: boolean;
  ariaLabel: string;
};
const key = (text: string) => text.normalize('NFC').toLocaleLowerCase('vi-VN');

export function ManagementUnitTree({ units, value, onChange, selectableIds, multiple = true, allowWholeComplex, disabled, ariaLabel }: Props) {
  const names = new Map(useScopeCatalog('COMPLEX')?.map(row => [row.code, row.name]));
  const [search, setSearch] = useState('');
  const [closedComplexes, setClosedComplexes] = useState(new Set<string>());
  const [expanded, setExpanded] = useState(new Set(units.filter(unit => unit.level === 'OWNER').map(unit => unit.id)));
  const byId = new Map(units.map(unit => [unit.id, unit]));
  const ancestors = (unit: DriverManagementUnit) => {
    const ids = new Set<number>();
    let parent = unit.parentId == null ? undefined : byId.get(unit.parentId);
    while (parent && parent.complexCode === unit.complexCode && !ids.has(parent.id) && parent.id !== unit.id) {
      ids.add(parent.id); parent = parent.parentId == null ? undefined : byId.get(parent.parentId);
    }
    return ids;
  };
  const term = key(search.trim());
  // Legacy parent IDs still carry permissions; display only regions and units/enterprises.
  const displayParent = (unit: DriverManagementUnit) => {
    if (isRegionalManagementUnit(unit)) return undefined;
    const declared = units.find(parent => isRegionalManagementUnit(parent) && parent.complexCode === unit.complexCode
      && (unit.regionCatalogId ? parent.regionCatalogId === unit.regionCatalogId : !!unit.managementRegion && parent.managementRegion?.code === unit.managementRegion.code));
    if (declared) return declared.id;
    return [...ancestors(unit)].find(id => isRegionalManagementUnit(byId.get(id)!));
  };
  const parents = new Map(units.map(unit => [unit.id, displayParent(unit)]));
  const regionalParents = new Set(parents.values());
  const bulk = allowWholeComplex && multiple;
  const selected = new Set(value);
  const canSelect = (unit: DriverManagementUnit) => !selectableIds || selectableIds.includes(unit.id);
  const effective = new Set(units.filter(unit => selected.has(unit.id) || [...ancestors(unit)].some(id => selected.has(id))).map(unit => unit.id));
  const changeUnit = (unit: DriverManagementUnit, checked: boolean) => {
    // A retained parent grant would silently restore an excluded child on the server.
    const next = new Set([...value, ...effective]);
    const affected = units.filter(row => row.id === unit.id || (checked || isRegionalManagementUnit(unit)) && ancestors(row).has(unit.id)
      || isRegionalManagementUnit(unit) && parents.get(row.id) === unit.id);
    for (const row of affected) {
      if (checked && canSelect(row)) next.add(row.id);
      if (!checked) {
        next.delete(row.id);
        for (const parent of ancestors(row)) next.delete(parent);
      }
    }
    onChange([...next]);
  };
  const matches = units.filter(unit => key(`${unit.code} ${unit.name}`).includes(term));
  const visible = new Set(matches.flatMap(unit => [unit.id, parents.get(unit.id), ...ancestors(unit)]));
  const renderUnit = (unit: DriverManagementUnit, path = new Set<number>()) => {
    if (path.has(unit.id) || term && !visible.has(unit.id)) return null;
    const children = isRegionalManagementUnit(unit) ? units.filter(child => parents.get(child.id) === unit.id && child.complexCode === unit.complexCode) : [];
    const inherited = !bulk && !selected.has(unit.id) && effective.has(unit.id);
    const checked = effective.has(unit.id);
    const open = !!term || expanded.has(unit.id);
    const selectable = canSelect(unit);
    return <li key={unit.id} className="min-w-0">
      <div className="flex min-w-0 items-start gap-1 rounded-lg px-1 py-1.5 hover:bg-emerald-50">
        {children.length ? <button type="button" aria-label={`${open ? 'Thu gọn' : 'Mở'} ${unit.name.normalize('NFC')}`} aria-expanded={open} className="shrink-0 rounded p-1 text-emerald-700" onClick={() => setExpanded(previous => { const next = new Set(previous); if (next.has(unit.id)) next.delete(unit.id); else next.add(unit.id); return next; })}>{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button> : <span className="w-6 shrink-0" />}
        <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2 py-0.5 text-sm">
          <input type="checkbox" aria-label={`Cấp quyền ${unit.code}`} className="mt-1 h-4 w-4 shrink-0 accent-emerald-700" checked={checked} disabled={disabled || inherited || !selectable} onChange={event => {
            if (bulk) { changeUnit(unit, event.target.checked); return; }
            if (!event.target.checked) { onChange(value.filter(id => id !== unit.id)); return; }
            if (!multiple) { onChange([unit.id]); return; }
            onChange([...value.filter(id => { const selected = byId.get(id); return !selected || !ancestors(selected).has(unit.id); }), unit.id]);
          }} />
          <span className="min-w-0 break-words"><span className={isRegionalManagementUnit(unit) ? 'font-semibold text-emerald-900' : 'text-slate-800'}>{unit.name.normalize('NFC')}</span><span className="block text-xs text-slate-500">{unit.code}{isRegionalManagementUnit(unit) ? ' · Toàn khu vực' : ''}{inherited ? ' · Theo cấp trên' : ''}</span></span>
        </label>
      </div>
      {!!children.length && open && <ul className="ml-4 space-y-0.5 border-l border-dashed border-slate-300 pl-2">{children.map(child => renderUnit(child, new Set([...path, unit.id])))}</ul>}
    </li>;
  };
  return <div role="group" aria-label={ariaLabel} className="space-y-2">
    <input type="search" aria-label={`Tìm ${ariaLabel.toLowerCase()}`} placeholder="Tìm khu vực, đơn vị, mã cơ giới..." value={search} onChange={event => setSearch(event.target.value)} className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm" />
    <div className="max-h-64 space-y-3 overflow-auto rounded-xl border border-slate-200 bg-white p-2">
      {[...new Set(units.map(unit => unit.complexCode))].map(complex => {
        const members = units.filter(unit => unit.complexCode === complex && canSelect(unit));
        const counted = members.filter(unit => !regionalParents.has(unit.id));
        const count = counted.filter(unit => effective.has(unit.id)).length;
        const whole = count > 0 && count === counted.length;
        return <div key={complex}>
          <div className="mb-1 flex flex-wrap items-center gap-1 rounded-lg bg-emerald-50 p-1">
            <button type="button" aria-expanded={!!term || !closedComplexes.has(complex)} className="flex min-w-0 flex-1 basis-36 items-center gap-2 rounded-lg px-1 py-2 text-left text-sm font-bold text-emerald-900" onClick={() => setClosedComplexes(previous => { const next = new Set(previous); if (next.has(complex)) next.delete(complex); else next.add(complex); return next; })}>{!term && closedComplexes.has(complex) ? <ChevronRight size={16} /> : <ChevronDown size={16} />}<Building2 size={17} />{names.get(complex) || complex}</button>
            {bulk && members.length > 0 && <label className="flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-white px-2 py-2 text-xs font-semibold text-emerald-900">
              <input type="checkbox" className="h-4 w-4 accent-emerald-700" disabled={disabled}
                aria-label={`Chọn tất cả ${names.get(complex) || complex}`} checked={whole}
                ref={input => { if (input) input.indeterminate = count > 0 && !whole; }}
                onChange={event => {
                  const rest = value.filter(id => byId.get(id)?.complexCode !== complex);
                  onChange(event.target.checked ? [...rest, ...members.map(unit => unit.id)] : rest);
                  if (event.target.checked) {
                    setClosedComplexes(previous => { const next = new Set(previous); next.delete(complex); return next; });
                    setExpanded(previous => new Set([...previous, ...members.filter(isRegionalManagementUnit).map(unit => unit.id)]));
                  }
                }} />
              Chọn tất cả ({count}/{counted.length})
            </label>}
          </div>
          {(!!term || !closedComplexes.has(complex)) && <ul>{units.filter(unit => unit.complexCode === complex && parents.get(unit.id) == null).map(unit => renderUnit(unit))}</ul>}
        </div>;
      })}
      {!matches.length && <p className="p-2 text-sm text-slate-500">Không có phạm vi phù hợp.</p>}
    </div>
    <p className="text-xs text-slate-500">Chọn khu vực sẽ gồm các Đơn vị/Xí nghiệp thuộc khu vực đó.</p>
    {!!value.length && (!bulk || value.length <= 5) && <p className="break-words text-xs font-medium text-emerald-800">Đã chọn: {value.map(id => byId.get(id)?.name.normalize('NFC') || id).join(' · ')}</p>}
  </div>;
}
