import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BellRing, Layers, Map, Truck } from 'lucide-react';
import { AlertThresholdsPage } from '../alerts/AlertThresholdsPage';
import { GpsVehicleIconsPage } from './GpsVehicleIconsPage';
import { GpsMapSettingsPage } from './GpsMapSettingsPage';
import { apiClient } from '../../api/client';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { gpsApi } from '../../api/gpsApi';

import { GpsOverlaySettings } from './GpsOverlaySettings';

const tabs = [
  {
    id: 'alerts',
    label: 'Cảnh báo',
    unit: 'quy tắc',
    icon: BellRing,
    color: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  {
    id: 'icons',
    label: 'Biểu tượng xe',
    unit: 'biểu tượng',
    icon: Truck,
    color: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  {
    id: 'map',
    label: 'Bản đồ',
    unit: 'lớp bản đồ',
    icon: Map,
    color: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  { id: 'overlays', label: 'Lớp phủ KMZ', unit: '', icon: Layers, color: 'bg-amber-50 text-amber-800 border-amber-200' },
] as const;

export function GpsSettingsPage() {
  const [params, setParams] = useSearchParams();
  usePermissions(state => state.access);
  const canReadRules = canUseScreen('gpsRuleCatalog');
  const availableTabs = tabs.filter(tab => tab.id !== 'alerts' || canReadRules);
  const active = availableTabs.find(tab => tab.id === params.get('tab'))?.id || availableTabs[0].id;

  // Keep visited panels mounted so map drafts survive tab changes and browser back/forward.
  const [visited, setVisited] = useState<string[]>([active]);
  const [counts, setCounts] = useState<Record<string, number | null>>({ alerts: null, icons: null, map: null });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setVisited((current) => (current.includes(active) ? current : [...current, active]));
  }, [active]);

  useEffect(() => {
    let activeEffect = true;
    const fetchCounts = async () => {
      try {
        const [rulesRes, iconsRes, mapRes] = await Promise.allSettled([
          canReadRules ? apiClient.get('/alerts/rules') : null,
          gpsApi.vehicleIcons(),
          gpsApi.mapSettings(),
        ]);
        if (!activeEffect) return;

        let alertCount: number | null = null;
        if (rulesRes.status === 'fulfilled' && rulesRes.value) {
          const payload = rulesRes.value.data?.data || rulesRes.value.data;
          const items = Array.isArray(payload) ? payload : [];
          const filtered = items.filter(
            (rule: any) =>
              ['GPS', 'MAINTENANCE', 'EQUIPMENT'].includes(rule.category) ||
              (rule.code && rule.code.startsWith('VEHICLE_INSPECTION'))
          );
          alertCount = filtered.length;
        }

        let iconCount: number | null = null;
        if (iconsRes.status === 'fulfilled' && Array.isArray(iconsRes.value)) {
          iconCount = iconsRes.value.length;
        }

        let mapCount: number | null = null;
        if (mapRes.status === 'fulfilled' && Array.isArray(mapRes.value?.layers)) {
          mapCount = mapRes.value.layers.length;
        }

        setCounts({
          alerts: alertCount,
          icons: iconCount,
          map: mapCount,
        });
      } catch {
        // keep fallback counts
      } finally {
        if (activeEffect) setLoading(false);
      }
    };

    void fetchCounts();
    const refresh = () => {
      void fetchCounts();
    };
    window.addEventListener('thaco_refresh_current_page', refresh);
    window.addEventListener('gps-vehicle-icons-updated', refresh);
    return () => {
      activeEffect = false;
      window.removeEventListener('thaco_refresh_current_page', refresh);
      window.removeEventListener('gps-vehicle-icons-updated', refresh);
    };
  }, [canReadRules]);

  const select = (id: string) => setParams({ tab: id });

  return (
    <div className="space-y-5 pb-6">
      <h1 className="sr-only">Cấu hình GPS</h1>

      <div role="tablist" aria-label="Cấu hình GPS" className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        {availableTabs.map((tab) => {
          const Icon = tab.icon;
          const selected = active === tab.id;
          const count = counts[tab.id];

          return (
            <button
              type="button"
              key={tab.id}
              role="tab"
              id={`gps-tab-${tab.id}`}
              aria-controls={`gps-panel-${tab.id}`}
              aria-selected={selected}
              onClick={() => select(tab.id)}
              className={`flex flex-col rounded-2xl border p-3.5 sm:p-4 text-left transition hover:shadow-md ${tab.color} ${
                selected ? 'ring-2 ring-current' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2 sm:gap-3">
                <span className="text-xs sm:text-sm font-bold">
                  {tab.label}
                </span>
                <Icon className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" aria-hidden="true" />
              </div>
              {tab.unit && <p className="mt-2.5 sm:mt-3 text-xl sm:text-2xl font-bold text-slate-900">
                {loading ? '…' : (count ?? '—')}{' '}
                <span className="text-xs font-medium text-slate-500">{tab.unit}</span>
              </p>}
            </button>
          );
        })}
      </div>

      {availableTabs.map(
        (tab) =>
          (visited.includes(tab.id) || tab.id === active) && (
            <div
              key={tab.id}
              id={`gps-panel-${tab.id}`}
              role="tabpanel"
              aria-labelledby={`gps-tab-${tab.id}`}
              hidden={active !== tab.id}
            >
              {tab.id === 'alerts' ? (
                <AlertThresholdsPage fleetCatalog embedded />
              ) : tab.id === 'icons' ? (
                <GpsVehicleIconsPage embedded />
              ) : (
                tab.id === 'map' ? <GpsMapSettingsPage embedded /> : <GpsOverlaySettings />
              )}
            </div>
          )
      )}
    </div>
  );
}
