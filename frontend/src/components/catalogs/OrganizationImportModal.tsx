import { ExcelFileButton } from '../common/ExcelFileButton';
import { SelectText } from '../common/SelectText';
import React, { useMemo, useState } from 'react';
import { apiClient } from '../../api/client';
import { apiErrorMessage } from '../../api/apiError';
import { CatalogItem } from '../../data/catalogData';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { ImportReviewTable } from '../common/ImportReview';
import { OrganizationImportRow, OrganizationMapping, OrganizationType, organizationLevels, readOrganizationFiles } from '../../utils/organizationExcel';

interface PreviewRow { index: number; source: string; sourceRow: number; type: string; code: string; targetCode: string; name: string; parentName?: string; action: string; errors: string[]; fieldErrors?: Record<string, string[]>; warnings: string[] }
interface Preview { previewHash: string; summary: { total: number; create: number; update: number; unchanged: number; errors: number }; errors: string[]; rows: PreviewRow[] }
export function OrganizationImportModal({ type, items, onClose, onImported }: { type: OrganizationType; items: CatalogItem[]; onClose: () => void; onImported: (summary: Preview['summary']) => Promise<void> }) {
  const [sourceFiles, setSourceFiles] = useState<File[]>([]);
  const [rows, setRows] = useState<OrganizationImportRow[]>([]), [mappings, setMappings] = useState<OrganizationMapping[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');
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
    setBusy(true); setError(''); setPreview(null); setRows([]); setMappings([]); setSourceFiles(files);
    try { const parsed = await readOrganizationFiles(files, type); setRows(parsed.rows); await inspect(parsed.rows, []); }
    catch (e) { setError(apiErrorMessage(e)); }
    finally { setBusy(false); }
  };
  const inspect = async (rows: OrganizationImportRow[], mappings: OrganizationMapping[]) => {
      if (rows.some(row => row.parseErrors?.length)) {
        setPreview({ previewHash: '', summary: { total: rows.length, create: 0, update: 0, unchanged: 0, errors: rows.filter(row => row.parseErrors?.length).length }, errors: [], rows: rows.map((row, index) => ({
          index, source: row.source, sourceRow: row.sourceRow, type: row.type, code: row.code, targetCode: row.code, name: row.name,
          action: 'PENDING', errors: row.parseErrors || [], fieldErrors: row.fieldErrors, warnings: [],
        })) }); return;
      }
      const response = await apiClient.post('/catalogs/organization/preview', { rows, mappings }); const data: Preview = response.data.data ?? response.data;
      if (data.summary.errors || data.errors.length || data.rows.some(row => row.errors.length)) { setPreview(data); return; }
      const applied = await apiClient.post('/catalogs/organization/apply', { rows, mappings, previewHash: data.previewHash });
      await onImported((applied.data.data ?? applied.data).summary);
      onClose();
  };
  return <Modal isOpen onClose={() => { if (!busy) onClose(); }} title="Nhập cơ cấu KLH → Xí nghiệp → Nông trường → Lô → Thửa" size="3xl" hideFooter>
    <div className="space-y-4">
      <p className="text-sm text-slate-600">Chọn tối đa 5 tệp .xlsx hoặc .xlsm trên máy, mỗi tệp tối đa 10 MB. Hệ thống tự nhập dữ liệu hợp lệ và không lưu tệp.</p>
      <ExcelFileButton label="Chọn Excel cơ cấu tổ chức" accept=".xlsx,.xlsm" multiple disabled={busy} onRead={choose} />
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {busy && <p role="status">Đang xử lý tệp…</p>}
      {!busy && !!requiredMappings.length && <details className="rounded-xl border p-3"><summary className="cursor-pointer font-semibold">Đối chiếu mã cha / mã bị trùng ({requiredMappings.length})</summary><div className="mt-3 space-y-3">{requiredMappings.map(ref => <label key={`${ref.type}:${ref.code}`} className="block text-sm"><b>{organizationLevels.find(level => level.type === ref.type)?.name}: {ref.code}</b><SelectText aria-label={`Đối chiếu ${ref.type} ${ref.code}`} disabled={busy} value={mappings.find(mapping => mapping.type === ref.type && mapping.sourceCode === ref.code)?.targetId || ''} onChange={value => {
        setMappings(current => [...current.filter(mapping => mapping.type !== ref.type || mapping.sourceCode !== ref.code), ...(value ? [{ type: ref.type, sourceCode: ref.code, targetId: value }] : [])]);
      }} className="mt-1 w-full rounded-xl border bg-white p-2"><option value="">Chưa đối chiếu — chọn đúng hồ sơ hiện có</option>{items.filter(item => item.type === ref.type).map(item => <option key={item.id} value={item.id}>{item.name || item.code}</option>)}</SelectText></label>)}
      <Button type="button" disabled={!mappings.length} onClick={async () => {
        setBusy(true); setError('');
        try { await inspect(rows, mappings); } catch (e) { setError(apiErrorMessage(e)); } finally { setBusy(false); }
      }}>Kiểm tra lại mã đã đối chiếu</Button></div></details>}
      {preview && <>
        {preview.errors.map(message => <p key={message} className="text-sm text-red-700">{message}</p>)}
        <ImportReviewTable busy={busy} sources={sourceFiles.map(file => ({ file, completeWorkbook: book => {
          if (book.getWorksheet('Mã cấp trên')) return;
          const sheet = book.addWorksheet('Mã cấp trên', { views: [{ state: 'frozen', ySplit: 1 }] });
          sheet.columns = [{ header: 'Cấp hồ sơ', width: 25 }, { header: 'Mã', width: 18 }, { header: 'Tên', width: 35 }, { header: 'ID hồ sơ', width: 27 }, { header: 'Mã cấp trên', width: 20 }];
          for (const item of items) {
            const level = organizationLevels.find(level => level.type === item.type);
            if (level) sheet.addRow([level.name, item.code, item.name, item.id, item.parentCode]);
          }
        } }))} filename="Ket_qua_kiem_tra_co_cau.xlsx" fields={[
          { key: 'code', label: 'Mã' }, { key: 'name', label: 'Tên' }, { key: 'parentCode', label: 'Mã cấp trên' },
          { key: 'cultivatedAreaHa', label: 'DT trồng chuối (ha đông đặc)' }, { key: 'plannedAreaHa', label: 'DT quy hoạch (ha)' }, { key: 'areaHa', label: 'DT hồ sơ cũ (ha)' },
          { key: 'status', label: 'Trạng thái danh mục' }, { key: 'plotStatus', label: 'Trạng thái canh tác' },
          { key: 'targetId', label: 'ID hồ sơ' }, { key: 'parentId', label: 'ID cấp trên' }, { key: 'enterpriseCode', label: 'Mã Xí nghiệp' }, { key: 'farmCode', label: 'Mã Nông trường' },
          { key: 'address', label: 'Địa chỉ' }, { key: 'managerName', label: 'Người liên hệ' }, { key: 'phone', label: 'Điện thoại' }, { key: 'description', label: 'Ghi chú' },
        ]} rows={preview.rows.map(row => ({ line: row.sourceRow, source: row.source.split(' / ')[0], sheet: row.source.split(' / ').slice(1).join(' / '), columns: rows[row.index].columns, values: rows[row.index].originalValues || { ...rows[row.index] }, errors: row.errors, fieldErrors: row.fieldErrors, warnings: row.warnings, result: ({ CREATE: 'Tạo mới', UPDATE: 'Cập nhật', UNCHANGED: 'Không đổi', PENDING: 'Chờ kiểm tra danh mục' }[row.action]) }))} />
      </>}
      <div className="flex flex-wrap justify-end gap-2 border-t bg-white pt-3"><Button variant="outline" disabled={busy} onClick={onClose}>Đóng</Button></div>
    </div>
  </Modal>;
}
