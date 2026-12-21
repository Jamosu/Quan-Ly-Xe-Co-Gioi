import { useScopeCatalog } from '../../hooks/useScopeCatalog';
import { adminAccounts } from './adminAccounts';
import { SelectText } from '../../components/common/SelectText';
import { ManagementUnitTree } from '../../components/permissions/ManagementUnitTree';
import { ComplexScopePicker } from '../../components/permissions/ComplexScopePicker';
import { canDeleteFleetAccount, canAssignFleetGroup, IT_GROUP, REPAIR_STAFF_GROUP, usesFixedUnitScope } from '../../../../backend/src/permissions/permission-catalog';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Building2, Clock3, KeyRound, Plus, Power, UserPlus, UserRound, Users } from 'lucide-react';
import { apiClient } from '../../api/client';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { isCatalogAdmin } from '../../config/fleetCatalogs';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { DetailField, DetailSection } from '../../components/fleet/FleetDetailLayout';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { AccountEmployee, AccountEmployeeSelect, accountEmployeeEnterpriseId } from '../../components/permissions/AccountEmployeeSelect';
import { driverManagementApi, DriverManagementUnit, isRegionalManagementUnit } from '../../api/driverManagementApi';
import { SsoAccessRequests } from '../../components/permissions/SsoAccessRequests';
import { isPendingSsoRequest } from '../../../../backend/src/permissions/sso-access-request';

interface Account {
  enterpriseId?: string | null;
  enterprise?: { id: string; name: string } | null;
  role?: string;
  permissionGroupId?: number | null;
  id: number; code: string; username: string; fullName: string; isActive: boolean;
  createdAt: string; unit: string;
  permissionGroup?: { code: string; name: string } | null;
  employeeRecord?: AccountEmployee | null;
  email?: string;
  employeeCode?: string;
  driverManagementScopes?: { complexCode?: string; managementUnitId?: number | null; managementUnit?: { name: string } | null }[];
}
const empty = { username: '', fullName: '', password: 'Thaco@123', unit: '', employeeRecordId: null as number | null, role: 'FARM_MANAGER' as 'DRIVER' | 'FARM_MANAGER', groupId: 0, enterpriseId: undefined as string | undefined, managementUnitIds: [] as number[], ssoOnly: false };
export function UsersManagementPage() {
  const current = useAppStore(state => state.currentUser);
  const admin = isCatalogAdmin(current);
  const legacy = !current?.application && current?.code?.startsWith('QLTH-CG-');
  const itAdmin = usePermissions(state => state.access?.groupCode === IT_GROUP) && !admin;
  const protectedAccount = (row: Account) => itAdmin && (row.permissionGroup?.code === IT_GROUP || String(row.id) === String(current?.id));
  const allowed = (action: string) => admin || canUseScreen('menuAdminUsers', action);
  const canView = allowed('view');
  const canAssign = allowed('assign');
  const canApprove = canAssign && !itAdmin;
  const canCreate = allowed('create');
  const complexes = useScopeCatalog('COMPLEX', canView) || [];
  const [params, setParams] = useSearchParams();
  const focusId = Number(params.get('yeuCau')) || undefined;
  const reviewing = canApprove && (params.get('tab') === 'cho-duyet' || !!focusId);
  const [items, setItems] = useState<Account[]>([]);
  const [groups, setGroups] = useState<Array<{ id: number; code: string; name: string; isActive: boolean }>>([]);
  const [enterprises, setEnterprises] = useState<Array<{ id: string; code: string; name: string; complexCode: string }>>([]);
  const [units, setUnits] = useState<DriverManagementUnit[]>([]);
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [create, setCreate] = useState(canCreate && params.get('create') === '1');
  const [form, setForm] = useState(empty);
  const [createComplexes, setCreateComplexes] = useState<string[]>([]);
  const createGroupCode = groups.find(group => group.id === form.groupId)?.code;
  const itCreate = createGroupCode === IT_GROUP;
  const repairCreate = createGroupCode === REPAIR_STAFF_GROUP;
  const fixedCreate = usesFixedUnitScope(createGroupCode);
  const showEnterprise = createGroupCode === 'DRIVER';
  const selectableUnits = units.filter(unit => unit.complexCode === form.unit);
  const [detail, setDetail] = useState<Account | null>(null);
  const [password, setPassword] = useState('');
  const [modalError, setModalError] = useState('');
  const [message, setMessage] = useState('');
  const [selectedEmployee, setSelectedEmployee] = useState<AccountEmployee | null>(null);
  const createEnterpriseId = !showEnterprise ? '' : form.enterpriseId ??
    (form.unit === selectedEmployee?.complex ? accountEmployeeEnterpriseId(selectedEmployee, enterprises) : '');
  const [groupTab, setGroupTab] = useState('ALL');
  const [scopeEdit, setScopeEdit] = useState<{ account: Account; username: string; fullName: string; employee: AccountEmployee | null; groupId: number; enterpriseId: string; level: 'KEEP' | 'UNIT' | 'COMPLEX'; ids: number[]; complexes: string[] } | null>(null);
  const selectedKLH = useAppStore(state => state.selectedKLH), selectedRegion = useAppStore(state => state.selectedRegion);
  const groupLabel = ({ permissionGroup }: Account) => permissionGroup ? permissionGroup.code + ' · ' + permissionGroup.name : 'Chưa gán nhóm';
  const complexCodes = (row: Account) => [...new Set([row.unit, ...(row.driverManagementScopes || []).map(scope => scope.complexCode)].filter((code): code is string => !!code))];
  const scopeLabel = (row: Account) => isCatalogAdmin(row) ? 'Toàn hệ thống' : (row.driverManagementScopes || [])
    .filter(scope => usesFixedUnitScope(row.permissionGroup?.code) ? scope.managementUnitId
      : row.permissionGroup?.code !== IT_GROUP || !scope.managementUnitId)
    .map(scope => scope.managementUnit?.name || (scope.managementUnitId
      ? String(scope.managementUnitId)
      : complexes.find(item => item.code === scope.complexCode)?.name || scope.complexCode))
    .join(' · ') || 'Chưa cấp';
  const scopeUnits = (row: Account) => {
    const ids = new Set((row.driverManagementScopes || []).flatMap(scope => scope.managementUnitId ? [scope.managementUnitId] : []));
    const broad = new Set((row.driverManagementScopes || []).filter(scope => !scope.managementUnitId && !usesFixedUnitScope(row.permissionGroup?.code)).map(scope => scope.complexCode));
    return units.filter(unit => {
      if (broad.has(unit.complexCode)) return true;
      let current: DriverManagementUnit | undefined = unit; const seen = new Set<number>();
      while (current && !seen.has(current.id)) { if (ids.has(current.id)) return true; seen.add(current.id); current = units.find(parent => parent.id === current?.parentId && parent.complexCode === unit.complexCode); }
      return false;
    });
  };
  const openScope = (account: Account) => {
    setModalError('');
    const ids = (account.driverManagementScopes || []).flatMap(scope => scope.managementUnitId ? [scope.managementUnitId] : []);
    const complexes = [...new Set((account.driverManagementScopes || []).flatMap(scope => !scope.managementUnitId && scope.complexCode ? [scope.complexCode] : []))];
    setScopeEdit({ account, username: account.username, fullName: account.fullName, employee: account.employeeRecord || null, groupId: account.permissionGroupId || groups.find(group => group.code === account.permissionGroup?.code)?.id || 0, enterpriseId: account.enterpriseId || '', level: usesFixedUnitScope(account.permissionGroup?.code) || ids.length && !account.driverManagementScopes?.some(scope => !scope.managementUnitId) ? 'UNIT' : account.driverManagementScopes?.length ? 'KEEP' : 'COMPLEX', ids, complexes });
  };
  useEffect(() => {
    const id = Number(params.get('edit'));
    if (!id || !canAssign || !items.length) return;
    const row = items.find(item => item.id === id);
    if (row && !protectedAccount(row) && !isPendingSsoRequest(row) && row.role !== 'SUPER_ADMIN') openScope(row);
    const next = new URLSearchParams(params);
    next.delete('edit');
    setParams(next, { replace: true });
  }, [params, canAssign, items]);
  const saveScope = async (event: React.FormEvent) => {
    event.preventDefault(); if (!canAssign || !scopeEdit || protectedAccount(scopeEdit.account)) return;
    if (changesRole && !window.confirm('Đổi vai trò nhân sự và kết thúc phân công cũ không còn phù hợp? Công việc đã ghi nhận vẫn được giữ.')) return;
    setSaving(true); setModalError('');
    try {
      const scope = itEdit ? { scopeLevel: 'COMPLEX', complexes: scopeEdit.complexes } : fixedEdit || repairEdit ? {} : driverEdit ? { enterpriseId: scopeEdit.enterpriseId } : {
        enterpriseId: scopeEdit.enterpriseId,
        ...(scopeEdit.level === 'KEEP' ? {} : { scopeLevel: scopeEdit.level, managementUnitIds: scopeEdit.level === 'UNIT' ? scopeEdit.ids : [] }),
      };
      await apiClient.patch('/permission-groups/accounts/' + scopeEdit.account.id + '/group', { groupId: scopeEdit.groupId, ...scope,
        ...(scopeEdit.username.trim() !== scopeEdit.account.username && { username: scopeEdit.username.trim() }),
        ...(scopeEdit.fullName.trim() !== scopeEdit.account.fullName && { fullName: scopeEdit.fullName.trim() }),
        ...(scopeEdit.employee && (fixedEdit || driverEdit || scopeEdit.account.role === 'DRIVER' || usesFixedUnitScope(scopeEdit.account.permissionGroup?.code)) && { employeeRecordId: scopeEdit.employee.id, expectedSoftwareRole: scopeEdit.employee.softwareRole }) });
      setScopeEdit(null); await load();
    } catch (err: any) { setModalError(String(err?.response?.data?.message || 'Không cập nhật được phạm vi đơn vị.')); }
    finally { setSaving(false); }
  };
  const load = async () => {
    setLoading(true); setError('');
    try {
      const [managers, grouped, groupRefs, enterpriseRefs, unitRefs] = await Promise.all([
        admin || legacy ? apiClient.get('/users', { params: { role: 'SUPER_ADMIN' } }) : null,
        canView ? apiClient.get('/permission-groups/accounts') : null,
        canView ? apiClient.get('/permission-groups') : null,
        canView ? apiClient.get('/permission-groups/enterprises') : null,
        canView ? driverManagementApi.getUnits({ status: 'ACTIVE' }) : [],
      ]);
      setGroups(groupRefs?.data?.data || []); setEnterprises(enterpriseRefs?.data?.data || []); setUnits(unitRefs);
      const managerRows = managers?.data.data || [];
      const groupedRows = grouped?.data.data ?? [];
      if (!Array.isArray(managerRows) || !Array.isArray(groupedRows)) throw new Error('Invalid response');
      const accounts: Account[] = [
        ...adminAccounts(managerRows, groupRefs?.data?.data || []),
        ...managerRows.filter((row: Account) => row.code?.startsWith('QLTH-CG-')),
        ...groupedRows,
      ];
      setItems([...new Map(accounts.map(row => [row.id, row])).values()].map(row => ({
        ...row,
        fullName: row.fullName || row.employeeRecord?.fullName,
        ...(usesFixedUnitScope(row.permissionGroup?.code) && {
          enterprise: null, enterpriseId: null,
          driverManagementScopes: unitRefs.filter(unit => unit.level === 'TEAM' && row.employeeRecord?.id &&
            row.employeeRecord.softwareRole === row.permissionGroup?.code &&
            (row.permissionGroup?.code === 'A04' ? unit.responsibleEmployeeId === row.employeeRecord.id :
              unit.planningPersonnel?.some(person => person.id === row.employeeRecord?.id)))
            .map(unit => ({ complexCode: unit.complexCode, managementUnitId: unit.id, managementUnit: { name: unit.name } })),
        }),
        // Workspace-only accounts carry their email as the username.
        email: row.employeeRecord?.email || (row.username?.includes('@') ? row.username : ''),
        employeeCode: row.employeeRecord?.empCode || '',
      })));
    } catch { setError('Không tải được danh sách tài khoản. Vui lòng thử lại.'); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    const refresh = () => void load();
    refresh();
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, [admin, canView, itAdmin]);
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); if (!canCreate) return;
    if (createGroupCode && !itCreate && !repairCreate && form.role !== 'DRIVER' && !usesFixedUnitScope(createGroupCode)
        && selectableUnits.length && !form.managementUnitIds.length) {
      setModalError('Chọn ít nhất một đơn vị hoặc chọn tất cả trong khu liên hợp.'); return;
    }
    if (fixedCreate && !selectedEmployee) { setModalError('Chọn hồ sơ nhân sự.'); return; }
    if (fixedCreate && selectedEmployee?.softwareRole && !['EMPLOYEE', createGroupCode].includes(selectedEmployee.softwareRole)
        && !window.confirm('Đổi vai trò nhân sự và kết thúc phân công cũ không còn phù hợp?')) return;
    const driverCreate = form.role === 'DRIVER';
    if (driverCreate ? !form.employeeRecordId || !selectedEmployee : !form.username.trim() || !form.fullName.trim()) {
      setModalError(driverCreate ? 'Chọn hồ sơ tài xế.' : 'Nhập tên đăng nhập và họ tên.'); return;
    }
    if (!driverCreate && form.ssoOnly && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.username.trim())) {
      setModalError('Tài khoản đăng nhập qua SSO cần tên đăng nhập là email Workspace.'); return;
    }
    setSaving(true); setModalError('');
    try {
      if (!form.groupId) { setModalError('Chọn Nhóm quyền cho tài khoản.'); return; }
      if (itCreate && !createComplexes.length) { setModalError('Chọn ít nhất một KLH được cấp.'); return; }
      await apiClient.post('/permission-groups/accounts', { username: driverCreate ? selectedEmployee!.empCode.trim() : form.username.trim(), fullName: form.fullName.trim(), ...(form.ssoOnly && form.role !== 'DRIVER' ? { ssoOnly: true } : { password: form.password }), employeeRecordId: driverCreate || fixedCreate ? form.employeeRecordId : undefined, ...(fixedCreate && { expectedSoftwareRole: selectedEmployee?.softwareRole }), role: repairCreate ? 'WORKSHOP_MANAGER' : form.role, groupId: form.groupId, enterpriseId: createEnterpriseId || undefined, complexes: itCreate ? createComplexes : [form.unit], managementUnitIds: itCreate || fixedCreate || repairCreate || form.role === 'DRIVER' ? [] : form.managementUnitIds });
      setCreate(false); setForm(empty); setCreateComplexes([]); await load();
    } catch (err: any) { setModalError(String(err?.response?.data?.message || 'Không tạo được tài khoản.')); }
    finally { setSaving(false); }
  };
  const canRemove = (row: Account) => (canDeleteFleetAccount(current) || itAdmin && allowed('delete')) && !protectedAccount(row) && String(current?.id) !== String(row.id)
    && row.role !== 'SUPER_ADMIN' && row.username !== 'admin' && !row.code?.startsWith('QLTH-') && !isPendingSsoRequest(row);
  const removeAccount = async (row: Account) => {
    if (saving || !canRemove(row) || !window.confirm(`Xóa tài khoản ${row.fullName} (${row.username})?\nTài khoản sẽ bị khóa và ẩn khỏi danh sách. Hồ sơ nhân viên và lịch sử nghiệp vụ vẫn được giữ lại.`)) return;
    setSaving(true); setError('');
    try { await apiClient.delete('/users/' + row.id); await load(); }
    catch { setError('Không thể xóa tài khoản. Hãy tải lại danh sách và kiểm tra quyền.'); }
    finally { setSaving(false); }
  };
  const toggle = async (row: Account) => {
    if (!allowed('status') || !window.confirm(`${row.isActive ? 'Ngưng hoạt động' : 'Kích hoạt lại'} tài khoản ${row.username}?`)) return;
    setSaving(true); setError('');
    try { await apiClient.patch(`/users/${row.id}`, { isActive: !row.isActive }); await load(); }
    catch { setError('Không cập nhật được trạng thái tài khoản.'); }
    finally { setSaving(false); }
  };
  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault(); if (!allowed('password') || !detail) return;
    setSaving(true); setModalError(''); setMessage('');
    try { await apiClient.patch(`/users/${detail.id}`, { password }); setPassword(''); setMessage('Đã cập nhật mật khẩu.'); }
    catch { setModalError('Không cập nhật được mật khẩu.'); }
    finally { setSaving(false); }
  };
  const open = (row: Account) => { setDetail(row); setPassword(''); setModalError(''); setMessage(''); };
  const columns: Column<Account>[] = [
    { key: 'username', title: 'Tên đăng nhập', render: row => <span className="text-xs font-mono font-semibold">{row.username}</span> },
    { key: 'fullName', title: 'Họ và tên', render: row => <span className="text-sm font-semibold">{row.fullName || row.employeeRecord?.fullName}</span> },
    { key: 'enterprise', title: 'Đơn vị', render: row => row.permissionGroup?.code === IT_GROUP ? scopeLabel(row)
      : <div className="space-y-1"><p>Xí nghiệp: {usesFixedUnitScope(row.permissionGroup?.code) ? scopeLabel(row) : row.enterprise?.name || 'Chưa gán'}</p><p className="text-xs text-slate-500">Cơ giới / phạm vi xe: {row.role === 'DRIVER' ? `${row.employeeRecord?.team || row.employeeRecord?.enterprise || 'Theo hồ sơ nhân viên'} · Chỉ công việc được giao` : scopeLabel(row)}</p></div> },
    { key: 'group', title: 'Nhóm quyền', render: groupLabel },
    { key: 'status', title: 'Trạng thái', align: 'center', width: '125px', render: row => <span className={`rounded-full px-3 py-1 text-xs font-semibold ${row.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{row.isActive ? 'Hoạt động' : 'Ngưng hoạt động'}</span> },
    { key: 'user', title: 'User', align: 'center', width: '70px', render: row => <AuditUserPopover createdDate={row.createdAt || 'Chưa ghi nhận'} createdUser="Chưa ghi nhận" updatedDate="Chưa ghi nhận" updatedUser="Chưa ghi nhận" title={`Thông tin tài khoản ${row.username}`} /> },
    { key: 'actions', title: 'Tác vụ', align: 'center', width: '88px', className: 'account-actions', render: row => <div className="flex justify-center gap-2"><TableRowActions
        onDelete={canRemove(row) ? () => void removeAccount(row) : undefined} deleteTitle="Xóa tài khoản" disabledDelete={saving} onView={() => open(row)} viewTitle="Xem tài khoản" onEdit={canAssign && !protectedAccount(row) && row.role !== 'SUPER_ADMIN' && (!!row.permissionGroup || row.role === 'FARM_MANAGER' || row.role === 'DRIVER') ? () => openScope(row) : undefined} editTitle="Cập nhật nhóm quyền và phạm vi đơn vị" />{!isCatalogAdmin(row) && !protectedAccount(row) && allowed('status') && <button type="button" disabled={saving} title={row.isActive ? 'Ngưng hoạt động tài khoản' : 'Kích hoạt tài khoản'} onClick={event => { event.stopPropagation(); void toggle(row); }} className="text-amber-600"><Power size={16} /></button>}</div> },
  ];
  const input = 'mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm';
  const createInput = input + ' bg-white font-normal text-slate-900 placeholder:text-slate-400';
  const pending = items.filter(isPendingSsoRequest);
  const accounts = items.filter(row => !isPendingSsoRequest(row));
  const activeTab = groups.some(group => group.code === groupTab) ? groupTab : 'ALL';
  const scopedItems = accounts.filter(row => isCatalogAdmin(row) || (selectedKLH === 'ALL' || complexCodes(row).includes(selectedKLH) || row.unit === 'TOAN_KLH') && (selectedRegion === 'ALL' || scopeUnits(row).some(unit => unit.managementRegion?.code === selectedRegion || unit.regions?.some(region => region.code === selectedRegion) || unit.code === selectedRegion)));
  const matchesGroup = useCallback((row: Account) => activeTab === 'ALL' || row.permissionGroup?.code === activeTab, [activeTab]);
  const switchView = (pendingView: boolean) => {
    if (reviewing === pendingView) return;
    const next = new URLSearchParams(params);
    next.delete('yeuCau');
    if (pendingView) next.set('tab', 'cho-duyet');
    else next.delete('tab');
    setParams(next);
  };
  const scopeGroup = groups.find(group => group.id === scopeEdit?.groupId);
  const itEdit = scopeGroup?.code === IT_GROUP;
  const repairEdit = scopeGroup?.code === REPAIR_STAFF_GROUP;
  const fixedEdit = usesFixedUnitScope(scopeGroup?.code);
  const driverEdit = scopeGroup?.code === 'DRIVER';
  const changesRole = !!scopeEdit?.employee && ((fixedEdit || driverEdit || scopeEdit.account.role === 'DRIVER' ||
    usesFixedUnitScope(scopeEdit.account.permissionGroup?.code)) && scopeEdit.account.permissionGroupId !== scopeEdit.groupId ||
    (fixedEdit || driverEdit) && !!scopeEdit.employee && scopeEdit.employee.softwareRole !== (driverEdit ? 'EMPLOYEE' : scopeGroup?.code));
  const unitHint = <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">Phân công Trưởng cơ giới và Nhân sự kế hoạch tại <a className="font-semibold underline" href="/danh-muc/co-cau-don-vi?tab=units">Cơ cấu đơn vị → Xí nghiệp / Đơn vị</a>. Chưa phân công thì chưa có dữ liệu xí nghiệp.</p>;
  const editUnits = units.filter(unit => scopeEdit && complexCodes(scopeEdit.account).includes(unit.complexCode) && (!scopeEdit.enterpriseId || scopeGroup?.code !== 'A05' || unit.complexCode === enterprises.find(enterprise => enterprise.id === scopeEdit.enterpriseId)?.complexCode));
  return <div className="space-y-5">
    <h1 className="sr-only">Tài khoản Xe cơ giới</h1>
    <div className="rounded-xl border border-slate-200 bg-white shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-x-3 px-3 sm:px-4">
        <div role="tablist" aria-label="Quản lý tài khoản" className="flex gap-3 sm:gap-6">
          {[{ label: 'Tài khoản', count: scopedItems.length, icon: Users, pending: false },
            ...(canApprove ? [{ label: 'Chờ duyệt', count: pending.length, icon: Clock3, pending: true }] : [])
          ].map(({ label, count, icon: Icon, pending: pendingView }) => (
            <button key={label} type="button" role="tab" aria-selected={reviewing === pendingView}
              aria-label={label + ' (' + count + ')'} onClick={() => switchView(pendingView)}
              className={`flex items-center gap-1.5 border-b-[3px] py-4 text-sm font-semibold focus-visible:outline-emerald-600 ${reviewing === pendingView ? 'border-emerald-700 text-emerald-800' : 'border-transparent text-slate-600 hover:text-emerald-700'}`}>
              <Icon size={17} className="hidden sm:block" />{label}
              <span className={`rounded-full px-2 py-0.5 text-xs tabular-nums ${pendingView && count ? 'bg-amber-100 text-amber-900' : reviewing === pendingView ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{count}</span>
            </button>
          ))}
        </div>
        {canCreate && !reviewing && <div className="py-2"><Button icon={<Plus size={16} />} onClick={() => { setCreate(true); setForm(empty); setCreateComplexes([]); setSelectedEmployee(null); setModalError(''); }}>Tạo tài khoản</Button></div>}
      </div>
      {!reviewing && <div role="tablist" aria-label="Nhóm quyền tài khoản" className="grid grid-cols-2 gap-2 border-t border-slate-100 p-3 lg:grid-cols-4">
        {[{ code: 'ALL', name: 'Tất cả' }, ...groups].map(group => {
          const all = group.code === 'ALL';
          const selected = activeTab === group.code;
          const count = all ? scopedItems.length : scopedItems.filter(row => row.permissionGroup?.code === group.code).length;
          const label = all ? group.name : group.code + ' · ' + group.name;
          return <button key={group.code} type="button" role="tab" aria-selected={selected}
            aria-label={label + ' (' + count + ')'} onClick={() => setGroupTab(group.code)}
            className={`flex min-w-0 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors focus-visible:outline-emerald-600 ${selected ? 'border-emerald-800 bg-emerald-800 text-white' : 'border-slate-200 text-slate-800 hover:border-emerald-300 hover:bg-emerald-50'}`}>
            <span className="min-w-0 break-words">
              <span className={`block text-[11px] font-semibold uppercase tracking-wide ${selected ? 'text-emerald-100' : 'text-slate-500'}`}>{all ? 'Nhóm quyền' : group.code}</span>
              <span className="block text-sm font-medium leading-tight">{group.name}</span>
            </span>
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums ${selected ? 'bg-white/20' : 'bg-slate-100 text-slate-600'}`}>{count}</span>
          </button>;
        })}
      </div>}
    </div>
    {error && <div role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error} <button onClick={() => void load()} className="underline">Tải lại</button></div>}
    {reviewing ? (
      pending.length ? <SsoAccessRequests requests={pending} groups={groups} units={units} complexes={complexes} focusId={focusId} onDone={load} />
        : !error && <div role="status" className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          {loading ? 'Đang tải yêu cầu…' : 'Không có yêu cầu cấp tài khoản nào đang chờ duyệt.'}
        </div>
    ) : <DataTable columns={columns} data={scopedItems} rowFilter={matchesGroup} isLoading={loading} showExport={false} useGlobalFilters={false} minWidth={0} rowClassName={() => 'select-text'} searchPlaceholder="Tìm tài khoản, họ tên, email, mã nhân viên..." catalogFields={[
      { key: 'username', label: 'Tên đăng nhập', text: true }, { key: 'fullName', label: 'Họ và tên', text: true },
      { key: 'employeeCode', label: 'Mã nhân viên', text: true }, { key: 'email', label: 'Email', text: true },
      { key: 'group', label: 'Nhóm quyền', value: groupLabel },
      { key: 'complex', label: 'Khu liên hợp', value: row => complexCodes(row) },
      { key: 'enterprise', label: 'Xí nghiệp', value: row => row.enterprise?.name || 'Chưa gán' },
      { key: 'managementUnit', label: 'Đơn vị cơ giới', value: row => [...new Set([...scopeUnits(row).map(unit => unit.name), ...(row.driverManagementScopes || []).flatMap(scope => scope.managementUnit?.name || [])])] },
      { key: 'region', label: 'Khu vực', value: row => [...new Set(scopeUnits(row).flatMap(unit => unit.managementRegion?.name || unit.regions?.map(region => region.name) || []))] },
      { key: 'status', label: 'Trạng thái tài khoản', value: row => row.isActive ? 'Hoạt động' : 'Ngưng hoạt động' },
    ]} />}
    {scopeEdit && canAssign && <Modal isOpen onClose={() => !saving && setScopeEdit(null)} title={`Nhóm quyền & phạm vi đơn vị — ${scopeEdit.account.fullName}`} size="md"><form onSubmit={saveScope} className="space-y-4">
      <p className="text-sm">Tài khoản: <b>{scopeEdit.account.username}</b></p>
      <label className="block text-sm">Nhóm quyền<SelectText aria-label="Nhóm quyền cập nhật" className={input} value={scopeEdit.groupId} onChange={value => setScopeEdit({ ...scopeEdit, groupId: Number(value), ids: [], level: usesFixedUnitScope(groups.find(group => group.id === Number(value))?.code) ? 'UNIT' : scopeEdit.account.role !== 'DRIVER' && !usesFixedUnitScope(scopeEdit.account.permissionGroup?.code) && scopeEdit.account.driverManagementScopes?.length ? 'KEEP' : 'COMPLEX' })}>{!scopeEdit.groupId && <option value={0}>Chọn nhóm quyền</option>}{groups.filter(group => group.isActive && (!itAdmin || group.code !== IT_GROUP) && canAssignFleetGroup(scopeEdit.account.role, scopeEdit.account.permissionGroup?.code, group.code) && (group.code !== REPAIR_STAFF_GROUP || scopeEdit.account.employeeRecord?.softwareRole === REPAIR_STAFF_GROUP)).map(group => <option key={group.id} value={group.id}>{group.code} · {group.name}</option>)}</SelectText></label>
      <label className="block text-sm">Tên đăng nhập<input required className={input} value={scopeEdit.username} onChange={event => setScopeEdit({ ...scopeEdit, username: event.target.value })} /></label>
      <label className="block text-sm">Họ và tên tài khoản<input required className={input} value={scopeEdit.fullName} onChange={event => setScopeEdit({ ...scopeEdit, fullName: event.target.value })} /></label>
      {(fixedEdit || driverEdit) && !scopeEdit.account.employeeRecord && <AccountEmployeeSelect groupCode={scopeGroup?.code} value={scopeEdit.employee?.id ?? null} onChange={employee => setScopeEdit({ ...scopeEdit, employee })} />}
      {changesRole && <p className="text-sm text-amber-800">Kiểm tra vai trò nhân sự trước khi lưu. Phân công không phù hợp với vai trò mới sẽ kết thúc.</p>}
      {fixedEdit ? unitHint : itEdit ? <ComplexScopePicker options={complexes} value={scopeEdit.complexes} onChange={values => setScopeEdit({ ...scopeEdit, complexes: values })} /> : repairEdit
        ? <p className="text-sm text-slate-600">Khu liên hợp được cấp: {complexes.find(row => row.code === scopeEdit.account.unit)?.name || scopeEdit.account.unit}</p>
        : <>
      <label className="block text-sm">Xí nghiệp<SelectText aria-label="Xí nghiệp cập nhật" className={input} value={scopeEdit.enterpriseId} onChange={value => setScopeEdit({ ...scopeEdit, enterpriseId: value, ids: [] })}><option value="">Không gán xí nghiệp</option>{enterprises.filter(enterprise => complexCodes(scopeEdit.account).includes(enterprise.complexCode)).map(enterprise => <option key={enterprise.id} value={enterprise.id}>{enterprise.name}</option>)}</SelectText></label>
      {!driverEdit && <label className="block text-sm">Cấp phạm vi<SelectText aria-label="Cấp phạm vi cập nhật" className={input} value={scopeEdit.level} onChange={value => setScopeEdit({ ...scopeEdit, level: value as 'KEEP' | 'UNIT' | 'COMPLEX', ids: [] })}><option value="KEEP">Giữ nguyên phạm vi hiện có</option><option value="COMPLEX">Toàn bộ đơn vị trong KLH đang được cấp</option>{scopeEdit.account.role !== 'WORKSHOP_MANAGER' && <option value="UNIT">Chọn khu vực / đơn vị cụ thể</option>}</SelectText></label>}
      {!driverEdit && scopeEdit.level === 'UNIT' && <ManagementUnitTree ariaLabel="Phạm vi đơn vị cập nhật" allowWholeComplex={!usesFixedUnitScope(scopeGroup?.code)} units={editUnits} selectableIds={scopeGroup?.code === 'A05' ? editUnits.filter(unit => !isRegionalManagementUnit(unit)).map(unit => unit.id) : undefined} multiple={scopeGroup?.code !== 'A05'} value={scopeEdit.ids} onChange={ids => setScopeEdit({ ...scopeEdit, ids })} />}
      <p className="text-sm text-slate-600">KLH hiện được cấp: {complexCodes(scopeEdit.account).join(' · ')}. {scopeGroup?.code === 'A05' ? 'Nhân sự kế hoạch cần được cấp một đơn vị cơ giới.' : scopeGroup?.code === 'A04' ? 'Trưởng cơ giới cần khu vực hoặc đơn vị cụ thể.' : 'Quyền thao tác vẫn theo Nhóm quyền.'}</p>
      </>}
      {modalError && <p role="alert" className="text-red-700">{modalError}</p>}
      <Button type="submit" disabled={saving || !scopeEdit.groupId || (itEdit ? !scopeEdit.complexes.length : fixedEdit || driverEdit ? !scopeEdit.employee : !repairEdit && scopeEdit.level === 'UNIT' && !scopeEdit.ids.length)}>{itEdit ? 'Lưu phạm vi KLH' : 'Lưu phạm vi đơn vị'}</Button>
    </form></Modal>}
    {create && canCreate && <Modal isOpen title="Tạo tài khoản" size="xl" onClose={() => { if (!saving) setCreate(false); }}
      footer={<>
        {modalError && <p role="alert" className="mr-auto min-w-0 text-sm text-red-700">{modalError}</p>}
        <Button variant="outline" disabled={saving} onClick={() => setCreate(false)}>Hủy</Button>
        <Button type="submit" form="create-fleet-account" icon={<UserPlus size={16} />} disabled={saving || !form.groupId || (form.role === 'DRIVER' ? !selectedEmployee : !form.username.trim() || !form.fullName.trim()) || itCreate && !createComplexes.length}>
          {saving ? 'Đang tạo...' : 'Lưu tài khoản'}
        </Button>
      </>}>
      <form id="create-fleet-account" onSubmit={save} className="grid items-start gap-5 text-slate-800 md:grid-cols-2">
        <section className="min-w-0 space-y-3">
          <h4 className="flex items-center gap-2 text-base font-bold text-emerald-900"><UserRound size={19} />Thông tin tài khoản</h4>
          <label className="block text-sm font-semibold">Nhóm quyền *<SelectText aria-label="Nhóm quyền tạo tài khoản" required className={createInput} value={form.groupId || ''} onChange={value => {
            const code = groups.find(group => group.id === Number(value))?.code;
            setSelectedEmployee(null);
            setForm({ ...form, employeeRecordId: null, username: '', fullName: '', enterpriseId: undefined, groupId: Number(value), role: code === 'DRIVER' ? 'DRIVER' : 'FARM_MANAGER', managementUnitIds: [],
              password: code === 'A05' && form.password === empty.password ? '' : form.password });
          }}><option value="">Chọn chức danh / Nhóm quyền</option>{groups.filter(group => group.isActive && (!itAdmin || group.code !== IT_GROUP)).map(group => <option key={group.id} value={group.id}>{group.code} · {group.name}</option>)}</SelectText></label>
          {form.role === 'DRIVER' || fixedCreate ? <>
            <AccountEmployeeSelect groupCode={createGroupCode} value={form.employeeRecordId} onChange={employee => {
              setSelectedEmployee(employee);
              setForm({ ...form, employeeRecordId: employee?.id ?? null, username: (fixedCreate && form.ssoOnly ? employee?.email : employee?.empCode) || '', fullName: employee?.fullName || '', unit: employee?.complex || '',
                enterpriseId: undefined, managementUnitIds: [] });
            }} />
            <label className="block text-sm font-semibold">Tên đăng nhập<input readOnly aria-label="Tên đăng nhập" className={createInput} value={form.username} /></label>
          </> : <>
            <label className="block text-sm font-semibold">{form.ssoOnly ? 'Email Workspace *' : 'Tên đăng nhập hoặc email *'}<input required aria-label="Tên đăng nhập" autoComplete="off" maxLength={191} type={form.ssoOnly ? 'email' : 'text'} placeholder={form.ssoOnly ? 'vd: nguyen.van.a@thaco.com.vn' : 'vd: nguyen.van.a hoặc email'} className={createInput} value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} /></label>
            <label className="block text-sm font-semibold">Họ và tên *<input required aria-label="Họ và tên" placeholder="Nhập họ và tên" maxLength={191} className={createInput} value={form.fullName} onChange={e => setForm({ ...form, fullName: e.target.value })} /></label>
          </>}
          {form.role !== 'DRIVER' && <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2.5">
            <input type="checkbox" className="h-4 w-4 shrink-0 accent-emerald-700" aria-label="Chỉ đăng nhập qua SSO Workspace" checked={form.ssoOnly} onChange={e => setForm({ ...form, ssoOnly: e.target.checked, ...(fixedCreate && { username: (e.target.checked ? selectedEmployee?.email : selectedEmployee?.empCode) || '' }) })} />
            <span className="text-sm font-semibold">Chỉ đăng nhập qua SSO Workspace
              <span className="block text-xs font-normal text-slate-600">Dùng email Workspace, không cần mật khẩu.</span>
            </span>
          </label>}
          {!(form.ssoOnly && form.role !== 'DRIVER') && <label className="block text-sm font-semibold">Mật khẩu khởi tạo *<input required minLength={6} type="password" autoComplete="new-password" aria-label="Mật khẩu khởi tạo" className={createInput} value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></label>}
        </section>
        <section className="min-w-0 space-y-3 border-t border-slate-200 pt-4 md:border-l md:border-t-0 md:pl-5 md:pt-0">
          <h4 className="flex items-center gap-2 text-base font-bold text-emerald-900"><Building2 size={19} />Đơn vị và phạm vi dữ liệu</h4>
          {fixedCreate ? unitHint : itCreate ? <ComplexScopePicker options={complexes} value={createComplexes} onChange={setCreateComplexes} /> : <>
            <label className="block text-sm font-semibold">Khu liên hợp<SelectText aria-label="Khu liên hợp" className={createInput} value={form.unit} onChange={value => setForm({ ...form, unit: value, enterpriseId: '', managementUnitIds: [] })}><option value="">Chọn Khu liên hợp</option>{complexes.map(row => <option key={row.id} value={row.code}>{row.name}</option>)}</SelectText></label>
            {!repairCreate && <>{showEnterprise && <label className="block text-sm font-semibold">Đơn vị xí nghiệp (nếu có)<SelectText aria-label="Đơn vị xí nghiệp" className={createInput} value={createEnterpriseId} onChange={value => setForm({ ...form, enterpriseId: value })}><option value="">Chọn xí nghiệp</option>{enterprises.filter(row => row.complexCode === form.unit).map(row => <option key={row.id} value={row.id}>{row.code} · {row.name}</option>)}</SelectText></label>}{form.role === 'FARM_MANAGER' ? !form.unit ? (
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">
                <p className="mb-1 font-semibold text-slate-800">Đơn vị cơ giới / Phạm vi xe</p>
                Chọn khu liên hợp để xem các đơn vị và phạm vi xe tương ứng.
              </div>
            ) : <fieldset className="space-y-2 rounded-xl border p-3"><legend className="px-1 text-xs font-semibold">Đơn vị cơ giới / Phạm vi xe</legend><ManagementUnitTree ariaLabel="Đơn vị cơ giới / Phạm vi xe" units={units.filter(unit => unit.complexCode === form.unit)} selectableIds={selectableUnits.map(unit => unit.id)} allowWholeComplex={!!createGroupCode && !usesFixedUnitScope(createGroupCode)} multiple={createGroupCode !== 'A05'} value={form.managementUnitIds} onChange={ids => setForm({ ...form, managementUnitIds: ids })} /></fieldset> : <p className="text-xs text-slate-500">Đơn vị cơ giới của nhân viên: {selectedEmployee?.team || selectedEmployee?.enterprise || 'Chọn nhân viên để xem đơn vị'}. Tài xế chỉ xem xe và công việc được giao cho mình.</p>}</>}
          </>}
          {form.role === 'DRIVER' && <p className="text-sm text-slate-600">Tài xế cần mật khẩu để đăng nhập ứng dụng di động.</p>}
        </section>
      </form>
    </Modal>}
    {detail && <Modal isOpen onClose={() => setDetail(null)} title={detail.fullName} subtitle={`@${detail.username}`} size="lg"><div className="space-y-4"><DetailSection title="Thông tin tài khoản" columns={2}><DetailField label="Tài khoản" value={detail.username} mono /><DetailField label="Trạng thái" badge={<span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${detail.isActive ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200' : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'}`}>{detail.isActive ? 'Hoạt động' : 'Ngưng hoạt động'}</span>} /><DetailField label="Nhóm quyền" value={groupLabel(detail)} /><DetailField label="Đơn vị xí nghiệp" value={detail.enterprise?.name || 'Chưa gán'} /><DetailField label="Đơn vị cơ giới / Phạm vi xe" value={isCatalogAdmin(detail) ? 'Toàn hệ thống' : detail.role === 'DRIVER' ? `${detail.employeeRecord?.team || detail.employeeRecord?.enterprise || 'Theo hồ sơ nhân viên'} · Chỉ công việc được giao` : detail.driverManagementScopes?.map(scope => scope.managementUnit?.name || (scope.managementUnitId ? String(scope.managementUnitId) : 'Toàn KLH được cấp')).join(' · ') || 'Chưa cấp'} className="sm:col-span-2" /><DetailField label="Email" value={detail.employeeRecord?.email || (detail.username.includes('@') ? detail.username : 'Chưa khai báo')} />{detail.employeeRecord && <DetailField label="Hồ sơ tài xế / nhân sự" value={detail.employeeRecord.empCode} mono />}</DetailSection>{!isCatalogAdmin(detail) && !protectedAccount(detail) && allowed('password') && <form onSubmit={changePassword} className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/60 p-4"><h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">Đổi mật khẩu tài khoản</h4><label className="block text-xs font-semibold text-slate-700">Mật khẩu mới<input type="password" required minLength={6} autoComplete="new-password" aria-label="Mật khẩu mới" value={password} onChange={e => setPassword(e.target.value)} className={input} /></label><div className="flex justify-end"><Button type="submit" disabled={saving} icon={<KeyRound size={16} />}>Cập nhật mật khẩu</Button></div></form>}{modalError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{modalError}</p>}{message && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">{message}</p>}</div></Modal>}
  </div>;
}
