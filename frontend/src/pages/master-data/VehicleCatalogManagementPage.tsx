import React from 'react';
import { Navigate, useSearchParams } from 'react-router-dom';
import { VEHICLE_CATALOG_TITLE } from '../../config/fleetCatalogs';
import { FleetReferenceCatalogPage } from './FleetReferenceCatalogPage';
import { VehicleTypesPage } from './VehicleTypesPage';

export const VehicleCatalogManagementPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  if (params.get('tab') === 'work') return <Navigate to="/danh-muc/cong-viec" replace />;
  const groups = params.get('view') === 'groups';
  const select = (showGroups: boolean) => {
    const next = new URLSearchParams(params);
    if (showGroups) next.set('view', 'groups');
    else next.delete('view');
    setParams(next);
  };
  return <div className="space-y-5">
    <h1 className="sr-only">{VEHICLE_CATALOG_TITLE}</h1>
    <div role="tablist" aria-label={VEHICLE_CATALOG_TITLE} className="flex w-fit flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xs">
      {[{ label: 'Nhóm xe', active: groups }, { label: 'Loại xe', active: !groups }].map((tab, index) => <button key={tab.label} type="button" role="tab" aria-selected={tab.active} onClick={() => select(index === 0)} className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold transition-colors ${tab.active ? 'bg-emerald-700 text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}>{tab.label}</button>)}
    </div>
    {groups ? <FleetReferenceCatalogPage type="VEHICLE_GROUP" hideTitle /> : <VehicleTypesPage hideTitle reportCatalog />}
  </div>;
};
