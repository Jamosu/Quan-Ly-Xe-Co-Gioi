import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, Loader2 } from 'lucide-react';
import { apiErrorMessage } from '../../api/apiError';
import { DirectoryEntry, employeeHrmApi, HrmPreview, HrmTitle, HrmTitleEmployee } from '../../api/employeeHrmApi';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { SelectText } from '../../components/common/SelectText';
import { TableRowActions } from '../../components/common/TableRowActions';
import { Column, DataTable } from '../../components/data-display/DataTable';

const labels = { companies: 'Pháp nhân', departments: 'Phòng ban', employees: 'Nhân sự' };
const searchClass = 'min-h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-sm';
const statusText = (status?: string) => status === 'HOAT_DONG' ? 'Hoạt động' :
  status === 'NGUNG_HOAT_DONG' ? 'Ngừng hoạt động' : status || '—';
const departmentCompany = (row: DirectoryEntry) => row.shared ? 'Dùng chung' : row.company || '—';

export function DirectoryStatusSwitch({ enabled, label, disabled, onChange }: {
  enabled: boolean; label: string; disabled?: boolean; onChange: (enabled: boolean) => void;
}) {
  return <button type="button" role="switch" aria-checked={enabled} aria-label={label} disabled={disabled}
    className="inline-flex min-h-11 items-center justify-center gap-2 whitespace-nowrap rounded-lg px-1 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:cursor-wait disabled:opacity-60"
    onClick={event => { event.stopPropagation(); onChange(!enabled); }}>
    <span aria-hidden="true" className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${enabled ? 'bg-emerald-700' : 'bg-slate-300'}`}>
      <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${enabled ? 'translate-x-4' : ''}`} />
    </span>
    <span className={enabled ? 'text-emerald-800' : 'text-slate-600'}>{enabled ? 'Hoạt động' : 'Tắt'}</span>
  </button>;
}

export function OrganizationDirectoryPanel({ kind, rows, loading, showExport, onStatusChange }: {
  kind: 'companies' | 'departments'; rows: DirectoryEntry[]; loading: boolean; showExport: boolean;
  onStatusChange?: (row: DirectoryEntry, enabled: boolean) => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [company, setCompany] = useState('');
  const [status, setStatus] = useState('');
  const [detail, setDetail] = useState<DirectoryEntry | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const department = kind === 'departments';
  const label = labels[kind].toLocaleLowerCase('vi');
  const companies = [...new Set(rows.map(departmentCompany).filter(value => value !== '—'))].sort((a, b) => a.localeCompare(b, 'vi'));
  const shown = useMemo(() => rows.filter(row => [row.code, row.name, departmentCompany(row)]
    .some(value => value.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi'))) &&
    (!company || departmentCompany(row) === company) && (!status || (row.enabled !== false) === (status === 'on'))), [company, rows, search, status]);
  const changeStatus = async (row: DirectoryEntry, enabled: boolean) => {
    if (!onStatusChange) return;
    setSaving(true);
    setError('');
    try { await onStatusChange(row, enabled); }
    catch (cause) { setError(apiErrorMessage(cause)); }
    finally { setSaving(false); }
  };
  const columns: Column<DirectoryEntry>[] = [
    { key: 'code', title: 'Mã ' + label, sortable: true },
    { key: 'name', title: 'Tên ' + label, sortable: true },
    ...(department ? [{ key: 'company', title: 'Pháp nhân', render: departmentCompany }] : []),
    { key: 'status', title: 'Trạng thái', render: row => onStatusChange
      ? <DirectoryStatusSwitch enabled={row.enabled !== false} label={`Hoạt động ${label} ${row.name}`} disabled={saving} onChange={enabled => void changeStatus(row, enabled)} />
      : row.enabled === false ? 'Tắt' : 'Hoạt động' },
    { key: 'user', title: 'User', align: 'center', width: '70px',
      render: row => <AuditUserPopover createdDate={row.createdAt || '—'} updatedDate={row.updatedAt || '—'} createdUser={row.createdUser || '—'} updatedUser={row.updatedUser || '—'} /> },
    { key: 'actions', title: 'Tác vụ', align: 'center', width: '90px', render: row => <TableRowActions onView={() => setDetail(row)} /> },
  ];
  return <>
    <div className="flex flex-wrap gap-2">
      <input type="search" className={searchClass + ' flex-1'} aria-label={`Tìm ${label}`}
        placeholder="Tìm theo mã hoặc tên" value={search} onChange={event => setSearch(event.target.value)} />
      {department && <SelectText aria-label="Pháp nhân của phòng ban" className={searchClass + ' sm:w-64'} value={company} onChange={setCompany}>
          <option value="">Tất cả pháp nhân</option>{companies.map(name => <option key={name} value={name}>{name}</option>)}
        </SelectText>}
        <SelectText aria-label={`Trạng thái ${label}`} className={searchClass} value={status} onChange={setStatus}>
          <option value="">Tất cả trạng thái</option><option value="on">Hoạt động</option><option value="off">Tắt</option>
        </SelectText>
    </div>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <h2 className="border-b p-4 text-sm font-semibold">{labels[kind]} · {shown.length}</h2>
      <DataTable data={shown} columns={columns} primaryColumns={['code', 'name', ...(department ? ['company'] : [])]}
        isLoading={loading} showSearch={false} showExport={showExport} useGlobalFilters={false} />
    </section>
    <Modal isOpen={!!detail} onClose={() => setDetail(null)} title={labels[kind]} closeLabel="Đóng"
      footer={<Button variant="outline" onClick={() => setDetail(null)}>Đóng</Button>}>
      {detail && <DetailSection title="Thông tin danh mục" columns={2}>
        <DetailField label="Mã" value={detail.code} mono />
        <DetailField label="Tên" value={detail.name} />
        {department && <DetailField label="Pháp nhân" value={departmentCompany(detail)} />}
        <DetailField label="Phạm vi danh mục" value={detail.enabled === false ? 'Tắt' : 'Hoạt động'} />
        {department ? <DetailField label="Trạng thái phòng ban" value={statusText(detail.status)} />
          : <DetailField label="Kết nối HRM" value={detail.hrmConnected === true ? 'Đã liên kết' : detail.hrmConnected === false ? 'Chưa liên kết' : 'Chưa xác định'} />}
      </DetailSection>}
    </Modal>
  </>;
}

const hrmEmployeeColumns: Column<HrmTitleEmployee>[] = [
  { key: 'code', title: 'Mã nhân viên' },
  { key: 'fullName', title: 'Họ và tên', sortable: true },
  { key: 'department', title: 'Phòng ban' },
  { key: 'company', title: 'Pháp nhân' },
  { key: 'status', title: 'Trạng thái', render: row => row.status || '—' },
];

export function EmployeeTitlePanel({ titles, loading, snapshotAt, onChanged }: {
  titles: HrmTitle[]; loading: boolean; snapshotAt?: string | null; onChanged: () => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [detail, setDetail] = useState<HrmTitle>();
  const [people, setPeople] = useState<HrmTitleEmployee[]>();
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    if (!detail) return;
    const controller = new AbortController();
    setPeople(undefined);
    setDetailError('');
    void employeeHrmApi.titleEmployees(detail.name, controller.signal).then(rows => {
      if (!controller.signal.aborted) setPeople(rows);
    }).catch(cause => {
      if (!controller.signal.aborted) setDetailError(apiErrorMessage(cause));
    });
    return () => controller.abort();
  }, [detail, snapshotAt]);

  const toggle = async (row: HrmTitle) => {
    setSaving(row.id);
    setError('');
    try {
      const { enabled } = await employeeHrmApi.setTitle(row.name, !row.enabled);
      await onChanged();
      if (enabled) setDetail({ ...row, enabled });
    } catch (cause) { setError(apiErrorMessage(cause)); }
    finally { setSaving(''); }
  };

  const folded = (value: string) => value.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').trim();
  const shown = titles.filter(row => (!status || row.enabled === (status === 'on')) && folded(row.name).includes(folded(search)));
  const columns: Column<HrmTitle>[] = [
    { key: 'name', title: 'Chức danh', sortable: true },
    { key: 'total', title: 'Nhân sự HRM', render: row => row.total.toLocaleString('vi-VN') },
    { key: 'visible', title: 'Đang hiển thị', render: row => row.visible.toLocaleString('vi-VN') },
    { key: 'status', title: 'Trạng thái', render: row => <DirectoryStatusSwitch enabled={row.enabled} label={`Hoạt động chức danh ${row.name}`}
      disabled={!!saving} onChange={() => void toggle(row)} /> },
    { key: 'user', title: 'User', render: row => row.updatedDate ? <AuditUserPopover createdDate={row.createdDate} updatedDate={row.updatedDate}
      createdUser={row.createdUser} updatedUser={row.updatedUser} /> : '—' },
    { key: 'actions', title: 'Tác vụ', render: row => <TableRowActions onView={() => setDetail(row)} disabledView={!row.enabled} viewTitle={`Xem nhân sự ${row.name}`} /> },
  ];
  return <>
    <div className="flex flex-wrap items-end gap-2">
      <input type="search" className={`${searchClass} flex-1`} value={search} onChange={event => setSearch(event.target.value)} placeholder="Tìm chức danh" aria-label="Tìm chức danh" />
      <SelectText className={searchClass} value={status} onChange={setStatus} aria-label="Trạng thái chức danh">
        <option value="">Tất cả trạng thái</option><option value="on">Hoạt động</option><option value="off">Tắt</option>
      </SelectText>
    </div>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {!loading && !snapshotAt && <p className="text-xs text-slate-600">Bấm Đồng bộ HRM để cập nhật đầy đủ chức danh và nhân sự nguồn.</p>}
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white" aria-label="Danh mục chức danh HRM">
      <DataTable columns={columns} data={shown} primaryColumns={['name', 'total']} rowKey={row => row.id} isLoading={loading} showSearch={false} useGlobalFilters={false} />
    </section>
    <Modal isOpen={!!detail} onClose={() => setDetail(undefined)} title={detail?.name || 'Nhân sự theo chức danh'} size="xl" closeLabel="Đóng">
      {detailError ? <p role="alert" className="text-rose-700">{detailError}</p> : <DataTable columns={hrmEmployeeColumns} data={people || []}
        primaryColumns={['code', 'fullName', 'department', 'status']} rowKey={row => row.id} isLoading={!people}
        showSearch searchKeys={['code', 'fullName']} useGlobalFilters={false} />}
    </Modal>
  </>;
}

export function EmployeeHrmSync({ onSynced, lastSyncedAt }: { onSynced: () => void; lastSyncedAt?: string | null }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'preview' | 'apply' | ''>('');
  const [result, setResult] = useState<HrmPreview | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reviewPage, setReviewPage] = useState(0);
  const changes = result ? Object.values(result.counts).reduce((sum, row) => sum + row.create + row.fill, 0) : 0;
  const reviewTotal = result ? Object.values(result.counts).reduce((sum, row) => sum + row.review, 0) : 0;

  async function preview() {
    setOpen(true); setBusy('preview'); setResult(null); setError(''); setMessage(''); setReviewPage(0);
    try { setResult(await employeeHrmApi.preview()); }
    catch (cause) { setError(apiErrorMessage(cause)); }
    finally { setBusy(''); }
  }
  async function apply() {
    if (!result || busy) return;
    setBusy('apply'); setError('');
    try {
      await employeeHrmApi.apply(result.previewId);
      setMessage(`Đã đồng bộ ${changes.toLocaleString('vi')} hồ sơ và danh mục.`);
      setOpen(false);
      onSynced();
    } catch (cause) { setError(apiErrorMessage(cause)); setResult(null); }
    finally { setBusy(''); }
  }

  return <>
    <div className="flex min-w-0 flex-col items-end gap-1"><Button variant="outline" size="sm" disabled={!!busy} onClick={() => void preview()} className="min-h-10 rounded-lg border-slate-200 font-semibold hover:border-emerald-600/45 hover:bg-emerald-50" aria-busy={!!busy}>{busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={16} aria-hidden="true" />}{busy ? 'Đang đồng bộ…' : 'Đồng bộ HRM'}</Button><small className="text-xs text-slate-500">{lastSyncedAt ? `Lần cuối: ${new Date(lastSyncedAt).toLocaleString('vi-VN')}` : 'Chưa có lượt đồng bộ được ghi nhận'}</small></div>
    {message && <span role="status" className="self-center text-sm text-emerald-800">{message}</span>}
    <Modal isOpen={open} onClose={() => { if (!busy) setOpen(false); }} title="Xem trước đồng bộ HRM" size="xl" closeLabel="Đóng"
      footer={<>
        <Button variant="outline" disabled={!!busy} onClick={() => setOpen(false)}>Đóng</Button>
        {!result && error && <Button disabled={!!busy} onClick={() => void preview()}>Xem trước lại</Button>}
        {result && <Button disabled={!!busy} onClick={() => void apply()}>{busy === 'apply' ? 'Đang đồng bộ…' : 'Xác nhận đồng bộ'}</Button>}
      </>}>
      {busy === 'preview' && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Đang đọc hồ sơ từ HRM và đối chiếu với Fleet…</p>}
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {result && <div className="space-y-4">
        <p className="text-sm text-slate-700">
          Tìm thấy {result.matched.toLocaleString('vi')} hồ sơ trong phạm vi đang bật.
          {' '}Có {result.excludedPersonnel.toLocaleString('vi')} hồ sơ ngoài phạm vi này.
        </p>
        <p className="text-sm text-slate-600">{result.resigned || 0} hồ sơ chuyển sang Đã nghỉ việc. Dữ liệu được lưu tại Fleet; mở danh sách không gọi HRM. Người nghỉ việc bị khóa tài khoản, giữ lịch sử.</p>
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[27rem] text-left text-sm">
            <thead className="bg-slate-50"><tr>{['Danh mục', 'Tạo mới', 'Cập nhật', 'Giữ nguyên', 'Cần đối chiếu'].map(label => <th key={label} scope="col" className="px-3 py-2">{label}</th>)}</tr></thead>
            <tbody>
              {Object.entries(result.counts).map(([key, counts]) => <tr key={key} className="border-t">
                <th scope="row" className="px-3 py-2">{labels[key as keyof typeof labels]}</th>
                {[counts.create, counts.fill, counts.unchanged, counts.review].map((value, index) => <td key={index} className="px-3 py-2 tabular-nums">{value.toLocaleString('vi')}</td>)}
              </tr>)}
            </tbody>
          </table>
        </div>
        {changes === 0 && <p className="text-sm text-slate-700">Không có hồ sơ cần tạo hoặc bổ sung.</p>}
        {reviewTotal > 0 && <details className="rounded-xl border px-3 py-2 text-sm">
          <summary className="cursor-pointer font-semibold">Hồ sơ cần đối chiếu · {reviewTotal.toLocaleString('vi')}</summary>
          <ul className="divide-y">
            {result.reviews.slice(reviewPage * 10, reviewPage * 10 + 10).map((row, index) =>
              <li key={index} className="py-2">{labels[row.kind]} <strong>{row.code}</strong> · {row.reason}</li>)}
          </ul>
          {result.reviews.length > 10 && <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" disabled={!reviewPage} onClick={() => setReviewPage(reviewPage - 1)}>Trang trước</Button>
            <span>{reviewPage + 1} / {Math.ceil(result.reviews.length / 10)}</span>
            <Button variant="outline" size="sm" disabled={(reviewPage + 1) * 10 >= result.reviews.length} onClick={() => setReviewPage(reviewPage + 1)}>Trang sau</Button>
          </div>}
          {reviewTotal > result.reviews.length && <p className="mt-2 text-slate-600">Hiển thị {result.reviews.length.toLocaleString('vi')} dòng đầu.</p>}
        </details>}
        {changes > 0 && <p className="text-xs text-slate-500">Bản xem trước có hiệu lực đến {new Date(result.expiresAt).toLocaleTimeString('vi-VN')}.</p>}
      </div>}
    </Modal>
  </>;
}
