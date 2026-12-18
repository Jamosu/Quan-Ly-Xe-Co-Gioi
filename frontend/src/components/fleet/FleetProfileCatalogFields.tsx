import './fleet-create-form.css';
import React, { useEffect, useState } from 'react';
import { apiClient, apiService } from '../../api/client';
import { CatalogItem } from '../../data/catalogData';
import { FLEET_ATTRIBUTE_CATALOGS, FleetCatalogAttributes } from '../../config/fleetAttributeCatalogs';
import { SearchableSelect } from '../common/SearchableSelect';
import type { VehicleTypeMaster } from '../../types';
import { fleetOwnershipStatus, PROFILE_STATUS_LABEL, ownershipStatusOptions, ownershipStatusUpdate } from '../../utils/ownershipCatalog';
import { receptionAgeError, RECEPTION_TITLE, receptionConditionKind, receptionConditionLabel, vehicleCondition } from '../../utils/fleetReception';

export const catalogOptions = (items: CatalogItem[], type: string, current = '') => {
  if (type === 'PURCHASE_CONDITION') {
    const rows = items.filter(item => item.type === type && item.status === 'HOAT_DONG');
    return (['NEW', 'USED'] as const).flatMap(kind => {
      const selected = receptionConditionKind(current) === kind ? current : rows.find(item => receptionConditionKind(item.name) === kind)?.name;
      return selected ? [{ value: selected, label: receptionConditionLabel(selected), disabled: false }] : [];
    });
  }
  const options = items.filter((item) => item.type === type && item.status === 'HOAT_DONG').map((item) => ({ value: item.name, label: item.name, disabled: false }));
  if (current && !options.some((option) => option.value === current)) options.unshift({ value: current, label: `${current} (giá trị hiện có)`, disabled: false });
  return options;
};

export function useFleetProfileCatalogs(open: boolean) {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [manufacturers, setManufacturers] = useState<Awaited<ReturnType<typeof apiService.getManufacturers>>>([]);
  const [models, setModels] = useState<Awaited<ReturnType<typeof apiService.getModels>>>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    let active = true;
    setError('');
    Promise.all([apiClient.get('/catalogs'), apiService.getManufacturers(), apiService.getModels()]).then(([res, brands, variants]) => {
      if (!active) return;
      setItems(res.data?.data ?? res.data); setManufacturers(brands); setModels(variants);
    }).catch(() => { if (active) setError('Không tải được danh mục dùng chung. Đóng và mở lại để thử lại.'); });
    return () => { active = false; };
  }, [open]);
  return { items, manufacturers, models, error };
}

export const FleetProfileCatalogFields: React.FC<{ items: CatalogItem[]; workItems?: VehicleTypeMaster['allowedWorkItems']; value: FleetCatalogAttributes; onChange: (value: FleetCatalogAttributes) => void; creating?: boolean; legacyContractStatus?: string; reception?: React.ReactNode; manufactureYear?: string | number; rentalStartDate?: string; purchaseCondition?: string }> = ({ items, workItems = [], value, onChange, creating = false, legacyContractStatus, reception, manufactureYear, rentalStartDate, purchaseCondition = '' }) => {
  const statusOptions = ownershipStatusOptions(items, value, legacyContractStatus);
  const workOptions = Array.from(new Map(workItems.filter(item => item.status === 'HOAT_DONG').map(item => [item.name, { value: item.name, label: item.name, subLabel: item.code }])).values());
  if (value.work && !workOptions.some(option => option.value === value.work)) {
    workOptions.unshift({ value: value.work, label: value.work, subLabel: 'Mô tả trên hồ sơ' });
  }
  const field = (key: string) => {
    const definition = FLEET_ATTRIBUTE_CATALOGS.find(item => item.key === key)!;
    return <label key={definition.key} className="text-xs font-semibold text-slate-600">{definition.title}<SearchableSelect ariaLabel={definition.title} value={value[definition.key] || ''} options={catalogOptions(items, definition.type, value[definition.key])} emptyValue="" emptyOptionLabel="Chưa chọn" heightClass="h-9" onChange={selected => onChange({ ...value, [definition.key]: selected })} /></label>;
  };
  return <><fieldset className="fleet-reception mt-4 rounded-xl border border-slate-200 p-3">
    <legend className="px-2 text-xs font-bold text-emerald-800">{RECEPTION_TITLE}</legend>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-xs font-semibold text-slate-600">Sở hữu<input aria-label="Sở hữu" readOnly value={value.ownership === 'THUÊ' || value.ownership === 'KLH' ? value.ownership : 'Chưa xác định'} className="mt-1 h-9 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-base font-semibold text-slate-800 md:text-sm" /></label>
      {!creating && <label className="text-xs font-semibold text-slate-600">{PROFILE_STATUS_LABEL}<SearchableSelect ariaLabel={PROFILE_STATUS_LABEL} clearable={false} disabled={!statusOptions.length} value={statusOptions.length ? fleetOwnershipStatus(value, legacyContractStatus) : ''} options={statusOptions} emptyValue="" emptyOptionLabel="Chưa xác định sở hữu" heightClass="h-9" onChange={selected => { const next = ownershipStatusUpdate(value, selected, items, legacyContractStatus); if (next) onChange(next); }} /></label>}
      {reception}
      <label className="text-xs font-semibold text-slate-600">Năm nhập<input aria-label="Năm nhập" type="number" min="1900" max={new Date().getFullYear()} step="1" value={value.receivedYear || ''} onChange={event => onChange({ ...value, receivedYear: event.target.value })} className="mt-1 h-9 w-full rounded-xl border border-slate-200 px-3 text-base font-normal text-slate-800 md:text-sm" />{!creating && <span className="mt-1 block font-normal">Tính số năm sử dụng từ năm nhập/mua xe; không lấy năm sản xuất thay thế.</span>}</label>
      {receptionConditionKind(purchaseCondition) === 'USED' && <label className="text-xs font-semibold text-slate-600">Số năm đã sử dụng khi nhập<input aria-label="Số năm đã sử dụng khi nhập" type="number" min="0" step="1" value={value.usedYearsAtReception ?? ''} onChange={event => onChange({ ...value, usedYearsAtReception: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-base font-normal text-slate-800 md:text-sm" /></label>}
      <div className="fleet-condition text-xs text-slate-600"><p>Tình trạng xe</p><p className="mt-2 font-semibold">{vehicleCondition(purchaseCondition, value)}</p></div>
      {receptionAgeError(value, purchaseCondition, manufactureYear) && <p role="alert" className="text-xs text-rose-700 sm:col-span-2">{receptionAgeError(value, purchaseCondition, manufactureYear)}</p>}
    </div>
  </fieldset><fieldset className="fleet-operations mt-4 rounded-xl border border-slate-200 p-3">
    <legend className="px-2 text-xs font-bold text-emerald-800">Thông tin quản lý & vận hành</legend>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-xs font-semibold text-slate-600">Công việc của xe<SearchableSelect appearance="form" className="mt-1 w-full min-w-0 rounded-xl border border-slate-200 px-3 py-2 text-base font-normal md:text-sm" ariaLabel="Công việc của xe" allowCustomInput value={value.work || ''} options={workOptions} onChange={work => onChange({ ...value, work: work.slice(0, 191) })} placeholder={creating ? "Chọn hoặc nhập công việc" : "Chọn công việc theo loại MMTB hoặc nhập mô tả"} />{!creating && <span className="mt-1 block font-normal">Gợi ý theo loại MMTB. Có thể nhập thêm mô tả.</span>}</label>
      {['meterStatus', 'fuelType'].map(field)}
    </div>
  </fieldset></>;
};
