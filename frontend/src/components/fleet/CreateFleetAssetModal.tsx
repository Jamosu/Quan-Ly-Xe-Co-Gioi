import { FleetAssetRow } from '../../utils/fleetAssets';
import { fleetCodeSuggestion } from '../../utils/fleetCodeSuggestion';
import { normalizeMasterDataKey } from '../../utils/masterDataNormalization';
import React, { useEffect, useMemo, useState } from 'react';
import { apiService } from '../../api/client';
import { fleetGroups } from '../../config/fleetCatalogs';
import { CatalogItem } from '../../data/catalogData';
import { VehicleFilterOptions, VehicleTypeMaster } from '../../types';
import { IMPLEMENT_CATEGORY_CODES } from '../../utils/fleetAssetExcel';
import { SearchableSelect } from '../common/SearchableSelect';
import { EditEquipmentModal } from './EditEquipmentModal';
import { EditVehicleModal } from './EditVehicleModal';

interface Props {
  existingAssets?: FleetAssetRow[];
  groups: CatalogItem[];
  vehicleTypes: VehicleTypeMaster[];
  categories: CatalogItem[];
  defaultGroup: string;
  ownership: string;
  onClose: () => void;
  onSaved: () => void;
}

export const CreateFleetAssetModal: React.FC<Props> = ({ existingAssets = [], groups, vehicleTypes, categories, defaultGroup, ownership, onClose, onSaved }) => {
  const [group, setGroup] = useState(defaultGroup === 'ALL' ? '' : defaultGroup);
  const [type, setType] = useState('');
  const [name, setName] = useState('');
  const matchingSource = existingAssets.filter(row => row.ownership === ownership);

  const chooseName = (value: string) => {
    setName(value);
    const matches = matchingSource.filter(row => normalizeMasterDataKey(row.name) === normalizeMasterDataKey(value));
    const choices = matches.map(row => {
      const master = row.assetType === 'VEHICLE' ? vehicleTypes.find(t => t.code === row.typeCode)
        : vehicleTypes.find(t => t.implementCategory && (t.id === row.implement?.vehicleTypeId || t.code === row.typeCode)) || vehicleTypes.find(t => t.implementCategory === row.implement?.category && !!t.implementCategory);
      return { group: row.group, type: row.assetType === 'VEHICLE' ? master ? `VEHICLE:${master.id}` : '' : master?.implementCategory ? `TYPE:${master.id}` : `IMPLEMENT:${row.implement?.category || row.typeCode}` };
    });
    if (choices.length && choices.every(c => c.group === choices[0].group && c.type === choices[0].type)) { setGroup(choices[0].group); setType(choices[0].type); }
    else { setType(''); }
  };
  const [filters, setFilters] = useState<VehicleFilterOptions>({ complexes: [], regions: [], assignedUnits: [], assetGroups: [], vehicleTypes: [], manufacturers: [], models: [], origins: [], manufactureYears: [], statuses: [], alertTiers: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const availableGroups = fleetGroups(groups.filter(item => item.status === 'HOAT_DONG'));
  const vehicles = vehicleTypes.filter(item => item.active && item.assetGroup === group && !item.implementCategory);
  const equipmentTypes = vehicleTypes.filter(item => item.active && item.assetGroup === group && item.implementCategory);
  const implementsInGroup = categories.filter(item => item.status === 'HOAT_DONG' && item.metadataJson?.assetGroup === group && IMPLEMENT_CATEGORY_CODES.includes(item.code) && !vehicleTypes.some(type => type.implementCategory === item.code));
  const vehicle = vehicles.find(item => `VEHICLE:${item.id}` === type);
  const equipmentType = equipmentTypes.find(item => `TYPE:${item.id}` === type);
  const equipment = useMemo<CatalogItem | undefined>(() => equipmentType ? { id: String(equipmentType.id), code: equipmentType.implementCategory!, name: equipmentType.name, type: 'VEHICLE_CATEGORY', status: 'HOAT_DONG', metadataJson: { assetGroup: equipmentType.assetGroup } } : categories.find(item => item.status === 'HOAT_DONG' && item.metadataJson?.assetGroup === group && `IMPLEMENT:${item.code}` === type), [equipmentType, categories, group, type]);
  const selectedTypeCode = vehicle?.code || equipmentType?.code || equipment?.code;
  const identity = fleetCodeSuggestion(name, matchingSource.filter(row => (!group || row.group === group) && (!selectedTypeCode || row.typeCode === selectedTypeCode || (!!equipment && row.implement?.category === equipment.code))), existingAssets);
  useEffect(() => {
    let active = true;
    apiService.getVehicleFilterOptions().then(value => { if (active) setFilters(value); })
      .catch(() => { if (active) setError('Không tải được danh mục cho biểu mẫu. Đóng và mở lại để thử lại.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const invalidType = !!vehicle && !vehicle.category;
  const classification = <div className="fleet-classification grid min-w-0 gap-3 md:grid-cols-[1.4fr_1fr_1fr]">
    <label className="block text-sm font-semibold">Tên Xe/MMTB *<SearchableSelect ariaLabel="Tên Xe/MMTB" appearance="form" className="mt-1 h-9 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" required allowCustomInput selectOnTab value={name} emptyValue="" placeholder="Tìm hoặc nhập tên mới" options={[...new Set(matchingSource.map(row => row.name))].sort((a,b) => a.localeCompare(b, 'vi')).map(value => ({ value, label: value }))} onChange={chooseName} /></label>
    <div className="contents">
      <label className="block text-sm font-semibold">Nhóm Xe/MMTB *<SearchableSelect ariaLabel="Nhóm Xe/MMTB" placeholder="Chọn nhóm" value={group} options={availableGroups.map(item => ({ value: item.code, label: item.name }))} emptyValue="" emptyOptionLabel="Chọn nhóm" onChange={value => { setGroup(value); setType(''); }} /></label>
      <label className="block text-sm font-semibold">Loại Xe/MMTB *<SearchableSelect ariaLabel="Loại Xe/MMTB" placeholder="Chọn loại" value={type} disabled={!group} options={[
        ...vehicles.map(item => ({ value: `VEHICLE:${item.id}`, label: item.name })),
        ...equipmentTypes.map(item => ({ value: `TYPE:${item.id}`, label: item.name })),
        ...implementsInGroup.map(item => ({ value: `IMPLEMENT:${item.code}`, label: item.name })),
      ]} emptyValue="" emptyOptionLabel="Chọn loại trong nhóm" onChange={value => { setType(value); }} /></label>
    </div>
    {group && !vehicles.length && !equipmentTypes.length && !implementsInGroup.length && <p role="status" className="col-span-full text-sm text-slate-500">Nhóm chưa có loại Xe/MMTB đang hoạt động để tạo hồ sơ.</p>}
    {invalidType && <p role="alert" className="col-span-full text-sm text-rose-700">Chủng loại chưa có phân loại hệ thống. Cập nhật danh mục trước khi tạo.</p>}
    {!equipment && error && <p role="alert" className="col-span-full text-sm text-rose-700">{error}</p>}
  </div>;
  return <div>
    {equipment
      ? <EditEquipmentModal creationIdentity={identity} isOpen isCreate equipment={null} initialType={equipmentType} initialCategory={equipment} classification={classification} defaultOwnership={ownership} onClose={onClose} onSuccess={onSaved} />
      : <EditVehicleModal creationIdentity={identity} isOpen isCreate vehicle={null} initialType={vehicle} classification={classification} createDisabled={loading || !!error || !vehicle || invalidType || !name.trim()} isAssignable={vehicle?.isAssignable !== false} defaultOwnership={ownership} filterOptions={filters} onClose={onClose} onSuccess={onSaved} />}
  </div>;
};
