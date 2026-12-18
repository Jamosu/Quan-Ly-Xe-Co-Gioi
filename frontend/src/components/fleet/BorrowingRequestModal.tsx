import { splitDocumentLinks } from '../../utils/documentLinks';
import { FleetFileInput, fleetDocumentLinkError } from './FleetFileInput';
import React, { useEffect, useMemo, useState } from 'react';
import { isLongBorrowing } from '../../../../backend/src/common/utils/borrowing-term';
import { BorrowingContext, borrowingError, fleetBorrowingsApi } from '../../api/fleetBorrowingsApi';
import type { AllocationAsset } from '../../api/fleetTransfersApi';
import { useAppStore } from '../../store/useAppStore';
import { transferImportDate } from '../../utils/fleetAllocation';
import { normalizeMasterDataKey } from '../../utils/masterDataNormalization';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { SearchableSelect } from '../common/SearchableSelect';
import { FleetAssetSelection } from './FleetAssetSelection';

const blankForm = { fromUnitId: '', toUnitId: '', startDate: '', endDate: '', purpose: '' };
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
  const [repeatLinks, setRepeatLinks] = useState('');
  const [repeatKeys, setRepeatKeys] = useState<string[]>([]);
  const [repeatCheckFailed, setRepeatCheckFailed] = useState(false);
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
    const preset = assets.filter(row => assetKeys.includes(row.key));
    const selfLoan = fixedBorrower && preset.some(row => assignedUnit(row)?.id === fixedBorrower.id);
    const lender = !selfLoan && preset.length ? assignedUnit(preset[0]) : undefined;
    setForm({ ...blankForm, fromUnitId: lender ? String(lender.id) : '', toUnitId: fixedBorrower ? String(fixedBorrower.id) : '' });
    setBatchKeys(selfLoan ? [] : assetKeys);
    setFormError(selfLoan ? 'Xe đã chọn thuộc đơn vị mượn. Vui lòng chọn đơn vị khác và chọn lại xe.' : '');
    setLinks(''); setRepeatLinks('');
  }, [isOpen, context, assetKeys, fixedBorrower?.id]);

  const sourceAssets = assets.filter(asset => { const unit = assignedUnit(asset); return unit && (String(unit.id) === form.fromUnitId || String(unit.parentId) === form.fromUnitId); });
  const selectedAssets = useMemo(() => (context?.assets || []).filter(asset => batchKeys.includes(asset.key)), [context?.assets, batchKeys]);
  const fromUnit = units.find(unit => String(unit.id) === form.fromUnitId);
  const toUnit = units.find(unit => String(unit.id) === form.toUnitId);
  const unitOption = (unit: typeof units[number]) => ({ value: String(unit.id), label: unit.name, searchText: unit.code });
  const borrower = fixedBorrower ?? toUnit;
  const sourceOptions = units.filter(unit => unit.id !== borrower?.id
    && (!fixedBorrower || unit.complexCode === fixedBorrower.complexCode)).map(unitOption);
  const targetOptions = (ownUnits || units).filter(unit => unit.id !== fromUnit?.id && unit.complexCode === fromUnit?.complexCode).map(unitOption);
  const changeLender = (value: string) => {
    const lender = units.find(unit => String(unit.id) === value);
    if (lender && lender.id === borrower?.id) return;
    if (value !== form.fromUnitId) { setBatchKeys([]); setFormError(''); }
    setForm({
      ...form,
      fromUnitId: value,
      toUnitId: fixedBorrower ? String(fixedBorrower.id) : lender?.complexCode === toUnit?.complexCode ? form.toUnitId : '',
    });
  };
  const selection = useMemo(() => {
    if (!isOpen || !form.fromUnitId || !form.toUnitId || form.fromUnitId === form.toUnitId) return null;
    if (!selectedAssets.length) return null;
    return { fromUnitId: Number(form.fromUnitId), toUnitId: Number(form.toUnitId),
      assets: selectedAssets.map(asset => ({ assetType: asset.assetType, assetId: asset.id })),
      startAt: form.startDate ? `${form.startDate}T00:00:00+07:00` : undefined };
  }, [isOpen, form.fromUnitId, form.toUnitId, form.startDate, selectedAssets]);
  useEffect(() => {
    setRepeatKeys([]);
    setRepeatCheckFailed(false);
    if (!selection) return;
    const controller = new AbortController();
    void fleetBorrowingsApi.repeatCheck(selection, controller.signal)
      .then(result => { if (!controller.signal.aborted) setRepeatKeys(result.assetKeys); })
      .catch(() => { if (!controller.signal.aborted) setRepeatCheckFailed(true); });
    return () => controller.abort();
  }, [selection]);
  const longTerm = repeatKeys.length > 0 || (!!form.startDate && !!form.endDate
    && isLongBorrowing(`${form.startDate}T00:00:00+07:00`, new Date(+new Date(`${form.endDate}T00:00:00+07:00`) + 86400000)));
  const save = async () => {
    setFormError('');
    const purpose = form.purpose.trim();
    if (!canCompose || !fromUnit || !toUnit || !batchKeys.length || !purpose) { setFormError('Chọn hai đơn vị, tài sản và nhập mục đích và lý do mượn xe.'); return; }
    if (fromUnit.id === toUnit.id || fromUnit.complexCode !== toUnit.complexCode) { setFormError('Chọn hai đơn vị khác nhau trong cùng KLH.'); return; }
    if (ownUnits && !ownUnits.some(unit => unit.id === toUnit.id)) { setFormError('Chỉ được lập phiếu mượn cho đơn vị của tài khoản.'); return; }
    const fileError = fleetDocumentLinkError(splitDocumentLinks(links)); if (fileError) { setFormError(fileError); return; }
    const repeatConditionUrls = splitDocumentLinks(repeatLinks);
    const repeatError = repeatKeys.length || repeatConditionUrls.length ? fleetDocumentLinkError(repeatConditionUrls) : '';
    if (repeatError) { setFormError(repeatError); return; }
    setSubmitting(true);
    try {
      const start = transferImportDate(form.startDate), end = transferImportDate(form.endDate);
      if (end < start) throw new Error('Ngày kết thúc phải từ ngày bắt đầu trở đi.');
      if (selectedAssets.length !== new Set(batchKeys).size ||
        selectedAssets.some(asset => !sourceAssets.includes(asset))) throw new Error('Tài sản phải thuộc đơn vị cho mượn.');
      await fleetBorrowingsApi.create({ requestId, fromUnitId: fromUnit.id, toUnitId: toUnit.id, assets: selectedAssets.map(asset => ({ assetType: asset.assetType, assetId: asset.id })), startAt: `${start}T00:00:00+07:00`, endAt: new Date(new Date(`${end}T00:00:00+07:00`).getTime() + 86400000).toISOString(), purpose, reason: purpose, documentUrls: splitDocumentLinks(links), ...(repeatConditionUrls.length ? { repeatConditionUrls } : {}) });
      onClose(); await onCreated();
    } catch (error) {
      const message = borrowingError(error);
      setFormError(message);
      if (selection && !repeatKeys.length && message.includes('mượn lại trong vòng một tháng')) {
        try { setRepeatKeys((await fleetBorrowingsApi.repeatCheck(selection)).assetKeys); }
        catch { setRepeatCheckFailed(true); }
      }
    } finally { setSubmitting(false); }
  };

  return <Modal isOpen={isOpen} onClose={() => !submitting && onClose()} title="Lập phiếu mượn Xe/MMTB" size="xl" footer={<><Button variant="outline" onClick={onClose} disabled={submitting}>Đóng</Button><Button onClick={() => void save()} disabled={submitting || !context || !canCompose}>{submitting ? 'Đang lưu...' : 'Lưu và gửi đề nghị'}</Button></>}>
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="borrowing-lender" className="mb-1 block text-sm font-semibold">Đơn vị cho mượn *</label>
          <SearchableSelect
            inputId="borrowing-lender"
            ariaLabel="Đơn vị cho mượn"
            dropdownSearchLabel="Tìm theo mã hoặc tên đơn vị"
            ignoreDiacritics
            value={form.fromUnitId}
            onChange={changeLender}
            options={sourceOptions}
            placeholder="Chọn đơn vị cho mượn"
            clearable={!!form.fromUnitId}
            emptyValue=""
            disabled={submitting}
          />
        </div>
        <div>
          <label htmlFor="borrowing-borrower" className="mb-1 block text-sm font-semibold">Đơn vị mượn *</label>
          {fixedBorrower ? <>
            <input id="borrowing-borrower" aria-label="Đơn vị mượn" readOnly value={fixedBorrower.name} className="min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm" />
            <p className="mt-1 text-xs text-slate-500">Đơn vị của tài khoản đang đăng nhập.</p>
          </> : <SearchableSelect
            inputId="borrowing-borrower"
            ariaLabel="Đơn vị mượn"
            dropdownSearchLabel="Tìm theo mã hoặc tên đơn vị"
            ignoreDiacritics
            value={form.toUnitId}
            onChange={value => setForm({ ...form, toUnitId: value })}
            options={targetOptions}
            disabled={!fromUnit || submitting}
            placeholder={fromUnit ? 'Chọn đơn vị mượn' : 'Chọn đơn vị cho mượn trước'}
            clearable={!!form.toUnitId}
            emptyValue=""
          />}
        </div>
      </div>
      <FleetAssetSelection inputId="borrowing-assets" label="Xe / MMTB mượn *" ariaLabel="Xe mượn"
        selected={selectedAssets} options={sourceAssets} onChange={setBatchKeys} disabled={!fromUnit || submitting}
        placeholder={fromUnit ? 'Chọn xe / MMTB' : 'Chọn đơn vị cho mượn trước'}
        describe={asset => [groups.find(group => group.code === asset.group)?.name, asset.plate].filter(Boolean).join(' · ')} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><label className="text-sm font-semibold">Từ ngày *<input aria-label="Từ ngày" type="date" value={form.startDate} onChange={event => setForm({ ...form, startDate: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-normal" /></label><label className="text-sm font-semibold">Đến ngày *<input aria-label="Đến ngày" type="date" min={form.startDate || undefined} value={form.endDate} onChange={event => setForm({ ...form, endDate: event.target.value })} className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-normal" /></label></div>
      <label className="block text-sm font-semibold">Mục đích và lý do mượn xe *<textarea aria-label="Mục đích và lý do mượn xe" required rows={2} maxLength={2000} value={form.purpose} onChange={event => setForm({ ...form, purpose: event.target.value })} placeholder="Mượn xe phục vụ công việc..." className="mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 font-normal" /></label>
      <FleetFileInput links={links} onLinksChange={setLinks} label={longTerm ? 'Hồ sơ đã được P.QLVH xác nhận' : 'Chứng từ mượn xe'} disabled={submitting} />
      {(!!repeatKeys.length || repeatCheckFailed) && <>
        {!!repeatKeys.length && <p className="text-sm text-amber-800">{repeatKeys.map(key => assets.find(asset => asset.key === key)?.code || key).join(', ')} mượn lại trong vòng 1 tháng. Gắn biên bản ghi thời gian hoàn trả và tình trạng xe/MMTB.</p>}
        <FleetFileInput links={repeatLinks} onLinksChange={setRepeatLinks} label="Biên bản bàn giao khi mượn lại" disabled={submitting} />
      </>}
      {form.startDate && form.endDate && form.endDate >= form.startDate && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{longTerm
        ? 'Dài hạn. Sau khi bên cho mượn đồng ý, A02 hoặc A03 kiểm tra hồ sơ trước khi giao xe.'
        : 'Ngắn hạn. Hai đơn vị tự giao nhận. Bên mượn có thể sử dụng xe sau khi bấm Đã nhận xe.'}</p>}
      {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
    </div>
  </Modal>;
};
