import { DriveFileButton } from '../../components/common/DriveFileSource';
import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { apiClient, apiService } from '../../api/client';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DataTable } from '../../components/data-display/DataTable';
import { CatalogItem } from '../../data/catalogData';
import { VehicleTypeMaster } from '../../types';
import { previewTypeImport, SUMMARY_TYPE_MATCHES, TypeImportRow, vehicleTypeTemplate } from '../../utils/vehicleTypeImport';

export function VehicleTypeExcelTools({ types, groups, canEdit, onSaved }: { types: VehicleTypeMaster[]; groups: CatalogItem[]; canEdit: boolean; onSaved: () => Promise<void> }) {
  const [params, setParams] = useSearchParams();
  const [mode, setMode] = useState<'reference' | 'import' | null>(null);
  const [source, setSource] = useState<VehicleTypeMaster[]>([]);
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
    if (!file) return;
    setMode('import'); setRows([]); setError(''); setBusy(true); setMessage('');
    try { setRows(previewTypeImport(XLSX.read(await file.arrayBuffer(), { type: 'array' }), types, groups)); }
    catch (err) { setError(err instanceof Error ? err.message : 'Không đọc được file.'); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (!canEdit || busy || !rows.length || rows.some(row => row.error)) return;
    setBusy(true); setError('');
    try {
      const response = await apiClient.post('/vehicle-types/import', { items: rows.map(({ id, row, error, ...item }) => item) });
      const result = response.data?.data ?? response.data;
      await onSaved(); setRows([]); setMode(null); setMessage(`Đã nhập ${result.created} loại mới, cập nhật ${result.updated} loại.`);
    } catch (err: any) { setError(err.response?.data?.message || 'Không nhập được danh mục. Chưa hoàn tất nhập file.'); }
    finally { setBusy(false); }
  };
  const groupsByCode = Object.fromEntries(groups.map(group => [group.code, group.name]));
  return <>
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="outline" onClick={() => void openReference()}>Đối chiếu Excel</Button>
      <Button size="sm" variant="outline" onClick={() => XLSX.writeFile(vehicleTypeTemplate(types, groups), 'Mau_Danh_muc_loai_Xe_MMTB.xlsx')}>File mẫu</Button>
      {canEdit && <DriveFileButton label="Nhập loại từ Drive" disabled={busy} onRead={files => read(files[0])} />}
    </div>
    {message && <p role="status" className="text-sm text-emerald-800">{message}</p>}
    <Modal isOpen={!!mode} onClose={() => { if (!busy) setMode(null); }} title={mode === 'reference' ? 'Đối chiếu Excel · 01. TH' : 'Xem trước nhập danh mục loại'} size="3xl" footer={<div className="flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={() => setMode(null)}>Đóng</Button>{mode === 'import' && canEdit && <Button disabled={busy || !rows.length || !!error || rows.some(row => row.error)} onClick={() => void save()}>{busy ? 'Đang nhập…' : 'Nhập danh mục'}</Button>}</div>}>
      {error && <p role="alert" className="mb-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {mode === 'reference' ? <>
        <p className="mb-3 text-sm text-slate-600">Tên gốc từ sheet 01. TH. Các loại tương ứng dưới đây dùng để tra cứu; phân loại tài sản dựa trên từng mã và công năng, không tự chuyển theo đề mục tổng hợp.</p>
        <DataTable isLoading={busy} data={source.map(type => ({ ...type, matched: (SUMMARY_TYPE_MATCHES[type.code] || []).map(code => types.find(t => t.code === code)).filter((value): value is VehicleTypeMaster => !!value) }))} catalogFields={[{ key: 'code', label: 'Mã nguồn' }, { key: 'name', label: 'Tên trong Excel' }, { key: 'matched', label: 'Loại đối chiếu', value: row => row.matched.map(type => type.name).join('; ') }, { key: 'sourceLabels', label: 'Ô nguồn', value: row => row.sourceLabels?.find(label => /^B\d+$/.test(label)) || '' }]} useGlobalFilters={false} searchKeys={['code','name']} primaryColumns={['code','name','matched']} columns={[
          { key: 'code', title: 'Mã nguồn' }, { key: 'name', title: 'Tên trong Excel' },
          { key: 'matched', title: 'Loại đối chiếu trong 5 nhóm', render: row => row.matched.map(type => `${type.name} (${groupsByCode[type.assetGroup || ''] || 'Chưa phân nhóm'})`).join('; ') || 'Cần đối chiếu' },
          { key: 'sourceLabels', title: 'Ô nguồn', render: row => row.sourceLabels?.find(label => /^B\d+$/.test(label)) || '—' },
        ]} />
      </> : <DataTable isLoading={busy} data={rows} useGlobalFilters={false} primaryColumns={['code','name','error']} columns={[
        { key: 'row', title: 'Dòng' }, { key: 'code', title: 'Mã loại' }, { key: 'name', title: 'Tên loại' }, { key: 'assetGroup', title: 'Nhóm', render: row => groupsByCode[row.assetGroup] || row.assetGroup },
        { key: 'referenceTypeCode', title: 'Loại tham chiếu' }, { key: 'error', title: 'Kiểm tra', render: row => <span className={row.error ? 'text-rose-700' : 'text-emerald-800'}>{row.error || (types.some(type => type.code === row.code) ? 'Cập nhật' : 'Tạo mới')}</span> },
      ]} />}
    </Modal>
  </>;
}
