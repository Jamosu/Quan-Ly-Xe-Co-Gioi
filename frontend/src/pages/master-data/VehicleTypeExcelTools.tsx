import { checkExcelFile } from '../../utils/excelImport';
import { ExcelFileButton } from '../../components/common/ExcelFileButton';
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { apiClient, apiService } from '../../api/client';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { ImportReviewTable } from '../../components/common/ImportReview';
import { DataTable } from '../../components/data-display/DataTable';
import { CatalogItem } from '../../data/catalogData';
import { VehicleTypeMaster } from '../../types';
import { previewTypeImport, SUMMARY_TYPE_MATCHES, TypeImportRow, vehicleTypeTemplate } from '../../utils/vehicleTypeImport';
import { copyImportReferenceSheets } from '../../utils/importFeedback';

export function VehicleTypeExcelTools({ types, groups, canImport, onSaved }: { types: VehicleTypeMaster[]; groups: CatalogItem[]; canImport: boolean; onSaved: () => Promise<void> }) {
  const [params, setParams] = useSearchParams();
  const [mode, setMode] = useState<'reference' | 'import' | null>(null);
  const [source, setSource] = useState<VehicleTypeMaster[]>([]);
  const [sourceFile, setSourceFile] = useState<File>();
  const [rows, setRows] = useState<TypeImportRow[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const openReference = async () => {
    setMode('reference'); setError(''); setBusy(true);
    try { setSource(await apiService.getVehicleTypes({ catalogSource: 'KOUN_MOM_01_TH' })); }
    catch { setError('Không tải được bộ đối chiếu Excel.'); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (params.get('source') !== 'summary') return;
    const next = new URLSearchParams(params); next.delete('source'); setParams(next, { replace: true });
    void openReference();
  }, [params, setParams]);
  const read = async (file?: File) => {
    if (!file || busy || !canImport) return;
    setSourceFile(file); setMode('import'); setRows([]); setError(''); setBusy(true); setMessage('');
    try {
      checkExcelFile(file);
      const rows = previewTypeImport(XLSX.read(await file.arrayBuffer(), { type: 'array' }), types, groups);
      if (rows.some(row => row.error)) { setRows(rows); return; }
      if (!rows.length) { setError('Tệp chưa có dòng danh mục loại.'); return; }
      const response = await apiClient.post('/vehicle-types/import', { items: rows.map(({ id, row, error, fieldErrors, originalValues, ...item }) => item) });
      const result = response.data?.data ?? response.data;
      await onSaved(); setRows([]); setMode(null); setMessage(`Đã nhập ${result.created} loại mới, cập nhật ${result.updated} loại.`);
    } catch (err: any) { setError(err.response?.data?.message || err.message || 'Không nhập được danh mục.'); }
    finally { setBusy(false); }
  };
  const groupsByCode = Object.fromEntries(groups.map(group => [group.code, group.name]));
  return <>
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" onClick={() => void openReference()}>Đối chiếu Excel</Button>
      <Button size="sm" variant="outline" onClick={() => XLSX.writeFile(vehicleTypeTemplate(types, groups), 'Mau_Danh_muc_loai_Xe_MMTB.xlsx')}>File mẫu</Button>
      {canImport && <ExcelFileButton label="Nhập loại từ Excel" disabled={busy} onRead={files => read(files[0])} />}
    </div>
    {message && <p role="status" className="text-sm text-emerald-800">{message}</p>}
    <Modal isOpen={!!mode} onClose={() => { if (!busy) setMode(null); }} title={mode === 'reference' ? 'Đối chiếu Excel · 01. TH' : 'Nhập Excel danh mục loại'} size="3xl" footer={<Button variant="outline" disabled={busy} onClick={() => setMode(null)}>Đóng</Button>}>
      {error && <p role="alert" className="mb-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {mode === 'reference' ? <>
        <p className="mb-3 text-sm text-slate-600">Tên gốc từ sheet 01. TH. Các loại tương ứng dưới đây dùng để tra cứu; phân loại tài sản dựa trên từng mã và công năng, không tự chuyển theo đề mục tổng hợp.</p>
        <DataTable isLoading={busy} data={source.map(type => ({ ...type, matched: (SUMMARY_TYPE_MATCHES[type.code] || []).map(code => types.find(t => t.code === code)).filter((value): value is VehicleTypeMaster => !!value) }))} catalogFields={[{ key: 'code', label: 'Mã nguồn' }, { key: 'name', label: 'Tên trong Excel' }, { key: 'matched', label: 'Loại đối chiếu', value: row => row.matched.map(type => type.name).join('; ') }, { key: 'sourceLabels', label: 'Ô nguồn', value: row => row.sourceLabels?.find(label => /^B\d+$/.test(label)) || '' }]} useGlobalFilters={false} searchKeys={['code','name']} primaryColumns={['code','name','matched']} columns={[
          { key: 'code', title: 'Mã nguồn' }, { key: 'name', title: 'Tên trong Excel' },
          { key: 'matched', title: 'Loại đối chiếu trong 5 nhóm', render: row => row.matched.map(type => `${type.name} (${groupsByCode[type.assetGroup || ''] || 'Chưa phân nhóm'})`).join('; ') || 'Cần đối chiếu' },
          { key: 'sourceLabels', title: 'Ô nguồn', render: row => row.sourceLabels?.find(label => /^B\d+$/.test(label)) || '—' },
        ]} />
      </> : busy ? <p role="status">Đang xử lý tệp…</p> : <ImportReviewTable busy={busy} sources={sourceFile ? [{ file: sourceFile, sheet: 'Danh mục loại',
        completeWorkbook: book => copyImportReferenceSheets(book, XLSX.write(vehicleTypeTemplate(types, groups), { type: 'array', bookType: 'xlsx' }), ['Nhóm', 'Loại tham chiếu']),
      }] : undefined} filename="Ket_qua_kiem_tra_loai_Xe_MMTB.xlsx" fields={[
        { key: 'code', label: 'Mã loại', aliases: ['mã/tên loại', 'trùng mã', 'mã dành'] }, { key: 'name', label: 'Tên loại', aliases: ['mã/tên loại'] },
        { key: 'assetGroup', label: 'Nhóm', aliases: ['nhóm không hợp lệ', 'điều chuyển nhóm'] }, { key: 'referenceTypeCode', label: 'Loại tham chiếu' },
        { key: 'description', label: 'Mô tả' }, { key: 'active', label: 'Trạng thái' },
      ]} rows={rows.map(row => ({ line: row.row, values: row.originalValues || { ...row, active: row.active == null ? '' : row.active ? 'HOAT_DONG' : 'TAM_DUNG' }, errors: row.error ? [row.error] : [], fieldErrors: row.fieldErrors, result: types.some(type => type.code === row.code) ? 'Cập nhật' : 'Tạo mới' }))} />}

    </Modal>
  </>;
}
