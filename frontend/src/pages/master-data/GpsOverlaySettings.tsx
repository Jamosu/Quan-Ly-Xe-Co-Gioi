import React, { useEffect, useState } from 'react';
import { CircleOff, Download } from 'lucide-react';
import { gpsApi, GpsOverlay } from '../../api/gpsApi';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import { useAppStore } from '../../store/useAppStore';
import { KmzDeactivateDialog, KmzUploadForm, useCanChangeKmzStatus } from '../../components/maps/KmzOverlayFileActions';
import { overlaysChanged } from '../../components/maps/useKmzOverlays';

export function GpsOverlaySettings() {
  const canManageStatus = useCanChangeKmzStatus('edit');
  const canDeactivate = useCanChangeKmzStatus();
  const userId = useAppStore(state => state.currentUser?.id);
  const complexes = useScopeCatalog('COMPLEX');
  const [files, setFiles] = useState<GpsOverlay[]>([]);
  const [error, setError] = useState('');
  const [deactivating, setDeactivating] = useState<GpsOverlay>();
  const [activating, setActivating] = useState<string>();

  useEffect(() => {
    setFiles([]);
    let request: AbortController | undefined;
    const load = async () => {
      request?.abort();
      const current = new AbortController();
      request = current;
      try {
        const result = await gpsApi.overlays('ALL', 'ALL', current.signal, true);
        if (!current.signal.aborted) { setFiles(result); setError(''); }
      } catch { if (!current.signal.aborted) setError('Không tải được danh sách tệp KMZ.'); }
    };
    void load();
    window.addEventListener('thaco_refresh_current_page', load);
    window.addEventListener(overlaysChanged, load);
    return () => {
      request?.abort();
      window.removeEventListener('thaco_refresh_current_page', load);
      window.removeEventListener(overlaysChanged, load);
    };
  }, [userId]);

  async function activate(file: GpsOverlay) {
    if (!canManageStatus || activating) return;
    setActivating(file.id);
    setError('');
    try {
      await gpsApi.activateOverlay(file.id);
      window.dispatchEvent(new Event(overlaysChanged));
    } catch {
      setError('Không kích hoạt được lớp phủ ' + file.name + '.');
    } finally {
      setActivating(undefined);
    }
  }

  return <section className="space-y-4 rounded-xl border bg-white p-4">
    <h2 className="text-lg font-bold">Lớp phủ KMZ</h2>
    <KmzUploadForm />
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    {files.length ? <ul className="divide-y rounded-xl border">
      {files.map(file => <li key={file.id} className="flex flex-wrap items-start justify-between gap-3 p-3">
        <details className="min-w-0 flex-1">
          <summary className="cursor-pointer break-words text-sm font-semibold">{file.name}</summary>
          <p className="mt-1 text-xs text-slate-600">{complexes?.find(item => item.code === file.complexCode)?.name || file.complexCode} · {file.layers.length} lớp{file.skipped ? ' · ' + file.skipped + ' đối tượng không hiển thị' : ''}</p>
          <ul className="mt-2 space-y-1 pl-3 text-xs">{file.layers.map(layer => <li className="break-words" key={layer.id}>{layer.name} · {layer.count.toLocaleString('vi-VN')} đối tượng</li>)}</ul>
        </details>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={file.active === false ? 'gray' : 'green'}>{file.active === false ? 'Không hoạt động' : 'Hoạt động'}</Badge>
          <AuditUserPopover title={file.name} createdDate={file.createdAt || '—'} createdUser={file.createdBy || '—'}
            updatedDate={file.updatedAt || '—'} updatedUser={file.updatedBy || '—'} />
          {file.id !== 'legacy-koun-mom' && <Button size="sm" variant="outline" icon={<Download className="h-4 w-4" />} onClick={async () => {
            try {
              const url = URL.createObjectURL(await gpsApi.originalOverlay(file.id));
              const link = document.createElement('a');
              link.href = url; link.download = file.name; link.click();
              window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            } catch { setError('Không tải được KMZ gốc.'); }
          }}>Tải KMZ gốc</Button>}
          {file.active === false
            ? canManageStatus && <Button size="sm" variant="outline" disabled={!!activating} onClick={() => void activate(file)}>{activating === file.id ? 'Đang kích hoạt…' : 'Kích hoạt lại'}</Button>
            : canDeactivate && <Button size="sm" variant="outline" icon={<CircleOff className="h-4 w-4" />} onClick={() => setDeactivating(file)}>Xóa khỏi bản đồ</Button>}
        </div>
      </li>)}
    </ul> : !error && <p className="text-sm text-slate-600">Chưa có tệp KMZ trong phạm vi quản lý.</p>}
    {deactivating && <KmzDeactivateDialog file={deactivating} onClose={() => setDeactivating(undefined)} />}
  </section>;
}

