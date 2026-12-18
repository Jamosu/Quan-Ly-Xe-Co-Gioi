import { useCallback, useEffect, useState } from 'react';
import { DriverEditor, driverInUnit, type DriverUnit } from './DriverEditor';
import { Plus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { Modal } from '../../components/common/Modal';
import { Button } from '../../components/common/Button';
import { SelectText } from '../../components/common/SelectText';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { apiClient, apiService } from '../../api/client';
import { apiErrorMessage } from '../../api/apiError';
import { TableRowActions, tableRowActionButtons } from '../../components/common/TableRowActions';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { CatalogItem } from '../../data/catalogData';
import { isCatalogAdmin } from '../../config/fleetCatalogs';
import { useAppStore } from '../../store/useAppStore';
import { canUseMechanicalRoleAssignment, canUseScreen, usePermissions } from '../../store/usePermissions';
import { EmployeeRecord } from '../permissions/EmployeesManagementPage';
import { writeExcelRows } from '../../utils/excelFile';
import { employeeSoftwareRole, softwareRoleLabel, EMPLOYEE_ACTORS, isEmployeeDriver, isEmployeeTeamLeader } from '../../config/employeeActors';
import { mechanicalRoleChoices } from '../../../../backend/src/permissions/permission-catalog';

export const isMechanicalPersonnel = (employee: Pick<EmployeeRecord, 'softwareRole'>) => EMPLOYEE_ACTORS.some(role => role.code === employee.softwareRole);
const roleInput = 'mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-normal sm:text-sm';
type PersonnelComplex = Pick<CatalogItem, 'code' | 'name' | 'status'>;

export function ScopedMechanicalPersonnelTable() {
  const complex = useAppStore(state => state.selectedKLH);
  const access = usePermissions(state => state.access);
  const [data, setData] = useState<{ employees: EmployeeRecord[]; complexes: PersonnelComplex[] }>({ employees: [], complexes: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const response = await apiClient.get<{ data: typeof data }>('/mechanical-personnel/roles');
      setData(response.data.data);
    } catch (failure) {
      setData({ employees: [], complexes: [] });
      setError(apiErrorMessage(failure));
    } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, [load, access]);
  return <>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <MechanicalPersonnelTable employees={data.employees} complexes={data.complexes} complex={complex}
      loading={loading} delegated onChanged={load} />
  </>;
}

export function MechanicalPersonnelTable({ employees, complexes, complex, loading, units = [], mode = 'roles', onChanged, delegated = false }: {
  employees: EmployeeRecord[]; complexes: PersonnelComplex[]; complex: string; loading: boolean; mode?: 'roles' | 'drivers'; units?: DriverUnit[]; onChanged?: () => Promise<void>; delegated?: boolean;
}) {
  const navigate = useNavigate();
  const user = useAppStore(state => state.currentUser);
  const groupCode = usePermissions(state => state.access?.groupCode);
  const canEdit = user?.application !== 'UNIT_DISPATCH' && (isCatalogAdmin(user) || !!user?.permissionGroupId && canUseScreen('employeeHrmSync', 'edit') && canUseScreen('employeeHrmSync', 'roles'));
  const canCreate = delegated ? canUseMechanicalRoleAssignment('edit') : canEdit && canUseScreen('operators', 'create');
  const roleOptions = delegated ? EMPLOYEE_ACTORS.filter(role => mechanicalRoleChoices(groupCode).some(code => code === role.code)) : EMPLOYEE_ACTORS;
  const [position, setPosition] = useState(''), [status, setStatus] = useState(''), [unit, setUnit] = useState('');
  const [detail, setDetail] = useState<EmployeeRecord | null>(null);
  const [roleForm, setRoleForm] = useState<{ employeeId: string; role: string; complex: string; editing: boolean; expectedUpdatedAt?: string } | null>(null);
  const [driverForm, setDriverForm] = useState<EmployeeRecord | null | undefined>();
  const driverUnits = units.filter(row => complex === 'ALL' || complex === row.complexCode);
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  useEffect(() => {
    setRoleForm(current => delegated && current && (!current.employeeId || complex === 'ALL' || current.complex === complex) ? current : null);
    setDriverForm(undefined);
    setDetail(null);
    setError('');
  }, [complex, mode, delegated]);
  const selected = employees.find(person => String(person.id) === roleForm?.employeeId);
  const defaultComplex = complex === 'ALL' ? '' : complex;
  const needsComplex = delegated || roleForm?.role === 'A04' || roleForm?.role === 'A05';
  const beginRole = (person?: EmployeeRecord) => {
    const defaultRole = roleOptions.find(role => role.code === 'A05')?.code ?? roleOptions[0]?.code ?? '';
    setError(''); setRoleForm({ employeeId: person ? String(person.id) : '', role: person?.softwareRole || defaultRole, complex: person?.complex || defaultComplex, editing: !!person, expectedUpdatedAt: person?.updatedAt });
  };
  const saveRole = async () => {
    if (!(delegated ? canCreate : canEdit) || !roleForm || !selected || busy) return;
    if (!roleOptions.some(role => role.code === roleForm.role)) { setError('Chọn một vai trò phần mềm.'); return; }
    if (needsComplex && !roleForm.complex) { setError('Chọn Khu liên hợp cho nhân sự kế hoạch hoặc trưởng cơ giới.'); return; }
    setBusy(true); setError('');
    try {
      if (delegated) await apiClient.patch(`/mechanical-personnel/roles/${selected.id}`, {
        softwareRole: roleForm.role, expectedUpdatedAt: roleForm.expectedUpdatedAt,
      });
      else await apiService.updateEmployee(selected.id, { softwareRole: roleForm.role,
        ...(roleForm.complex && roleForm.complex !== selected.complex ? { complex: roleForm.complex } : {}), expectedUpdatedAt: roleForm.expectedUpdatedAt });
      setRoleForm(null); await onChanged?.();
    } catch (failure) { setError(apiErrorMessage(failure)); } finally { setBusy(false); }
  };
  const removeRole = async (person: EmployeeRecord) => {
    if (!(delegated ? canCreate && roleOptions.some(role => role.code === person.softwareRole) : canEdit) || busy
      || !window.confirm(`Gỡ vai trò phần mềm của "${person.fullName}"? Tài khoản nhân sự Fleet sẽ ngưng hoạt động và phân công không còn phù hợp sẽ kết thúc, có lưu lịch sử.`)) return;
    setBusy(true); setError('');
    try {
      if (delegated) await apiClient.patch(`/mechanical-personnel/roles/${person.id}`, { softwareRole: 'EMPLOYEE', expectedUpdatedAt: person.updatedAt });
      else await apiService.updateEmployee(person.id, { softwareRole: 'EMPLOYEE', expectedUpdatedAt: person.updatedAt });
      await onChanged?.();
    }
    catch (failure) { setError(apiErrorMessage(failure)); } finally { setBusy(false); }
  };
  const inComplex = employees.filter(row => !complex || complex === 'ALL' || row.complex === complex);
  const personnelFilter = mode === 'drivers' ? isEmployeeDriver : isMechanicalPersonnel;
  const scoped = [...new Map(inComplex.filter(personnelFilter).map(row => [row.id, row])).values()];
  const removeDriver = async (person: EmployeeRecord) => {
    const target = driverUnits.find(row => driverInUnit(person,row));
    if (!target || busy || !window.confirm('Gỡ ' + person.fullName + ' khỏi danh sách tài xế? Hồ sơ nhân viên và lịch sử công việc sẽ được giữ lại.')) return;
    setBusy(true); setError('');
    try {
      await apiClient.delete('/catalogs/unit-drivers/' + person.id, { data: { expectedUpdatedAt: person.updatedAt, managementUnitId: target.id } });
      await onChanged?.();
    } catch (failure) { setError(apiErrorMessage(failure)); } finally { setBusy(false); }
  };
  const employmentUnit = (row: EmployeeRecord) => row.team || row.enterprise || row.businessUnit || '—';
  const complexName = (row: EmployeeRecord) => complexes.find(item => item.code === row.complex)?.name || row.complex || '—';
  const rows = scoped.filter(row => (!position || row.softwareRole === position) && (!status || row.status === status) && (!unit || employmentUnit(row) === unit));
  const roleText = (row: EmployeeRecord) => softwareRoleLabel(employeeSoftwareRole(row)) + (isEmployeeTeamLeader(row) ? ' · Đội trưởng' : '');
  const title = mode === 'drivers' ? 'Tài xế' : 'Nhân sự có vai trò phần mềm';
  const date = (value?: string | null) => value && !Number.isNaN(Date.parse(value)) ? new Date(value).toLocaleDateString('vi-VN') : value || '—';
  const columns: Column<EmployeeRecord>[] = [
    { key: 'empCode', title: 'Mã nhân viên', sortable: true }, { key: 'fullName', title: 'Họ tên', sortable: true },
    { key: 'softwareRole', title: 'Vai trò phần mềm', sortable: true, render: roleText }, { key: 'position', title: 'Chức danh HRM', sortable: true }, { key: 'complex', title: 'Khu liên hợp', render: complexName },
    { key: 'team', title: 'Đơn vị công tác', render: employmentUnit }, { key: 'phone', title: 'Điện thoại' }, { key: 'email', title: 'Email' },
    { key: 'companyName', title: 'Công ty' }, { key: 'departmentName', title: 'Phòng ban' },
    { key: 'joinedDate', title: 'Ngày vào làm', render: row => date(row.joinedDate) },
    { key: 'accounts', title: 'Tài khoản', render: row => row.accounts?.map(account => `${account.username}${account.isActive ? '' : ' (Ngưng hoạt động)'}`).join(', ') || 'Chưa có tài khoản' },
    ...(mode === 'drivers' ? [
      { key: 'licenseClass', title: 'Hạng GPLX' }, { key: 'licenseNumber', title: 'Số GPLX' },
      { key: 'licenseExpiryDate', title: 'Hạn GPLX', render: (row: EmployeeRecord) => date(row.licenseExpiryDate) },
    ] : []),
    { key: 'status', title: 'Trạng thái', render: row => <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs ${['Hoạt động', 'Đang làm việc'].includes(row.status) ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>{row.status}</span> },
    { key: 'user', title: 'User', render: row => <AuditUserPopover createdDate={row.createdAt} updatedDate={row.updatedAt} title={`Hồ sơ ${row.fullName}`} /> },
    { key: 'actions', title: 'Tác vụ', render: row => delegated ? <div className="table-row-actions flex items-center justify-center gap-2" onClick={event => event.stopPropagation()}>
      {tableRowActionButtons({
        onView: () => setDetail(row),
        onEdit: canCreate && roleOptions.some(role => role.code === row.softwareRole) ? () => beginRole(row) : undefined,
        onDelete: canCreate && roleOptions.some(role => role.code === row.softwareRole) ? () => void removeRole(row) : undefined,
        deleteTitle: 'Gỡ vai trò', requireAdminToDelete: false, disabledEdit: busy, disabledDelete: busy,
      }, { isAdmin: false, canEdit: canCreate, canDelete: canCreate })}
    </div> : mode === 'drivers' ? <div className="table-row-actions flex items-center justify-center gap-2" onClick={e => e.stopPropagation()}>
      {tableRowActionButtons({
        onView: () => setDetail(row), onEdit: () => setDriverForm(row), onDelete: () => void removeDriver(row),
        editTitle: 'Sửa tài xế', deleteTitle: 'Gỡ tài xế', requireAdminToDelete: false, disabledEdit: busy, disabledDelete: busy,
      }, { isAdmin: isCatalogAdmin(user),
        canEdit: canUseScreen('unitDrivers','edit') && driverUnits.some(u => driverInUnit(row,u)),
        canDelete: canUseScreen('unitDrivers','delete') && driverUnits.some(u => driverInUnit(row,u)) })}
    </div>
    : <TableRowActions onView={() => setDetail(row)}
      onEdit={canEdit ? () => beginRole(row) : undefined}
      onDelete={canEdit && mode === 'roles' ? () => void removeRole(row) : undefined} deleteTitle="Xóa vai trò" disabledEdit={busy} disabledDelete={busy} /> },
  ];
  const fields = columns.filter(column => !['user', 'actions'].includes(column.key)).map(column => ({ key: column.key, label: String(column.title), value: (row: EmployeeRecord) => column.key === 'softwareRole' ? roleText(row) : column.key === 'team' ? employmentUnit(row) : column.key === 'complex' ? complexName(row) : ['joinedDate', 'licenseExpiryDate'].includes(column.key) ? date(String(row[column.key] || '')) : column.key === 'accounts' ? row.accounts?.map(account => `${account.username}${account.isActive ? '' : ' (Ngưng hoạt động)'}`).join(', ') || 'Chưa có tài khoản' : String(row[column.key] ?? '') }));
  return <>
    {error && !roleForm && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <DataTable<EmployeeRecord> title={title} data={rows} columns={columns} isLoading={loading} useGlobalFilters={false}
      actions={mode === 'drivers' && canUseScreen('unitDrivers','create') ? <Button icon={<Plus size={16} />} disabled={busy || loading} onClick={() => setDriverForm(null)}>Thêm tài xế</Button>
        : canCreate && mode === 'roles' ? <Button icon={<Plus size={16} />} disabled={delegated && loading} onClick={() => beginRole()}>Thêm nhân sự có vai trò</Button> : undefined}
      catalogFields={fields}
      exportLabel="Xuất Excel" onExport={data => writeExcelRows(data.map((row, index) => ({ STT: index + 1, ...Object.fromEntries(fields.map(field => [field.label, field.value(row)])) })), mode === 'drivers' ? 'Tai_xe.xlsx' : 'Nhan_su_co_gioi.xlsx', mode === 'roles' ? 'Nhân sự cơ giới' : title)}
      primaryColumns={['empCode', 'fullName', 'softwareRole', 'position', 'complex', 'team', 'phone', ...(mode === 'drivers' ? ['licenseNumber', 'licenseExpiryDate'] : ['email'])]}
      searchKeys={['empCode', 'fullName', 'position', 'team', 'enterprise', 'phone', 'email', 'licenseNumber', 'companyName', 'departmentName']}
      filterCount={[position, status, unit].filter(Boolean).length} onResetFilters={() => { setPosition(''); setStatus(''); setUnit(''); }}
      filterControls={<>
        {mode === 'roles' && <SelectText className="min-h-10 rounded-xl border border-slate-200 px-3 text-sm" aria-label="Lọc vai trò nhân sự" value={position} onChange={setPosition}><option value="">Tất cả vai trò</option>{roleOptions.map(role => <option key={role.code} value={role.code}>{role.title}</option>)}</SelectText>}
        <SelectText className="min-h-10 rounded-xl border border-slate-200 px-3 text-sm" aria-label="Lọc đơn vị công tác" value={unit} onChange={setUnit}><option value="">Tất cả đơn vị công tác</option>{[...new Set(scoped.map(employmentUnit))].sort().map(value => <option key={value}>{value}</option>)}</SelectText>
        <SelectText className="min-h-10 rounded-xl border border-slate-200 px-3 text-sm" aria-label="Lọc trạng thái nhân sự" value={status} onChange={setStatus}><option value="">Tất cả trạng thái</option>{[...new Set(scoped.map(row => row.status))].map(value => <option key={value}>{value}</option>)}</SelectText>
      </>} />
    {driverForm !== undefined && <DriverEditor editing={driverForm} employees={inComplex} units={driverUnits}
      close={() => setDriverForm(undefined)} saved={() => { setDriverForm(undefined); void onChanged?.(); }} />}
    <Modal isOpen={!!roleForm} title={roleForm?.editing ? 'Sửa vai trò nhân sự' : 'Thêm nhân sự có vai trò'} onClose={() => { if (!busy) setRoleForm(null); }} size="lg" hideFooter>
      {roleForm && <div className="space-y-4">
        {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
        <label className="block min-w-0 text-sm font-semibold">Nhân sự từ Danh mục Nhân viên
          <SearchableSelect appearance="form" className={roleInput} ariaLabel="Nhân sự phân vai trò" value={roleForm.employeeId} disabled={busy || roleForm.editing}
          placeholder="Tìm theo mã hoặc họ tên" clearable={false}
          onChange={id => { const person = employees.find(row => String(row.id) === id); setRoleForm({ ...roleForm, employeeId: id, complex: person?.complex || defaultComplex, expectedUpdatedAt: person?.updatedAt }); }}
          options={employees.filter(person => roleForm.editing && String(person.id) === roleForm.employeeId
            || !isMechanicalPersonnel(person) && ['Hoạt động', 'Đang làm việc'].includes(person.status) && (!delegated || complex === 'ALL' || person.complex === complex))
            .map(person => ({ value: String(person.id), label: person.fullName, subLabel: [person.empCode, person.position, person.companyName, person.departmentName].filter(Boolean).join(' · ') }))} /></label>
        {selected && <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-xl bg-slate-50 p-3 text-sm">
          <div className="min-w-0"><dt className="text-xs text-slate-600">Mã nhân viên</dt><dd className="break-words">{selected.empCode}</dd></div>
          <div className="min-w-0"><dt className="text-xs text-slate-600">Chức danh HRM</dt><dd className="break-words">{selected.position || '—'}</dd></div>
          <div className="col-span-2 min-w-0"><dt className="text-xs text-slate-600">Đơn vị công tác</dt><dd className="break-words">{[selected.companyName, selected.departmentName].filter(Boolean).join(' · ') || employmentUnit(selected)}</dd></div>
        </dl>}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block min-w-0 text-sm font-semibold">Vai trò phần mềm
            <SelectText aria-label="Vai trò nhân sự" value={roleForm.role} disabled={busy} onChange={role => setRoleForm({ ...roleForm, role })} className={roleInput}>
              {roleOptions.map(role => <option key={role.code} value={role.code}>{role.code} · {role.title}</option>)}
            </SelectText>
          </label>
          <label className="block min-w-0 text-sm font-semibold">Khu liên hợp{needsComplex && ' *'}
            <SearchableSelect appearance="form" className={roleInput} ariaLabel="KLH nhân sự có vai trò" value={roleForm.complex} emptyValue=""
              placeholder={delegated ? 'Theo hồ sơ nhân viên' : 'Chọn Khu liên hợp'} disabled={busy || delegated} required={needsComplex} clearable={!needsComplex}
              onChange={value => setRoleForm({ ...roleForm, complex: value })}
              options={complexes.filter(item => item.status === 'HOAT_DONG' || item.code === selected?.complex).map(item => ({ value: item.code, label: item.name }))} />
          </label>
        </div>
        {roleForm.role === 'A05' && <p className="text-sm text-slate-600">Sau khi lưu vai trò A05, có thể chọn người này ở mục Nhân sự kế hoạch của đơn vị cùng Khu liên hợp.</p>}
        {delegated && roleForm.editing && roleForm.role !== selected?.softwareRole && <p className="text-sm text-amber-800">
          Đổi vai trò sẽ ngưng tài khoản nhân sự Fleet và kết thúc phân công không còn phù hợp. Admin có thể cấp lại nhóm quyền tương ứng.
        </p>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-3">
          <Button variant="outline" disabled={busy} onClick={() => setRoleForm(null)}>Đóng</Button>
          <Button disabled={busy || !selected || (needsComplex && !roleForm.complex)} onClick={() => void saveRole()}>{busy ? 'Đang lưu…' : 'Lưu vai trò'}</Button>
        </div>
      </div>}
    </Modal>
    <Modal isOpen={!!detail} onClose={() => setDetail(null)} title={detail?.fullName || 'Hồ sơ nhân sự'} hideFooter size="lg">
      {detail && <><dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">{[
        ['Mã nhân viên', detail.empCode], ['Họ tên', detail.fullName], ['Vai trò phần mềm', roleText(detail)], ['Chức danh HRM', detail.position], ['Khu liên hợp', complexName(detail)],
        ['Đơn vị công tác', employmentUnit(detail)], ['Điện thoại', detail.phone], ['Email', detail.email], ['Công ty', detail.companyName],
        ...(mode === 'drivers' ? [['Hạng GPLX', detail.licenseClass], ['Số GPLX', detail.licenseNumber], ['Hạn GPLX', date(detail.licenseExpiryDate)]] : []),
        ['Phòng ban', detail.departmentName], ['Ngày vào làm', date(detail.joinedDate)], ['Trạng thái', detail.status],
        ['Tài khoản', detail.accounts?.map(account => `${account.username} · ${account.isActive ? 'Hoạt động' : 'Ngưng hoạt động'}`).join(', ') || 'Chưa có tài khoản'],
      ].map(([label, value]) => <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 break-words text-sm font-medium">{value || '—'}</dd></div>)}</dl>
      <div className="mt-5 flex justify-end gap-2"><Button variant="outline" onClick={() => setDetail(null)}>Đóng</Button>{canEdit && mode === 'roles' && <Button onClick={() => navigate(`/danh-muc/nhan-vien?employeeId=${detail.id}&edit=1`)}>Sửa hồ sơ nhân viên</Button>}</div></>}
    </Modal>
  </>;
}
