import { ListKanbanSwitch } from '../data-display/ListKanbanSwitch';
import { useState, type ReactNode } from 'react';
import { ListToolbar } from '../filters/ListToolbar';
import { SelectText } from '../common/SelectText';
import { Button } from '../common/Button';
import { ExcelExportButton } from '../common/ExcelExportButton';
import { CheckCircle2, Clock, Eye, Paperclip, Search, Send } from 'lucide-react';
import { VehicleRequest, REQUEST_STAGES } from '../../api/allocationWorkflowApi';
import { DataTable, Column } from '../data-display/DataTable';

export const REQUEST_PHASES = [
  { key: 'SUBMITTED', name: 'Lập đơn', color: 'border-sky-400', icon: Send, iconBadge: 'bg-sky-50 text-sky-700', valueColor: 'text-sky-800', stages: ['SUBMITTED'] },
  { key: 'SEEN', name: 'Đã xem', color: 'border-violet-400', icon: Eye, iconBadge: 'bg-violet-50 text-violet-700', valueColor: 'text-violet-800', stages: ['SEEN'] },
  { key: 'CONSIDERING', name: 'Đang xem xét', color: 'border-amber-400', icon: Clock, iconBadge: 'bg-amber-50 text-amber-700', valueColor: 'text-amber-800', stages: ['CONSIDERING', 'PROPOSED', 'APPROVED', 'UNMET'] },
  { key: 'FULFILLED', name: 'Hoàn thành', color: 'border-emerald-500', icon: CheckCircle2, iconBadge: 'bg-emerald-50 text-emerald-700', valueColor: 'text-emerald-800', stages: ['FULFILLED'] },
];
const day = (s: string) => new Date(s).toLocaleDateString('vi-VN', { timeZone: 'Asia/Bangkok' });
export function VehicleRequestsBoard({ records, columns, onOpen, actions, canExport }: { actions?: ReactNode; canExport?: boolean; records: VehicleRequest[]; columns: Column<VehicleRequest>[]; onOpen: (row: VehicleRequest) => void }) {
  const [view, setView] = useState<'list' | 'kanban'>('list');
  const [phase, setPhase] = useState('');
  const [search, setSearch] = useState('');
  const [unit, setUnit] = useState(''), [vehicleType, setVehicleType] = useState('');
  const units = [...new Set(records.map(row => row.managementUnit.name))].sort();
  const types = [...new Set(records.map(row => row.vehicleType.name))].sort();
  const searched = records.filter(row => (!unit || row.managementUnit.name === unit) && (!vehicleType || row.vehicleType.name === vehicleType) && `YC-${row.id} ${row.managementUnit.name} ${row.vehicleType.name} ${row.purpose} ${row.reason}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')));
  const selected = REQUEST_PHASES.find(p => p.key === phase);
  const filtered = selected ? searched.filter(row => selected.stages.includes(row.stage)) : searched;
  return <div className="space-y-4">
    <div className="grid grid-cols-2 auto-rows-fr gap-2.5 lg:grid-cols-4">{REQUEST_PHASES.map(p => {
      const Icon = p.icon;
      const active = phase === p.key;
      return <button type="button" key={p.key} aria-pressed={active} onClick={() => setPhase(old => old === p.key ? '' : p.key)} className={`flex h-full flex-col justify-between rounded-xl border border-b-[3px] bg-white px-3.5 py-2.5 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm ${p.color} ${active ? 'ring-2 ring-emerald-600 bg-emerald-50/30' : ''}`}>
        <div className="flex w-full items-start justify-between gap-2"><span className="text-xs font-semibold text-slate-600">{p.name}</span><span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${p.iconBadge}`}><Icon className="h-3.5 w-3.5" aria-hidden="true" /></span></div>
        <div><strong className={`mt-1 block text-xl font-extrabold tabular-nums tracking-tight ${p.valueColor}`}>{searched.filter(row => p.stages.includes(row.stage)).length}</strong><small className="mt-0.5 block text-[11px] text-slate-500">{p.key === 'FULFILLED' ? 'Đã nhận đủ xe theo phương án' : 'Yêu cầu bổ sung xe'}</small></div>
      </button>;
    })}</div>
    <ListToolbar activeCount={[phase, unit, vehicleType].filter(Boolean).length}
      search={<label className="relative min-w-0 flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" /><input aria-label="Tìm yêu cầu bổ sung xe" value={search} onChange={e => setSearch(e.target.value)} placeholder="Tìm số đơn, XN yêu cầu, loại xe, công việc..." className="h-10 w-full rounded-xl border pl-9 pr-3 text-sm" /></label>}
      filters={<>
        <SelectText aria-label="Lọc giai đoạn yêu cầu" value={phase} onChange={setPhase} className="rounded-xl border p-2 text-sm"><option value="">Tất cả giai đoạn</option>{REQUEST_PHASES.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}</SelectText>
        <SelectText aria-label="Lọc xí nghiệp yêu cầu" value={unit} onChange={setUnit} className="rounded-xl border p-2 text-sm"><option value="">Tất cả xí nghiệp</option>{units.map(value => <option key={value} value={value}>{value}</option>)}</SelectText>
        <SelectText aria-label="Lọc loại xe yêu cầu" value={vehicleType} onChange={setVehicleType} className="rounded-xl border p-2 text-sm"><option value="">Tất cả loại xe</option>{types.map(value => <option key={value} value={value}>{value}</option>)}</SelectText>
        <Button type="button" variant="outline" onClick={() => { setSearch(''); setPhase(''); setUnit(''); setVehicleType(''); }}>Xóa bộ lọc</Button>
      </>}
      actions={<>{canExport && <ExcelExportButton variant="outline" disabled={!filtered.length} onExport={async () => {
        const { writeExcelRows } = await import('../../utils/excelFile');
        writeExcelRows(filtered.map(row => ({
          'Số đơn': `YC-${row.id}`, 'XN yêu cầu': row.managementUnit.name, 'Loại xe': row.vehicleType.name,
          'Số lượng': row.quantity, 'Từ ngày': day(row.startAt), 'Đến ngày': day(row.endAt),
          'Công việc': row.purpose, 'Lý do': row.reason, 'Trạng thái': REQUEST_STAGES[row.stage] || row.stage,
          'Ngày lập': day(row.createdAt),
        })), 'nhu-cau-bo-sung-xe.xlsx', 'Nhu cầu bổ sung xe');
      }} />}{actions}</>}
    />
    <ListKanbanSwitch view={view} onChange={setView} />
    {view === 'list' ? <DataTable columns={columns} data={filtered} useGlobalFilters={false} showSearch={false} showExport={false} onRowClick={onOpen} /> : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{REQUEST_PHASES.map(p => {
      const rows = filtered.filter(row => p.stages.includes(row.stage));
      return <section key={p.key} aria-label={`Giai đoạn ${p.name}`} className={`min-w-0 rounded-2xl border-t-4 bg-slate-100 p-3 ${p.color}`}><h2 className="mb-3 flex justify-between gap-2 text-sm font-bold">{p.name}<span className="rounded-full bg-white px-2 text-slate-500">{rows.length}</span></h2><div className="max-h-[65vh] space-y-3 overflow-y-auto">{rows.map(row => <button type="button" key={row.id} onClick={() => onOpen(row)} className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm hover:border-emerald-400"><div className="flex flex-wrap justify-between gap-1"><b className="text-emerald-800">YC-{row.id}</b><span className="text-xs text-slate-500">{REQUEST_STAGES[row.stage] || row.stage}</span></div><p className="mt-2 break-words text-sm font-semibold">{row.managementUnit.name}</p><p className="mt-1 text-sm">{row.quantity} × {row.vehicleType.name}</p><p className="mt-1 break-words text-sm text-slate-600">{row.purpose}</p><div className="mt-3 border-t pt-2 text-xs text-slate-500">{day(row.startAt)} – {day(row.endAt)}<span className="mt-2 flex items-center gap-1"><Paperclip className="h-3 w-3" />{row.documents?.length || 0} minh chứng · Lập {day(row.createdAt)}</span></div></button>)}{!rows.length && <p className="py-6 text-center text-xs text-slate-500">Chưa có yêu cầu</p>}</div></section>;
    })}</div>}
  </div>;
}
