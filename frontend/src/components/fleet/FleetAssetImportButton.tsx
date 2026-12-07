import { DriveFileButton } from '../common/DriveFileSource';
import React, { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { DataTable, Column } from '../data-display/DataTable';
import { AssetKind, assetFieldLabel } from '../../utils/fleetAssetExcel';
import { AssetImportRow, IMPORT_STATES, previewFleetAssetImport, previewUnifiedFleetAssetImport, saveFleetAssetRows } from '../../utils/fleetAssetPreview';
import { writeExcelRows } from '../../utils/excelFile';
import { CatalogItem } from '../../data/catalogData';
import { VehicleTypeMaster } from '../../types';

export const FleetAssetImportButton: React.FC<{ kind: AssetKind | 'ALL'; complex: string; types: VehicleTypeMaster[]; categories: CatalogItem[]; ownership?: 'KLH' | 'THUÊ'; disabled: boolean; onSaved: () => Promise<void> }> = ({ kind, complex, types, categories, ownership = 'KLH', disabled, onSaved }) => {
  const alive = useRef(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [filename, setFilename] = useState('');
  const [rows, setRows] = useState<AssetImportRow[] | null>(null);
  const [selected, setSelected] = useState(new Set<number>());
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const eligible = (row: AssetImportRow) => ['ready', 'failed'].includes(row.state);
  const selectedCount = rows?.filter(row => eligible(row) && selected.has(row.id)).length || 0;
  const openFile = async (file?: File) => {
    if (!file || disabled || busy) return;
    setBusy(true); setError(''); setRows([]); setFilename(file.name); setSelected(new Set());
    try {
      const preview = await (kind === 'ALL' ? previewUnifiedFleetAssetImport(file, complex, types, categories, ownership) : previewFleetAssetImport(file, kind, complex, types, categories, ownership));
      if (!alive.current) return;
      setRows(preview); setSelected(new Set(preview.filter(eligible).map(row => row.id)));
    } catch (err) { if (alive.current) setError((err as Error).message); }
    finally { if (alive.current) setBusy(false); }
  };
  const save = async () => {
    if (!rows || busy || disabled) return;
    setBusy(true); setError('');
    try { await saveFleetAssetRows(rows, selected, row => { if (alive.current) setRows(current => current?.map(item => item.id === row.id ? row : item) || []); }, () => alive.current); }
    catch (err) { if (alive.current) setError(`Đợt nhập đã dừng. ${(err as Error).message}`); }
    finally {
      if (alive.current) {
        try { await onSaved(); }
        catch { if (alive.current) setError('Không tải lại được danh sách sau khi nhập. Kiểm tra kết quả từng dòng và dùng Làm mới trên header.'); }
        finally { if (alive.current) setBusy(false); }
      }
    }
  };
  const columns: Column<AssetImportRow>[] = [
    { key: 'id', title: 'Dòng Excel', width: '80px' },
    { key: 'code', title: 'Xe/MMTB', minWidth: '170px', render: row => <div><b>{row.name}</b><p>{row.code || 'Thiếu mã'}</p>{row.codeHint && <p className="mt-1 text-xs text-slate-500">{row.codeHint}</p>}</div> },
    { key: 'source', title: 'Thông tin trong file', minWidth: '240px', render: row => <dl className="space-y-1">{Object.entries(row.original || row.source).map(([field, value]) => <div key={field}><dt className="text-slate-500">{row.original ? field : assetFieldLabel(field, row.kind)}</dt><dd>{value === '' || value == null ? '—' : String(value)}</dd></div>)}</dl> },
    { key: 'payload', title: 'Thông tin sẽ lưu', minWidth: '240px', render: row => <dl className="space-y-1">{Object.entries(row.payload).filter(([, value]) => value != null && value !== '').map(([field, value]) => <div key={field}><dt className="text-slate-500">{assetFieldLabel(field, row.kind)}</dt><dd>{field === 'catalogAttributes' ? [(value as { ownership?: string }).ownership || '', (value as { receivedYear?: string }).receivedYear ? `Năm nhập: ${(value as { receivedYear?: string }).receivedYear}` : '', (value as { usedYearsAtReception?: string }).usedYearsAtReception != null ? `Đã sử dụng khi nhập: ${(value as { usedYearsAtReception?: string }).usedYearsAtReception} năm` : ''].filter(Boolean).join(' · ') : String(value)}</dd></div>)}{eligible(row) && <div><dt className="text-slate-500">Đơn vị tiếp nhận</dt><dd>{row.allocation?.unitName || 'Chưa phân bổ'}</dd></div>}</dl> },
    { key: 'state', title: 'Kết quả', minWidth: '200px', render: row => <div><b className={row.state === 'created' ? 'text-emerald-700' : row.state === 'unallocated' ? 'text-amber-700' : row.state === 'invalid' || row.state === 'failed' ? 'text-rose-700' : 'text-slate-700'}>{IMPORT_STATES[row.state]}</b><p className="mt-1">{row.message}</p></div> },
    { key: 'actions', title: 'Chọn nhập', width: '100px', render: row => <input type="checkbox" aria-label={`Chọn dòng ${row.id}`} checked={eligible(row) && selected.has(row.id)} disabled={busy || !eligible(row)} onChange={event => setSelected(current => { const next = new Set(current); if (event.target.checked) next.add(row.id); else next.delete(row.id); return next; })} /> },
  ];
  return <>
    <DriveFileButton label={kind === 'ALL' ? 'Nhập Xe/MMTB từ Drive' : kind === 'VEHICLE' ? 'Nhập xe/máy từ Drive' : 'Nhập MMTB từ Drive'} disabled={disabled || busy} onRead={files => openFile(files[0])} />
    <Modal isOpen={rows !== null} size="3xl" title="Xem trước nhập Xe/MMTB" subtitle={filename} onClose={() => { if (!busy) setRows(null); }} footer={<div className="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={busy} onClick={() => setRows(null)}>Đóng</Button><Button disabled={busy || disabled || !selectedCount} onClick={() => void save()}>{busy ? 'Đang xử lý…' : `Lưu ${selectedCount} hồ sơ mới`}</Button></div>}>
      <p className="mb-3 text-sm text-slate-600">Chỉ thêm mới, không ghi đè. Thuộc: {ownership === 'THUÊ' ? 'Xe thuê' : 'Xe mua (KLH)'}. Có thể chỉ tạo hồ sơ mới: để trống Đơn vị sử dụng, Nhân sự quản lý, SĐT và Ngày phân bổ để bỏ qua phân bổ và điều chuyển. Hồ sơ sẽ ở trạng thái chưa phân bổ. Nếu nhập đủ các thông tin này, hệ thống phân bổ theo từng dòng Excel. Lưu theo từng dòng; các dòng thành công được giữ nếu dòng khác lỗi.</p>
      {error && <p role="alert" className="mb-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {rows && <><div className="mb-3 flex flex-wrap gap-2 text-xs">{Object.entries(IMPORT_STATES).map(([state, label]) => <span key={state} className="rounded-lg bg-slate-100 px-2 py-1">{label}: {rows.filter(row => row.state === state).length}</span>)}</div><div className="mb-3 flex flex-wrap items-center justify-between gap-3"><label className="text-sm"><input aria-label="Chọn tất cả dòng hợp lệ" type="checkbox" className="mr-2" disabled={busy} checked={!!rows.filter(eligible).length && rows.filter(eligible).every(row => selected.has(row.id))} onChange={event => setSelected(event.target.checked ? new Set(rows.filter(eligible).map(row => row.id)) : new Set())} />Chọn tất cả dòng hợp lệ / thử lại dòng lỗi</label><Button size="sm" variant="outline" disabled={!rows.length || busy} icon={<Download className="h-4 w-4" />} onClick={() => writeExcelRows(rows.map(row => ({ 'Dòng Excel': row.id, 'Mã': row.code, 'Tên': row.name, 'Kết quả': IMPORT_STATES[row.state], 'Chi tiết': row.message, ...Object.fromEntries(Object.entries(row.original || row.source).map(([field, value]) => [`Nguồn: ${row.original ? field : assetFieldLabel(field, row.kind)}`, value])) })), 'Ket_qua_nhap_Xe_MMTB.xlsx')}>Tải kết quả nhập</Button></div><DataTable tableClassName="[&_td]:align-top" columns={columns} data={kind === 'ALL' ? rows : [...rows.filter(row => row.kind === kind), ...rows.filter(row => row.kind !== kind)]} useGlobalFilters={false} isLoading={busy && !rows.length} showExport={false} searchKeys={['code', 'name', 'message']} searchPlaceholder="Tìm mã hoặc lỗi nhập…" /></>}
    </Modal>
  </>;
};
