import { allocationActionLabel, allocationDocumentAuthor } from '../../api/allocationWorkflowApi';
import { Link } from 'react-router-dom';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowRightLeft, CalendarDays, ChevronDown, History, Paperclip } from 'lucide-react';
import { FleetTransfer, fleetTransfersApi, TRANSFER_ACTIONS, TRANSFER_STAGES } from '../../api/fleetTransfersApi';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { BORROWING_STAGES, FleetBorrowing, fleetBorrowingsApi } from '../../api/fleetBorrowingsApi';
import { FleetDocuments } from './FleetDocuments';

const dateText = (value?: string | null) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa ghi nhận';
const borrowPeriod = (row: FleetBorrowing) => {
  const end = Date.parse(row.endAt);
  return `Mượn từ ${dateText(row.startAt)} đến ${dateText(Number.isFinite(end) ? new Date(end - 1).toISOString() : undefined)}`;
};
const dateInput = (value?: string | null) => value && Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }) : '';
const timeText = (value: string) => new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
const errorText = (error: any) => { const message = error?.response?.data?.message; return Array.isArray(message) ? message.join(' · ') : message || 'Không thể lưu thay đổi. Vui lòng thử lại.'; };
interface Props { vehicleId?: number; implementId?: number; legacyHistory?: string; allocationDate?: string | null; currentRegion?: string; currentUnit?: string; onChanged?: () => void }
type Editor = { record?: FleetTransfer; action: 'date' | 'validate' | 'return' | 'handover' | 'receive' };

function HistoryEntry({ title, from, to, period, createdAt, status, files, borrowing, open, documentAuthor, children }: React.PropsWithChildren<{
  title: string; from: string; to: string; period: string; createdAt: string; status: string; files: number; borrowing?: boolean; open?: boolean; documentAuthor?: { label: string; name: string | null };
}>) {
  return <details open={open} className="group rounded-2xl border border-slate-200 bg-white shadow-sm">
    <summary className="flex cursor-pointer list-none items-start gap-3 rounded-2xl p-3 hover:bg-slate-50 focus-visible:outline-teal-700 sm:p-4 [&::-webkit-details-marker]:hidden">
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${borrowing ? 'bg-indigo-50 text-indigo-700' : 'bg-teal-50 text-teal-700'}`}>
        <ArrowRightLeft size={17} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-bold text-slate-900">{title}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${borrowing ? 'bg-indigo-50 text-indigo-700' : 'bg-teal-50 text-teal-800'}`}>{status}</span>
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-slate-700">
          <span className="break-words">{from}</span><ArrowRight size={13} aria-label="đến" /><span className="break-words">{to}</span>
        </span>
        <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
          <span className="inline-flex items-start gap-1"><CalendarDays size={13} className="mt-0.5 shrink-0" aria-hidden />{period}</span>
          <span>Ngày lập phiếu: {dateText(createdAt)}</span>
          {documentAuthor && <span><strong>{documentAuthor.label}</strong> {documentAuthor.name || 'Chưa ghi nhận'}</span>}
          <span className="inline-flex items-center gap-1"><Paperclip size={13} aria-hidden />{files} tệp</span>
        </span>
      </span>
      <ChevronDown size={17} className="mt-1 shrink-0 text-slate-500 transition-transform group-open:rotate-180" aria-hidden />
    </summary>
    <div className="space-y-3 border-t border-slate-100 p-3 text-xs text-slate-700 sm:p-4">{children}</div>
  </details>;
}

export const FleetTransferHistory: React.FC<Props> = ({ vehicleId, implementId, legacyHistory, allocationDate, currentRegion, currentUnit, onChanged }) => {
  const [records, setRecords] = useState<FleetTransfer[]>([]);
  const [borrowings, setBorrowings] = useState<FleetBorrowing[]>([]);
  const [borrowError, setBorrowError] = useState('');
  const [borrowLoading, setBorrowLoading] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('all');
  const [revision, setRevision] = useState(0);
  const [currentDate, setCurrentDate] = useState(allocationDate);
  const [editor, setEditor] = useState<Editor | null>(null);
  const editorRef = useRef<HTMLFormElement>(null);
  useEffect(() => { if (editor) editorRef.current?.scrollIntoView?.({ block: 'start' }); }, [editor]);
  const [date, setDate] = useState(''); const [note, setNote] = useState(''); const [documentRef, setDocumentRef] = useState('');
  const [saving, setSaving] = useState(false); const [saveError, setSaveError] = useState(''); const [message, setMessage] = useState('');
  const role = useAppStore(s => s.currentUser?.role);
  const access = usePermissions(s => s.access);
  const admin = role === 'SUPER_ADMIN';
  const canReadProfile = canUseScreen('fleet') || canUseScreen('rental');
  const canRead = admin || (['FARM_MANAGER', 'DISPATCHER'].includes(role || '') && (!access?.groupId || canReadProfile || canUseScreen('allocation') || canUseScreen('reports')));
  const canReadBorrowing = admin || (['FARM_MANAGER', 'DISPATCHER'].includes(role || '') && (!access?.groupId || canReadProfile || canUseScreen('borrowing') || canUseScreen('reports')));
  useEffect(() => { setCurrentDate(allocationDate); }, [allocationDate]);
  useEffect(() => {
    let active = true; setRecords([]); setLoading(true); setError('');
    if (!canRead) { setLoading(false); return () => { active = false; }; }
    fleetTransfersApi.list({ vehicleId, implementId }).then(rows => { if (active) setRecords(rows); }).catch(() => { if (active) setError('Không tải được lịch sử giao nhận.'); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [vehicleId, implementId, canRead, revision]);
  useEffect(() => {
    let active = true;
    setBorrowings([]);
    setBorrowError('');
    if (!canReadBorrowing || (!vehicleId && !implementId)) { setBorrowLoading(false); return; }
    setBorrowLoading(true);
    fleetBorrowingsApi.list({ vehicleId, implementId })
      .then(rows => { if (active) setBorrowings(rows); })
      .catch(() => { if (active) setBorrowError('Không tải được lịch sử mượn xe.'); })
      .finally(() => { if (active) setBorrowLoading(false); });
    return () => { active = false; };
  }, [vehicleId, implementId, canReadBorrowing, revision]);
  useEffect(() => { setEditor(null); setMessage(''); setSaveError(''); }, [vehicleId, implementId]);
  useEffect(() => { const refresh = () => setRevision(value => value + 1); window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, []);
  const visible = filter === 'borrowing' ? [] : filter === 'transfer' ? records.filter(record => record.kind === 'TRANSFER') : filter === 'recall' ? records.filter(record => record.kind === 'RECALL') : records;
  const openEditor = (action: Editor['action'], record?: FleetTransfer) => {
    setEditor({ action, record }); setDate(dateInput(record?.requestedDate || currentDate)); setNote(''); setDocumentRef(record?.documentRef || ''); setSaveError(''); setMessage('');
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); if (!editor || (editor.action === 'date' && !admin) || !note.trim() || (editor.action === 'date' && !date)) return;
    setSaving(true); setSaveError('');
    try {
      if (editor.record) {
        const updated = editor.action === 'date' ? await fleetTransfersApi.correctHandoverDate(editor.record.id, { handoverDate: date, note: note.trim() }) : await fleetTransfersApi.advance(editor.record.id, { action: editor.action, note: note.trim(), documentRef: documentRef.trim() || undefined });
        setRecords(rows => rows.map(row => row.id === updated.id ? { ...row, ...updated } : row));
      } else if (vehicleId) {
        const updated = await fleetTransfersApi.correctAllocationDate(vehicleId, { handoverDate: date, note: note.trim() }); setCurrentDate(updated.allocationDate);
      }
      setEditor(null); setMessage('Đã lưu thay đổi và ghi nhật ký.'); onChanged?.(); window.dispatchEvent(new CustomEvent('operational-data-updated'));
    } catch (error) { setSaveError(errorText(error)); } finally { setSaving(false); }
  };
  return <div className="space-y-3">
    <div className="flex items-center gap-3 rounded-xl border border-teal-100 bg-gradient-to-r from-teal-50 to-white p-3">
      <History size={20} className="shrink-0 text-teal-700" aria-hidden />
      <div><h3 className="text-sm font-bold text-slate-900">Lịch sử điều chuyển & mượn xe</h3><p className="mt-0.5 text-xs text-slate-600">Mở từng phiếu để xem chứng từ và người thực hiện.</p></div>
    </div>
    {(currentUnit || currentRegion || allocationDate) && <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600"><p>Đơn vị hiện tại: <b>{currentUnit || 'Chưa ghi nhận'}</b> · Khu vực hiện tại: <b>{currentRegion || 'Chưa ghi nhận'}</b></p><p className="mt-2">Ngày phân bổ / bàn giao đang ghi nhận: <b>{dateText(currentDate)}</b></p>{!loading && !error && admin && vehicleId && !records.some(record => record.stage !== 'RETURNED') && <button type="button" onClick={() => openEditor('date')} className="mt-2 font-semibold text-emerald-800 underline">Sửa ngày bàn giao / phân bổ</button>}</div>}
    <div className="inline-flex max-w-full flex-wrap gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="Loại lịch sử">{[['all', 'Tất cả'], ['transfer', 'Điều chuyển'], ['recall', 'Thu hồi'], ['borrowing', 'Mượn xe']].map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={`rounded-lg px-3 py-2 text-xs font-semibold ${filter === value ? 'bg-white text-teal-800 shadow-sm' : 'text-slate-600 hover:bg-white/70'}`}>{label}</button>)}</div>
    {filter !== 'transfer' && (borrowLoading ? <p>Đang tải lịch sử mượn xe…</p>
      : borrowError ? <p role="alert" className="text-rose-700">{borrowError}</p>
        : !canReadBorrowing ? <p>Chưa được cấp quyền xem lịch sử mượn xe.</p>
          : !borrowings.length ? filter === 'borrowing' && <p className="rounded-xl border border-dashed p-4 text-xs text-slate-500">Chưa có dữ liệu lịch sử mượn xe.</p>
            : borrowings.map(row => <HistoryEntry key={row.id} borrowing title={`${row.code} · Mượn xe`} from={row.fromUnitName} to={row.toUnitName}
              period={borrowPeriod(row)} createdAt={row.createdAt} status={BORROWING_STAGES[row.stage] || row.stage} files={row.documents?.length ?? 0}>
              <p>Ngày hoàn trả: {dateText(row.returnedAt)}</p>
              <p>Mục đích: {row.purpose}</p>
              <FleetDocuments path={`/fleet-borrowings/${row.id}/documents`} documents={row.documents}
                onAdded={admin || (role === 'FARM_MANAGER' && canUseScreen('borrowing', 'edit')) ? () => setRevision(value => value + 1) : undefined} />
            </HistoryEntry>))}
    {filter !== 'borrowing' && (!canRead ? <p className="text-xs text-slate-500">Chưa được cấp quyền xem lịch sử giao nhận.</p> : loading ? <p className="text-sm text-slate-500">Đang tải lịch sử…</p> : error ? <p role="alert" className="text-sm text-rose-700">{error}</p> : !visible.length ? <p className="rounded-xl border border-dashed p-4 text-xs text-slate-500">Chưa có lịch sử giao nhận và khu vực đi/đến.</p> : visible.map(record => <HistoryEntry key={record.id}
      title={`GN-${record.id} · ${record.kind === 'INITIAL_ALLOCATION' ? 'Phân bổ' : record.kind === 'RECALL' ? 'Thu hồi' : record.kind === 'ADMIN_BASELINE' ? 'Biên bản mặc định do Admin cấp' : 'Điều chuyển'}`}
      from={record.fromUnitName || 'Chưa phân bổ'} to={record.toUnitName}
      period={`${record.kind === 'ADMIN_BASELINE' ? 'Căn cứ tạm từ ngày' : record.stage === 'COMPLETED' ? 'Ngày hiệu lực' : 'Ngày trên hồ sơ'}: ${dateText(record.requestedDate)}`} createdAt={record.createdAt}
      documentAuthor={record.kind === 'ADMIN_BASELINE' || record.events.some(event => ['prepare_handover', 'complete_signed'].includes(event.action)) ? {
        label: record.kind === 'ADMIN_BASELINE' ? 'Người cấp biên bản mặc định' : 'Người lập biên bản',
        name: allocationDocumentAuthor(record),
      } : undefined}
      status={record.kind === 'ADMIN_BASELINE' ? 'Nháp ban đầu' : TRANSFER_STAGES[record.stage] || 'Chưa rõ trạng thái'} files={record.documents?.length ?? 0} open={record.stage !== 'COMPLETED' && record.stage !== 'RETURNED'}>
      <div className="space-y-2"><div className="grid gap-2 rounded-xl bg-slate-50 p-3 sm:grid-cols-2"><p>Khu vực đi: <b>{record.fromRegion ? `${record.fromRegion.name} · ${record.fromRegion.complexCode}` : 'Chưa ghi nhận'}</b></p><p>Khu vực đến: <b>{record.toRegion ? `${record.toRegion.name} · ${record.toRegion.complexCode}` : 'Chưa ghi nhận'}</b></p></div>{record.regionSource === 'CURRENT_CATALOG' && <p className="text-slate-500">Khu vực đối chiếu theo đơn vị hiện tại.</p>}{record.sourceSnapshot?.allocationDate && <p>Ngày phân bổ trước lần này: <b>{dateText(record.sourceSnapshot.allocationDate)}</b></p>}{record.kind !== 'ADMIN_BASELINE' && <p>Ngày hiệu lực: <b>{record.stage === 'COMPLETED' ? dateText(record.requestedDate) : 'Chưa có'}</b> · Ngày tiếp nhận ghi nhận: {record.receivedAt ? timeText(record.receivedAt) : 'Chưa ghi nhận'}</p>}<p>Bàn giao: {record.handoverPerson || '—'} · Tiếp nhận: {record.receiverPerson}</p><p>Lý do: {record.reason}</p>{'workflowVersion' in record && record.workflowVersion === 1 && <Link className="text-emerald-800 underline" to={`/doi-xe/lich-su?transferId=${record.id}`}>Xem quyết định, hiện trạng và xử lý hồ sơ tại Lịch sử biến động xe</Link>}{record.documentRef && <p className="break-words">Chứng từ: {record.documentRef}</p>}{record.returnReason && <p className="text-rose-700">Lý do trả lại: {record.returnReason}</p>}{record.events.map((event, index) => <div key={index} className="border-l-2 border-emerald-200 pl-3"><p className="font-semibold">{record.workflowVersion === 1 ? allocationActionLabel(event.action, record.kind) : TRANSFER_ACTIONS[event.action] || 'Cập nhật hồ sơ'} · {event.actorName || (event.action === 'propose' && record.createdBy?.fullName) || '—'}</p><p>{timeText(event.at)} · {event.note}</p>{event.newDate && <p>Ngày bàn giao: {dateText(event.oldDate)} → {dateText(event.newDate)}</p>}{event.documentRef && <p className="break-words">Chứng từ: {event.documentRef}</p>}</div>)}</div>
      <FleetDocuments path={`/fleet-transfers/${record.id}/documents`} documents={record.documents}
        onAdded={admin ? () => setRevision(value => value + 1) : undefined} />
      {(admin || !!record.allowedActions?.length) && <div className="flex flex-wrap gap-3 border-t border-slate-100 pt-2">{admin && record.workflowVersion !== 1 && record.stage !== 'RETURNED' && <button type="button" className="font-semibold text-emerald-800 underline" onClick={() => openEditor('date', record)}>Sửa ngày bàn giao GN-{record.id}</button>}{(record.allowedActions ?? (admin ? (record.stage === 'PENDING_CHECK' ? ['validate', 'return'] : record.stage === 'VALIDATED' ? ['handover'] : record.stage === 'HANDED_OVER' ? ['receive'] : []) : [])).map(action => <button key={action} type="button" className="rounded-lg bg-emerald-800 px-3 py-2 font-semibold text-white" onClick={() => openEditor(action as Editor['action'], record)}>{TRANSFER_ACTIONS[action]}</button>)}</div>}
    </HistoryEntry>))}
    {editor && <form ref={editorRef} onSubmit={save} className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs"><h4 className="font-bold text-emerald-900">{editor.action === 'date' ? 'Sửa ngày bàn giao hiệu lực' : TRANSFER_ACTIONS[editor.action]}{editor.record ? ` · GN-${editor.record.id}` : ''}</h4>{editor.action === 'date' ? <><label className="block">Ngày bàn giao *<input aria-label="Ngày bàn giao" required type="date" value={date} onChange={event => setDate(event.target.value)} className="mt-1 block rounded-lg border border-slate-200 p-2" /></label><p className="text-slate-500">Chỉ sửa ngày hiệu lực.</p></> : <label className="block">Chứng từ<input aria-label="Chứng từ giao nhận" value={documentRef} onChange={event => setDocumentRef(event.target.value)} maxLength={2000} className="mt-1 w-full rounded-lg border border-slate-200 p-2" /></label>}<label className="block">{editor.action === 'date' ? 'Lý do chỉnh sửa *' : 'Nội dung xác nhận *'}<textarea aria-label={editor.action === 'date' ? 'Lý do chỉnh sửa ngày' : 'Nội dung xác nhận giao nhận'} required value={note} onChange={event => setNote(event.target.value)} maxLength={2000} className="mt-1 w-full rounded-lg border border-slate-200 p-2" /></label>{saveError && <p role="alert" className="text-rose-700">{saveError}</p>}<div className="flex gap-2"><button type="submit" disabled={saving || !note.trim() || (editor.action === 'date' && !date)} className="rounded-lg bg-emerald-800 px-3 py-2 font-bold text-white disabled:opacity-50">{saving ? 'Đang lưu…' : 'Lưu thay đổi giao nhận'}</button><button type="button" disabled={saving} onClick={() => setEditor(null)} className="rounded-lg border border-slate-200 bg-white px-3 py-2">Hủy chỉnh sửa</button></div></form>}
    {message && <p role="status" className="text-xs text-emerald-800">{message}</p>}
    {legacyHistory && <div className="rounded-xl bg-slate-50 p-3 text-xs"><p className="font-semibold">Ghi chú từ dữ liệu cũ</p><p className="mt-2 whitespace-pre-wrap text-slate-500">{legacyHistory}</p></div>}
  </div>;
};
