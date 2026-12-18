import { DriveFileSource } from '../common/DriveFileSource';
import { SelectText } from '../common/SelectText';
import React, { useMemo, useState } from 'react';
import { apiClient } from '../../api/client';
import { apiErrorMessage } from '../../api/apiError';
import { CatalogItem } from '../../data/catalogData';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { DataTable } from '../data-display/DataTable';
import { OrganizationImportRow, OrganizationMapping, OrganizationType, organizationLevels, organizationParent, organizationPath, readOrganizationFiles } from '../../utils/organizationExcel';

interface PreviewRow { index: number; source: string; sourceRow: number; type: string; code: string; targetCode: string; name: string; parentName?: string; action: string; errors: string[]; warnings: string[] }
interface Preview { previewHash: string; summary: { total: number; create: number; update: number; unchanged: number; errors: number }; errors: string[]; rows: PreviewRow[] }
export function OrganizationImportModal({ type, items, onClose, onImported }: { type: OrganizationType; items: CatalogItem[]; onClose: () => void; onImported: (summary: Preview['summary']) => Promise<void> }) {
  const [rows, setRows] = useState<OrganizationImportRow[]>([]), [mappings, setMappings] = useState<OrganizationMapping[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [notices, setNotices] = useState<string[]>([]), [accepted, setAccepted] = useState(false);
  const requiredMappings = useMemo(() => {
    const codes = new Map<string, { type: OrganizationType; code: string }>();
    for (const row of rows) {
      const level = organizationLevels.find(level => level.type === row.type)!;
      const refs = [{ type: row.type, code: row.code }, ...(level.parent && row.parentCode ? [{ type: level.parent, code: row.parentCode }] : [])];
      for (const ref of refs) {
        const matches = items.filter(item => item.type === ref.type && (item.code.toUpperCase() === ref.code.toUpperCase() || item.metadataJson?.organizationSourceCodes?.some(code => code.toUpperCase() === ref.code.toUpperCase())));
        const inPackage = rows.some(item => item.type === ref.type && item.code === ref.code);
        if ((matches.length > 1 && !row.targetId && !row.parentId) || (!matches.length && !inPackage)) codes.set(`${ref.type}:${ref.code}`, ref);
      }
    }
    return [...codes.values()];
  }, [rows, items]);
  const choose = async (files: File[]) => {
    setBusy(true); setError(''); setPreview(null); setAccepted(false); setRows([]); setMappings([]);
    try { const parsed = await readOrganizationFiles(files, type); setRows(parsed.rows); setNotices(parsed.notices); }
    catch (e) { setError(e instanceof Error ? e.message : 'Không đọc được file.'); }
    finally { setBusy(false); }
  };
  const inspect = async () => {
    setBusy(true); setError(''); setAccepted(false);
    try { const response = await apiClient.post('/catalogs/organization/preview', { rows, mappings }); setPreview(response.data.data ?? response.data); }
    catch (e) { setError(apiErrorMessage(e)); }
    finally { setBusy(false); }
  };
  const apply = async () => {
    if (!preview || !accepted || preview.summary.errors) return;
    setBusy(true); setError('');
    try { const response = await apiClient.post('/catalogs/organization/apply', { rows, mappings, previewHash: preview.previewHash }); const result = response.data.data ?? response.data; await onImported(result.summary); onClose(); }
    catch (e) { setError(apiErrorMessage(e)); setPreview(null); setAccepted(false); }
    finally { setBusy(false); }
  };
  return <Modal isOpen onClose={() => { if (!busy) onClose(); }} title="Nhập cơ cấu KLH → Xí nghiệp → Nông trường → Lô → Thửa" size="3xl" hideFooter>
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Chọn mẫu Excel hoặc 3 tệp XLSM nguồn. Xem trước rồi xác nhận nhập.</p>
      <DriveFileSource label="Liên kết Excel cơ cấu tổ chức" multiple disabled={busy} onRead={choose} />
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notices.map(notice => <p key={notice} className="rounded-xl bg-amber-50 p-3 text-xs text-amber-900">{notice}</p>)}
      {!!rows.length && <p className="text-sm font-semibold">Đã đọc {rows.length.toLocaleString('vi-VN')} dòng nguồn. Ô trống giữ dữ liệu cũ; nhập lại không tạo trùng khi mã đã được đối chiếu.</p>}
      {!!requiredMappings.length && <details className="rounded-xl border p-3" open><summary className="cursor-pointer font-semibold">Đối chiếu mã cha / mã bị trùng ({requiredMappings.length})</summary><div className="mt-3 space-y-3">{requiredMappings.map(ref => <label key={`${ref.type}:${ref.code}`} className="block text-sm"><b>{organizationLevels.find(level => level.type === ref.type)?.name}: {ref.code}</b><SelectText aria-label={`Đối chiếu ${ref.type} ${ref.code}`} disabled={busy} value={mappings.find(mapping => mapping.type === ref.type && mapping.sourceCode === ref.code)?.targetId || ''} onChange={value => {
        setMappings(current => [...current.filter(mapping => mapping.type !== ref.type || mapping.sourceCode !== ref.code), ...(value ? [{ type: ref.type, sourceCode: ref.code, targetId: value }] : [])]); setPreview(null); setAccepted(false);
      }} className="mt-1 w-full rounded-xl border bg-white p-2"><option value="">Chưa đối chiếu — chọn đúng hồ sơ hiện có</option>{items.filter(item => item.type === ref.type).map(item => <option key={item.id} value={item.id}>{item.name || item.code}</option>)}</SelectText></label>)}</div></details>}
      {!!rows.length && <Button disabled={busy} onClick={() => void inspect()}>{busy ? 'Đang xử lý…' : 'Kiểm tra & Xem trước'}</Button>}
      {preview && <>
        <div role="status" className={`rounded-xl p-3 text-sm ${preview.summary.errors ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-900'}`}>Tổng {preview.summary.total} · Tạo mới {preview.summary.create} · Cập nhật {preview.summary.update} · Không đổi {preview.summary.unchanged} · Lỗi {preview.summary.errors}</div>
        {preview.errors.map(message => <p key={message} className="text-sm text-red-700">{message}</p>)}
        <DataTable title="Kết quả xem trước" data={preview.rows.map(row => ({ ...row, id: String(row.index) }))} useGlobalFilters={false} onExport={async filtered => {
          const XLSX = await import('xlsx'), book = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(filtered.map(row => ({ 'Nguồn': row.source, 'Dòng': row.sourceRow, 'Cấp': row.type, 'Mã nguồn': row.code, 'Mã đích': row.targetCode, 'Tên': row.name, 'Cha trực thuộc': row.parentName || '', 'Thao tác': row.action, 'Lỗi': row.errors.join('; '), 'Cảnh báo': row.warnings.join('; ') }))), 'Kết quả kiểm tra');
          XLSX.writeFile(book, 'Ket_qua_kiem_tra_co_cau.xlsx');
        }} exportLabel="Tải kết quả / lỗi" primaryColumns={['code', 'name', 'parentName', 'result']} searchKeys={['code', 'name', 'source']} columns={[
          { key: 'code', title: 'Mã', render: row => <span>{row.code}{row.targetCode !== row.code && <span className="block text-xs text-amber-700">→ {row.targetCode}</span>}</span> }, { key: 'name', title: 'Tên' },
          { key: 'parentName', title: 'Cha trực thuộc' }, { key: 'source', title: 'Nguồn', render: row => `${row.source} · dòng ${row.sourceRow}` },
          { key: 'result', title: 'Kết quả', render: row => <div className={row.errors.length ? 'text-red-700' : 'text-emerald-800'}>{row.errors.length ? row.errors.join(' ') : ({ CREATE: 'Tạo mới', UPDATE: 'Cập nhật', UNCHANGED: 'Không đổi' }[row.action])}{row.warnings.map(message => <p key={message} className="text-xs text-amber-800">{message}</p>)}</div> },
        ]} />
        {!preview.summary.errors && <label className="flex items-start gap-3 rounded-xl border p-3 text-sm"><input type="checkbox" checked={accepted} disabled={busy} onChange={event => setAccepted(event.target.checked)} className="mt-1 h-5 w-5 shrink-0" />Xác nhận đã kiểm tra hồ sơ cha, mã, loại đơn vị và các thay đổi.</label>}
      </>}
      <div className="flex flex-wrap justify-end gap-2 border-t bg-white pt-3"><Button variant="outline" disabled={busy} onClick={onClose}>Đóng</Button>{preview && <Button disabled={busy || !accepted || !!preview.summary.errors} onClick={() => void apply()}>{busy ? 'Đang nhập…' : 'Xác nhận nhập dữ liệu'}</Button>}</div>
    </div>
  </Modal>;
}
