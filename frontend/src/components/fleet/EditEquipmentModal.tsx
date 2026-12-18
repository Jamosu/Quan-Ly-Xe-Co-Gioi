import { DiaryControlsPage } from '../../pages/reports/DiaryControlsPage';
import { canUseScreen, useCanPauseFleetAsset } from '../../store/usePermissions';
import { reportToday } from '../../utils/dailyReportForm';
import { CreationIdentity } from '../../utils/fleetCodeSuggestion';
import { fleetProfileTechnicalStatus, useFleetStatusCatalog } from '../../store/useFleetStatusCatalog';
import { fleetOperatingLabels } from '../../utils/fleetSummary';
import React, { useEffect, useRef, useState } from 'react';
import { VehicleTypeMaster } from '../../types';
import { CatalogItem } from '../../data/catalogData';
import { fleetGroups } from '../../config/fleetCatalogs';
import { Link } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { SearchableSelect } from '../common/SearchableSelect';
import { apiService } from '../../api/client';
import { ImplementItem } from '../../pages/fleet/EquipmentPage';
import { useAppStore } from '../../store/useAppStore';
import { FleetCatalogAttributes } from '../../config/fleetAttributeCatalogs';
import { catalogOptions, FleetProfileCatalogFields, useFleetProfileCatalogs } from './FleetProfileCatalogFields';
import { ASSET_CODE_LABEL, assetCodeConflict, assetCodeDisplay, equipmentAssetCodes, EQUIPMENT_ASSET_CODE_LABELS, receptionAgeError, receiptYearsUnchanged, receptionConditionValid, RECEPTION_CONDITION_LABEL } from '../../utils/fleetReception';
import { RentalFields } from './RentalFields';
import { RentalFields as RentalValues, rentalDay, newRentalError } from '../../utils/fleetRental';

interface EditEquipmentModalProps { creationIdentity?: CreationIdentity; initialType?: VehicleTypeMaster; initialCategory?: CatalogItem; classification?: React.ReactNode; isOpen: boolean; onClose: () => void; equipment: ImplementItem | null; onSuccess: (updated: ImplementItem) => void; isCreate?: boolean; defaultOwnership?: string }
const inputClass = 'mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-emerald-600';
const detailLabels = { brand: 'Hãng', model: 'Model', year: 'Năm SX', origin: 'Xuất xứ', purchaseCondition: 'Tình trạng mua', supplier: 'Nhà cung cấp', companyOwner: 'Pháp nhân sở hữu', notes: 'Ghi chú' };
const emptyForm = { assetCode: '', code: '', name: '', category: '', unit: '', brand: '', model: '', year: '', origin: '', purchaseCondition: '', supplier: '', companyOwner: '', gatheringLocation: '', managerName: '', managerPhone: '', status: 'CHO_PHAN_CONG', usageMode: 'UNCLASSIFIED', notes: '' };
const prop = (text: string, label: string) => text.split('·').map((part) => part.trim()).find((part) => part.startsWith(`${label}:`))?.slice(label.length + 1).trim() || '';

export const EditEquipmentModal: React.FC<EditEquipmentModalProps> = ({ isOpen, onClose, equipment, onSuccess, isCreate = false, defaultOwnership = 'KLH', initialCategory, initialType, classification, creationIdentity }) => {
  useFleetStatusCatalog(state => state.names);
  const canPause = useCanPauseFleetAsset();
  const create = isCreate || !equipment;
  const catalog = useFleetProfileCatalogs(isOpen);
  const complex = useAppStore((state) => state.selectedKLH);
  const [tab, setTab] = useState('identity');
  const [form, setForm] = useState(emptyForm);
  const [attributes, setAttributes] = useState<FleetCatalogAttributes>({});
  const [assetGroup, setAssetGroup] = useState('');
  const [typeId, setTypeId] = useState('');
  const [types, setTypes] = useState<VehicleTypeMaster[]>([]);
  useEffect(() => { if (isOpen) void apiService.getVehicleTypes().then(setTypes).catch(() => setError('Không tải được danh mục loại Xe/MMTB.')); }, [isOpen]);
  const [rental, setRental] = useState<RentalValues>({});
  const [saving, setSaving] = useState(false);
  const codeRequest = useRef(0);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!isOpen) return;
    const details = Object.fromEntries(Object.entries(detailLabels).map(([key, label]) => [key, prop(equipment?.standardPurpose || '', label)]));
    details.purchaseCondition ||= prop(equipment?.standardPurpose || '', 'Tình trạng mua sắm') || prop(equipment?.standardPurpose || '', 'Tình trạng khi tiếp nhận');
    setForm({ ...emptyForm, ...details, assetCode: assetCodeDisplay(equipmentAssetCodes(equipment?.standardPurpose || '')), code: equipment?.code || '', name: equipment?.name || '', category: equipment?.category || initialCategory?.code || '',
      unit: equipment?.unit || (complex === 'ALL' ? '' : complex),
      gatheringLocation: equipment?.gatheringLocation || '', managerName: equipment?.managerName || '', managerPhone: equipment?.managerPhone || '',
      status: equipment?.status || 'CHO_PHAN_CONG', usageMode: equipment?.usageMode || 'UNCLASSIFIED' });
    setAttributes(equipment ? equipment.catalogAttributes || {} : { ownership: defaultOwnership }); setError(''); setTab('identity');
    setAssetGroup(equipment?.assetGroup || initialCategory?.metadataJson?.assetGroup || '');
    setTypeId(String(equipment?.vehicleTypeId || initialType?.id || ''));
    setRental({ rentalContractNumber: equipment?.rentalContractNumber || '', rentalContractor: equipment?.rentalContractor || '', rentalStartDate: rentalDay(equipment?.rentalStartDate), rentalEndDate: rentalDay(equipment?.rentalEndDate), rentalState: equipment?.rentalState });
  }, [equipment, isOpen, complex, defaultOwnership]);
  useEffect(() => {
    if (!isOpen || !create || !initialCategory) return;
    codeRequest.current++;
    setGenerating(false);
    setForm(previous => ({ ...previous, category: initialCategory.code, code: '' }));
    setAssetGroup(initialCategory.metadataJson?.assetGroup || '');
    setTypeId(String(initialType?.id || ''));
  }, [isOpen, create, initialCategory, initialType]);
  useEffect(() => {
    if (!isOpen || !create || !creationIdentity) return;
    codeRequest.current++;
    setForm(previous => ({ ...previous, name: creationIdentity.name, code: creationIdentity.code }));
  }, [isOpen, create, creationIdentity?.name, creationIdentity?.code, initialCategory?.code, initialType?.id]);
  const set = (key: keyof typeof form, value: string) => setForm((prev) => ({ ...prev, [key]: value }));
  const options = (type: string, value = '') => catalogOptions(catalog.items, type, value);
  const namedOptions = (rows: Array<{ name: string; active: boolean }>, current: string) => {
    const names = rows.filter((row) => row.active).map((row) => row.name);
    if (current && !names.includes(current)) names.unshift(current);
    return names.map((name) => ({ value: name, label: name }));
  };
  const generateCode = async () => {
    if (!form.category) { setError('Chọn chủng loại trước khi tạo mã.'); return; }
    const request = ++codeRequest.current;
    setGenerating(true); setError('');
    try {
      const prefix = ({ DAN_CAY: 'DCA', DAN_BUA: 'DBU', DAN_XOI: 'DXO', DAN_RAI_PHAN: 'DRP', RO_MOOC: 'RMK', DAN_PHUN_THUOC: 'DPT' } as Record<string, string>)[form.category] || 'NCG';
      const all = await apiService.getAllImplements();
      const max = Math.max(0, ...all.items.filter((item: ImplementItem) => item.code.startsWith(`${prefix}-`)).map((item: ImplementItem) => Number(item.code.match(/(\d+)$/)?.[1] || 0)));
      if (request === codeRequest.current) set('code', `${prefix}-${String(max + 1).padStart(3, '0')}`);
    } catch { setError('Không tải được dữ liệu để đề xuất mã. Có thể nhập mã thủ công.'); }
    finally { if (request === codeRequest.current) setGenerating(false); }
  };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (create && !catalog.items.some(item => item.type === 'COMPLEX' && item.status === 'HOAT_DONG' && item.code === form.unit)) {
      setTab('identity'); setError('Chọn Khu liên hợp trong danh mục.');
      return;
    }
    if (!form.code.trim() || !form.name.trim() || !form.category) { setError('Nhập mã, tên và chọn chủng loại thiết bị.'); setTab('identity'); return; }
    if (create && attributes.ownership === 'THUÊ') { const message = newRentalError(rental); if (message) { setError(message); setTab('identity'); return; } }
    const originalCondition = prop(equipment?.standardPurpose || '', 'Tình trạng mua') || prop(equipment?.standardPurpose || '', 'Tình trạng mua sắm') || prop(equipment?.standardPurpose || '', 'Tình trạng khi tiếp nhận');
    const yearError = !create && receiptYearsUnchanged(attributes, equipment?.catalogAttributes) ? '' : receptionAgeError(attributes, form.purchaseCondition, form.year, !!form.purchaseCondition && (create || form.purchaseCondition !== originalCondition));
    if (yearError) { setError(yearError); setTab('identity'); return; }
    setSaving(true); setError('');
    try {
      // Giữ các thông số/lịch sử cũ chưa có trường riêng khi cập nhật phần định danh.
      const identifierChanged = !assetCodeConflict(equipmentAssetCodes(equipment?.standardPurpose || '')) && form.assetCode.trim() !== assetCodeDisplay(equipmentAssetCodes(equipment?.standardPurpose || ''));
      const replaced = [...Object.values(detailLabels), 'Tình trạng mua sắm', 'Tình trạng khi tiếp nhận', 'Đơn vị', 'Nơi tập kết', 'Quản lý', 'Zalo/SĐT', ...(identifierChanged ? EQUIPMENT_ASSET_CODE_LABELS : [])];
      const previous = (equipment?.standardPurpose || '').split('·').map((part) => part.trim()).filter((part) => part && !replaced.some((label) => part.startsWith(`${label}:`)));
      const details = Object.entries(detailLabels).filter(([key]) => form[key as keyof typeof form].trim()).map(([key, label]) => `${label}: ${form[key as keyof typeof form].trim()}`);
      if (identifierChanged && form.assetCode.trim()) details.push(`${ASSET_CODE_LABEL}: ${form.assetCode.trim()}`);
      const payload = { ...(typeId ? { vehicleTypeId: Number(typeId) } : {}), code: form.code.trim().toUpperCase(), name: form.name.trim(), category: form.category as any,
        ...(create ? { unit: form.unit as any } : {}),
        status: form.status as any, usageMode: form.usageMode as any,
        ...(!create ? { managerName: form.managerName.trim(), gatheringLocation: form.gatheringLocation.trim(), managerPhone: form.managerPhone.trim() } : {}),
        standardPurpose: [...previous, ...details].join(' · '), catalogAttributes: create ? { ...attributes, ownership: defaultOwnership } : attributes, assetGroup: assetGroup || undefined,
        ...(attributes.ownership === 'THUÊ' ? Object.fromEntries(Object.entries(rental).filter(([key, value]) => key === 'rentalContractNumber' || !!value)) : {}) };
      const saved = create ? await apiService.createImplement(payload) : await apiService.updateImplement(equipment!.id, payload);
      onSuccess(saved); onClose();
    } catch (err: any) { const msg = err.response?.data?.message || 'Không lưu được hồ sơ MMTB.'; setError(Array.isArray(msg) ? msg.join(' · ') : msg); }
    finally { setSaving(false); }
  };
  const select = (key: keyof typeof form, title: string, choices: Array<{ value: string; label: string; disabled?: boolean }>) => <label className="text-xs font-semibold text-slate-600">{title}<SearchableSelect ariaLabel={title} value={key === 'purchaseCondition' && !receptionConditionValid(form[key]) ? '' : form[key]} onChange={(value) => { set(key, value); if (key === 'purchaseCondition' && value !== form[key]) setAttributes(previous => ({ ...previous, usedYearsAtReception: '' })); }} options={choices} emptyValue="" emptyOptionLabel="Chưa chọn" heightClass="h-9" /></label>;
  const technicalFields = <>
          {select('brand', 'Hãng / Nhãn hiệu', namedOptions(catalog.manufacturers, form.brand))}
          {select('model', 'Model', namedOptions(catalog.models.filter((model) => !form.brand || model.manufacturerName === form.brand), form.model))}
          <label className="text-xs font-semibold text-slate-600">Năm sản xuất<input type="number" min="1900" max="2100" className={inputClass} value={form.year} onChange={(event) => set('year', event.target.value)} /></label>
          {select('origin', 'Xuất xứ', options('VEHICLE_ORIGIN', form.origin))}
  </>;
  const productivityField = <label className="block text-sm font-semibold text-slate-600">Năng suất định mức<input aria-label="Năng suất định mức" maxLength={191} className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 p-2 text-base sm:text-sm" placeholder="Ví dụ: 4 ha/8h hoặc 50 buồng/giờ" value={attributes.productivity || ''} onChange={e => setAttributes({ ...attributes, productivity: e.target.value })} /><span className="mt-1 block text-xs font-normal">Dùng cùng đơn vị khối lượng trong nhật ký để đối chiếu ngoại lệ vận hành.</span></label>;
  const rentalFields = attributes.ownership === 'THUÊ' && <RentalFields value={rental} onChange={setRental} required={create} requireContractNumber={create} />;
  return <Modal isOpen={isOpen} onClose={() => { if (!saving) onClose(); }} title={create ? 'Thêm Xe/MMTB' : `Cập nhật MMTB · ${equipment?.code}`} subtitle={create ? (defaultOwnership === "THUÊ" ? "Thiết bị thuê · Chưa phân bổ" : "Thiết bị thuộc khu liên hợp · Chưa phân bổ") : undefined} size={create ? "3xl" : "xl"} hideFooter>
    <form onSubmit={submit} className={create ? "fleet-create-form space-y-3" : "space-y-4"}>
      {classification && <fieldset disabled={saving}>{classification}</fieldset>}
      {equipment?.catalogAttributes?.classificationReview && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Chờ đối chiếu phân loại: {equipment.catalogAttributes.classificationReview}</p>}
      <div className="fleet-profile-tabs flex flex-wrap gap-1.5 rounded-xl bg-slate-100 p-1">{[['identity', '1. Định danh & Mua sắm'], ['location', '2. Phân bổ & Nơi tập kết'], ['technical', '3. Tình trạng kỹ thuật']].filter(([key]) => !create || key !== 'location').map(([key, label], index) => <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)} className={`rounded-lg px-3 py-2 text-xs font-semibold transition-all cursor-pointer ${tab === key ? 'bg-white text-emerald-800 shadow-xs ring-1 ring-slate-200/70' : 'text-slate-600 hover:bg-white/60 hover:text-slate-900'}`}>{create ? (index === 0 ? "Định danh & Sở hữu" : "Kỹ thuật & Trạng thái") : label}</button>)}</div>
      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {catalog.error && <p role="alert" className="text-xs text-rose-700">{catalog.error}</p>}
      {tab === 'identity' && <>
        <div className={create ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3' : 'grid gap-3 sm:grid-cols-2'}>
          {create && select('unit', 'Khu liên hợp', catalog.items.filter(item => item.type === 'COMPLEX' && item.status === 'HOAT_DONG').map(item => ({ value: item.code, label: item.name })))}
          <label className="text-xs font-semibold text-slate-600">Mã MMTB *<div className="flex gap-2"><input required disabled={!create} className={inputClass} value={form.code} onChange={(event) => set('code', event.target.value)} />{create && <button type="button" aria-label="Đề xuất mã MMTB" disabled={generating || (!!creationIdentity && !creationIdentity.code)} onClick={() => creationIdentity ? set('code', creationIdentity.code) : void generateCode()} className="p-2 text-emerald-700"><RefreshCw className={`h-4 w-4 ${generating ? 'animate-spin' : ''}`} /></button>}</div></label>
          <label className="text-xs font-semibold text-slate-600">{ASSET_CODE_LABEL}<input aria-label={ASSET_CODE_LABEL} readOnly={assetCodeConflict(equipmentAssetCodes(equipment?.standardPurpose || ''))} className={inputClass} value={form.assetCode} onChange={event => set('assetCode', event.target.value)} /></label>
          {!creationIdentity && <label className="text-xs font-semibold text-slate-600">Tên Xe/MMTB *<input required className={inputClass} value={form.name} onChange={(event) => set('name', event.target.value)} /></label>}
          {!classification && <label className="text-xs font-semibold text-slate-600">Nhóm Xe/MMTB<SearchableSelect ariaLabel="Nhóm Xe/MMTB" value={assetGroup} onChange={value => { setAssetGroup(value); setTypeId(''); }} emptyValue="" options={fleetGroups(catalog.items.filter(item => item.type === 'VEHICLE_GROUP' && (item.status === 'HOAT_DONG' || item.code === assetGroup))).map(item => ({ value: item.code, label: item.name }))} /></label>}
          {(!create || !initialCategory) && <label className="text-xs font-semibold text-slate-600">Loại Xe/MMTB<SearchableSelect ariaLabel="Loại Xe/MMTB" value={typeId} options={types.filter(item => (item.active && item.assetGroup === assetGroup) || String(item.id) === typeId).map(item => ({ value: String(item.id), label: item.name }))} emptyValue="" emptyOptionLabel="Chờ đối chiếu loại" onChange={value => { const selected = types.find(item => String(item.id) === value); if (!selected) return; setTypeId(value); setAssetGroup(selected.assetGroup || ''); if (selected.implementCategory) set('category', selected.implementCategory); }} /></label>}
          {!create && technicalFields}
        </div>
        {creationIdentity?.name.trim() && <p role="status" className="text-xs text-slate-500">{creationIdentity.reason}</p>}
        {create && rentalFields}
        <FleetProfileCatalogFields workItems={(types.find(type => String(type.id) === typeId) || (String(initialType?.id) === typeId ? initialType : undefined))?.allowedWorkItems} items={catalog.items} value={attributes} onChange={setAttributes} creating={create} purchaseCondition={form.purchaseCondition} manufactureYear={form.year} rentalStartDate={attributes.ownership === 'THUÊ' ? rental.rentalStartDate : undefined} reception={<>
          {select('purchaseCondition', RECEPTION_CONDITION_LABEL, options('PURCHASE_CONDITION', form.purchaseCondition))}
          {attributes.ownership !== 'THUÊ' && select('supplier', 'Nhà cung cấp mua sắm', options('SUPPLIER', form.supplier))}
          {select('companyOwner', 'Pháp nhân sở hữu', options('COMPANY_OWNER', form.companyOwner))}
        </>} />

        {!create && productivityField}
        {!create && rentalFields}
      </>}
      {!create && tab === 'location' && <div className="grid gap-3 sm:grid-cols-2">
        {create ? select('unit', 'Khu liên hợp', catalog.items.filter((item) => item.type === 'COMPLEX' && item.status === 'HOAT_DONG').map((item) => ({ value: item.code, label: item.name }))) : <div className="text-xs text-slate-600">Khu liên hợp<p className="mt-2 font-bold">{catalog.items.find((item) => item.type === 'COMPLEX' && item.code === form.unit)?.name || form.unit}</p></div>}
        <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">Đơn vị sử dụng: <strong>{equipment?.assignedUnitCode || 'Chưa phân bổ'}</strong><p className="mt-2">Hồ sơ mới được tiếp nhận và phân bổ sau khi tạo.</p><Link to="/doi-xe/phan-xe" onClick={onClose} className="mt-2 inline-block font-semibold underline">Phân bổ & Điều chuyển →</Link></div>
        {(['gatheringLocation', 'managerName', 'managerPhone'] as const).map((key) => <label key={key} className="text-xs font-semibold text-slate-600">{{ gatheringLocation: 'Nơi tập kết', managerName: 'Người phụ trách tài sản', managerPhone: 'Số liên lạc' }[key]}<input className={inputClass} value={form[key]} onChange={(event) => set(key, event.target.value)} /></label>)}
      </div>}
      {tab === 'technical' && <div className="grid gap-3 sm:grid-cols-2">
        {create && <>{technicalFields}{productivityField}</>}
        {select('status', 'Trạng thái vận hành', [
          { value: 'CHO_PHAN_CONG', label: fleetOperatingLabels.READY },
          ...Object.entries(fleetProfileTechnicalStatus).map(([value, label]) => ({ value, label })),
          ...(form.status === 'HOAT_DONG' ? [{ value: form.status, label: fleetOperatingLabels.ACTIVE }] : []),
          ...((!create && canPause) || form.status === 'TAM_DUNG' ? [{ value: 'TAM_DUNG', label: fleetOperatingLabels.PAUSED, disabled: !canPause }] : []),
        ])}
        {select('usageMode', 'Hình thức sử dụng', [{ value: 'ATTACHABLE', label: 'Thiết bị lắp kèm' }, { value: 'STANDALONE', label: 'Thiết bị hoạt động độc lập' }, { value: 'UNCLASSIFIED', label: 'Chưa xác định' }])}
        <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Ghi chú<textarea rows={3} className={inputClass} value={form.notes} onChange={(event) => set('notes', event.target.value)} /></label>
      </div>}
      {!create && tab === 'technical' && equipment?.managementUnitId && canUseScreen('meterChanges', 'view') && <DiaryControlsPage embeddedMode="meters" preset={{ reportDate: reportToday(), managementUnitId: String(equipment.managementUnitId), assetKey: `IMPLEMENT:${equipment.id}`, expectedUpdatedAt: equipment.updatedAt }} onSaved={() => { onSuccess(equipment); onClose(); }} />}
      <div className="fleet-equipment-footer flex justify-end gap-2 border-t border-slate-200/80 pt-4"><Button type="button" variant="outline" disabled={saving} onClick={onClose}>Đóng</Button><Button type="submit" disabled={saving}>{saving ? 'Đang lưu…' : create ? 'Tạo hồ sơ MMTB' : 'Lưu thông tin'}</Button></div>
    </form>
  </Modal>;
};
