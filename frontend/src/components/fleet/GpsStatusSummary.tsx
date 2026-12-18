import React from 'react';
import './gpsTable.css';
import { Radio } from 'lucide-react';
import type { GpsVehicle } from '../../api/gpsApi';
import { gpsTrackMotion as gpsMotion, gpsMotionStyles, tracksolidStates } from '../../utils/gpsPresentation';

// These views receive linked vehicles only. Historical events keep their own type and timestamp.
export function GpsStatusSummary({ vehicles, loading }: { vehicles: GpsVehicle[]; loading: boolean }) {
  const states = vehicles.map(gpsMotion);
  return (
    <section aria-label="Tình trạng GPS hiện tại" className="rounded-xl border border-slate-200 bg-white p-3 text-xs">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
        <strong className="flex items-center justify-between gap-2 px-2">Đã ghép GPS <span>{loading ? '—' : vehicles.length}</span></strong>
        {tracksolidStates.map(key => (
          <div key={key} className="flex items-center justify-between gap-2 border-l-2 px-2" style={{ borderColor: gpsMotionStyles[key].color }}>
            <span>{gpsMotionStyles[key].label}</span>
            <b style={{ color: gpsMotionStyles[key].color }}>{loading ? '—' : states.filter(s => s === key).length}</b>
          </div>
        ))}
      </div>
    </section>
  );
}

export type GpsFilter = 'ALL' | typeof tracksolidStates[number];

type CardProps = {
  vehicles: GpsVehicle[];
  loading: boolean;
  active: GpsFilter;
  onSelect: (value: GpsFilter) => void;
};

export function GpsStatusCards({ vehicles, loading, active, onSelect }: CardProps) {
  const states = vehicles.map(gpsMotion);
  const card = 'flex h-full min-w-0 flex-col justify-between gap-1 max-sm:flex-row max-sm:items-center max-sm:gap-2 rounded-xl border border-b-[3px] bg-white px-3 py-2 text-left shadow-2xs transition hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-emerald-700 aria-pressed:bg-emerald-50/60 aria-pressed:ring-2 aria-pressed:ring-emerald-600';
  return (
    <section aria-label="Tình trạng GPS hiện tại" className="mobile-summary-grid grid auto-rows-fr grid-cols-2 gap-2.5 sm:grid-cols-3 min-[1120px]:grid-cols-6">
      <button type="button" aria-pressed={active === 'ALL'} onClick={() => onSelect('ALL')} className={card + ' border-emerald-500'}>
        <span className="flex w-full items-center justify-between gap-1 text-[11px] font-semibold text-slate-600">
          Tổng số thiết bị
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-100/70 text-emerald-700"><Radio className="h-3.5 w-3.5" /></span>
        </span>
        <span className="flex items-center gap-x-1.5">
          <b className="text-xl font-extrabold tabular-nums tracking-tight text-emerald-800">{loading ? '—' : new Set(vehicles.map(vehicle => vehicle.gpsImei)).size}</b>
          <span className="hidden text-[10px] leading-tight text-slate-500 sm:block">Đã ghép xe trong phạm vi</span>
        </span>
      </button>
      {tracksolidStates.map(key => {
        const { label, color } = gpsMotionStyles[key];
        return (
          <button key={key} type="button" className={card} style={{ borderColor: color }} aria-pressed={active === key}
            onClick={() => onSelect(active === key ? 'ALL' : key)}>
            <span className="flex min-h-6 w-full items-center justify-between gap-1.5 text-[11px] font-semibold text-slate-600">
              {label}<span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
            </span>
            <b className="text-xl font-extrabold tabular-nums tracking-tight" style={{ color }}>{loading ? '—' : states.filter(state => state === key).length}</b>
          </button>
        );
      })}
    </section>
  );
}
