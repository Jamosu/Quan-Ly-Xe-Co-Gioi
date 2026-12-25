import React, { useEffect, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  Clock3,
  ClipboardList,
  Eye,
  Factory,
  Search,
  UserRound,
  UserRoundPlus,
  Wrench,
  X,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { Modal } from '../../components/common/Modal';
import { SelectText } from '../../components/common/SelectText';
import { DataTable, type Column } from '../../components/data-display/DataTable';
import { ListKanbanSwitch } from '../../components/data-display/ListKanbanSwitch';
import { ListToolbar } from '../../components/filters/ListToolbar';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { useAppStore } from '../../store/useAppStore';
import { date, lanes, normalize, readProgress, type Entry, type Lane, type Progress } from './progressModel';

function Stage({ row }: { row: Progress }) {
  return (
    <span className={'inline-flex rounded-full px-2 py-1 text-xs font-semibold ' + lanes[row.lane].color}>
      {row.stage}
    </span>
  );
}
function Team({ row }: { row: Progress }) {
  if (!row.lead)
    return (
      <span className={row.unassigned ? 'text-amber-700' : 'text-slate-500'}>
        {row.unassigned ? 'Chưa phân công' : 'Chưa ghi nhận'}
      </span>
    );
  return (
    <div className="space-y-1 whitespace-normal break-words">
      <b>{row.lead}</b>
      {row.helpers.length > 0 && <p className="text-slate-500">Hỗ trợ · {row.helpers.join(', ')}</p>}
      {row.shift && <p className="font-medium text-emerald-700">{row.shift}</p>}
    </div>
  );
}
function Timing({ row }: { row: Progress }) {
  const [label, stamp] = row.planned
    ? ['Lịch hẹn', row.appointmentAt]
    : row.closed
      ? [row.completedAt ? 'Bàn giao' : 'Cập nhật', row.completedAt || row.lastProcessedAt]
      : [row.late ? 'Quá hạn' : 'Dự kiến', row.plannedEndAt];
  return (
    <div className={row.late ? 'font-semibold text-rose-700' : 'text-slate-600'}>
      {stamp ? (
        <>
          {label} · {date(stamp)}
        </>
      ) : (
        'Chưa có lịch'
      )}
    </div>
  );
}
function Detail({ row, close }: { row: Progress; close: () => void }) {
  return (
    <Modal
      isOpen
      onClose={close}
      title={row.ticket + ' · ' + row.kind}
      subtitle={row.incidentLocation}
      hideFooter
      size="lg"
    >
      <div className="space-y-4 text-sm text-slate-800">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <b>
              {row.vehicle.code} · {row.vehicle.name}
            </b>
            <p className="text-slate-500">{row.vehicle.plate}</p>
          </div>
          <Stage row={row} />
        </div>
        <div className="whitespace-pre-wrap break-words rounded-xl bg-slate-50 p-3">
          {row.issue || 'Chưa ghi nội dung'}
        </div>
        <section className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3">
          <h3 className="mb-3 flex items-center gap-2 font-bold text-emerald-900">
            <UserRound size={16} />
            Nhân sự sửa chữa
          </h3>
          <dl className="grid gap-3 sm:grid-cols-3">
            {[
              ['Thợ chính', row.lead || (row.unassigned ? 'Chưa phân công' : '')],
              ['Thợ hỗ trợ', row.helpers.join(', ')],
              ['Ca làm việc', row.shift],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="mt-1 break-words font-semibold">{value || '—'}</dd>
              </div>
            ))}
          </dl>
        </section>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[
            ['Ngày lập', row.createdAt],
            ['Lịch hẹn', row.appointmentAt],
            ['Tiếp nhận', row.startedAt],
            ['Dự kiến xong', row.plannedEndAt],
            ['Bàn giao', row.completedAt],
            ['Cập nhật', row.lastProcessedAt],
          ].map(([label, stamp]) => (
            <div key={label}>
              <dt className="text-xs text-slate-500">{label}</dt>
              <dd className={label === 'Dự kiến xong' && row.late ? 'text-rose-700' : ''}>{date(stamp)}</dd>
            </div>
          ))}
        </dl>
        <p className="break-words border-t pt-3">
          <b>Kết quả</b> · {row.resolution || 'Chưa ghi nhận'}
        </p>
      </div>
    </Modal>
  );
}

type Display = { rows: Progress[]; open: (row: Progress) => void };
function Table({ rows, open }: Display) {
  const columns: Column<Progress>[] = [
    {
      key: 'vehicle',
      title: 'Xe / MMTB',
      render: (r) => (
        <div>
          <b className="text-emerald-800">{r.vehicle.code}</b>
          <p>{r.vehicle.name}</p>
          <p className="text-slate-500">{r.vehicle.plate}</p>
        </div>
      ),
    },
    {
      key: 'ticket',
      title: 'Phiếu',
      sortable: true,
      render: (r) => (
        <>
          <button onClick={() => open(r)} className="font-bold text-emerald-800 hover:underline">
            {r.ticket}
          </button>
          <p>{r.kind}</p>
        </>
      ),
    },
    { key: 'incidentLocation', title: 'Xưởng', sortable: true },
    { key: 'lead', title: 'Thợ chính & hỗ trợ', render: (r) => <Team row={r} /> },
    { key: 'status', title: 'Tiến độ', render: (r) => <Stage row={r} /> },
    { key: 'timing', title: 'Mốc theo dõi', render: (r) => <Timing row={r} /> },
    {
      key: 'issueDescription',
      title: 'Phiếu và tiến độ',
      render: (r) => <div className="max-w-sm whitespace-pre-wrap break-words">{r.issueDescription}</div>,
    },
    { key: 'startedAt', title: 'Tiếp nhận', sortable: true, render: (r) => date(r.startedAt) },
    { key: 'plannedEndAt', title: 'Dự kiến', sortable: true, render: (r) => date(r.plannedEndAt) },
    { key: 'completedAt', title: 'Hoàn thành', sortable: true, render: (r) => date(r.completedAt) },
    {
      key: 'resolution',
      title: 'Kết quả',
      render: (r) => <div className="max-w-xs whitespace-normal">{r.resolution || '—'}</div>,
    },
    { key: 'lastProcessedAt', title: 'Cập nhật', sortable: true, render: (r) => date(r.lastProcessedAt) },
    {
      key: 'actions',
      title: 'Tác vụ',
      render: (r) => (
        <button
          className="inline-flex rounded-lg p-2 text-emerald-800 hover:bg-emerald-50"
          aria-label={'Xem chi tiết ' + r.ticket}
          title="Xem chi tiết"
          onClick={() => open(r)}
        >
          <Eye size={16} />
        </button>
      ),
    },
  ];
  return (
    <DataTable
      columns={columns}
      data={rows}
      primaryColumns={['vehicle', 'ticket', 'incidentLocation', 'lead', 'timing']}
      showSearch={false}
      showExport={false}
      useGlobalFilters={false}
      onRowClick={open}
      rowKey={(r) => r.id}
    />
  );
}

function Kanban({ rows, open }: Display) {
  return (
    <div className="flex max-w-full snap-x gap-3 overflow-x-auto pb-3">
      {(Object.keys(lanes) as Lane[]).map((key) => {
        const items = rows.filter((row) => row.lane === key);
        if (key === 'cancel' && !items.length) return null;
        const lane = lanes[key];
        return (
          <section
            key={key}
            aria-label={lane.label}
            className={
              'min-w-[85%] sm:min-w-[15rem] flex-1 snap-start rounded-xl border border-t-[3px] bg-slate-100/80 p-2 ' +
              lane.edge
            }
          >
            <h2 className="flex items-center justify-between gap-1 px-1 py-2 text-sm font-bold text-slate-800">
              {lane.label}
              <span className={'rounded-full px-2 py-0.5 text-xs ' + lane.color}>{items.length}</span>
            </h2>
            <div className="max-h-[62vh] space-y-2 overflow-y-auto">
              {!items.length && (
                <p className="rounded-xl border border-dashed border-slate-300 py-7 text-center text-xs text-slate-500">
                  Chưa có phiếu
                </p>
              )}
              {items.map((r) => (
                <button
                  type="button"
                  key={r.id}
                  onClick={() => open(r)}
                  className="block w-full space-y-2 break-words rounded-xl border border-slate-200 bg-white p-3 text-left text-xs text-slate-700 shadow-sm hover:border-emerald-500"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <b className="text-emerald-800">{r.ticket}</b>
                    <span>{r.kind}</span>
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-900">{r.vehicle.code}</p>
                    <p>{[r.vehicle.name, r.vehicle.plate].filter(Boolean).join(' · ')}</p>
                  </div>
                  <Stage row={r} />
                  {r.issue && <p className="line-clamp-2">{r.issue}</p>}
                  <div className="flex items-start gap-2 border-t pt-2">
                    <Factory size={14} className="shrink-0 text-slate-400" />
                    {r.incidentLocation || 'Chưa có xưởng'}
                  </div>
                  <div className="flex items-start gap-2">
                    <UserRound size={14} className="shrink-0 text-slate-400" />
                    <Team row={r} />
                  </div>
                  <div className="flex items-start gap-2">
                    <CalendarClock size={14} className="shrink-0 text-slate-400" />
                    <Timing row={r} />
                  </div>
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
const metrics = [
  { label: 'Tất cả phiếu', icon: ClipboardList, tint: 'bg-emerald-50 text-emerald-700', match: (_: Progress) => true },
  { label: 'Đang mở', icon: Wrench, tint: 'bg-blue-50 text-blue-700', match: (r: Progress) => !r.closed },
  {
    label: 'Chưa phân công',
    icon: UserRoundPlus,
    tint: 'bg-amber-50 text-amber-700',
    match: (r: Progress) => r.unassigned,
  },
  { label: 'Quá hạn', icon: Clock3, tint: 'bg-rose-50 text-rose-700', match: (r: Progress) => r.late },
  {
    label: 'Đã bàn giao',
    icon: CheckCircle2,
    tint: 'bg-teal-50 text-teal-700',
    match: (r: Progress) => r.lane === 'done',
  },
];
const empty = { kind: '', stage: '', shop: '', worker: '', shift: '' };
export default function WorkshopProgress() {
  const [rows, setRows] = useState<Progress[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [params, setParams] = useSearchParams();
  const view = params.get('view') === 'kanban' ? 'kanban' : 'list';
  const setView = (mode: 'list' | 'kanban') => {
    const next = new URLSearchParams(params);
    if (mode === 'kanban') next.set('view', mode);
    else next.delete('view');
    setParams(next, { replace: true });
  };
  const [query, search] = useState('');
  const [metric, pick] = useState(0);
  const [filters, change] = useState(empty);
  const [detail, show] = useState<number>();
  // PermissionBoundary reloads this object on focus and every 30s.
  const access = usePermissions((s) => JSON.stringify(s.access));
  const user = useAppStore((s) => s.currentUser?.id);
  const complex = useAppStore((s) => s.selectedKLH);
  const region = useAppStore((s) => s.selectedRegion);
  const unit = useAppStore((s) => s.selectedManagementUnit);
  useEffect(() => {
    let active = true,
      busy = false;
    setRows([]);
    setLoading(true);
    setError('');
    show(undefined);
    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        const sources = ['KLH', 'THUÊ'].filter((s) => canUseScreen(s === 'KLH' ? 'fleet' : 'rental'));
        if (!sources.length) {
          if (active) setError('Bạn chưa có quyền xem hồ sơ xe.');
          return;
        }
        const data = await Promise.all(
          sources.map(async (ownership) => {
            const r = await apiClient.get('/vehicles/workshop-progress', { params: { ownership, at: Date.now() } });
            return (r.data.data ?? r.data) as Entry[];
          }),
        );
        if (active) {
          setRows(
            data
              .flat()
              .map(readProgress)
              .sort(
                (a, b) => Date.parse(b.lastProcessedAt || b.createdAt) - Date.parse(a.lastProcessedAt || a.createdAt),
              ),
          );
          setError('');
        }
      } catch {
        if (active) {
          setRows([]);
          setError('Không tải được tiến độ xưởng. Chọn Làm mới trên thanh trên cùng để thử lại.');
        }
      } finally {
        busy = false;
        if (active) setLoading(false);
      }
    };
    void load();
    const timer = window.setInterval(load, 15000);
    window.addEventListener('thaco_refresh_current_page', load);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('thaco_refresh_current_page', load);
    };
  }, [access, user]);
  const scoped = rows.filter(
    ({ vehicle: v }) =>
      (complex === 'ALL' || v.complexCode === complex) &&
      (region === 'ALL' || v.regionCode === region) &&
      (unit === 'ALL' || String(v.managementUnitId) === unit),
  );
  const terms = normalize(query).split(/\s+/);
  const matched = scoped.filter(
    (r) =>
      (!filters.kind || r.type === filters.kind) &&
      (!filters.stage || r.stage === filters.stage) &&
      (!filters.shop || r.incidentLocation === filters.shop) &&
      (!filters.worker || r.lead === filters.worker || r.helpers.includes(filters.worker)) &&
      (!filters.shift || r.shift === filters.shift) &&
      terms.every((word) => r.search.includes(word)),
  );
  const list = matched.filter(metrics[metric].match);
  const selected = scoped.find((r) => r.id === detail);
  const open = (row: Progress) => show(row.id);
  const count = Object.values(filters).filter(Boolean).length;
  const control = (key: keyof typeof empty, label: string, values: string[]) => {
    const options = [...new Set([...values, filters[key]].filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
    return (
      <div className="min-w-0 space-y-1">
        <span className="text-xs font-semibold text-slate-600">{label}</span>
        <SelectText
          aria-label={label}
          value={filters[key]}
          onChange={(v) => change({ ...filters, [key]: v })}
          className="w-full rounded-xl border border-slate-200 bg-white px-3 text-xs"
        >
          <option value="">Tất cả</option>
          {options.map((v) => (
            <option key={v} value={v}>
              {key === 'kind' ? (v === 'REPAIR' ? 'Sửa chữa' : 'Bảo dưỡng') : v}
            </option>
          ))}
        </SelectText>
      </div>
    );
  };
  return (
    <div className="min-w-0 space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-slate-900">Sửa chữa & bảo dưỡng</h1>
        <span className="flex items-center gap-1.5 text-xs text-slate-500">
          <Eye size={15} />
          Chỉ xem · Tự cập nhật mỗi 15 giây
        </span>
      </header>
      {loading ? (
        <p role="status">Đang tải tiến độ xưởng…</p>
      ) : error ? (
        <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-800">
          {error}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
            {metrics.map(({ label, icon: Icon, match, tint }, index) => (
              <button
                key={label}
                type="button"
                aria-pressed={metric === index}
                onClick={() => pick(metric === index ? 0 : index)}
                className={
                  'relative rounded-2xl border p-2 text-left shadow-sm first:col-span-2 sm:first:col-span-1 sm:p-3 ' +
                  (metric === index
                    ? 'border-emerald-500 bg-emerald-50'
                    : 'border-slate-200 bg-white hover:border-emerald-400')
                }
              >
                <span className="flex items-center justify-between sm:mb-2">
                  <span
                    className={'rounded-lg p-1.5 sm:p-2 ' + (metric === index ? 'bg-emerald-700 text-white' : tint)}
                  >
                    <Icon size={17} />
                  </span>
                  <b className="text-xl tabular-nums">{matched.filter(match).length}</b>
                </span>
                <span
                  className={
                    'text-xs font-semibold text-slate-800 sm:text-sm ' +
                    (index === 0 ? 'max-sm:absolute max-sm:left-12 max-sm:top-1/2 max-sm:-translate-y-1/2' : '')
                  }
                >
                  {label}
                </span>
              </button>
            ))}
          </div>
          <ListToolbar
            activeCount={count}
            search={
              <div className="relative">
                <Search size={16} className="absolute left-3 top-3 text-slate-400" />
                <input
                  type="search"
                  aria-label="Tìm phiếu"
                  placeholder="Tìm mã phiếu, xe, biển số, xưởng, thợ hoặc nội dung…"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-3 text-sm focus:border-emerald-500 focus:outline-none"
                />
              </div>
            }
            filters={
              <>
                {control('kind', 'Nghiệp vụ', ['REPAIR', 'MAINTENANCE'])}
                {control(
                  'stage',
                  'Tiến độ',
                  scoped.map((r) => r.stage),
                )}
                {control(
                  'shop',
                  'Xưởng',
                  scoped.map((r) => r.incidentLocation),
                )}
                {control(
                  'worker',
                  'Thợ chính hoặc hỗ trợ',
                  scoped.flatMap((r) => [r.lead, ...r.helpers]),
                )}
                {control(
                  'shift',
                  'Ca làm việc',
                  scoped.map((r) => r.shift),
                )}
              </>
            }
          >
            {(query || count > 0 || metric > 0) && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {Object.entries(filters)
                  .filter(([, v]) => v)
                  .map(([k, v]) => (
                    <button
                      key={k}
                      onClick={() => change({ ...filters, [k]: '' })}
                      className="flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-emerald-800"
                    >
                      {k === 'kind' ? (v === 'REPAIR' ? 'Sửa chữa' : 'Bảo dưỡng') : v}
                      <X size={13} />
                    </button>
                  ))}
                <button
                  className="ml-auto font-semibold text-emerald-800"
                  onClick={() => {
                    search('');
                    change(empty);
                    pick(0);
                  }}
                >
                  Xóa bộ lọc
                </button>
              </div>
            )}
            <ListKanbanSwitch summary={list.length + ' / ' + scoped.length + ' phiếu'} view={view} onChange={setView} />
          </ListToolbar>
          {view === 'list' ? <Table rows={list} open={open} /> : <Kanban rows={list} open={open} />}
          {selected && <Detail row={selected} close={() => show(undefined)} />}
        </>
      )}
    </div>
  );
}
