import { gpsVietnamTime, gpsStatusText, localDateInput } from '../../utils/gpsPresentation';
import { SlidersHorizontal, MapPin, Radio } from 'lucide-react';
import { ListToolbar } from '../filters/ListToolbar';
import React, { useEffect, useState, type ReactNode } from 'react';
import { GpsHistoryCalendar, GpsVehicle } from '../../api/gpsApi';
import { SearchableSelect } from '../common/SearchableSelect';
import { Button } from '../common/Button';
import { useSearchParams } from 'react-router-dom';

const dayMs = 86400000;
const toVietnamInput = (ms: number) => new Date(ms + 7 * 3600000).toISOString().slice(0, 16);
const shortDate = (day: string) => day.split('-').reverse().join('/');

function vehicleLabel(vehicle: GpsVehicle) {
  const plate = vehicle.plate?.trim();
  const code = vehicle.code.trim();
  return plate && plate.toUpperCase() !== code.toUpperCase() ? `${plate} · ${code}` : code;
}

export interface GpsQuery { vehicleId: number; begin: string; end: string }
export const GpsPeriodFilters: React.FC<{ vehicles: GpsVehicle[]; onApply: (query: GpsQuery | null) => void; loading?: boolean; actions?: ReactNode; filters?: ReactNode; quickSearch?: ReactNode; playback?: boolean; calendar?: GpsHistoryCalendar | null; filtered?: boolean }> = ({ vehicles, onApply, loading, actions, filters, quickSearch, playback, calendar, filtered }) => {
  const [params] = useSearchParams();
  const [vehicleId, setVehicleId] = useState(params.get('vehicleId') || '');
  const now = toVietnamInput(Date.now());
  const today = now.slice(0, 10);
  const yesterday = toVietnamInput(Date.now() - dayMs).slice(0, 10);
  const [begin, setBegin] = useState(() => playback ? today : localDateInput(new Date()).slice(0, 10) + 'T00:00');
  const [end, setEnd] = useState(() => playback ? today : localDateInput(new Date()));
  const [advanced, setAdvanced] = useState(false);
  const [fromTime, setFromTime] = useState('00:00');
  const [toTime, setToTime] = useState('24:00');
  const [error, setError] = useState('');
  const linked = vehicles.filter(vehicle => !!vehicle.gpsImei);
  const vehicle = linked.find(item => String(item.id) === vehicleId) ?? linked[0];
  const selected = vehicle ? String(vehicle.id) : '';
  const blocked = playback && (!selected || calendar === null || calendar?.available.length === 0);
  const hasDay = (day: string) => !calendar || calendar.available.includes(day);
  const maxDays = calendar ? 31 : 7;
  const endLimit = (start: string) => !start ? today : toVietnamInput(Math.min(Date.now(), Date.parse(start + 'T00:00:00+07:00') + (maxDays - 1) * dayMs)).slice(0, 10);
  const apply = (first = begin, last = end, time?: { from: string; to: string }, initial = false) => {
    if (!first || !last) {
      setError('Chọn đủ ngày để xem hành trình.');
      return;
    }
    if (playback && !initial && (blocked || !hasDay(first) || !hasDay(last))) {
      setError('Chỉ chọn ngày có dữ liệu GPS.');
      return;
    }
    if (playback && (last > endLimit(first) || (calendar && !initial && first < calendar.from))) {
      setError(`Chọn tối đa ${maxDays} ngày trong khoảng lưu hành trình.`);
      return;
    }
    const from = time?.from || '00:00', to = time?.to || '24:00';
    const validTime = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
    if (time && (!validTime.test(from) || (to !== '24:00' && !validTime.test(to)))) {
      setError('Nhập giờ theo dạng HH:mm. Giờ cuối ngày là 24:00.');
      return;
    }
    const start = Date.parse(playback ? first + 'T' + from + '+07:00' : first);
    // History includes its last timestamp. Keep the next midnight out of this day.
    const finish = !playback ? Date.parse(last) : to !== '24:00'
      ? Date.parse(last + 'T' + to + '+07:00')
      : Math.min(Date.now(), Date.parse(last + 'T23:59:59.999+07:00'));
    if (!selected || !Number.isFinite(start) || !Number.isFinite(finish) || start >= finish || finish > Date.now()) {
      setError('Chọn xe và khoảng thời gian hợp lệ, không vượt hiện tại.');
      return;
    }
    setError('');
    onApply({ vehicleId: Number(selected), begin: new Date(start).toISOString(), end: new Date(finish).toISOString() });
  };
  const changeDay = (value: string, isEnd: boolean) => {
    if (!value || !hasDay(value)) {
      setError('Chọn một ngày có chấm xanh trên lịch.');
      return;
    }
    const first = isEnd ? begin : value;
    const resetEnd = !isEnd && (begin === end || end < first || end > endLimit(first));
    const last = isEnd ? value : resetEnd ? first : end;
    setBegin(first); setEnd(last);
    apply(first, last, advanced ? { from: fromTime, to: toTime } : undefined);
  };
  const changeTime = (from: string, to: string) => {
    setFromTime(from); setToTime(to);
    apply(begin, end, { from, to });
  };
  // The first history response supplies the calendar for the newly selected IMEI.
  useEffect(() => {
    if (!selected) { onApply(null); return; }
    if (!playback) { apply(); return; }
    const first = begin || today;
    const last = end && end >= first && end <= endLimit(first) ? end : first;
    setBegin(first); setEnd(last); setAdvanced(false);
    apply(first, last, undefined, true);
  }, [selected, vehicle?.gpsImei]);
  useEffect(() => {
    if (!calendar?.available.length || (hasDay(begin) && hasDay(end))) return;
    const latest = calendar.available[calendar.available.length - 1];
    setBegin(latest); setEnd(latest); setAdvanced(false);
    apply(latest, latest);
  }, [calendar]);
  const vehicleField = (
    <label className="grid min-w-0 gap-1 text-xs font-semibold text-slate-600">
      Xe / MMTB
      <SearchableSelect heightClass={playback ? 'h-[40px] [&_input]:!text-[13px]' : undefined} ariaLabel="Xe xem GPS" value={selected} emptyValue="" emptyOptionLabel="Chọn xe đã ghép GPS" onChange={setVehicleId}
        options={linked.map(vehicle => ({
          value: String(vehicle.id), label: vehicleLabel(vehicle),
          subLabel: vehicle.name + ' · Hiện tại: ' + gpsStatusText(vehicle),
        }))} />
    </label>
  );
  const dateField = (label: string, value: string, setValue: (value: string) => void, isEnd = false) => (
    <label className="grid min-w-0 gap-1 text-xs font-semibold text-slate-600">
      {label}
      <input aria-label={label} type={playback ? 'date' : 'datetime-local'} value={calendar?.available.length === 0 ? '' : value}
        disabled={blocked}
        min={playback && isEnd && begin ? begin : calendar?.from}
        max={playback ? (isEnd ? endLimit(begin) : today) : localDateInput(new Date())}
        data-gps-calendar={playback ? (calendar ? JSON.stringify(calendar) : '') : undefined}
        onChange={event => playback ? changeDay(event.target.value, isEnd) : setValue(event.target.value)}
        className={`${playback ? 'h-[40px] text-[13px]' : 'h-9 text-xs'} w-full min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2 font-medium text-slate-800 focus:outline-emerald-600 disabled:opacity-50`} />
    </label>
  );
  const dates = <>{dateField(playback ? 'Từ ngày' : 'Từ thời điểm', begin, setBegin)}{dateField(playback ? 'Đến ngày' : 'Đến thời điểm', end, setEnd, true)}</>;
  const chooseDay = (previous: boolean) => {
    if (playback) {
      const day = previous ? yesterday : today;
      if (blocked || !hasDay(day)) return;
      setBegin(day); setEnd(day); setAdvanced(false);
      apply(day, day);
      return;
    }
    const finish = new Date();
    if (previous) finish.setHours(0, 0, 0, 0);
    const start = new Date(finish);
    start.setHours(0, 0, 0, 0);
    if (previous) start.setDate(start.getDate() - 1);
    setBegin(localDateInput(start));
    setEnd(localDateInput(finish));
  };
  const buttons = <>
    <div className="inline-flex items-center rounded-lg bg-slate-100 p-1 text-xs font-semibold text-slate-600">
      <button type="button" disabled={blocked || !hasDay(today)} className="rounded-md px-2 py-1.5 hover:bg-white focus:bg-white disabled:opacity-50" onClick={() => chooseDay(false)}>Hôm nay</button>
      <button type="button" disabled={blocked || !hasDay(yesterday)} className="rounded-md px-2 py-1.5 hover:bg-white focus:bg-white disabled:opacity-50" onClick={() => chooseDay(true)}>Hôm qua</button>
    </div>
    {playback && <button type="button" disabled={blocked} aria-expanded={advanced}
      className="inline-flex h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 px-2 text-[13px] font-semibold text-slate-700 hover:bg-slate-50 aria-expanded:border-emerald-600 aria-expanded:bg-emerald-50 aria-expanded:text-emerald-800 disabled:opacity-50"
      onClick={() => {
        if (!advanced) { setFromTime('00:00'); setToTime('24:00'); }
        setAdvanced(!advanced); setError('');
        if (advanced) apply(begin, end);
      }}><SlidersHorizontal aria-hidden className="h-4 w-4" />Bộ lọc bổ sung</button>}
    {!playback && <Button type="submit" size="sm" className="h-9" disabled={!selected || loading || !begin || !end}>Xem dữ liệu</Button>}
    {actions}
  </>;
  const notice = <>
    {error && <p role="alert" className="mt-2 text-xs text-red-700">{error}</p>}
    {!linked.length && !loading && <p className="mt-2 text-xs text-slate-500">{filtered ? 'Không có xe ở trạng thái này. Chọn Tổng số thiết bị để xem tất cả.' : 'Chưa có xe đã ghép GPS trong phạm vi lọc.'}</p>}
  </>;
  return <form onSubmit={event => { event.preventDefault(); if (!playback) apply(); }}>
    {playback ? (
      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
        <div className="flex flex-wrap items-end gap-2.5 [&_label]:text-[12px] max-sm:[&_label]:grid-cols-[6rem_minmax(0,1fr)] max-sm:[&_label]:items-center">
          <div className="min-w-0 flex-[1_1_14rem]">{vehicleField}</div>
          <div className="grid min-w-0 flex-[1_1_22rem] gap-2 sm:grid-cols-2">{dates}</div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2 [&>div]:min-h-[40px] [&>div]:text-[13px]">{buttons}</div>
        </div>
        {advanced && <div className="mt-2 flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-2 text-[12px] font-semibold text-slate-600">
          <label className="flex items-center gap-2">Từ giờ
            <input type="text" data-gps-time="from" autoComplete="off" maxLength={5} placeholder="00:00" disabled={blocked} aria-label="Từ giờ" value={fromTime} max={begin === today ? now.slice(11) : undefined}
              onChange={event => changeTime(event.target.value, toTime)} className="h-[38px] w-[90px] rounded-lg border border-slate-200 bg-white px-2 text-center text-[14px] tabular-nums" />
          </label>
          <label className="flex items-center gap-2">Đến giờ
            <input type="text" data-gps-time="to" autoComplete="off" maxLength={5} placeholder="24:00" disabled={blocked} aria-label="Đến giờ" value={toTime} min={begin === end ? fromTime : undefined} max={end === today ? now.slice(11) : undefined}
              onChange={event => changeTime(fromTime, event.target.value)} className="h-[38px] w-[90px] rounded-lg border border-slate-200 bg-white px-2 text-center text-[14px] tabular-nums" />
          </label>
          <span className="text-slate-500">Giờ Việt Nam · {end === today ? 'Hôm nay lấy đến hiện tại' : '24:00 là hết ngày cuối'}</span>
        </div>}
        {vehicle && <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] tabular-nums text-slate-600 max-sm:grid">
          <span className="inline-flex items-center gap-1.5">
            <MapPin aria-hidden className="h-4 w-4 text-sky-600" />Định vị cuối cùng
            <strong className="ml-auto pl-1 text-slate-900">{gpsVietnamTime(vehicle.lastGpsUpdate)}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Radio aria-hidden className="h-4 w-4 text-emerald-700" />Kết nối cuối cùng
            <strong className="ml-auto pl-1 text-slate-900">{gpsVietnamTime(vehicle.heartbeatTime)}</strong>
          </span>
          {calendar && (calendar.available.length ? <span className="font-semibold text-emerald-800 sm:ml-auto">
            Có dữ liệu {calendar.available.length} ngày · Gần nhất {shortDate(calendar.available[calendar.available.length - 1])}
          </span> : <span className="font-semibold text-amber-800 sm:ml-auto">Chưa có điểm GPS trong khoảng lưu</span>)}
        </div>}
        {notice}
      </div>
    ) : (
      <ListToolbar search={<>{quickSearch}{vehicleField}</>} filters={<>{dates}{filters}</>} actions={buttons}>
        <span className="self-center text-slate-500">Thời gian theo múi giờ máy của bạn · nhấn Xem dữ liệu để áp dụng</span>
        {notice}
      </ListToolbar>
    )}
  </form>;
};
