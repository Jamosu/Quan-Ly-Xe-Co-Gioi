import React, { useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { gpsApi, GpsOverlay } from '../../api/gpsApi';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { isFleetKmzAdmin } from '../../../../backend/src/permissions/permission-catalog';
import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, canUseGpsKmzUpload, usePermissions } from '../../store/usePermissions';
import { overlaysChanged } from './useKmzOverlays';

export function useCanChangeKmzStatus(action = 'delete') {
  const admin = useAppStore(state => isFleetKmzAdmin(state.currentUser));
  return usePermissions(state => admin || !!state.access?.groupId && canUseScreen('kmzAdministration', action));
}

export function KmzUploadForm({ limitToSelectedComplex = false }: { limitToSelectedComplex?: boolean }) {
  const canAdd = usePermissions(() => canUseGpsKmzUpload());
  const userId = useAppStore(state => state.currentUser?.id);
  const currentComplex = useAppStore(state => state.selectedKLH);
  const complexes = useScopeCatalog('COMPLEX');
  const [complex, setComplex] = useState(currentComplex === 'ALL' ? '' : currentComplex);
  const [uploadScope, setUploadScope] = useState<string[]>();
  const [scopeError, setScopeError] = useState('');
  const [report, setReport] = useState<string[]>([]);
  const [progress, setProgress] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const available = uploadScope?.filter(code => !limitToSelectedComplex || currentComplex === 'ALL' || code === currentComplex);

  useEffect(() => {
    setUploadScope(undefined);
    setScopeError('');
    if (!canAdd) return;
    let request: AbortController | undefined;
    const load = async () => {
      request?.abort();
      const current = new AbortController(); request = current;
      try {
        const scope = await gpsApi.overlayUploadScope(current.signal);
        if (!current.signal.aborted) {
          setUploadScope(scope); setScopeError('');
          const allowed = scope.filter(code => !limitToSelectedComplex || currentComplex === 'ALL' || code === currentComplex);
          setComplex(selected => allowed.includes(selected) ? selected : allowed.length === 1 ? allowed[0] : '');
        }
      } catch { if (!current.signal.aborted) { setUploadScope([]); setScopeError('Không đọc được phạm vi thêm KMZ.'); } }
    };
    void load();
    window.addEventListener('thaco_refresh_current_page', load);
    return () => { request?.abort(); window.removeEventListener('thaco_refresh_current_page', load); };
  }, [canAdd, userId, currentComplex, limitToSelectedComplex]);

  async function upload(event: React.FormEvent) {
    event.preventDefault();
    const selected = [...(input.current?.files || [])];
    if (!canAdd || !selected.length || !available?.includes(complex)) return;
    setReport([]);
    const messages: string[] = [];
    for (const [index, file] of selected.entries()) {
      setProgress('Đang thêm ' + (index + 1) + '/' + selected.length + ' tệp…');
      try {
        const added = await gpsApi.addOverlay(file, complex);
        messages.push(file.name + ' · ' + added.layers.length + ' lớp' + (added.skipped ? ' · ' + added.skipped + ' đối tượng không hiển thị' : ''));
      } catch (err: any) { messages.push(file.name + ' · ' + (err.response?.data?.message || 'Thêm tệp thất bại.')); }
    }
    if (input.current) input.current.value = '';
    setProgress('');
    setReport(messages);
    window.dispatchEvent(new Event(overlaysChanged));
  }

  if (!canAdd) return null;
  return <div className="space-y-2">
    {!uploadScope && !scopeError && <p role="status" className="text-sm text-slate-600">Đang tải phạm vi thêm KMZ…</p>}
    {canAdd && available?.length === 0 && !scopeError && <p role="status" className="text-sm text-slate-600">Không có khu liên hợp được phép thêm KMZ trong phạm vi đang xem.</p>}
    {scopeError && <p role="alert" className="text-sm text-red-700">{scopeError}</p>}
    {canAdd && !!available?.length && <form className="flex flex-wrap items-end gap-3" onSubmit={upload}>
      <label className="grid gap-1 text-sm">Khu liên hợp<select aria-label="Khu liên hợp" className="min-h-[44px] rounded-lg border bg-white px-3" value={complex} onChange={event => setComplex(event.target.value)} required>
        <option value="">Chọn khu liên hợp</option>
        {available.map(code => <option key={code} value={code}>{complexes?.find(item => item.code === code)?.name || code}</option>)}
      </select></label>
      <label className="grid min-w-0 gap-1 text-sm">Tệp KMZ<input ref={input} className="max-w-full min-h-[44px] rounded-lg border p-2" aria-label="Tệp KMZ" type="file" accept=".kmz" multiple required /></label>
      <Button type="submit" disabled={!!progress || !complex} icon={<Upload className="h-4 w-4" />}>Thêm tệp</Button>
    </form>}
    {progress && <p role="status" className="text-sm text-slate-600">{progress}</p>}
    {report.length > 0 && <ul role="status" className="space-y-1 break-words rounded-lg bg-slate-50 p-3 text-sm">{report.map((line, index) => <li key={index}>{line}</li>)}</ul>}
  </div>;
}

export function KmzDeactivateDialog({ file, onClose }: { file: GpsOverlay; onClose: () => void }) {
  const canDeactivate = useCanChangeKmzStatus();
  const [progress, setProgress] = useState(false);
  const [error, setError] = useState('');

  async function deactivate() {
    if (!canDeactivate || progress) return;
    setProgress(true);
    setError('');
    try {
      await gpsApi.deactivateOverlay(file.id);
      onClose();
      window.dispatchEvent(new Event(overlaysChanged));
    } catch (err: any) { setError(err.response?.data?.message || 'Không ngừng được lớp phủ.'); }
    finally { setProgress(false); }
  }

  return <Modal isOpen title="Xóa lớp phủ KMZ khỏi bản đồ" onClose={() => !progress && onClose()} footer={<><Button variant="outline" disabled={progress} onClick={onClose}>Hủy</Button><Button variant="danger" disabled={progress || !canDeactivate} onClick={deactivate}>{progress ? 'Đang xóa…' : 'Xóa khỏi bản đồ'}</Button></>}>
      <p className="break-words text-sm"><b>{file.name}</b> sẽ được gỡ khỏi bản đồ và màn hình hành trình. Hồ sơ được giữ trong Danh mục với trạng thái Không hoạt động.</p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </Modal>;
}
