import { ListToolbar } from '../filters/ListToolbar';
import React, { useEffect, useState, type ReactNode } from 'react';
import { GpsVehicle } from '../../api/gpsApi';
import { localDateInput } from '../../utils/gpsPresentation';
import { SearchableSelect } from '../common/SearchableSelect';
import { Button } from '../common/Button';
import { useSearchParams } from 'react-router-dom';

export interface GpsQuery { vehicleId: number; begin: string; end: string }
export const GpsPeriodFilters: React.FC<{ vehicles: GpsVehicle[]; onApply: (query: GpsQuery | null) => void; loading?: boolean; actions?: ReactNode; filters?: ReactNode; quickSearch?: ReactNode }> = ({ vehicles, onApply, loading, actions, filters, quickSearch }) => {
  const [params] = useSearchParams();
  const [vehicleId, setVehicleId] = useState(params.get('vehicleId') || '');
  const [begin, setBegin] = useState(() => { const date = new Date(); date.setHours(0, 0, 0, 0); return localDateInput(date); });
  const [end, setEnd] = useState(() => localDateInput(new Date()));
  const [error, setError] = useState('');
  const linked = vehicles.filter(vehicle => !!vehicle.gpsImei);
  const selected = linked.some(vehicle => String(vehicle.id) === vehicleId) ? vehicleId : linked[0] ? String(linked[0].id) : '';
  const apply = () => {
    if (!selected || !begin || !end || !Number.isFinite(new Date(begin).getTime()) || !Number.isFinite(new Date(end).getTime()) || new Date(begin) >= new Date(end) || new Date(end).getTime() > Date.now()) { setError('Chọn xe và khoảng thời gian hợp lệ, không vượt hiện tại.'); return; }
    setError(''); onApply({ vehicleId: Number(selected), begin: new Date(begin).toISOString(), end: new Date(end).toISOString() });
  };
  useEffect(() => { if (selected) apply(); else onApply(null); }, [selected]);
  return <form onSubmit={event => { event.preventDefault(); apply(); }}>
<ListToolbar
    search={<>
      {quickSearch}
      <label className="min-w-0 text-xs font-semibold text-slate-600">Xe / MMTB<SearchableSelect ariaLabel="Xe xem GPS" value={selected} emptyValue="" emptyOptionLabel="Chọn xe đã ghép GPS" onChange={setVehicleId} options={linked.map(vehicle => ({ value: String(vehicle.id), label: `${vehicle.plate || vehicle.code} · ${vehicle.code}`, subLabel: vehicle.name }))} /></label>
    </>}
    filters={<>
      <><label className="min-w-0 text-xs font-semibold text-slate-600">Từ thời điểm<input aria-label="Từ thời điểm" type="datetime-local" value={begin} max={localDateInput(new Date())} onChange={event => setBegin(event.target.value)} className="mt-1 h-9 w-full min-w-0 rounded-lg border px-2 text-xs" /></label>
<label className="min-w-0 text-xs font-semibold text-slate-600">Đến thời điểm<input aria-label="Đến thời điểm" type="datetime-local" value={end} max={localDateInput(new Date())} onChange={event => setEnd(event.target.value)} className="mt-1 h-9 w-full min-w-0 rounded-lg border px-2 text-xs" /></label>{filters}</>
    </>}
    actions={<>
      <><button type="button" className="rounded border px-3 py-1" onClick={() => { const date = new Date(); date.setHours(0, 0, 0, 0); setBegin(localDateInput(date)); setEnd(localDateInput(new Date())); }}>Hôm nay</button><button type="button" className="rounded border px-3 py-1" onClick={() => { const finish = new Date(); finish.setHours(0, 0, 0, 0); const start = new Date(finish); start.setDate(start.getDate() - 1); setBegin(localDateInput(start)); setEnd(localDateInput(finish)); }}>Hôm qua</button><Button type="submit" disabled={!selected || loading}>Xem dữ liệu</Button>{actions}</>
    </>}
  ><span className="self-center text-slate-500">Thời gian theo múi giờ máy của bạn · nhấn Xem dữ liệu để áp dụng</span>
      {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
      {!linked.length && !loading && <p className="mt-2 text-xs text-slate-500">Chưa có xe đã ghép GPS trong phạm vi lọc.</p>}</ListToolbar>
</form>;
};
