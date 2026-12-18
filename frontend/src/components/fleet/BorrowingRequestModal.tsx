import { splitDocumentLinks } from '../../utils/documentLinks';
import { FleetFileInput, fleetDriveLinkError } from './FleetFileInput';
import React, { useEffect, useState } from 'react';
import { BorrowingContext, borrowingError, fleetBorrowingsApi } from '../../api/fleetBorrowingsApi';
import type { AllocationAsset } from '../../api/fleetTransfersApi';
import { useAppStore } from '../../store/useAppStore';
import { transferImportDate } from '../../utils/fleetAllocation';
import { normalizeMasterDataKey } from '../../utils/masterDataNormalization';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { SearchableSelect } from '../common/SearchableSelect';

const blankForm = { fromUnitId: '', toUnitId: '', assetKey: '', startDate: '', endDate: '', purpose: '', reason: '' };
interface Props {
  requestId?: number;
  isOpen: boolean;
  context: BorrowingContext | null;
  assetKeys: string[];
  groups: Array<{ code: string; name: string }>;
  onClose: () => void;
  onCreated: () => void | Promise<void>;
}

export const BorrowingRequestModal: React.FC<Props> = ({ isOpen, context, assetKeys, groups, onClose, onCreated, requestId }) => {
  const canCompose = useAppStore(state => ['SUPER_ADMIN', 'FARM_MANAGER'].includes(state.currentUser?.role || ''));
  const accountUnitIds = useAppStore(state => state.currentUser?.managementUnitIds);
  const [form, setForm] = useState(blankForm);
  const [links, setLinks] = useState('');
  const [batchKeys, setBatchKeys] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const units = context?.units || [];
  const assets = context?.assets || [];
  const manageableIds = context?.manageableUnitIds;
  const ownUnits = manageableIds === null ? null : units.filter(unit => manageableIds?.includes(unit.id));
  const accountUnits = ownUnits?.filter(unit => accountUnitIds?.includes(unit.id));
  const fixedBorrower = accountUnits?.length === 1 ? accountUnits[0] : ownUnits?.length === 1 ? ownUnits[0] : undefined;
  const assignedUnit = (asset: AllocationAsset) => units.find(unit => unit.id === asset.managementUnitId || (asset.assignedUnitCode?.trim() && unit.complexCode === asset.complexCode && [unit.code, unit.name].some(value => normalizeMasterDataKey(value) === normalizeMasterDataKey(asset.assignedUnitCode))));

  useEffect(() => {
    if (!isOpen || !context) return;
    const asset = assets.find(row => assetKeys.includes(row.key));
    setForm({ ...blankForm, assetKey: asset?.key || '', fromUnitId: asset ? String(assignedUnit(asset)?.id || '') : '', toUnitId: fixedBorrower ? String(fixedBorrower.id) : '' });
    setBatchKeys(assetKeys); setFormError(''); setLinks('');
  }, [isOpen, context, assetKeys, fixedBorrower?.id]);

  const sourceAssets = assets.filter(asset => { const unit = assignedUnit(asset); return unit && (String(unit.id) === form.fromUnitId || String(unit.parentId) === form.fromUnitId); });
  const selectedAsset = sourceAssets.find(asset => asset.key === form.assetKey);
  const fromUnit = units.find(unit => String(unit.id) === form.fromUnitId);
  const toUnit = units.find(unit => String(unit.id) === form.toUnitId);
  const unitOption = (unit: typeof units[number]) => ({ value: String(unit.id), label: unit.name, subLabel: unit.code });
  const sourceOptions = units.filter(unit => !fixedBorrower || unit.complexCode === fixedBorrower.complexCode).map(unitOption);
  const targetOptions = (ownUnits || units).filter(unit => unit.id !== fromUnit?.id && unit.complexCode === fromUnit?.complexCode).map(unitOption);
  const save = async () => {
    setFormError('');
    if (!canCompose || !fromUnit || !toUnit || !selectedAsset || !form.purpose.trim() || !form.reason.trim()) { setFormError('Chọn hai đơn vị, tài sản và nhập công việc cần phục vụ và lý do mượn.'); return; }
    if (fromUnit.id === toUnit.id || fromUnit.complexCode !== toUnit.complexCode) { setFormError('Chọn hai đơn vị khác nhau trong cùng KLH.'); return; }
    if (ownUnits && !ownUnits.some(unit => unit.id === toUnit.id)) { setFormError('Chỉ được lập phiếu mượn cho đơn vị của tài khoản.'); return; }
    const fileError = fleetDriveLinkError(splitDocumentLinks(links)); if (fileError) { setFormError(fileError); return; }
    setSubmitting(true);
    try {
      const start = transferImportDate(form.startDate), end = transferImportDate(form.endDate);
      if (end < start) throw new Error('Ngày kết thúc phải từ ngày bắt đầu trở đi.');
      const keys = batchKeys.length ? batchKeys : [selectedAsset.key];
      if (keys.some(key => !sourceAssets.some(asset => asset.key === key))) throw new Error('Tài sản phải thuộc đơn vị cho mượn.');
      await fleetBorrowingsApi.create({ requestId, fromUnitId: fromUnit.id, toUnitId: toUnit.id, assets: keys.map(key => { const asset = sourceAssets.find(row => row.key === key)!; return { assetType: asset.assetType, assetId: asset.id }; }), startAt: `${start}T00:00:00+07:00`, endAt: new Date(new Date(`${end}T00:00:00+07:00`).getTime() + 86400000).toISOString(), purpose: form.purpose.trim(), reason: form.reason.trim(), documentUrls: splitDocumentLinks(links) });
      onClose(); await onCreated();
    } catch (error) { setFormError(borrowingError(error)); } finally { setSubmitting(false); }
  };

  return <Modal isOpen={isOpen} onClose={() => !submitting && onClose()} title="Lập phiếu mượn Xe/MMTB" subtitle="Chấp nhận → KLH xác nhận → Bàn giao → Hoàn trả → Đóng phiếu" size="xl" footer={<><Button variant="outline" onClick={onClose} disabled={submitting}>Đóng</Button><Button onClick={() => void save()} disabled={submitting || !context || !canCompose}>{submitting ? 'Đang lưu...' : 'Lưu và gửi đề nghị'}</Button></>}>
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div><label className="mb-1 block text-sm font-semibold">Đơn vị cho mượn *</label><SearchableSelect ariaLabel="Đơn vị cho mượn" value={form.fromUnitId} onChange={value => { const source = units.find(unit => String(unit.id) === value); setBatchKeys([]); setForm({ ...form, fromUnitId: value, assetKey: '', toUnitId: fixedBorrower ? String(fixedBorrower.id) : source?.complexCode === toUnit?.complexCode ? form.toUnitId : '' }); }} options={sourceOptions} placeholder="Chọn đơn vị cho mượn" emptyOptionLabel="Chọn đơn vị cho mượn" emptyValue="" /></div>
        <div><label className="mb-1 block text-sm font-semibold">Đơn vị mượn *</label>{fixedBorrower ? <><input aria-label="Đơn vị mượn" readOnly value={fixedBorrower.name} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm" /><p className="mt-1 text-xs text-slate-500">Đơn vị của tài khoản đang đăng nhập.</p></> : <SearchableSelect ariaLabel="Đơn vị mượn" value={form.toUnitId} onChange={value => setForm({ ...form, toUnitId: value })} options={targetOptions} disabled={!fromUnit} placeholder="Chọn đơn vị mượn" emptyOptionLabel="Chọn đơn vị mượn" emptyValue="" />}</div>
      </div>
      <div><label className="mb-1 block text-sm font-semibold">Xe / MMTB mượn *</label><SearchableSelect ariaLabel="Xe mượn" value={form.assetKey} onChange={value => { if (value) { setBatchKeys(keys => [...new Set([...keys, value])]); setForm({ ...form, assetKey: value }); } }} options={sourceAssets.map(asset => ({ value: asset.key, label: `${asset.code} · ${asset.name}`, subLabel: `${groups.find(group => group.code === asset.group)?.name || 'Chưa phân nhóm'} · ${asset.plate || 'Chưa gắn biển'}` }))} placeholder="Chọn xe thuộc đơn vị cho mượn" emptyOptionLabel="Chọn xe thuộc đơn vị cho mượn" emptyValue="" /><p className="mt-1 text-xs text-slate-500">{batchKeys.length > 1 ? `${batchKeys.length} tài sản được chọn từ Phân bổ. ` : ''}{!form.fromUnitId ? 'Chọn đơn vị cho mượn trước.' : `${sourceAssets.length} xe/máy có liên kết đơn vị trong danh mục.`}</p></div>
      {batchKeys.length > 0 && <ul className="space-y-2">{batchKeys.map(key => { const asset = assets.find(row => row.key === key); return <li key={key} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 text-sm"><span>{asset?.code || key} · {asset?.name}</span><button type="button" className="text-rose-700" aria-label={`Bỏ ${asset?.code || key}`} onClick={() => { const keys = batchKeys.filter(value => value !== key); setBatchKeys(keys); setForm({ ...form, assetKey: keys[0] || '' }); }}>Bỏ chọn</button></li>; })}</ul>}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><label className="text-sm font-semibold">Từ ngày *<input aria-label="Từ ngày" type="date" value={form.startDate} onChange={event => setForm({ ...form, startDate: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-normal" /></label><label className="text-sm font-semibold">Đến ngày *<input aria-label="Đến ngày" type="date" min={form.startDate || undefined} value={form.endDate} onChange={event => setForm({ ...form, endDate: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-normal" /></label></div>
      <label className="block text-sm font-semibold">Công việc cần phục vụ *<textarea aria-label="Công việc cần phục vụ" rows={3} maxLength={2000} value={form.purpose} onChange={event => setForm({ ...form, purpose: event.target.value })} placeholder="Mượn xe phục vụ công việc..." className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-normal" /></label>
      <label className="block text-sm font-semibold">Lý do mượn *<textarea aria-label="Lý do mượn" rows={2} maxLength={2000} value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-normal" /></label>
      <FleetFileInput links={links} onLinksChange={setLinks} label="Chứng từ mượn xe" disabled={submitting} />
      <p className="rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">Cần hai cấp duyệt. Chỉ điều xe sau khi xác nhận nhận bàn giao.</p>
      {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
    </div>
  </Modal>;
};
