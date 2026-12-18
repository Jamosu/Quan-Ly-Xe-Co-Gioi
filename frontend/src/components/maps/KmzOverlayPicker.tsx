import React, { useId, useState } from 'react';
import { ChevronDown, CircleOff, Layers, Save, Upload } from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { KmzDeactivateDialog, KmzUploadForm, useCanChangeKmzStatus } from './KmzOverlayFileActions';
import { canUseGpsKmzUpload, usePermissions } from '../../store/usePermissions';
import type { GpsOverlay } from '../../api/gpsApi';
import type { useKmzOverlays } from './useKmzOverlays';

type OverlayControls = ReturnType<typeof useKmzOverlays>;

type Tree = { ids: string[]; name: string; layers: GpsOverlay['layers']; folders: Map<string, Tree> };

function layerTree(file: GpsOverlay): Tree {
  const tree: Tree = { ids: [], name: file.name, layers: [], folders: new Map() };
  for (const layer of file.layers) {
    const names = layer.name.split(' / ');
    const name = names.pop() || layer.name;
    let parent = tree;
    for (const folder of names) {
      let child = parent.folders.get(folder);
      if (!child) {
        child = { ids: [], name: folder, layers: [], folders: new Map() };
        parent.folders.set(folder, child);
      }
      child.ids.push(layer.id);
      parent = child;
    }
    parent.layers.push({ ...layer, name });
  }
  return tree;
}

function LayerFolder({ file, tree, overlays, onLocate }: { file: GpsOverlay; tree: Tree; overlays: OverlayControls; onLocate: (key: string) => void }) {
  return <>
    {tree.layers.map(layer => {
      const key = file.id + ':' + layer.id;
      const entry = overlays.selected[key];
      return <div key={layer.id} className="border-t py-1">
        <label className="flex min-h-[34px] cursor-pointer items-center gap-2 break-words">
          <input type="checkbox" checked={!!entry?.visible} onChange={event => void overlays.toggleMany(file.id, [layer.id], event.target.checked)} />
          <span className="min-w-0">{layer.name}</span>
        </label>
        {entry?.visible && !entry.data && <span role="status">Đang tải…</span>}
        {entry?.error && <span role="alert" className="text-red-700">{entry.error}</span>}
        <div className="flex flex-wrap items-center gap-x-3 pl-5">
          <label className="flex min-h-[32px] cursor-pointer items-center gap-2">
            <input type="checkbox" aria-label={"Áp dụng độ mờ cho lớp " + layer.name} checked={!overlays.ignoreOpacity.has(key)} onChange={event => overlays.setOpacityTargets(file.id, [layer.id], event.target.checked)} />
            Áp dụng độ mờ
          </label>
          {entry?.visible && entry.data && <button type="button" className="py-1 font-semibold text-primary" onClick={() => onLocate(key)}>Đến lớp</button>}
        </div>
      </div>;
    })}
    {[...tree.folders.values()].map(folder => {
      const count = folder.ids.filter(id => overlays.selected[file.id + ':' + id]?.visible).length;
      const affected = folder.ids.filter(id => !overlays.ignoreOpacity.has(file.id + ':' + id)).length;
      return <div key={folder.name} className="flex items-start gap-2 border-t pl-2">
        <input type="checkbox" className="mt-2.5" aria-label={'Hiển thị nhóm ' + folder.name}
          checked={count === folder.ids.length}
          ref={input => { if (input) input.indeterminate = count > 0 && count < folder.ids.length; }}
          onChange={event => void overlays.toggleMany(file.id, folder.ids, event.target.checked)} />
        <details className="min-w-0 flex-1">
          <summary className="cursor-pointer break-words py-2 font-medium">{folder.name}</summary>
          <label className="flex min-h-[32px] cursor-pointer items-center gap-2">
            <input type="checkbox" aria-label={'Áp dụng độ mờ cho nhóm ' + folder.name}
              checked={affected === folder.ids.length}
              ref={input => { if (input) input.indeterminate = affected > 0 && affected < folder.ids.length; }}
              onChange={event => overlays.setOpacityTargets(file.id, folder.ids, event.target.checked)} />
            Áp dụng độ mờ cả nhóm
          </label>
          <LayerFolder file={file} tree={folder} overlays={overlays} onLocate={onLocate} />
        </details>
      </div>;
    })}
  </>;
}

export function KmzOverlaySwitch({ overlays, google, allowUpload }: { overlays: OverlayControls; google: boolean; allowUpload?: boolean }) {
  const canUpload = usePermissions(() => !!allowUpload && canUseGpsKmzUpload());
  const [showUpload, setShowUpload] = useState(false);
  const hasFiles = !!overlays.files?.length;
  const shown = hasFiles && overlays.shown;
  return <><div className={`absolute left-[10px] z-[450] max-w-[min(15rem,65%)] rounded-lg border bg-white text-xs shadow-md ${google ? 'top-[104px]' : 'top-[86px]'}`}>
    <label className="flex min-h-[36px] cursor-pointer items-center gap-2 px-3 font-semibold">
      <input type="checkbox" checked={shown} disabled={!hasFiles} onChange={event => overlays.showOnMap(event.target.checked)} />
      Lớp phủ KMZ
    </label>
    {canUpload && <button type="button" onClick={() => setShowUpload(true)} aria-label="Tải tệp KMZ lên" className="flex min-h-[36px] w-full items-center gap-2 border-t px-3 font-semibold text-primary hover:bg-slate-50"><Upload size={14} />Thêm KMZ</button>}
    <div className="max-h-[min(30vh,180px)] overflow-y-auto overscroll-contain">
      {overlays.files?.slice().reverse().map(file => {
        const ids = file.layers.map(layer => layer.id);
        const count = shown ? ids.filter(id => overlays.selected[file.id + ':' + id]?.visible).length : 0;
        return <label key={file.id} className="flex min-h-[36px] cursor-pointer items-center gap-2 border-t px-3 py-1 hover:bg-slate-50">
          <input type="checkbox" disabled={!ids.length} checked={count > 0 && count === ids.length}
            ref={input => { if (input) input.indeterminate = count > 0 && count < ids.length; }}
            onChange={event => void overlays.toggleMany(file.id, ids, event.target.checked)} />
          <span className="min-w-0 break-words" title={file.complexCode}>{file.name}</span>
        </label>;
      })}
    </div>
    {shown && <label className="grid gap-1 border-t px-3 pb-2 pt-1.5">
      <span>Độ mờ <output>{100 - overlays.opacity}%</output></span>
      <input type="range" aria-label="Độ mờ lớp phủ KMZ" aria-valuetext={(100 - overlays.opacity) + "%"} min={0} max={100} value={100 - overlays.opacity} onChange={event => overlays.setOpacity(100 - Number(event.target.value))} className="w-24 max-w-full accent-primary" />
    </label>}
  </div>
    {canUpload && showUpload && <div className="relative z-[500]">
      <Modal isOpen title="Thêm lớp phủ KMZ" size="lg" hideFooter onClose={() => setShowUpload(false)}>
        <KmzUploadForm limitToSelectedComplex />
      </Modal>
    </div>}
  </>;
}

export function KmzOverlayDetails({ overlays, onLocate, manageFiles = false, collapsible = false }: { collapsible?: boolean; overlays: OverlayControls; onLocate: (key: string) => void; manageFiles?: boolean; }) {
  const titleId = useId();
  const [expanded, setExpanded] = useState(false);
  const canDeactivate = useCanChangeKmzStatus() && manageFiles;
  const [fileToDeactivate, setFileToDeactivate] = useState<GpsOverlay>();
  return <section aria-labelledby={titleId} className={collapsible ? 'border-t border-slate-200 bg-slate-50 px-4 text-[13px] text-slate-700' : 'border-t border-slate-200 bg-white px-3 py-3 text-sm sm:px-4'}>
    <div className={collapsible ? '' : 'mb-2 flex flex-wrap items-center justify-between gap-2'}>
      {collapsible ? <button type="button" className="flex min-h-[44px] w-full items-center gap-2 text-left font-semibold text-slate-800 hover:text-emerald-800"
        aria-expanded={expanded} aria-controls={titleId + '-files'} onClick={() => setExpanded(!expanded)}>
        <Layers size={16} className="shrink-0 text-emerald-700" />
        <span id={titleId}>Chi tiết lớp phủ KMZ</span>
        {overlays.files && <span className="rounded-md bg-slate-200/70 px-2 py-0.5 text-[12px] font-medium">{overlays.files.length} tệp</span>}
        {overlays.error && <span className="text-[12px] text-rose-700">Lỗi tải lớp phủ</span>}
        <ChevronDown size={16} className={`ml-auto shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`} />
      </button> : <h2 id={titleId} className="font-semibold text-slate-900">Chi tiết lớp phủ KMZ</h2>}
      {manageFiles && overlays.canSave && !!overlays.files?.length && <div className="flex flex-wrap items-center gap-2">
        <span role="status" className="text-xs text-slate-600">{overlays.saveMessage}</span>
        <Button type="button" title="Dùng chung cho các trang GPS của tài khoản này trong KLH đang chọn" size="sm" icon={<Save size={14} />} onClick={overlays.saveSettings}>Lưu cấu hình</Button>
      </div>}
    </div>
    <div id={titleId + '-files'} hidden={collapsible && !expanded}
      className={collapsible ? 'mb-3 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white px-3 py-1 text-[13px] accent-emerald-700' : 'space-y-1 rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700'}>
      {overlays.error && <p role="status">{overlays.error}</p>}
      {!overlays.files && !overlays.error && <p role="status">Đang tải lớp phủ…</p>}
      {overlays.files?.length === 0 && <p>Chưa có lớp phủ trong phạm vi này.</p>}
      {overlays.files?.map(file => {
        const checked = file.layers.filter(layer => overlays.selected[file.id + ':' + layer.id]?.visible).length;
        const affected = file.layers.filter(layer => !overlays.ignoreOpacity.has(file.id + ':' + layer.id)).length;
        const mixed = affected > 0 && affected < file.layers.length;
        return <div key={file.id} className="flex items-start gap-2">
          <details className="min-w-0 flex-1" open={overlays.files?.length === 1}>
            <summary className="cursor-pointer break-words py-2 font-semibold">{file.name}</summary>
            <div className={collapsible ? 'mr-3 inline-flex flex-wrap gap-2 align-middle [&_button]:rounded-lg [&_button]:border-emerald-200 [&_button]:bg-emerald-50 [&_button]:text-emerald-800' : 'mb-2 flex flex-wrap gap-1.5'}>
              {checked < file.layers.length && <button type="button" className="rounded border px-2 py-1 font-medium" onClick={() => void overlays.toggleMany(file.id, file.layers.map(layer => layer.id), true)}>Bật cả tệp</button>}
              {checked > 0 && <button type="button" className="rounded border px-2 py-1 font-medium" onClick={() => void overlays.toggleMany(file.id, file.layers.map(layer => layer.id), false)}>Tắt cả tệp</button>}
            </div>
            <label className={collapsible ? 'inline-flex min-h-[36px] cursor-pointer items-center gap-2 align-middle' : 'mb-1 flex min-h-[36px] cursor-pointer items-center gap-2'}>
              <input type="checkbox" aria-label={"Áp dụng độ mờ cho tệp " + file.name} checked={affected === file.layers.length}
                ref={input => { if (input) input.indeterminate = mixed; }}
                onChange={event => overlays.setOpacityTargets(file.id, file.layers.map(layer => layer.id), event.target.checked)} />
              Áp dụng độ mờ cả tệp
            </label>
            <LayerFolder file={file} tree={layerTree(file)} overlays={overlays} onLocate={onLocate} />
          </details>
          {canDeactivate && <Button size="sm" variant="outline" aria-label={"Xóa lớp phủ KMZ " + file.name + " khỏi bản đồ"} icon={<CircleOff className="h-4 w-4" />} onClick={() => setFileToDeactivate(file)}>Xóa khỏi bản đồ</Button>}
        </div>;
      })}
    </div>
    {canDeactivate && fileToDeactivate && <KmzDeactivateDialog file={fileToDeactivate} onClose={() => setFileToDeactivate(undefined)} />}
  </section>;
}
