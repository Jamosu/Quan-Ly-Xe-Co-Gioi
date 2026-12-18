import React, { useState } from 'react';
import { Modal } from '../common/Modal';
import { createPortal } from 'react-dom';
import { BORROWING_ACTIONS, BORROWING_STAGES, BorrowingActionFields, BorrowingCondition, FleetBorrowing, borrowingError, fleetBorrowingsApi } from '../../api/fleetBorrowingsApi';
import { SearchableSelect } from '../common/SearchableSelect';
import type { AllocationAsset } from '../../api/fleetTransfersApi';
import { Button } from '../common/Button';
import { borrowingStatus } from '../../utils/fleetBorrowingView';
import { BorrowingMilestones } from './BorrowingMilestones';
import { FleetFileInput, fleetDocumentLinkError } from './FleetFileInput';
import { splitDocumentLinks } from '../../utils/documentLinks';
import { isLongBorrowing } from '../../../../backend/src/common/utils/borrowing-term';

const emptyCondition = { description: '', meterType: 'HOURS' as 'HOURS' | 'KM', meter: '', fuel: '', accessories: '' };
const localDate = (value?: string) => value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok' }) : '—';
const dateValue = (value: string, inclusiveEnd = false) => new Date(Date.parse(value) + 7 * 3600000 - (inclusiveEnd ? 1 : 0)).toISOString().slice(0, 10);
const inputClass = 'mt-1 w-full rounded-xl border border-slate-200 p-3 text-base font-normal';
const snapshotValue = (snapshot: BorrowingCondition | undefined, key: keyof BorrowingCondition) => key === 'meterType' && snapshot ? snapshot.meterType === 'HOURS' ? 'Giờ máy' : 'Km' : snapshot?.[key] ?? 'Chưa ghi nhận';

export const BorrowingConfirmation: React.FC<{ record: FleetBorrowing; footer?: HTMLDivElement | null; onChanged: (row: FleetBorrowing) => void }> = ({ record, footer, onChanged }) => {
  const [reviewReason, setReviewReason] = useState(false);
  const primary = record.allowedActions.find(key => key === 'lender_approve' || key === 'cg_approve');
  const negative = record.allowedActions.find(key => key === 'reject' || key === 'return_documents');
  const otherActions = record.allowedActions.filter(key => key !== primary && key !== negative);
  const [action, setAction] = useState(''), [note, setNote] = useState(''), [error, setError] = useState(''), [saving, setSaving] = useState(false);
  const [condition, setCondition] = useState(emptyCondition), [extensionDate, setExtensionDate] = useState('');
  const [hasDiscrepancy, setHasDiscrepancy] = useState(false), [confirmedReturn, setConfirmedReturn] = useState(false);
  const [responsibility, setResponsibility] = useState(''), [resolution, setResolution] = useState('');
  const [replacement, setReplacement] = useState('');
  const [options, setOptions] = useState<AllocationAsset[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [adjustedStart, setAdjustedStart] = useState(''), [adjustedEnd, setAdjustedEnd] = useState('');
  const [links, setLinks] = useState('');
  const [repeatLinks, setRepeatLinks] = useState('');
  const workflow = record.workflow;
  const adjusting = action === 'propose_adjustment';
  const adjustments = workflow?.adjustments || [];
  const responding = action.startsWith('confirm_adjustment_') || action.startsWith('decline_adjustment_');
  const needsCondition = action === 'handover' || action === 'request_return';
  const extensionEndAt = extensionDate ? new Date(+new Date(`${extensionDate}T00:00:00+07:00`) + 86400000).toISOString() : undefined;
  const isLong = record.term === 'LONG' || (!record.term && isLongBorrowing(record.startAt, record.endAt));
  const longExtension = action === 'request_extension' && !!extensionEndAt && (isLong || isLongBorrowing(record.startAt, extensionEndAt));
  const needsLinks = longExtension || ['request_return', 'resubmit_documents', 'resubmit_extension_documents'].includes(action);
  const needsRepeatLinks = action === 'resubmit_documents' && workflow?.documentReview?.needsRepeatCondition;
  const linksLabel = action === 'request_return' ? 'Biên bản và hiện trạng khi trả xe' : 'Hồ sơ đã được P.QLVH xác nhận';
  const pendingConditionIds = adjustments.at(-1)?.outcome ? undefined : adjustments.at(-1)?.repeatConditionDocumentIds;
  const evidence = [
    { label: 'Hồ sơ mượn đang xét', ids: workflow?.documentReview?.documentIds },
    { label: 'Hồ sơ gia hạn đang xét', ids: workflow?.extension?.documentReview?.documentIds },
    { label: 'Biên bản bàn giao khi mượn lại', ids: pendingConditionIds ?? workflow?.repeatConditionDocumentIds },
    { label: 'Chứng từ trả xe', ids: workflow?.returnDocumentIds },
  ];
  const accepting = !!action && action === primary;
  const declining = !!action && action === negative;
  const decision = accepting || declining;
  const enteringReason = declining && !reviewReason;
  const canSave = record.allowedActions.includes(action) && (accepting || !!note.trim()) && (!needsCondition || !!condition.description.trim() && !!condition.accessories.trim() && condition.meter !== '' && condition.fuel !== '' && Number(condition.meter) >= 0 && Number(condition.fuel) >= 0)
    && (action !== 'request_extension' || !!extensionDate) && (action !== 'receive_return' || confirmedReturn)
    && (!adjusting || !!adjustedStart && !!adjustedEnd && adjustedEnd >= adjustedStart && (!!replacement || adjustedStart !== dateValue(record.startAt) || adjustedEnd !== dateValue(record.endAt, true)))
    && (action !== 'resolve_discrepancy' || !!responsibility.trim() && !!resolution.trim());
  const selectAction = (next: string) => {
    setReviewReason(false); setAction(next); setNote(''); setError(''); setLinks(''); setRepeatLinks(''); setCondition({ ...emptyCondition, meterType: workflow?.handover?.meterType || 'HOURS' });
    setHasDiscrepancy(false); setConfirmedReturn(false); setExtensionDate(''); setResponsibility(''); setResolution('');
    if (next === 'propose_adjustment') {
      setReplacement(''); setAdjustedStart(dateValue(record.startAt)); setAdjustedEnd(dateValue(record.endAt, true));
      setLoadingOptions(true);
      void fleetBorrowingsApi.context(record.complexCode).then(({ assets, units }) => {
        const original = assets.find(asset => asset.id === (record.vehicleId || record.implementId) && asset.assetType === (record.vehicleId ? 'VEHICLE' : 'IMPLEMENT'));
        setOptions(original?.vehicleTypeId ? assets.filter(asset => asset.id !== original.id && asset.assetType === original.assetType && asset.vehicleTypeId === original.vehicleTypeId && !asset.liquidated && ['CHO_PHAN_CONG', 'HOAT_DONG', 'IN_DEPOT', 'ATTACHED'].includes(asset.status) && (asset.managementUnitId === record.fromUnitId || units.some(unit => unit.id === asset.managementUnitId && unit.parentId === record.fromUnitId))) : []);
      }).catch(error => setError(borrowingError(error))).finally(() => setLoadingOptions(false));
    }
  };
  const save = async () => {
    if (!canSave || saving || enteringReason) return;
    const fields: BorrowingActionFields = {};
    if (needsLinks) {
      fields.documentUrls = splitDocumentLinks(links);
      const error = fleetDocumentLinkError(fields.documentUrls);
      if (error) { setError(error); return; }
    }
    if (needsRepeatLinks) {
      fields.repeatConditionUrls = splitDocumentLinks(repeatLinks);
      const error = fleetDocumentLinkError(fields.repeatConditionUrls);
      if (error) { setError(error); return; }
    }
    if (needsCondition) fields.condition = { ...condition, meter: Number(condition.meter), fuel: Number(condition.fuel) };
    if (action === 'request_return') fields.hasDiscrepancy = hasDiscrepancy;
    if (action === 'receive_return') fields.hasDiscrepancy = false;
    if (action === 'request_extension') fields.extensionEndAt = extensionEndAt;
    if (adjusting) {
      const selected = options.find(asset => asset.key === replacement);
      if (selected) fields.replacement = { assetType: selected.assetType, assetId: selected.id };
      if (selected && repeatLinks.trim()) fields.repeatConditionUrls = splitDocumentLinks(repeatLinks);
      if (adjustedStart !== dateValue(record.startAt)) fields.adjustedStartAt = `${adjustedStart}T00:00:00+07:00`;
      if (adjustedEnd !== dateValue(record.endAt, true)) fields.adjustedEndAt = new Date(+new Date(`${adjustedEnd}T00:00:00+07:00`) + 86400000).toISOString();
    }
    if (action === 'resolve_discrepancy') { fields.responsibility = responsibility; fields.resolution = resolution; }
    setSaving(true); setError('');
    try {
      const row = await fleetBorrowingsApi.advance(record, action, declining ? note.trim() : note, fields);
      setAction(''); setNote(''); onChanged(row); window.dispatchEvent(new Event('thaco_alerts_refresh'));
    } catch (e) { setError(borrowingError(e)); } finally { setSaving(false); }
  };
  const cancelDecision = () => { if (!saving) selectAction(''); };
  const reasonLabel = action === 'reject' ? 'Lý do từ chối' : 'Lý do trả hồ sơ';
  const confirmLabel = action === 'reject' ? 'Xác nhận từ chối' : action === 'return_documents' ? 'Xác nhận trả hồ sơ'
    : action === 'cg_approve' ? 'Xác nhận duyệt' : 'Xác nhận';
  const buttons = <>
    {negative && <Button type="button" variant="outline" className="border-rose-300 px-3 text-rose-700 hover:bg-rose-50"
      disabled={saving} onClick={() => selectAction(negative)}>{BORROWING_ACTIONS[negative]}</Button>}
    {primary && <Button type="button" className="px-3" disabled={saving} onClick={() => selectAction(primary)}>
      {primary === 'lender_approve' ? 'Xác nhận cho mượn' : 'Duyệt hồ sơ'}
    </Button>}
  </>;
  return <div className="space-y-4">
    {(primary || negative) && (footer ? createPortal(buttons, footer) : <div className="flex flex-wrap justify-end gap-2">{buttons}</div>)}
    {decision && createPortal(
      <div className="relative z-[100]" onKeyDown={event => {
        if (event.key === 'Escape') { event.stopPropagation(); cancelDecision(); }
      }}>
        <Modal isOpen size="sm" title={enteringReason ? reasonLabel : declining ? confirmLabel : action === 'cg_approve' ? 'Duyệt hồ sơ mượn xe' : 'Xác nhận cho mượn'}
          subtitle={record.code} onClose={cancelDecision} footer={<>
            <Button type="button" variant="outline" disabled={saving} onClick={cancelDecision}>Hủy</Button>
            {declining && reviewReason && <Button type="button" variant="outline" disabled={saving}
              onClick={() => { setError(''); setReviewReason(false); }}>Sửa lý do</Button>}
            {enteringReason
              ? <Button type="button" disabled={!note.trim()} onClick={() => setReviewReason(true)}>Tiếp tục</Button>
              : <Button type="button" variant={declining ? 'danger' : 'primary'} disabled={saving || !canSave}
                  onClick={() => void save()}>{saving ? 'Đang lưu…' : confirmLabel}</Button>}
          </>}>
          <div className="space-y-4 break-words text-sm">
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="font-semibold text-slate-900">{record.assetCode} · {record.assetName}</p>
              <p className="mt-1 text-slate-600">{record.fromUnitName} → {record.toUnitName}</p>
            </div>
            {enteringReason ? <label className="block font-semibold">{reasonLabel} <span className="text-rose-600">*</span>
              <textarea aria-label={reasonLabel} required rows={4} maxLength={2000} value={note} onChange={event => setNote(event.target.value)}
                placeholder="Nhập lý do…" className={inputClass} />
            </label> : <>
              <p className="font-semibold">{action === 'lender_approve' ? 'Đồng ý cho ' + record.toUnitName + ' mượn xe này?'
                : action === 'cg_approve' ? 'Xác nhận hồ sơ mượn xe hợp lệ?'
                : action === 'reject' ? 'Bạn có chắc muốn từ chối phiếu mượn này?' : 'Trả hồ sơ để đơn vị mượn bổ sung?'}</p>
              {declining && <div className="rounded-xl bg-rose-50 p-3 text-rose-900">
                <p className="font-semibold">{reasonLabel}</p>
                <p className="mt-1 whitespace-pre-wrap">{note.trim()}</p>
              </div>}
            </>}
            {error && <p role="alert" className="text-rose-700">{error}</p>}
          </div>
        </Modal>
      </div>, document.body)}
    <BorrowingMilestones record={record} />
    <p className="rounded-xl bg-emerald-50 p-3 font-semibold text-emerald-900">{isLong ? 'Dài hạn' : 'Ngắn hạn'} · {borrowingStatus(record.stage)?.label || BORROWING_STAGES[record.stage]}<small className="mt-1 block font-normal">{record.stage === 'PENDING_LENDER' ? 'Chờ Tổ cơ giới ' + record.fromUnitName + ' đồng ý cho mượn'
      : record.stage === 'PENDING_CG' && !workflow?.documentReview?.returnedNote && !adjustments.some(item => !item.outcome)
        ? 'Chờ Ban Cơ giới kiểm tra hồ sơ mượn' : BORROWING_STAGES[record.stage]}{record.overdue ? ' · Quá hạn, chưa nhận lại xe' : ''}</small></p>
    {record.annualBorrowingHistory && <p className="text-sm font-semibold">Đã mượn {record.annualBorrowingHistory.count} phiếu trong năm {record.annualBorrowingHistory.year} giữa hai đơn vị</p>}
    {workflow?.documentReview?.returnedNote && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Cần bổ sung hồ sơ mượn. {workflow.documentReview.returnedNote}</p>}
    {evidence.map(({ label, ids }) => {
      const docs = record.documents?.filter(doc => ids?.includes(doc.id) && doc.externalUrl) ?? [];
      return docs.length > 0 && <section key={label} className="space-y-1 rounded-xl border p-3 text-sm">
        <h3 className="font-semibold">{label}</h3>
        {docs.map((doc, index) => <a key={doc.id} href={doc.externalUrl!} target="_blank" rel="noopener noreferrer" className="block break-all text-teal-800 underline">Mở chứng từ {index + 1}</a>)}
      </section>;
    })}
    {(workflow?.handover || workflow?.returned) && <section aria-label="Đối chiếu hiện trạng giao và trả" className="space-y-3 rounded-xl border p-3">
      <h3 className="font-bold">Đối chiếu hiện trạng giao / trả</h3>
      {!workflow.handover && <p className="text-xs text-amber-800">Thiếu hiện trạng lúc giao. Xem biên bản và ảnh đính kèm.</p>}
      {([['description', 'Hiện trạng'], ['meterType', 'Loại đồng hồ'], ['meter', 'Chỉ số đồng hồ'], ['fuel', 'Nhiên liệu (lít)'], ['accessories', 'Phụ kiện']] as const).map(([key, label]) => <div key={key} className="border-t pt-2">
        <p className="text-xs font-semibold text-slate-500">{label}</p><dl className="mt-1 grid grid-cols-2 gap-3"><div><dt className="text-xs text-slate-500">Khi giao</dt><dd className="break-words">{snapshotValue(workflow.handover, key)}</dd></div><div><dt className="text-xs text-slate-500">Khi trả</dt><dd className="break-words">{snapshotValue(workflow.returned, key)}</dd></div></dl>
      </div>)}
      <p className="text-xs text-slate-500">Ghi sai khác thực tế để Ban Cơ giới đánh giá.</p>
    </section>}
    {workflow?.reason !== record.purpose && <p className="text-sm"><strong>Lý do mượn:</strong> {workflow?.reason || 'Chưa ghi nhận'}</p>}
    {adjustments.length > 0 && <section aria-label="Lịch sử phương án mượn" className="space-y-2 rounded-xl border p-3">
      <h3 className="font-bold">Lịch sử phương án mượn</h3>
      {workflow?.original && <p>Ban đầu: {workflow.original.assetCode} · {dateValue(workflow.original.startAt)} – {dateValue(workflow.original.endAt, true)}</p>}
      {adjustments.map(proposal => <div key={proposal.version} className="border-t pt-2 text-sm">
        <strong>{proposal.assetCode} · {dateValue(proposal.startAt)} – {dateValue(proposal.endAt, true)}</strong>
        <p>{proposal.reason}</p>
        <p>{proposal.outcome ? ({ APPROVED: 'Đã duyệt', DECLINED: 'Đã từ chối, giữ phương án gốc', REPLACED: 'Đã thay đề nghị', REJECTED: 'Đã từ chối phiếu' }[proposal.outcome] || proposal.outcome) : `Bên cho mượn: ${proposal.lender ? 'Đã xác nhận' : 'Chờ xác nhận'} · Bên mượn: ${proposal.borrower ? 'Đã xác nhận' : 'Chờ xác nhận'}`}</p>
        {proposal.decisionNote && <p>{proposal.decisionNote}</p>}
      </div>)}
    </section>}
    {workflow?.extension && <section aria-label="Đề nghị gia hạn" className="space-y-2 rounded-xl border p-3">
      <h3 className="font-bold">Đề nghị gia hạn</h3><p>Hạn cũ: {localDate(workflow.extension.previousEndAt)}</p><p>Hạn đề nghị: {localDate(workflow.extension.requestedEndAt)}</p>
      <p className="font-semibold">{workflow.extension.cancelledAt ? 'Đã hủy do báo trả xe' : workflow.extension.decidedAt ? workflow.extension.approved ? 'Đã duyệt gia hạn' : 'Đã từ chối gia hạn' : workflow.extension.documentReview?.returnedNote ? 'Cần bổ sung hồ sơ gia hạn' : 'Chờ xác nhận gia hạn. Hạn trả hiện tại vẫn có hiệu lực.'}</p>
      {workflow.extension.documentReview?.returnedNote && <p>{workflow.extension.documentReview.returnedNote}</p>}
      <p>{workflow.extension.note}</p>{workflow.extension.decisionNote && <p>{workflow.extension.decisionNote}</p>}
    </section>}
    {workflow?.discrepancy && <section aria-label="Xử lý sai khác" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3">
      <h3 className="font-bold">{workflow.discrepancy.resolvedAt ? 'Đã xử lý sai khác' : 'Sai khác cần xử lý trước khi đóng phiếu'}</h3>
      <p>{workflow.discrepancy.description}</p><p><strong>Giải trình:</strong> {workflow.discrepancy.explanation || 'Chưa có'}</p>
      <p><strong>Trách nhiệm:</strong> {workflow.discrepancy.responsibility || 'Chưa xác định'}</p><p><strong>Hướng xử lý:</strong> {workflow.discrepancy.resolution || 'Chưa có'}</p>
    </section>}
    {!!otherActions.length && <section className="space-y-3 rounded-xl border border-emerald-200 p-4">
      <h3 className="font-bold">Xác nhận của tôi / đơn vị</h3>
      <div className="flex flex-wrap gap-2">{otherActions.map(key => <Button key={key} size="sm" variant={action === key ? 'primary' : 'outline'} onClick={() => selectAction(key)} disabled={saving}>{BORROWING_ACTIONS[key]}</Button>)}</div>
      {otherActions.includes(action) && <>
        {adjusting && <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><SearchableSelect ariaLabel="Xe thay thế" value={replacement} onChange={setReplacement}
            disabled={loadingOptions} options={options.map(asset => ({ value: asset.key, label: `${asset.code} · ${asset.name}` }))}
            emptyOptionLabel="Giữ xe hiện tại" placeholder="Giữ xe hiện tại hoặc chọn xe thay thế" /></div>
          <label className="text-sm font-semibold">Mượn từ ngày<input type="date" value={adjustedStart} onChange={event => setAdjustedStart(event.target.value)} className={inputClass} /></label>
          <label className="text-sm font-semibold">Mượn đến hết ngày<input type="date" min={adjustedStart} value={adjustedEnd} onChange={event => setAdjustedEnd(event.target.value)} className={inputClass} /></label>
          {replacement && <div className="sm:col-span-2"><FleetFileInput label="Biên bản hiện trạng nếu xe thay thế đã được mượn" links={repeatLinks} onLinksChange={setRepeatLinks} disabled={saving} /></div>}
        </div>}
        {responding && <p className="text-sm text-slate-700">Xác nhận hoặc từ chối phương án điều chỉnh ở trên cho đơn vị của bạn.</p>}
        {needsCondition && <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2"><legend className="mb-2 font-semibold">Hiện trạng {action === 'handover' ? 'khi giao' : 'khi trả'}</legend>
          <label className="text-sm font-semibold sm:col-span-2">Hiện trạng *<textarea aria-label="Hiện trạng" value={condition.description} onChange={e => setCondition({ ...condition, description: e.target.value })} maxLength={2000} className={inputClass} /></label>
          <label className="text-sm font-semibold">Loại đồng hồ *<select aria-label="Loại đồng hồ" value={condition.meterType} onChange={e => setCondition({ ...condition, meterType: e.target.value as 'HOURS' | 'KM' })} className={inputClass}><option value="HOURS">Giờ máy</option><option value="KM">Km</option></select></label>
          <label className="text-sm font-semibold">Chỉ số đồng hồ *<input aria-label="Chỉ số đồng hồ" type="number" min="0" step="any" value={condition.meter} onChange={e => setCondition({ ...condition, meter: e.target.value })} className={inputClass} /></label>
          <label className="text-sm font-semibold">Nhiên liệu (lít) *<input aria-label="Nhiên liệu khi giao/trả" type="number" min="0" step="any" value={condition.fuel} onChange={e => setCondition({ ...condition, fuel: e.target.value })} className={inputClass} /></label>
          <label className="text-sm font-semibold">Phụ kiện *<input aria-label="Phụ kiện" value={condition.accessories} onChange={e => setCondition({ ...condition, accessories: e.target.value })} maxLength={2000} className={inputClass} /></label>
          <p className="text-xs text-slate-500 sm:col-span-2">Ghi số thực tế, kể cả 0. Ghi “Không có” nếu thiếu phụ kiện. Tải minh chứng tại Tài liệu.</p>
        </fieldset>}
        {action === 'request_return' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={hasDiscrepancy} onChange={e => setHasDiscrepancy(e.target.checked)} />Có sai khác cần giải trình và xử lý</label>}
        {action === 'receive_return' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmedReturn} onChange={e => setConfirmedReturn(e.target.checked)} />Đã kiểm tra hiện trạng, không còn sai khác chưa xử lý</label>}
        {action === 'request_extension' && <label className="block text-sm font-semibold">Gia hạn đến hết ngày *<input aria-label="Gia hạn đến hết ngày" type="date" value={extensionDate} onChange={e => setExtensionDate(e.target.value)} className={inputClass} /></label>}
        {needsLinks && <FleetFileInput label={linksLabel} links={links} onLinksChange={setLinks} disabled={saving} />}
        {needsRepeatLinks && <FleetFileInput label="Biên bản bàn giao khi mượn lại" links={repeatLinks} onLinksChange={setRepeatLinks} disabled={saving} />}
        {action === 'resolve_discrepancy' && <><label className="block text-sm font-semibold">Xác định trách nhiệm *<textarea aria-label="Xác định trách nhiệm" value={responsibility} onChange={e => setResponsibility(e.target.value)} maxLength={2000} className={inputClass} /></label><label className="block text-sm font-semibold">Hướng xử lý *<textarea aria-label="Hướng xử lý" value={resolution} onChange={e => setResolution(e.target.value)} maxLength={2000} className={inputClass} /></label></>}
        <label className="block text-sm font-semibold">Nội dung xác nhận / lý do *<textarea aria-label="Nội dung xác nhận" rows={3} maxLength={2000} value={note} onChange={e => setNote(e.target.value)} className={inputClass} /></label>
        <Button disabled={saving || !canSave} onClick={() => void save()}>{saving ? 'Đang ghi nhận...' : `Ghi nhận: ${BORROWING_ACTIONS[action]}`}</Button>
      </>}
      {!decision && error && <p role="alert" className="text-rose-700">{error}</p>}
    </section>}
    <h3 className="font-bold">Lịch sử xác nhận</h3><ol className="space-y-3">{record.events.map(event => <li key={event.id} className="rounded-xl border p-4 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong className="text-emerald-800">{BORROWING_ACTIONS[event.action] || event.action}</strong><span className="text-xs text-slate-500">{localDate(event.createdAt)}</span></div><p className="mt-2 font-semibold">{event.actorSnapshot.fullName} · {event.actorSnapshot.code}</p><p className="mt-1 break-words text-xs text-slate-500">Tài khoản: {event.actorSnapshot.username} · {event.actorSnapshot.application} · {event.actorSnapshot.role}</p><p className="mt-1">{event.actorSnapshot.actingUnitName}</p><p className="mt-2 whitespace-pre-wrap break-words">{event.note}</p><p className="mt-2 text-xs text-slate-500">{event.fromStage ? `${BORROWING_STAGES[event.fromStage]} → ` : ''}{BORROWING_STAGES[event.toStage]}</p></li>)}</ol>
  </div>;
};
