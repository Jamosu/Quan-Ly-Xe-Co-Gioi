import { useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiErrorMessage } from '../../api/apiError';
import { DirectoryEntry, employeeHrmApi, HrmPreview } from '../../api/employeeHrmApi';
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

export function OrganizationDirectoryPanel({ kind, rows, loading, showExport }: {
  kind: 'companies' | 'departments'; rows: DirectoryEntry[]; loading: boolean; showExport: boolean;
}) {
  const [search, setSearch] = useState('');
  const [company, setCompany] = useState('');
  const [status, setStatus] = useState('');
  const [detail, setDetail] = useState<DirectoryEntry | null>(null);
  const department = kind === 'departments';
  const companies = [...new Set(rows.map(departmentCompany).filter(value => value !== '—'))].sort((a, b) => a.localeCompare(b, 'vi'));
  const shown = useMemo(() => rows.filter(row => [row.code, row.name, departmentCompany(row)]
    .some(value => value.toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi'))) &&
    (!company || departmentCompany(row) === company) && (!status || row.status === status)), [company, rows, search, status]);
  const columns: Column<DirectoryEntry>[] = [
    { key: 'code', title: 'Mã ' + labels[kind].toLocaleLowerCase('vi'), sortable: true },
    { key: 'name', title: 'Tên ' + labels[kind].toLocaleLowerCase('vi'), sortable: true },
    ...(department ? [{ key: 'company', title: 'Pháp nhân', render: departmentCompany }] : []),
    { key: 'status', title: 'Trạng thái', render: row => statusText(row.status) },
    { key: 'user', title: 'User', align: 'center', width: '70px',
      render: row => <AuditUserPopover createdDate={row.createdAt} updatedDate={row.updatedAt} createdUser={row.createdUser || '—'} updatedUser={row.updatedUser || '—'} /> },
    { key: 'actions', title: 'Tác vụ', align: 'center', width: '90px', render: row => <TableRowActions onView={() => setDetail(row)} /> },
  ];
  return <>
    <div className="flex flex-wrap gap-2">
      <input type="search" className={searchClass + ' flex-1'} aria-label={`Tìm ${labels[kind].toLocaleLowerCase('vi')}`}
        placeholder="Tìm theo mã hoặc tên" value={search} onChange={event => setSearch(event.target.value)} />
      {department && <>
        <SelectText aria-label="Pháp nhân của phòng ban" className={searchClass + ' sm:w-64'} value={company} onChange={setCompany}>
          <option value="">Tất cả pháp nhân</option>{companies.map(name => <option key={name} value={name}>{name}</option>)}
        </SelectText>
        <SelectText aria-label="Trạng thái phòng ban" className={searchClass} value={status} onChange={setStatus}>
          <option value="">Tất cả trạng thái</option><option value="HOAT_DONG">Hoạt động</option><option value="NGUNG_HOAT_DONG">Ngừng hoạt động</option>
        </SelectText>
      </>}
    </div>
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
        <DetailField label="Trạng thái" badge={<span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${detail.status === 'HOAT_DONG' ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'}`}>{statusText(detail.status)}</span>} />
      </DetailSection>}
    </Modal>
  </>;
}

export function EmployeeHrmSync({ onSynced }: { onSynced: () => void }) {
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
    <Button variant="outline" onClick={() => void preview()} className="min-h-11"><RefreshCw size={16} aria-hidden="true" /> Đồng bộ HRM</Button>
    {message && <span role="status" className="self-center text-sm text-emerald-800">{message}</span>}
    <Modal isOpen={open} onClose={() => { if (!busy) setOpen(false); }} title="Xem trước đồng bộ HRM" size="xl" closeLabel="Đóng"
      footer={<>
        <Button variant="outline" disabled={!!busy} onClick={() => setOpen(false)}>Đóng</Button>
        {!result && error && <Button disabled={!!busy} onClick={() => void preview()}>Xem trước lại</Button>}
        {changes > 0 && <Button disabled={!!busy} onClick={() => void apply()}>{busy === 'apply' ? 'Đang đồng bộ…' : 'Xác nhận đồng bộ'}</Button>}
      </>}>
      {busy === 'preview' && <p role="status" className="text-sm text-slate-600">Đang đọc hồ sơ từ HRM và đối chiếu với Fleet…</p>}
      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {result && <div className="space-y-4">
        <p className="text-sm text-slate-700">
          Tìm thấy {result.matched.toLocaleString('vi')} nhân sự Việt Nam trong phạm vi Quản lý nghỉ phép.
          {' '}Bỏ qua {result.excludedNationality.toLocaleString('vi')} hồ sơ có quốc tịch khác hoặc thiếu quốc tịch.
        </p>
        <div className="overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[27rem] text-left text-sm">
            <thead className="bg-slate-50"><tr>{['Danh mục', 'Tạo mới', 'Bổ sung', 'Giữ nguyên', 'Cần đối chiếu'].map(label => <th key={label} scope="col" className="px-3 py-2">{label}</th>)}</tr></thead>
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
