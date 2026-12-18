import { SelectText } from '../../components/common/SelectText';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, Network, UsersRound } from 'lucide-react';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { TableRowActions } from '../../components/common/TableRowActions';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { apiService } from '../../api/client';
import { driverManagementApi, DriverManagementUnit } from '../../api/driverManagementApi';
import { catalogsApi } from '../../api/catalogsApi';
import { EmployeeDirectory, employeeHrmApi } from '../../api/employeeHrmApi';
import { apiErrorMessage } from '../../api/apiError';
import { CatalogItem } from '../../data/catalogData';
import { useAppStore } from '../../store/useAppStore';
import { isCatalogAdmin } from '../../config/fleetCatalogs';
import { POSITION_OPTIONS, isEmployeeDriver, eligibleUnitPersonnel, hasTeamLeaderTitle } from '../../config/employeeActors';
import { EmployeeHrmSync, OrganizationDirectoryPanel } from './EmployeeDirectoryPanels';
export { POSITION_OPTIONS, isEmployeeDriver } from '../../config/employeeActors';

const TEAM_LEADER_FILTER = 'team-leader';
const tabs = [
  { id: 'companies', label: 'Pháp nhân', Icon: Building2 },
  { id: 'departments', label: 'Phòng ban', Icon: Network },
  { id: 'employees', label: 'Nhân sự', Icon: UsersRound },
] as const;
const emptyDirectory: EmployeeDirectory = { companies: [], departments: [], links: [] };

export interface EmployeeRecord {
  id: number; empCode: string; fullName: string; position?: string | null;
  team?: string | null; enterprise?: string | null; complex?: string | null; businessUnit?: string | null;
  status: string; phone?: string | null; email?: string | null; idCardNumber?: string | null;
  licenseClass?: string | null; licenseNumber?: string | null; licenseExpiryDate?: string | null;
  isTeamLeader?: boolean; createdAt?: string; updatedAt?: string;
  joinedDate?: string | null; companyName?: string; departmentName?: string;
  username?: string | null;
  accounts?: { id: number; application: string; username: string; isActive: boolean }[];
}

const STATUSES = ['Đang làm việc', 'Tạm nghỉ / Đang nghỉ phép', 'Đã nghỉ việc'];
const isTeamLeader = (row: EmployeeRecord) => row.isTeamLeader === true || hasTeamLeaderTitle(row.position);
const matchesPosition = (row: EmployeeRecord, filter: string) => {
  if (filter === TEAM_LEADER_FILTER) return isTeamLeader(row);
  if (filter === 'Tài xế') return isEmployeeDriver(row.position);
  return !filter || row.position === filter;
};
const normalize = (value: string = '') => value.normalize('NFC').trim().toLocaleLowerCase('vi-VN');
const employeeScopes = (row: EmployeeRecord, units: DriverManagementUnit[]) => {
  const assigned = units.filter(unit => unit.responsibleEmployeeId === row.id);
  if (assigned.length) return assigned;
  const scoped = units.filter(unit => !row.complex || unit.complexCode === row.complex);
  for (const value of [row.team, row.enterprise, row.businessUnit]) {
    const names = (value || '').split(' · ').map(normalize);
    const matches = scoped.filter(unit => names.includes(normalize(unit.name)));
    if (matches.length) return matches;
  }
  return [];
};
const activeStatus = (value: string) => ['Đang làm việc', 'Hoạt động'].includes(value);
const inputClass = 'mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-800 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 sm:text-sm';
const editConflictMessage = (error: { response?: { status?: number; data?: { message?: string } } }) =>
  error.response?.status === 409
    ? 'Hồ sơ đã thay đổi. Giữ lại nội dung cần sửa, đóng biểu mẫu rồi dùng Làm mới trước khi mở lại.'
    : error.response?.data?.message || 'Không lưu được hồ sơ nhân viên. Kiểm tra mã trùng và thử lại.';
const EMPTY_FORM = { empCode: '', fullName: '', position: '', complexCode: '', unitId: '', status: 'Đang làm việc',
  phone: '', email: '', idCardNumber: '', licenseNumber: '', licenseExpiryDate: '', isTeamLeader: false };

export const EmployeesManagementPage: React.FC = () => {
  const user = useAppStore(state => state.currentUser);
  const canEdit = isCatalogAdmin(user) && user?.application !== 'UNIT_DISPATCH';
  const canDelete = canEdit;
  const [tab, setTab] = useState<typeof tabs[number]['id']>('employees');
  const [directory, setDirectory] = useState(emptyDirectory);
  const [directoryLoading, setDirectoryLoading] = useState(true);
  const [directoryError, setDirectoryError] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [units, setUnits] = useState<DriverManagementUnit[]>([]);
  const [complexes, setComplexes] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [unitError, setUnitError] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [unitFilter, setUnitFilter] = useState('');
  const [positionFilter, setPositionFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [complexFilter, setComplexFilter] = useState('');
  const [emailFilter, setEmailFilter] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [form, setForm] = useState<typeof EMPTY_FORM | null>(null);
  const [editing, setEditing] = useState<EmployeeRecord | null>(null);
  const [detail, setDetail] = useState<EmployeeRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [editConflict, setEditConflict] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const data = await apiService.getEmployees(); setEmployees(Array.isArray(data) ? data : []); }
    catch { setError('Không tải được danh sách nhân viên. Kiểm tra quyền truy cập hoặc làm mới trang.'); }
    finally { setLoading(false); }
  }, []);
  const loadUnits = useCallback(async () => {
    setUnitError('');
    try {
      const [unitData, complexData] = await Promise.all([driverManagementApi.getUnits(), catalogsApi.getCatalogs('COMPLEX')]);
      setUnits(unitData); setComplexes(complexData);
      if (!complexData.length) setUnitError('Không tải được danh mục Khu liên hợp. Làm mới trang để thử lại.');
    }
    catch { setUnitError('Không tải được cơ cấu đơn vị. Làm mới trang để thử lại.'); }
  }, []);
  const loadDirectory = useCallback(async () => {
    setDirectoryLoading(true); setDirectoryError('');
    try { setDirectory(await employeeHrmApi.directory()); }
    catch (cause) { setDirectoryError(apiErrorMessage(cause)); }
    finally { setDirectoryLoading(false); }
  }, []);
  const loadPersonnel = useCallback(() => { void load(); void loadDirectory(); }, [load, loadDirectory]);
  useEffect(() => {
    loadPersonnel(); void loadUnits();
    const refresh = () => { loadPersonnel(); void loadUnits(); };
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, [loadPersonnel, loadUnits]);

  const employeeUnit = (row: EmployeeRecord) => employeeScopes(row, units).map(unit => unit.name).join(' · ');
  const organization = useMemo(() => ({
    links: new Map(directory.links.map(row => [row.employeeId, row])),
    companies: new Map(directory.companies.map(row => [row.id, row.name])),
    departments: new Map(directory.departments.map(row => [row.id, row.name])),
  }), [directory]);
  const organizationNames = (id: number) => {
    const link = organization.links.get(id);
    return { companyName: organization.companies.get(link?.companyId ?? '') || '—',
      departmentName: organization.departments.get(link?.departmentId ?? '') || '—' };
  };
  const unitNames = [...new Set(units.filter(unit => unit.status === 'ACTIVE' && (!complexFilter || unit.complexCode === complexFilter)).map(unit => unit.name))].sort((a, b) => a.localeCompare(b, 'vi'));
  const positions = useMemo(() => {
    const extra = employees.flatMap(row => row.position && !POSITION_OPTIONS.includes(row.position) ? [row.position] : []);
    return [...POSITION_OPTIONS, ...[...new Set(extra)].sort((a, b) => a.localeCompare(b, 'vi'))];
  }, [employees]);
  const filtered = useMemo(() => employees.filter(row =>
    (!search.trim() || [row.empCode, row.fullName, row.phone, row.email, row.idCardNumber, row.licenseNumber].some(value => normalize(value || '').includes(normalize(search))))
    && (!unitFilter || employeeScopes(row, units).some(unit => unit.name === unitFilter))
    && (!companyFilter || String(organization.links.get(row.id)?.companyId) === companyFilter)
    && (!departmentFilter || organization.links.get(row.id)?.departmentId === departmentFilter)
    && matchesPosition(row, positionFilter)
    && (!statusFilter || (statusFilter === STATUSES[0] ? activeStatus(row.status) : row.status === statusFilter))
    && (!complexFilter || row.complex === complexFilter)
    && (!emailFilter.trim() || normalize(row.email || '').includes(normalize(emailFilter)))
    && (!accountFilter || (accountFilter === 'NO_ACCOUNT'
      ? !row.accounts?.length && !row.username?.trim()
      : row.accounts?.some(account => account.application === accountFilter)))
  ), [employees, units, search, unitFilter, positionFilter, statusFilter, complexFilter, emailFilter, accountFilter, organization, companyFilter, departmentFilter]);
  const reset = () => { setSearch(''); setUnitFilter(''); setPositionFilter(''); setStatusFilter(''); setComplexFilter(''); setEmailFilter(''); setAccountFilter(''); setCompanyFilter(''); setDepartmentFilter(''); };

  const open = (row?: EmployeeRecord) => {
    if (!canEdit) return;
    if (row) row = employees.find(employee => employee.id === row!.id) || row;
    const matches = row ? employeeScopes(row, units) : [];
    setEditing(row || null); setError(''); setEditConflict(false);
    setForm(row ? { empCode: row.empCode, fullName: row.fullName, position: row.position || '',
      complexCode: row.complex || (matches.length === 1 ? matches[0].complexCode : ''),
      unitId: matches.length === 1 ? String(matches[0].id) : 'CURRENT', status: row.status,
      phone: row.phone || '', email: row.email || '', idCardNumber: row.idCardNumber || '',
      licenseNumber: row.licenseNumber || '', licenseExpiryDate: row.licenseExpiryDate?.slice(0, 10) || '', isTeamLeader: row.isTeamLeader === true } : { ...EMPTY_FORM });
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form || !canEdit || saving || editConflict) return;
    const selected = units.find(unit => String(unit.id) === form.unitId);
    const unchangedUnit = !!editing && (form.unitId === 'CURRENT' && form.complexCode === (editing.complex || '') || normalize(selected?.name) === normalize(employeeUnit(editing)) && selected?.complexCode === editing.complex && form.complexCode === editing.complex);
    if (!form.empCode.trim() || !form.fullName.trim()) { setError('Vui lòng nhập mã nhân viên và họ tên.'); return; }
    if (!form.position || (!POSITION_OPTIONS.includes(form.position) && form.position !== editing?.position)) { setError('Chọn chức danh nhân viên.'); return; }
    if (!unchangedUnit && (!form.complexCode || !complexes.some(item => item.code === form.complexCode && item.status === 'HOAT_DONG'))) { setError('Chọn Khu liên hợp đang hoạt động trước khi chọn đơn vị.'); return; }
    if (!unchangedUnit && (!selected || selected.status !== 'ACTIVE' || selected.complexCode !== form.complexCode)) { setError('Chọn đơn vị đang hoạt động thuộc Khu liên hợp đã chọn.'); return; }
    const driver = isEmployeeDriver(form.position);
    const licenseChanged = form.licenseNumber !== (editing?.licenseNumber || '') || form.licenseExpiryDate !== (editing?.licenseExpiryDate?.slice(0, 10) || '');
    if (driver && (!form.licenseNumber.trim() || !form.licenseExpiryDate) && (!editing || licenseChanged || !isEmployeeDriver(editing.position))) {
      setError('Tài xế cần có số GPLX và hạn GPLX.'); return;
    }
    const assignManager = eligibleUnitPersonnel(form) && activeStatus(form.status);
    if (assignManager && selected && selected.responsibleEmployeeId && selected.responsibleEmployeeId !== editing?.id) { setError('Phạm vi đã có người phụ trách. Dùng Thay thế nhân sự trong Cơ cấu đơn vị.'); return; }
    if (assignManager && selected && !selected.depots?.some(link => link.depot.active)) { setError('Phạm vi chưa có bãi giữ xe. Gắn bãi tại Cơ cấu đơn vị trước.'); return; }
    if (assignManager && !selected && !employeeScopes(editing || { id: -1 } as EmployeeRecord, units).some(unit => unit.responsibleEmployeeId === editing?.id)) { setError('Chọn phạm vi đã có bãi giữ xe cho nhân sự phụ trách.'); return; }
    const profile = { isTeamLeader: form.isTeamLeader, empCode: form.empCode.trim(), fullName: form.fullName.trim(), position: form.position,
      status: form.status, phone: form.phone.trim(), email: form.email.trim(), idCardNumber: form.idCardNumber.trim() };
    const payload = {
      ...(editing ? {
        ...Object.fromEntries(Object.entries(profile).filter(([key, value]) => {
          const old = editing[key as keyof typeof profile];
          return value !== (typeof value === 'boolean' ? old === true : typeof old === 'string' ? old.trim() : '');
        })),
        expectedUpdatedAt: editing.updatedAt,
      } : profile),
      ...(!unchangedUnit && selected ? { team: selected.name, complex: selected.complexCode,
        enterprise: selected.parent?.name || units.find(unit => unit.id === selected.parentId)?.name || selected.name } : {}),
      ...(assignManager && selected && (!unchangedUnit || selected.responsibleEmployeeId !== editing?.id) ? { managementUnitId: selected.id } : {}),
      ...(driver && (!editing || licenseChanged) ? { licenseNumber: form.licenseNumber.trim(), licenseExpiryDate: form.licenseExpiryDate } : {}) };
    setSaving(true); setError('');
    try {
      if (editing && Object.keys(payload).some(key => key !== 'expectedUpdatedAt')) await apiService.updateEmployee(editing.id, payload);
      if (!editing) await apiService.createEmployee(payload);
      setForm(null); setEditing(null); await Promise.all([load(), loadUnits(), loadDirectory()]);
    } catch (err: any) {
      if (err.response?.status === 409 && editing) setEditConflict(true);
      setError(editConflictMessage(err));
    }
    finally { setSaving(false); }
  };
  const remove = async (row: EmployeeRecord) => {
    if (!canDelete || !window.confirm('Xóa hồ sơ nhân viên "' + row.fullName + '"?')) return;
    try { await apiService.deleteEmployee(row.id); loadPersonnel(); }
    catch { setError('Không xóa được hồ sơ nhân viên.'); }
  };
  const columns: Column<EmployeeRecord>[] = [
    { key: 'empCode', title: 'Mã NV & Họ tên', sortable: true, render: row => <div><b>{row.fullName}</b><div className="mt-1 font-mono text-xs text-slate-500">{row.empCode}</div></div> },
    { key: 'position', title: 'Chức danh', sortable: true, render: row => <div>{row.position || 'Chưa bổ sung'}{row.isTeamLeader && !hasTeamLeaderTitle(row.position) && <small className="block font-semibold text-emerald-800">Đội trưởng quản lý</small>}</div> },
    { key: 'companyName', title: 'Pháp nhân', sortable: true },
    { key: 'departmentName', title: 'Phòng ban', sortable: true },
    { key: 'team', title: 'Đơn vị', sortable: true, render: row => row.team || 'Chưa gắn phạm vi phụ trách' },
    { key: 'phone', title: 'SĐT', render: row => row.phone || '—' },
    { key: 'email', title: 'Email', render: row => row.email || '—' },
    { key: 'idCardNumber', title: 'CCCD', render: row => row.idCardNumber || '—' },
    { key: 'licenseNumber', title: 'GPLX', render: row => isEmployeeDriver(row.position) ? row.licenseNumber || 'Chưa bổ sung' : '—' },
    { key: 'licenseExpiryDate', title: 'Hạn GPLX', render: row => isEmployeeDriver(row.position) ? row.licenseExpiryDate?.slice(0, 10) || 'Chưa bổ sung' : '—' },
    { key: 'status', title: 'Trạng thái', sortable: true, render: row => <span className={'inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ' + (activeStatus(row.status) ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-slate-100 text-slate-600')}>{row.status || 'Chưa xác định'}</span> },
    { key: 'user', title: 'User', align: 'center', width: '70px', render: row => <AuditUserPopover createdDate={row.createdAt || '—'} updatedDate={row.updatedAt || '—'} createdUser="—" updatedUser="—" /> },
    { key: 'actions', title: 'Tác vụ', align: 'center', width: '110px', render: row => <TableRowActions
      onView={() => setDetail(employees.find(employee => employee.id === row.id) || row)} onEdit={canEdit ? () => open(row) : undefined} onDelete={canDelete ? () => void remove(row) : undefined}
      disabledEdit={!canEdit} disabledDelete={!canDelete} viewTitle="Xem hồ sơ" editTitle="Sửa thông tin" deleteTitle="Xóa nhân viên" /> },
  ];
  const displayDetails: Array<[string, string]> = detail ? [['Họ tên', detail.fullName], ['Mã nhân viên', detail.empCode],
    ['Pháp nhân', organizationNames(detail.id).companyName], ['Phòng ban', organizationNames(detail.id).departmentName],
    ['Ngày vào làm', detail.joinedDate || '—'],
    ['Chức danh', detail.position || '—'], ['Là đội trưởng quản lý', isTeamLeader(detail) ? 'Có' : 'Không'], ['Khu liên hợp', complexes.find(item => item.code === detail.complex)?.name || detail.complex || '—'], ['Đơn vị phụ trách', employeeUnit(detail) || 'Chưa gắn phạm vi phụ trách'], ['Trạng thái', detail.status],
    ['SĐT', detail.phone || '—'], ['Email', detail.email || '—'], ['CCCD', detail.idCardNumber || '—'],
    ...(isEmployeeDriver(detail.position) ? [['GPLX', detail.licenseNumber || 'Chưa bổ sung'],
      ['Hạn GPLX', detail.licenseExpiryDate?.slice(0, 10) || 'Chưa bổ sung']] as Array<[string, string]> : [])] : [];
  return <div className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-2 sm:px-4">
      <h1 className="sr-only">Quản lý nhân viên</h1>
      <nav aria-label="Danh mục nhân sự" className="flex min-w-0 flex-wrap gap-1">
        {tabs.map(({ id, label, Icon }) => <button key={id} type="button" aria-pressed={tab === id}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2.5 text-sm font-semibold sm:gap-2 sm:px-4 ${tab === id ? 'bg-emerald-800 text-white' : 'text-slate-700 hover:bg-emerald-50'}`}
          onClick={() => setTab(id)}><Icon size={16} aria-hidden="true" />{label}</button>)}
      </nav>
      {canEdit && <EmployeeHrmSync onSynced={loadPersonnel} />}
    </header>
    {directoryError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{directoryError}</p>}
    {tab !== 'employees' && <OrganizationDirectoryPanel key={tab} kind={tab} rows={directory[tab]} loading={directoryLoading} showExport={canEdit} />}
    {tab === 'employees' && <>
    {error && !form && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {unitError && !form && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{unitError}</p>}
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="mobile-search-row flex flex-wrap items-end justify-end gap-2">
        <input aria-label="Tìm nhân viên" placeholder="Tìm tên, mã nhân viên, SĐT, email, CCCD, GPLX..." value={search} onChange={e => setSearch(e.target.value)} className={`${inputClass} !mt-0 min-w-0 flex-[1_1_9rem] sm:basis-52`} />
        <Button variant="outline" size="sm" className="advanced-filter-toggle h-11 shrink-0 whitespace-nowrap" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>Bộ lọc nâng cao</Button>
        {(search || unitFilter || positionFilter || statusFilter || complexFilter || emailFilter || accountFilter || companyFilter || departmentFilter) && <Button variant="outline" onClick={reset}>Đặt lại</Button>}
      </div>
      {advanced && <div className="advanced-filter-grid gap-3">
        <label className="text-sm font-medium">Pháp nhân<SelectText aria-label="Lọc pháp nhân nhân viên" className={inputClass} value={companyFilter} onChange={setCompanyFilter}>
          <option value="">Tất cả pháp nhân</option>{directory.companies.map(row => <option key={row.id} value={String(row.id)}>{row.name}</option>)}
        </SelectText></label>
        <label className="text-sm font-medium">Phòng ban<SelectText aria-label="Lọc phòng ban nhân viên" className={inputClass} value={departmentFilter} onChange={setDepartmentFilter}>
          <option value="">Tất cả phòng ban</option>{directory.departments.map(row => <option key={row.id} value={String(row.id)}>{row.name}</option>)}
        </SelectText></label>
        <label className="text-sm font-medium">Khu liên hợp<SelectText aria-label="Lọc KLH nhân viên" className={inputClass} value={complexFilter} onChange={value => { setComplexFilter(value); setUnitFilter(''); }}>
          <option value="">Tất cả KLH</option>
          {complexes.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
        </SelectText></label>
        <label className="text-sm font-medium">Đơn vị công tác<SelectText aria-label="Đơn vị công tác" className={inputClass} value={unitFilter} onChange={value => setUnitFilter(value)}><option value="">Tất cả đơn vị</option>{unitNames.map(name => <option key={name} value={name}>{name}</option>)}</SelectText></label>
        <label className="text-sm font-medium">Vai trò & Chức danh
          <SelectText aria-label="Vai trò & Chức danh" className={inputClass} value={positionFilter} onChange={setPositionFilter}>
            <option value="">Tất cả chức danh</option>
            {positions.map(title => <option key={title} value={title}>{title === 'Tài xế' ? 'Tài xế (tất cả)' : title}</option>)}
            <option value={TEAM_LEADER_FILTER}>Đội trưởng quản lý</option>
          </SelectText>
        </label>
        <label className="text-sm font-medium">Trạng thái<SelectText aria-label="Lọc trạng thái" className={inputClass} value={statusFilter} onChange={value => setStatusFilter(value)}><option value="">Tất cả trạng thái</option>{STATUSES.map(name => <option key={name}>{name}</option>)}</SelectText></label>
        <label className="text-sm font-medium">Email<input aria-label="Tìm email nhân viên" type="search" className={inputClass} value={emailFilter} onChange={event => setEmailFilter(event.target.value)} placeholder="Nhập email cần tìm..." /></label>
        <label className="text-sm font-medium">Tài khoản<SelectText aria-label="Lọc tài khoản nhân viên" className={inputClass} value={accountFilter} onChange={setAccountFilter}>
          <option value="">Tất cả tài khoản</option><option value="FLEET">Có tài khoản Fleet</option><option value="UNIT_DISPATCH">Có tài khoản Điều phối</option><option value="NO_ACCOUNT">Chưa có tài khoản</option>
        </SelectText></label>
      </div>}
    {canEdit && <div className="mt-3 flex flex-wrap justify-end gap-2"><Button onClick={() => open()}>Thêm mới nhân viên</Button></div>}
      </section>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <p className="border-b p-4 text-sm font-semibold">Danh sách nhân viên · {filtered.length} nhân viên</p>
      <DataTable columns={columns} primaryColumns={['empCode', 'position', 'companyName', 'departmentName', 'team']}
        data={filtered.map(row => ({ ...row, ...organizationNames(row.id), team: employeeUnit(row) }))} isLoading={loading} showSearch={false}
        showExport={canEdit} useGlobalFilters={false} />
    </section>
    </>}
    <Modal isOpen={!!detail} onClose={() => setDetail(null)} title="Hồ sơ nhân viên" size="lg" closeLabel="Đóng"
      footer={<Button variant="outline" onClick={() => setDetail(null)}>Đóng</Button>}>
      <DetailSection title="Thông tin nhân viên" columns={2}>{displayDetails.map(([name, value]) => <DetailField key={name} label={name} value={value} />)}</DetailSection>
    </Modal>
    <Modal isOpen={!!form} onClose={() => { if (!saving) setForm(null); }} title={editing ? 'Sửa nhân viên' : 'Thêm nhân viên'} size="lg" closeLabel="Đóng"
      footer={<><Button variant="outline" disabled={saving} onClick={() => setForm(null)}>Hủy bỏ</Button><Button type="submit" form="employee-form" disabled={saving || !canEdit || editConflict}>{saving ? 'Đang lưu...' : 'Lưu nhân viên'}</Button></>}>
      {form && <form id="employee-form" onSubmit={save} className="space-y-4">
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {unitError && <p role="alert" className="text-sm text-rose-700">{unitError}</p>}
        <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">Họ tên<input aria-label="Họ tên" required maxLength={191} value={form.fullName} onChange={e => setForm({ ...form, fullName: e.target.value })} className={inputClass} /></label>
          <label className="text-sm font-medium">Mã nhân viên<input aria-label="Mã nhân viên" required maxLength={191} value={form.empCode} onChange={e => setForm({ ...form, empCode: e.target.value })} className={inputClass} /></label>
          <label className="text-sm font-medium">Chức danh<SelectText aria-label="Chức danh nhân viên" required value={form.position} onChange={value => setForm({ ...form, position: value })} className={inputClass}>
            <option value="">Chọn chức danh</option>{editing?.position && !POSITION_OPTIONS.includes(editing.position) && <option value={editing.position}>{editing.position} (đang lưu)</option>}{POSITION_OPTIONS.map(title => <option key={title} value={title}>{title}</option>)}
          </SelectText></label>
          <label className="text-sm font-medium">Khu liên hợp<SelectText aria-label="Khu liên hợp nhân viên" required value={form.complexCode} onChange={value => setForm({ ...form, complexCode: value, unitId: '' })} className={inputClass}>
            <option value="">Chọn Khu liên hợp</option>{editing?.complex && !complexes.some(item => item.code === editing.complex) && <option value={editing.complex}>{editing.complex} (đang lưu)</option>}
            {complexes.filter(item => item.status === 'HOAT_DONG' || item.code === editing?.complex).map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
          </SelectText></label>
          <label className="text-sm font-medium">Đơn vị phụ trách<SelectText aria-label="Đơn vị nhân viên" required disabled={!form.complexCode} value={form.unitId} onChange={value => setForm({ ...form, unitId: value })} className={inputClass + ' disabled:bg-slate-100'}>
            <option value="">{form.complexCode ? 'Chọn đơn vị phụ trách' : 'Chọn Khu liên hợp trước'}</option>{editing && form.unitId === 'CURRENT' && form.complexCode === (editing.complex || '') && <option value="CURRENT">{employeeUnit(editing) || 'Chưa có đơn vị'} (đang lưu)</option>}
            {units.filter(unit => unit.complexCode === form.complexCode && (unit.status === 'ACTIVE' || String(unit.id) === form.unitId)).map(unit => <option key={unit.id} value={unit.id}>{unit.name}{eligibleUnitPersonnel(form) && !unit.depots?.some(link => link.depot.active) ? ' · Chưa có bãi' : ''}</option>)}
          </SelectText></label>
          {eligibleUnitPersonnel(form) && <p className="sm:col-span-2 text-sm text-slate-600">Lưu sẽ gán phạm vi đã chọn. Bãi giữ xe vẫn thuộc đơn vị.</p>}
          <label className="text-sm font-medium">Trạng thái<SelectText aria-label="Trạng thái nhân viên" value={form.status} onChange={value => setForm({ ...form, status: value })} className={inputClass}>
            {!STATUSES.includes(form.status) && <option value={form.status}>{form.status}</option>}{STATUSES.map(name => <option key={name}>{name}</option>)}
          </SelectText></label>
          <label className="text-sm font-medium">SĐT<input aria-label="SĐT" type="tel" maxLength={40} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} className={inputClass} /></label>
          <label className="text-sm font-medium">Email<input aria-label="Email" type="email" maxLength={191} value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} className={inputClass} /></label>
          <label className="text-sm font-medium">CCCD<input aria-label="CCCD" maxLength={40} value={form.idCardNumber} onChange={e => setForm({ ...form, idCardNumber: e.target.value })} className={inputClass} /></label>
          <label className="flex min-h-11 items-center gap-3 rounded-xl border p-3 text-sm font-semibold sm:col-span-2"><input aria-label="Là đội trưởng quản lý" type="checkbox" checked={hasTeamLeaderTitle(form.position) || form.isTeamLeader} disabled={hasTeamLeaderTitle(form.position)} onChange={e => setForm({ ...form, isTeamLeader: e.target.checked })} className="h-5 w-5 accent-emerald-700" />Là đội trưởng quản lý</label>
          {isEmployeeDriver(form.position) && <>
            <label className="text-sm font-medium">GPLX<input aria-label="GPLX" required={!editing || !isEmployeeDriver(editing.position)} maxLength={191} value={form.licenseNumber} onChange={e => setForm({ ...form, licenseNumber: e.target.value })} className={inputClass} /></label>
            <label className="text-sm font-medium">Hạn GPLX<input aria-label="Hạn GPLX" type="date" required={!editing || !isEmployeeDriver(editing.position)} value={form.licenseExpiryDate} onChange={e => setForm({ ...form, licenseExpiryDate: e.target.value })} className={inputClass} /></label>
          </>}
        </fieldset>
      </form>}
    </Modal>
  </div>;
};

export default EmployeesManagementPage;
