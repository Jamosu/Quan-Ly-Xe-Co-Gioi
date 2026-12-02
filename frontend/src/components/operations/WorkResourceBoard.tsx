import { useState, type ReactNode } from 'react';
import { WorkResourceData } from '../../api/fleetWorkApi';
import { DataTable, Column } from '../data-display/DataTable';
import { Button } from '../common/Button';

interface Resource { id: string; code: string; name: string; assignments: WorkResourceData['assignments'] }
export function workResourceRows(data: WorkResourceData) {
  const assets = new Map<string, Resource>(data.assets.map(row => [`${row.type}:${row.id}`, { id: `${row.type}:${row.id}`, code: row.code, name: row.name, assignments: [] }]));
  const drivers = new Map<string, Resource>(data.drivers.map(row => [String(row.id), { id: String(row.id), code: row.empCode, name: row.fullName, assignments: [] }]));
  for (const task of data.assignments) {
    const driverKey = String(task.driverEmployeeId);
    if (!drivers.has(driverKey)) drivers.set(driverKey, { id: driverKey, code: task.snapshotJson.driverCode, name: task.snapshotJson.driverName, assignments: [] });
    drivers.get(driverKey)!.assignments.push(task);
    if (!task.primaryAsset) continue;
    const assetKey = `${task.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${task.vehicleId || task.implementId}`;
    if (!assets.has(assetKey)) assets.set(assetKey, { id: assetKey, code: task.snapshotJson.assetCode, name: task.snapshotJson.assetName, assignments: [] });
    assets.get(assetKey)!.assignments.push(task);
  }
  return { assets: [...assets.values()], drivers: [...drivers.values()] };
}

export function WorkResourceBoard({ data, loading, dailyCount, children, onChoose }: {
  data: WorkResourceData; loading: boolean; dailyCount: number; children: ReactNode; onChoose?: (assetKey: string, driverId: string) => void;
}) {
  const [tab, setTab] = useState('daily');
  const resources = workResourceRows(data);
  const tabs = [
    { id: 'assignedAssets', label: 'Xe đã giao việc', rows: resources.assets.filter(row => row.assignments.length) },
    { id: 'availableAssets', label: 'Xe còn lại', rows: resources.assets.filter(row => !row.assignments.length) },
    { id: 'assignedDrivers', label: 'Tài xế đã giao việc', rows: resources.drivers.filter(row => row.assignments.length) },
    { id: 'availableDrivers', label: 'Tài xế còn lại', rows: resources.drivers.filter(row => !row.assignments.length) },
  ];
  const selected = tabs.find(item => item.id === tab);
  const tabItems = [{ id: 'daily', label: 'Phân công trong ngày', count: dailyCount }, ...tabs.map(item => ({ ...item, count: item.rows.length }))];
  const isAsset = tab.endsWith('Assets');
  const time = (value: string) => new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const columns: Column<Resource>[] = [
    { key: 'code', title: isAsset ? 'Mã xe' : 'Mã nhân viên', render: row => <b className="break-words">{row.code}</b> },
    { key: 'name', title: isAsset ? 'Tên xe chi tiết' : 'Họ tên tài xế', render: row => row.name },
    { key: 'schedule', title: 'Công việc trong ngày', render: row => row.assignments.length ? row.assignments.map(task => <div key={task.id} className="mb-2 break-words"><b>{task.title}</b><p>{task.schedules.map(slot => `${time(slot.startAt)}–${time(slot.endAt)}`).join(', ')} · {isAsset ? task.snapshotJson.driverName : `${task.snapshotJson.assetCode} · ${task.snapshotJson.assetName}`}</p><p className="text-xs text-slate-500">{task.snapshotJson.unitName}</p></div>) : 'Chưa có công việc trong ngày' },
    ...(onChoose ? [{ key: 'actions', title: 'Tác vụ', render: (row: Resource) => <Button size="sm" variant="outline" onClick={() => onChoose(isAsset ? row.id : '', isAsset ? '' : row.id)}>Giao việc</Button> }] : []),
  ];
  return <section className="min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs sm:p-4" aria-label="Tình hình giao việc theo ngày">
    <div role="tablist" aria-label="Tình hình giao việc" className="grid auto-rows-fr grid-cols-2 gap-2 xl:grid-cols-5">{tabItems.map(item => {
      const active = tab === item.id;
      return <button type="button" key={item.id} role="tab" aria-selected={active} aria-controls="work-resources-panel" id={`tab-${item.id}`} className={`flex h-full min-h-11 min-w-0 items-center justify-between gap-2 rounded-xl border border-b-[3px] px-3 py-2 text-left text-xs font-bold transition-all duration-150 sm:text-sm ${item.id === 'daily' ? 'col-span-2 xl:col-span-1' : ''} ${active ? 'border-emerald-700 bg-emerald-700 text-white shadow-sm' : 'border-slate-200 border-b-emerald-500/70 bg-white text-slate-700 hover:-translate-y-0.5 hover:border-emerald-400 hover:shadow-xs'}`} onClick={() => setTab(item.id)}><span className="min-w-0 leading-snug">{item.label}</span><span className={`shrink-0 rounded-lg px-2 py-0.5 text-xs font-extrabold tabular-nums ${active ? 'bg-white/20 text-white' : 'bg-emerald-50 text-emerald-800'}`}>({loading ? '…' : item.count})</span></button>;
    })}</div>
    <div role="tabpanel" id="work-resources-panel" aria-labelledby={`tab-${tab}`}>
      {selected ? <div className="space-y-3">
        <p className="text-sm text-slate-600">Gồm xe sẵn sàng và xe mượn hợp lệ chưa có lịch. Có thể giao thêm ở giờ trống.</p>
        <DataTable key={tab} columns={columns} primaryColumns={columns.map(column => column.key)} data={selected.rows} isLoading={loading} showExport={false} useGlobalFilters={false} pageSize={15} />
      </div> : children}
    </div>
  </section>;
}
