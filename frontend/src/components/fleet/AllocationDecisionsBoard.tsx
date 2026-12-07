import { ListKanbanSwitch } from '../data-display/ListKanbanSwitch';
import { useState } from 'react';
import { Clock, FileCheck2, Search } from 'lucide-react';
import { AllocationRecord, ALLOCATION_KINDS } from '../../api/allocationWorkflowApi';
import { Column, DataTable } from '../data-display/DataTable';
import { Button } from '../common/Button';
import { SelectText } from '../common/SelectText';
import { ListToolbar } from '../filters/ListToolbar';

const phases = [
  { stage: 'PROPOSED', name: 'Chờ xem xét', color: 'border-sky-400', icon: Clock, iconBadge: 'bg-sky-50 text-sky-700', valueColor: 'text-sky-800' },
  { stage: 'REVIEWED', name: 'Chờ ghi quyết định', color: 'border-amber-400', icon: FileCheck2, iconBadge: 'bg-amber-50 text-amber-700', valueColor: 'text-amber-800' },
];
export function AllocationDecisionsBoard({ records, columns, loading, onOpen, onDirect }:  {
  records: AllocationRecord[]; columns: Column<AllocationRecord>[]; loading: boolean;
  onOpen: (record: AllocationRecord, action?: string) => void;
  onDirect?: () => void;
}) {
  const [view, setView] = useState<'list' | 'kanban'>('list');
  const [search, setSearch] = useState(''), [kind, setKind] = useState(''), [stage, setStage] = useState('');
  const [unit, setUnit] = useState(''), [author, setAuthor] = useState('');
  const units = [...new Set(records.flatMap(row => [row.fromUnitName, row.toUnitName]).filter(Boolean))].sort();
  const authors = [...new Set(records.map(row => row.createdBy?.fullName).filter(Boolean))].sort();
  const searched = records.filter(row => (!unit || row.fromUnitName === unit || row.toUnitName === unit) && (!author || row.createdBy?.fullName === author) && (!kind || row.kind === kind) && `GN-${row.id} ${row.assetCode} ${row.assetName} ${row.fromUnitName} ${row.toUnitName} ${row.workflow.purpose} ${row.createdBy?.fullName || ''}`.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')));
  const filtered = searched.filter(row => !stage || row.stage === stage);
  return <div className="space-y-4" aria-busy={loading}>
    <div className="grid grid-cols-2 auto-rows-fr gap-2.5">{phases.map(phase => {
      const Icon = phase.icon;
      const active = stage === phase.stage;
      return <button type="button" key={phase.stage} aria-pressed={active} onClick={() => setStage(old => old === phase.stage ? '' : phase.stage)} className={`flex h-full flex-col justify-between rounded-xl border border-b-[3px] bg-white px-3.5 py-2.5 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm ${phase.color} ${active ? 'ring-2 ring-emerald-600 bg-emerald-50/30' : ''}`}>
        <div className="flex w-full items-start justify-between gap-2"><span className="text-xs font-semibold text-slate-600">{phase.name}</span><span className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${phase.iconBadge}`}><Icon className="h-3.5 w-3.5" aria-hidden="true" /></span></div>
        <strong className={`mt-1 block text-xl font-extrabold tabular-nums tracking-tight ${phase.valueColor}`}>{searched.filter(row => row.stage === phase.stage).length}</strong>
      </button>;
    })}</div>
    <ListToolbar
      activeCount={[kind, stage, unit, author].filter(Boolean).length}
      search={<label className="relative min-w-0 flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" /><input aria-label="Tìm hồ sơ chờ quyết định" value={search} onChange={e => setSearch(e.target.value)} placeholder="Tìm số hồ sơ, xe, XN, mục đích, người lập..." className="h-10 w-full rounded-xl border pl-9 pr-3 text-sm" /></label>}
      filters={<>
      <SelectText aria-label="Lọc nghiệp vụ chờ quyết định" value={kind} onChange={setKind} className="min-w-0 rounded-xl border p-2 text-base"><option value="">Tất cả nghiệp vụ</option>{Object.entries(ALLOCATION_KINDS).filter(([key]) => key !== 'ADMIN_BASELINE').map(([value,label]) => <option key={value} value={value}>{label}</option>)}</SelectText>
      <SelectText aria-label="Lọc trạng thái chờ quyết định" value={stage} onChange={setStage} className="rounded-xl border p-2 text-sm"><option value="">Tất cả trạng thái</option>{phases.map(phase => <option key={phase.stage} value={phase.stage}>{phase.name}</option>)}</SelectText>
      <SelectText aria-label="Lọc đơn vị giao hoặc nhận" value={unit} onChange={setUnit} className="rounded-xl border p-2 text-sm"><option value="">Tất cả đơn vị</option>{units.map(value => <option key={value} value={value}>{value}</option>)}</SelectText>
      <SelectText aria-label="Lọc người lập hồ sơ" value={author} onChange={setAuthor} className="rounded-xl border p-2 text-sm"><option value="">Tất cả người lập</option>{authors.map(value => <option key={value} value={value}>{value}</option>)}</SelectText>
      <Button type="button" variant="outline" onClick={() => { setSearch(''); setKind(''); setStage(''); setUnit(''); setAuthor(''); }}>Xóa bộ lọc</Button>
      </>}
    />
    {onDirect && <div className="flex justify-end"><Button onClick={onDirect}>Lập phiếu theo chỉ đạo TGĐ</Button></div>}
    <ListKanbanSwitch view={view} onChange={setView} summary={loading ? 'Đang tải hồ sơ…' : `${filtered.length} hồ sơ cần xử lý`} />
    {view === 'list' ? <DataTable columns={columns} data={filtered} isLoading={loading} useGlobalFilters={false} showSearch={false} showExport={false} onRowClick={record => onOpen(record)} /> : <div className="grid gap-4 lg:grid-cols-2">{phases.map(phase => <section key={phase.stage} aria-label={`Hàng chờ ${phase.name}`} className={`min-w-0 rounded-2xl border-t-4 bg-slate-100 p-3 ${phase.color}`}>
      <h2 className="mb-3 text-sm font-bold">{phase.name} · {filtered.filter(row => row.stage === phase.stage).length}</h2>
      <div className="space-y-3">{filtered.filter(row => row.stage === phase.stage).map(row => <article key={row.id} className="min-w-0 space-y-2 rounded-xl border bg-white p-4 shadow-sm">
        <p className="font-bold text-emerald-800">GN-{row.id} · {ALLOCATION_KINDS[row.kind]}</p><p className="break-words font-semibold">{row.assetCode} · {row.assetName}</p><p className="break-words text-sm">{row.fromUnitName} → {row.toUnitName}</p><p className="break-words text-sm text-slate-600">{row.workflow.purpose}</p>
        <p className="break-words border-t pt-2 text-xs text-slate-500">Người lập: {row.createdBy?.fullName || 'Chưa ghi nhận'}{row.createdBy?.username ? ' ('+row.createdBy.username+')' : ''}</p>
        <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => onOpen(row)}>Xem hồ sơ</Button>{row.allowedActions?.includes('decision') && <Button size="sm" onClick={() => onOpen(row,'decision')}>Ghi quyết định TGĐ</Button>}</div>
      </article>)}{!loading && !filtered.some(row => row.stage === phase.stage) && <p className="rounded-xl bg-white p-4 text-sm text-slate-500">Không có hồ sơ.</p>}</div>
    </section>)}</div>}
  </div>;
}
