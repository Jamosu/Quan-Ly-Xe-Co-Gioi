import { useState } from 'react';
import { Boxes, Truck } from 'lucide-react';
import { FleetWorkContext } from '../../api/fleetWorkApi';
import { FLEET_GROUP_ORDER } from '../../config/fleetCatalogs';
import { SearchableSelect } from '../common/SearchableSelect';

export function WorkAssetPicker({ context, assetKey, otherKey, disabled, onChange }: {
  context: FleetWorkContext; assetKey: string; otherKey: string; disabled?: boolean;
  onChange: (assetKey: string, otherKey: string) => void;
}) {
  const [vehicleOpen, setVehicleOpen] = useState(!!assetKey || !otherKey);
  const [otherOpen, setOtherOpen] = useState(!!otherKey);
  const primary = context.assets.filter(row => FLEET_GROUP_ORDER.slice(0, 3).includes(row.assetGroup));
  const others = (context.otherAssets || []).filter(row => FLEET_GROUP_ORDER.slice(3).includes(row.assetGroup));
  const options = (rows: typeof primary) => rows.map(row => ({ value: `${row.type}:${row.id}`, label: `${row.name} · ${row.code}` }));
  const control = 'mt-1 h-11 w-full rounded-xl border border-slate-200 bg-white px-3';
  const button = (active: boolean) => `flex min-h-11 items-center gap-2 rounded-xl border px-4 py-2 text-sm font-bold ${active ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-600'} disabled:opacity-50`;
  return <section className="min-w-0 sm:col-span-2" aria-label="Tài sản thực hiện công việc">
    <div className="flex flex-wrap gap-2">
      <button type="button" className={button(vehicleOpen)} aria-pressed={vehicleOpen} disabled={disabled} onClick={() => { setVehicleOpen(!vehicleOpen); if (vehicleOpen) onChange('', otherKey); }}><Truck className="h-4 w-4" />Xe</button>
      <button type="button" className={button(otherOpen)} aria-pressed={otherOpen} disabled={disabled} onClick={() => { setOtherOpen(!otherOpen); if (otherOpen) onChange(assetKey, ''); }}><Boxes className="h-4 w-4" />Khác xe</button>
    </div>
    <p className="my-2 text-xs text-slate-500">Có thể chọn Xe, Khác xe hoặc cả hai cho cùng công việc.</p>
    <div className="grid items-end gap-3 sm:grid-cols-2">
      {vehicleOpen && <label className="block min-w-0 text-sm font-semibold">Xe thực hiện<SearchableSelect appearance="form" ariaLabel="Xe giao công việc" className={control} value={assetKey} emptyValue="" placeholder="Gõ tên hoặc mã xe" disabled={disabled} options={options(primary)} onChange={value => onChange(value, otherKey)} /></label>}
      {otherOpen && <label className="block min-w-0 text-sm font-semibold">Tài sản khác xe<SearchableSelect appearance="form" ariaLabel="Khác xe giao công việc" className={control} value={otherKey} emptyValue="" placeholder="Gõ tên hoặc mã tài sản" disabled={disabled} options={options(others)} onChange={value => onChange(assetKey, value)} /></label>}
    </div>
  </section>;
}
