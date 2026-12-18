import { SelectText } from '../../components/common/SelectText';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Briefcase, Building2, Network, UsersRound } from 'lucide-react';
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
import { POSITION_OPTIONS, SOFTWARE_ROLE_OPTIONS, employeeSoftwareRole, softwareRoleLabel, isEmployeeDriver, isEmployeeTeamLeader, eligibleUnitPersonnel } from '../../config/employeeActors';
import { canUsePath, canUseScreen, usePermissions } from '../../store/usePermissions';
import { DirectoryStatusSwitch, EmployeeHrmSync, EmployeeTitlePanel, OrganizationDirectoryPanel } from './EmployeeDirectoryPanels';
export { POSITION_OPTIONS, isEmployeeDriver } from '../../config/employeeActors';

const TEAM_LEADER_FILTER = 'team-leader';
const tabs = [
  { id: 'companies', label: 'Pháp nhân', Icon: Building2 },
  { id: 'departments', label: 'Phòng ban', Icon: Network },
  { id: 'titles', label: 'Chức danh', Icon: Briefcase },
  { id: 'employees', label: 'Nhân sự', Icon: UsersRound },
] as const;
const emptyDirectory: EmployeeDirectory = { companies: [], departments: [], links: [] };

export interface EmployeeRecord {
  id: number; empCode: string; fullName: string; position?: string | null; softwareRole?: string; isFleetDriver?: boolean;
  farm?: string | null; healthCheckExpiryDate?: string | null;
  team?: string | null; enterprise?: string | null; complex?: string | null; businessUnit?: string | null;
  status: string; phone?: string | null; email?: string | null; idCardNumber?: string | null;
  licenseClass?: string | null; licenseNumber?: string | null; licenseExpiryDate?: string | null;
  isTeamLeader?: boolean; createdAt?: string; updatedAt?: string;
  joinedDate?: string | null; companyName?: string; departmentName?: string;
  hrmSourceId?: string | null; hrmLastSyncedAt?: string | null; hrmSourceStatus?: string | null;
  username?: string | null;
  accounts?: { id: number; application: string; username: string; isActive: boolean }[];
}

const STATUSES = ['Đang làm việc', 'Tạm nghỉ / Đang nghỉ phép', 'Đã nghỉ việc'];
const matchesPosition = (row: EmployeeRecord, filter: string) => {
  if (filter === TEAM_LEADER_FILTER) return isEmployeeTeamLeader(row);
  if (filter === 'Tài xế') return isEmployeeDriver(row);
  return !filter || row.position === filter;
};
const normalize = (value: string = '') => value.normalize('NFC').trim().toLocaleLowerCase('vi-VN');
const employeeScopes = (row: EmployeeRecord, units: DriverManagementUnit[]) => {
  const scoped = units.filter(unit => !row.complex || unit.complexCode === row.complex);
  for (const value of [row.team, row.enterprise, row.businessUnit]) {
    const names = (value || '').split(' · ').map(normalize);
    const matches = scoped.filter(unit => names.includes(normalize(unit.name)));
    if (matches.length) return matches;
  }
  return [];
};
const activeStatus = (value: string) => ['Đang làm việc', 'Hoạt động'].includes(value);
const hasEmployeeAccount = (row: EmployeeRecord) => Boolean(row.accounts?.length || row.username?.trim());
const inputClass = 'mt-1 min-h-11 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-800 outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 sm:text-sm';
const editConflictMessage = (error: { response?: { status?: number; data?: { message?: string } } }) =>
  error.response?.status === 409
    ? 'Hồ sơ đã thay đổi. Giữ lại nội dung cần sửa, đóng biểu mẫu rồi dùng Làm mới trước khi mở lại.'
    : error.response?.data?.message || 'Không lưu được hồ sơ nhân viên. Kiểm tra mã trùng và thử lại.';
const EMPTY_FORM = { empCode: '', fullName: '', position: '', softwareRole: 'EMPLOYEE', complexCode: '', unitId: '', status: 'Đang làm việc',
  phone: '', email: '', idCardNumber: '', licenseNumber: '', licenseExpiryDate: '' };

export const EmployeesManagementPage: React.FC = () => {
  const [params] = useSearchParams();
  const openedEmployee = useRef('');
  const user = useAppStore(state => state.currentUser);
  const access = usePermissions(s => s.access);
  const allowed = (action: string) => user?.application !== 'UNIT_DISPATCH' &&
    (isCatalogAdmin(user) || !!access?.groupId && canUseScreen('employeeHrmSync', action));
  const canCreate = allowed('create');
  const canEdit = allowed('edit');
  const canDelete = allowed('delete');
  const [tab, setTab] = useState<typeof tabs[number]['id']>('employees');
  const [directory, setDirectory] = useState(emptyDirectory);
  const [directoryLoading, setDirectoryLoading] = useState(true);
  const [directoryError, setDirectoryError] = useState('');
  const [companyFilter, setCompanyFilter] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [employees, setEmployees] = useState<EmployeeRecord[]>([]);
  const [units, setUnits] = useState<DriverManagementUnit[]>([]);
  const [complexes, setComplexes] = useState<CatalogItem[]>([]);
  const [enterprises, setEnterprises] = useState<CatalogItem[]>([]);
  const employmentUnits = [...enterprises.map(item => ({ id: item.id, name: item.name, complexCode: item.parentCode || '', status: item.status === 'HOAT_DONG' ? 'ACTIVE' : 'INACTIVE', parentId: null })), ...units];
  const [loading, setLoading] = useState(true);
  const [unitError, setUnitError] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [unitFilter, setUnitFilter] = useState('');
  const [positionFilter, setPositionFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [complexFilter, setComplexFilter] = useState('');
  const [emailFilter, setEmailFilter] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [form, setForm] = useState<typeof EMPTY_FORM | null>(null);
  const [editing, setEditing] = useState<EmployeeRecord | null>(null);
  const [detail, setDetail] = useState<EmployeeRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [changingEmployeeStatus, setChangingEmployeeStatus] = useState(false);
  const [editConflict, setEditConflict] = useState(false);
  const editingRole = editing ? employeeSoftwareRole(editing) : 'EMPLOYEE';
  const formDriverRole = form?.softwareRole === 'DRIVER';
  const driverInForm = !!form && (formDriverRole || (editingRole !== 'DRIVER' && !!editing?.isFleetDriver));

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { const data = await apiService.getEmployees(); setEmployees(Array.isArray(data) ? data : []); }
    catch { setError('Không tải được danh sách nhân viên. Kiểm tra quyền truy cập hoặc làm mới trang.'); }
    finally { setLoading(false); }
  }, []);
  const loadUnits = useCallback(async () => {
    setUnitError('');
    try {
      const [unitData, complexData, enterpriseData] = await Promise.all([driverManagementApi.getUnits(), catalogsApi.getCatalogs('COMPLEX'), catalogsApi.getCatalogs('ENTERPRISE')]);
      setUnits(unitData); setComplexes(complexData);
      setEnterprises(enterpriseData);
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

  const employeeUnit = (row: EmployeeRecord) => row.team || row.enterprise || row.businessUnit || '';
  const organization = useMemo(() => ({
    links: new Map(directory.links.map(row => [row.employeeId, row])),
    companies: new Map(directory.companies.map(row => [row.id, row.name])),
    departments: new Map(directory.departments.map(row => [row.id, row.name])),
    employeeSettings: new Map((directory.employeeSettings || []).map(row => [row.employeeId, row])),
  }), [directory]);
  const organizationNames = (id: number) => {
    const link = organization.links.get(id);
    return { companyName: organization.companies.get(link?.companyId ?? '') || '—',
      departmentName: organization.departments.get(link?.departmentId ?? '') || '—' };
  };
  const unitNames = [...new Set(units.filter(unit => unit.status === 'ACTIVE' && (!complexFilter || unit.complexCode === complexFilter)).map(unit => unit.name))].sort((a, b) => a.localeCompare(b, 'vi'));
  const visibleEmployees = useMemo(() => employees.filter(row => {
    const link = organization.links.get(row.id);
    return link?.positionEnabled !== false && link?.departmentEnabled !== false && link?.companyEnabled !== false;
  }), [employees, organization]);
  const positions = useMemo(() => [...new Set(['Tài xế', ...visibleEmployees.flatMap(row => row.position ? [row.position] : [])])].sort((a, b) => a.localeCompare(b, 'vi')), [visibleEmployees]);
  const filtered = useMemo(() => visibleEmployees.filter(row =>
    (!search.trim() || [row.empCode, row.fullName, row.phone, row.email, row.idCardNumber, row.licenseNumber].some(value => normalize(value || '').includes(normalize(search))))
    && (!unitFilter || employeeScopes(row, units).some(unit => unit.name === unitFilter))
    && (!companyFilter || String(organization.links.get(row.id)?.companyId) === companyFilter)
    && (!departmentFilter || organization.links.get(row.id)?.departmentId === departmentFilter)
    && (!roleFilter || employeeSoftwareRole(row) === roleFilter) && matchesPosition(row, positionFilter)
    && (!statusFilter || (statusFilter === STATUSES[0] ? activeStatus(row.status) : row.status === statusFilter))
    && (!complexFilter || row.complex === complexFilter)
    && (!emailFilter.trim() || normalize(row.email || '').includes(normalize(emailFilter)))
    && (!accountFilter || hasEmployeeAccount(row) === (accountFilter === 'HAS_ACCOUNT'))
  ), [visibleEmployees, units, search, unitFilter, positionFilter, roleFilter, statusFilter, complexFilter, emailFilter, accountFilter, organization, companyFilter, departmentFilter]);
  const reset = () => { setSearch(''); setUnitFilter(''); setPositionFilter(''); setRoleFilter(''); setStatusFilter(''); setComplexFilter(''); setEmailFilter(''); setAccountFilter(''); setCompanyFilter(''); setDepartmentFilter(''); };

  const open = (row?: EmployeeRecord) => {
    if (row ? !canEdit : !canCreate) return;
    if (row) row = employees.find(employee => employee.id === row!.id) || row;
    const matches = row ? employeeScopes(row, units) : [];
    setEditing(row || null); setError(''); setEditConflict(false);
    setForm(row ? { empCode: row.empCode, fullName: row.fullName, position: row.position || '', softwareRole: employeeSoftwareRole(row),
      complexCode: row.complex || (matches.length === 1 ? matches[0].complexCode : ''),
      unitId: matches.length === 1 ? String(matches[0].id) : 'CURRENT', status: row.status,
      phone: row.phone || '', email: row.email || '', idCardNumber: row.idCardNumber || '',
      licenseNumber: row.licenseNumber || '', licenseExpiryDate: row.licenseExpiryDate?.slice(0, 10) || '' } : { ...EMPTY_FORM });
  };
  useEffect(() => {
    const employeeId = params.get('employeeId');
    if (!employeeId || openedEmployee.current === employeeId || loading) return;
    const employee = employees.find(row => String(row.id) === employeeId);
    if (!employee) return;
    openedEmployee.current = employeeId;
    if (params.get('edit') === '1' && canEdit) open(employee); else setDetail(employee);
  }, [employees, loading, params, canEdit]);
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form || !(editing ? canEdit : canCreate) || saving || editConflict) return;
    const selected = employmentUnits.find(unit => String(unit.id) === form.unitId);
    const unchangedUnit = !!editing && form.complexCode === (editing.complex || '') && (form.unitId === 'CURRENT' || employeeScopes(editing, units).some(unit => String(unit.id) === form.unitId));
    if (!form.empCode.trim() || !form.fullName.trim()) { setError('Vui lòng nhập mã nhân viên và họ tên.'); return; }
    if (!SOFTWARE_ROLE_OPTIONS.some(role => role.code === form.softwareRole)) { setError('Chọn vai trò phần mềm.'); return; }
    if (!unchangedUnit && (!form.complexCode || !complexes.some(item => item.code === form.complexCode && item.status === 'HOAT_DONG'))) { setError('Chọn Khu liên hợp đang hoạt động trước khi chọn đơn vị.'); return; }
    if (!unchangedUnit && (!selected || selected.status !== 'ACTIVE' || selected.complexCode !== form.complexCode)) { setError('Chọn đơn vị đang hoạt động thuộc Khu liên hợp đã chọn.'); return; }
    const licenseChanged = form.licenseNumber !== (editing?.licenseNumber || '') || form.licenseExpiryDate !== (editing?.licenseExpiryDate?.slice(0, 10) || '');
    if (driverInForm && (!form.licenseNumber.trim() || !form.licenseExpiryDate) && (!editing || licenseChanged || !isEmployeeDriver(editing))) {
      setError('Tài xế cần có số GPLX và hạn GPLX.'); return;
    }
    const softwareRole = formDriverRole ? 'EMPLOYEE' : form.softwareRole;
    const staffToDriver = formDriverRole && editingRole.startsWith('A');
    if (staffToDriver) {
      if (!window.confirm('Chuyển sang Tài xế sẽ ngưng tài khoản Fleet dành cho nhân sự và kết thúc các phân công không còn phù hợp. Tiếp tục lưu?')) return;
    } else if (editing && ['A04', 'A05'].includes(editingRole) && (softwareRole !== editingRole || !activeStatus(form.status) || form.complexCode !== editing.complex)
      && !window.confirm('Thay đổi vai trò, KLH hoặc ngưng làm việc sẽ kết thúc các phân công không còn phù hợp và giữ lịch sử. Tiếp tục lưu hồ sơ?')) return;
    const designateDriver = formDriverRole && editingRole !== 'DRIVER';
    const removeDriverDesignation = !formDriverRole && editingRole === 'DRIVER' && editing?.isFleetDriver;
    const profile = { empCode: form.empCode.trim(), fullName: form.fullName.trim(), position: form.position, ...(allowed('roles') && { softwareRole }),
      status: form.status, phone: form.phone.trim(), email: form.email.trim(), idCardNumber: form.idCardNumber.trim() };
    const payload = {
      ...(editing ? {
        ...Object.fromEntries(Object.entries(profile).filter(([key, value]) => {
          const old = key === 'softwareRole' ? editing.softwareRole || 'EMPLOYEE' : editing[key as keyof typeof profile];
          return value !== (typeof old === 'string' ? old.trim() : '');
        })),
        expectedUpdatedAt: editing.updatedAt,
      } : profile),
      ...(allowed('roles') && (designateDriver || removeDriverDesignation) ? { isFleetDriver: designateDriver } : {}),
      ...(!unchangedUnit && selected ? { team: selected.name, complex: selected.complexCode,
        enterprise: units.find(unit => unit.id === selected.parentId)?.name || selected.name } : {}),
      ...(driverInForm && (!editing || licenseChanged) ? { licenseNumber: form.licenseNumber.trim(), licenseExpiryDate: form.licenseExpiryDate } : {}) };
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
    if (!canDelete || row.hrmSourceId || !window.confirm(`Xóa hồ sơ ${row.empCode} · ${row.fullName}?`)) return;
    setError('');
    try { await apiService.deleteEmployee(row.id); loadPersonnel(); }
    catch (cause) { setError(apiErrorMessage(cause)); }
  };
  const changeEmployeeStatus = async (id: number, enabled: boolean) => {
    setChangingEmployeeStatus(true);
    setError('');
    try { await employeeHrmApi.setEmployee(id, enabled); await loadDirectory(); }
    catch (cause) { setError(apiErrorMessage(cause)); }
    finally { setChangingEmployeeStatus(false); }
  };
  const columns: Column<EmployeeRecord>[] = [
    { key: 'empCode', title: 'Mã NV & Họ tên', sortable: true, render: row => <div><b>{row.fullName}</b><div className="mt-1 font-mono text-xs text-slate-500">{row.empCode}</div></div> },
    { key: 'softwareRole', title: 'Vai trò phần mềm', sortable: true, render: row => softwareRoleLabel(employeeSoftwareRole(row)) },
    { key: 'position', title: 'Chức danh HRM', sortable: true, render: row => <div>{row.position || 'Chưa bổ sung'}{isEmployeeTeamLeader(row) && <small className="block font-semibold text-emerald-800">Đội trưởng</small>}</div> },
    { key: 'companyName', title: 'Pháp nhân', sortable: true },
    { key: 'departmentName', title: 'Phòng ban', sortable: true },
    { key: 'team', title: 'Đơn vị', sortable: true, render: row => row.team || 'Chưa gắn phạm vi phụ trách' },
    { key: 'phone', title: 'SĐT', render: row => row.phone || '—' },
    { key: 'email', title: 'Email', render: row => row.email || '—' },
    { key: 'idCardNumber', title: 'CCCD', render: row => row.idCardNumber || '—' },
    { key: 'licenseNumber', title: 'GPLX', render: row => isEmployeeDriver(row) ? row.licenseNumber || 'Chưa bổ sung' : '—' },
    { key: 'licenseExpiryDate', title: 'Hạn GPLX', render: row => isEmployeeDriver(row) ? row.licenseExpiryDate?.slice(0, 10) || 'Chưa bổ sung' : '—' },
    { key: 'status', title: 'Trạng thái', sortable: true, render: row => {
      const enabled = organization.employeeSettings.get(row.id)?.enabled !== false;
      return <div className="flex flex-col items-center">
        {allowed('status') ? <DirectoryStatusSwitch enabled={enabled} label={`Hoạt động nhân sự ${row.fullName}`} disabled={changingEmployeeStatus || directoryLoading}
          onChange={next => void changeEmployeeStatus(row.id, next)} /> : !enabled && <strong className="text-xs text-slate-600">Tắt</strong>}
        <span className={'inline-flex gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ' + (activeStatus(row.status) ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-slate-100 text-slate-600')}>{row.hrmSourceId && <span>HRM</span>}<span>{row.status || 'Chưa xác định'}</span></span>
      </div>;
    } },
    { key: 'user', title: 'User', align: 'center', width: '70px', render: row => {
      const setting = organization.employeeSettings.get(row.id);
      return <AuditUserPopover createdDate={row.createdAt || '—'} updatedDate={setting?.updatedDate || row.updatedAt || '—'} createdUser="—" updatedUser={setting?.updatedUser || '—'} />;
    } },
    { key: 'actions', title: 'Tác vụ', align: 'center', width: '110px', render: row => <TableRowActions
      onView={() => setDetail(employees.find(employee => employee.id === row.id) || row)} onEdit={canEdit ? () => open(row) : undefined} onDelete={canDelete && !row.hrmSourceId ? () => void remove(row) : undefined}
      requireAdminToDelete={false} disabledEdit={!canEdit} disabledDelete={!canDelete} viewTitle="Xem hồ sơ" editTitle="Sửa thông tin" deleteTitle="Xóa nhân viên" /> },
  ];
  const displayDetails: Array<[string, string]> = detail ? [['Họ tên', detail.fullName], ['Mã nhân viên', detail.empCode],
    ['Pháp nhân', organizationNames(detail.id).companyName], ['Phòng ban', organizationNames(detail.id).departmentName],
    ['Ngày vào làm', detail.joinedDate || '—'],
    ['Vai trò phần mềm', softwareRoleLabel(employeeSoftwareRole(detail))], ['Chức danh HRM', detail.position || '—'], ['Đồng bộ HRM gần nhất', detail.hrmLastSyncedAt ? new Date(detail.hrmLastSyncedAt).toLocaleString('vi-VN') : 'Chưa đồng bộ'], ['Là đội trưởng quản lý', isEmployeeTeamLeader(detail) ? 'Có' : 'Không'], ['Khu liên hợp', complexes.find(item => item.code === detail.complex)?.name || detail.complex || '—'], ['Đơn vị phụ trách', employeeUnit(detail) || 'Chưa gắn phạm vi phụ trách'], ['Trạng thái', detail.status],
    ['SĐT', detail.phone || '—'], ['Email', detail.email || '—'], ['CCCD', detail.idCardNumber || '—'],
    ...(isEmployeeDriver(detail) ? [['GPLX', detail.licenseNumber || 'Chưa bổ sung'],
      ['Hạn GPLX', detail.licenseExpiryDate?.slice(0, 10) || 'Chưa bổ sung']] as Array<[string, string]> : [])] : [];
  return <div className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-3 py-2 sm:px-4">
      <h1 className="sr-only">Quản lý nhân viên</h1>
      <nav aria-label="Danh mục nhân sự" className="flex min-w-0 flex-wrap gap-1">
        {tabs.filter(item => item.id !== 'titles' || allowed('titles')).map(({ id, label, Icon }) => <button key={id} type="button" aria-pressed={tab === id}
          className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2.5 text-sm font-semibold sm:gap-2 sm:px-4 ${tab === id ? 'bg-emerald-800 text-white' : 'text-slate-700 hover:bg-emerald-50'}`}
          onClick={() => setTab(id)}><Icon size={16} aria-hidden="true" />{label}</button>)}
      </nav>
      {allowed('sync') && <EmployeeHrmSync lastSyncedAt={directory.lastSyncedAt} onSynced={loadPersonnel} />}
    </header>
    {directoryError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{directoryError}</p>}
    {(tab === 'companies' || tab === 'departments') && <OrganizationDirectoryPanel key={tab} kind={tab} rows={directory[tab]} loading={directoryLoading} showExport={allowed('export')}
      onStatusChange={allowed('status') ? async (row, enabled) => {
        if (tab === 'companies') await employeeHrmApi.setCompany(row.code, enabled);
        else await employeeHrmApi.setDepartment(row.id, enabled);
        await loadDirectory();
      } : undefined} />}
    {tab === 'titles' && allowed('titles') && <EmployeeTitlePanel titles={directory.titles || []} loading={directoryLoading}
      snapshotAt={directory.titleSnapshotAt} onChanged={loadDirectory} />}
    {tab === 'employees' && <>
    {error && !form && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
    {unitError && !form && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{unitError}</p>}
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="mobile-search-row flex flex-wrap items-end justify-end gap-2">
        <input aria-label="Tìm nhân viên" placeholder="Tìm tên, mã nhân viên, SĐT, email, CCCD, GPLX..." value={search} onChange={e => setSearch(e.target.value)} className={`${inputClass} !mt-0 min-w-0 flex-[1_1_9rem] sm:basis-52`} />
        <Button variant="outline" size="sm" className="advanced-filter-toggle h-11 shrink-0 whitespace-nowrap" aria-expanded={advanced} onClick={() => setAdvanced(!advanced)}>Bộ lọc nâng cao</Button>
        {(search || unitFilter || positionFilter || roleFilter || statusFilter || complexFilter || emailFilter || accountFilter || companyFilter || departmentFilter) && <Button variant="outline" onClick={reset}>Đặt lại</Button>}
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
        <label className="text-sm font-medium">Vai trò phần mềm
          <SelectText aria-label="Vai trò phần mềm lọc" className={inputClass} value={roleFilter} onChange={setRoleFilter}><option value="">Tất cả vai trò</option>{SOFTWARE_ROLE_OPTIONS.map(role => <option key={role.code} value={role.code}>{role.title}</option>)}</SelectText></label>
        <label className="text-sm font-medium">Chức danh HRM<SelectText aria-label="Chức danh HRM lọc" className={inputClass} value={positionFilter} onChange={setPositionFilter}>
            <option value="">Tất cả chức danh</option>
            {positions.map(title => <option key={title} value={title}>{title === 'Tài xế' ? 'Tài xế (tất cả)' : title}</option>)}
            <option value={TEAM_LEADER_FILTER}>Tài xế được gán Đội trưởng</option>
          </SelectText>
        </label>
        <label className="text-sm font-medium">Trạng thái<SelectText aria-label="Lọc trạng thái" className={inputClass} value={statusFilter} onChange={value => setStatusFilter(value)}><option value="">Tất cả trạng thái</option>{STATUSES.map(name => <option key={name}>{name}</option>)}</SelectText></label>
        <label className="text-sm font-medium">Email<input aria-label="Tìm email nhân viên" type="search" className={inputClass} value={emailFilter} onChange={event => setEmailFilter(event.target.value)} placeholder="Nhập email cần tìm..." /></label>
        <label className="text-sm font-medium">Tài khoản<SelectText aria-label="Lọc tài khoản nhân viên" className={inputClass} value={accountFilter} onChange={setAccountFilter}>
          <option value="">Tất cả tài khoản</option><option value="HAS_ACCOUNT">Có tài khoản</option><option value="NO_ACCOUNT">Chưa có tài khoản</option>
        </SelectText></label>
      </div>}
    {canCreate && <div className="mt-3 flex flex-wrap justify-end gap-2"><Button onClick={() => open()}>Thêm mới nhân viên</Button></div>}
      </section>
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <p className="border-b p-4 text-sm font-semibold">Danh sách nhân viên · {filtered.length} nhân viên</p>
      <DataTable columns={columns} primaryColumns={['empCode', 'softwareRole', 'position', 'companyName', 'departmentName', 'team']}
        defaultAllColumns tableClassName="employee-directory-grid"
        data={filtered.map(row => ({ ...row, ...organizationNames(row.id), team: employeeUnit(row) }))} isLoading={loading} showSearch={false}
        showExport={allowed('export')} useGlobalFilters={false} />
    </section>
    </>}
    <Modal isOpen={!!detail} onClose={() => setDetail(null)} title="Hồ sơ nhân viên" size="lg" closeLabel="Đóng"
      footer={<Button variant="outline" onClick={() => setDetail(null)}>Đóng</Button>}>
      <DetailSection title="Thông tin nhân viên" columns={2}>{displayDetails.map(([name, value]) => <DetailField key={name} label={name} value={value} />)}</DetailSection>
      {detail && isEmployeeDriver(detail) && (user?.role === 'SUPER_ADMIN' || canUsePath('/danh-muc/co-cau-don-vi')) &&
        <Link className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-emerald-800 underline" to="/danh-muc/co-cau-don-vi?tab=drivers">Mở danh sách tài xế trong Cơ cấu cơ giới</Link>}
    </Modal>
    <Modal isOpen={!!form} onClose={() => { if (!saving) setForm(null); }} title={editing ? 'Sửa nhân viên' : 'Thêm nhân viên'} size="lg" closeLabel="Đóng"
      footer={<><Button variant="outline" disabled={saving} onClick={() => setForm(null)}>Hủy bỏ</Button><Button type="submit" form="employee-form" disabled={saving || !(editing ? canEdit : canCreate) || editConflict}>{saving ? 'Đang lưu...' : 'Lưu nhân viên'}</Button></>}>
      {form && <form id="employee-form" onSubmit={save} className="space-y-4">
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
        {unitError && <p role="alert" className="text-sm text-rose-700">{unitError}</p>}
        <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium">Họ tên<input readOnly={!!editing?.hrmSourceId} aria-label="Họ tên" required maxLength={191} value={form.fullName} onChange={e => setForm({ ...form, fullName: e.target.value })} className={inputClass} /></label>
          <label className="text-sm font-medium">Mã nhân viên<input readOnly={!!editing?.hrmSourceId} aria-label="Mã nhân viên" required maxLength={191} value={form.empCode} onChange={e => setForm({ ...form, empCode: e.target.value })} className={inputClass} /></label>
          <label className="text-sm font-medium">Vai trò phần mềm<SelectText aria-label="Vai trò phần mềm" disabled={!allowed('roles')} required value={form.softwareRole} onChange={value => setForm({ ...form, softwareRole: value })} className={inputClass}>
            {SOFTWARE_ROLE_OPTIONS.map(role => <option key={role.code} value={role.code}>{role.code.startsWith('A') ? `${role.code} · ${role.title}` : role.title}</option>)}
          </SelectText></label>
          <label className="text-sm font-medium">Chức danh HRM<input aria-label="Chức danh HRM" readOnly={!!editing?.hrmSourceId} value={form.position} onChange={e => setForm({ ...form, position: e.target.value })} className={inputClass} placeholder="Đồng bộ từ HRM" /></label>
          <label className="text-sm font-medium">Khu liên hợp<SelectText aria-label="Khu liên hợp nhân viên" required value={form.complexCode} onChange={value => setForm({ ...form, complexCode: value, unitId: '' })} className={inputClass}>
            <option value="">Chọn Khu liên hợp</option>{editing?.complex && !complexes.some(item => item.code === editing.complex) && <option value={editing.complex}>{editing.complex} (đang lưu)</option>}
            {complexes.filter(item => item.status === 'HOAT_DONG' || item.code === editing?.complex).map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
          </SelectText></label>
          <label className="text-sm font-medium">Đơn vị công tác<SelectText aria-label="Đơn vị nhân viên" required disabled={!form.complexCode} value={form.unitId} onChange={value => setForm({ ...form, unitId: value })} className={inputClass + ' disabled:bg-slate-100'}>
            <option value="">{form.complexCode ? 'Chọn đơn vị phụ trách' : 'Chọn Khu liên hợp trước'}</option>{editing && form.unitId === 'CURRENT' && form.complexCode === (editing.complex || '') && <option value="CURRENT">{employeeUnit(editing) || 'Chưa có đơn vị'} (đang lưu)</option>}
            {employmentUnits.filter(unit => unit.complexCode === form.complexCode && (unit.status === 'ACTIVE' || String(unit.id) === form.unitId)).map(unit => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
          </SelectText></label>
          {['A04', 'A05'].includes(form.softwareRole) && <p className="sm:col-span-2 text-sm text-slate-600">Phân công phạm vi được thực hiện riêng tại Cơ cấu cơ giới → Phạm vi quản lý cơ giới.</p>}
          <label className="text-sm font-medium">Trạng thái<SelectText aria-label="Trạng thái nhân viên" disabled={!!editing?.hrmSourceId} value={form.status} onChange={value => setForm({ ...form, status: value })} className={inputClass}>
            {!STATUSES.includes(form.status) && <option value={form.status}>{form.status}</option>}{STATUSES.map(name => <option key={name}>{name}</option>)}
          </SelectText></label>
          <label className="text-sm font-medium">SĐT<input aria-label="SĐT" type="tel" maxLength={40} value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} className={inputClass} /></label>
          <label className="text-sm font-medium">Email<input aria-label="Email" type="email" maxLength={191} value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} className={inputClass} /></label>
          <label className="text-sm font-medium">CCCD<input aria-label="CCCD" maxLength={40} value={form.idCardNumber} onChange={e => setForm({ ...form, idCardNumber: e.target.value })} className={inputClass} /></label>
          {driverInForm && <>
            <label className="text-sm font-medium">GPLX<input aria-label="GPLX" required={!editing || !isEmployeeDriver(editing)} maxLength={191} value={form.licenseNumber} onChange={e => setForm({ ...form, licenseNumber: e.target.value })} className={inputClass} /></label>
            <label className="text-sm font-medium">Hạn GPLX<input aria-label="Hạn GPLX" type="date" required={!editing || !isEmployeeDriver(editing)} value={form.licenseExpiryDate} onChange={e => setForm({ ...form, licenseExpiryDate: e.target.value })} className={inputClass} /></label>
          </>}
        </fieldset>
      </form>}
    </Modal>
  </div>;
};

export default EmployeesManagementPage;
