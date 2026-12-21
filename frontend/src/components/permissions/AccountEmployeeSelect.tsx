import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { REPAIR_STAFF_GROUP, usesFixedUnitScope } from '../../../../backend/src/permissions/permission-catalog';
import { EMPLOYEE_ACTORS, isEmployeeDriver, softwareRoleLabel } from '../../config/employeeActors';
import { normalizeMasterDataKey } from '../../utils/masterDataNormalization';
import { SearchableSelect } from '../common/SearchableSelect';

export interface AccountEmployee {
  id: number;
  empCode: string;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  businessUnit?: string | null;
  complex?: string | null;
  enterprise?: string | null;
  team?: string | null;
  position?: string | null;
  softwareRole?: string;
  isFleetDriver?: boolean;
  status: string;
}

export function accountEmployeeEnterpriseId(employee: AccountEmployee | null, enterprises: ReadonlyArray<{
  id: string; code: string; name: string; complexCode: string;
}>) {
  const enterprise = normalizeMasterDataKey(employee?.enterprise);
  if (!employee?.complex || !enterprise) return '';
  const matches = enterprises.filter(row => row.complexCode === employee.complex &&
    [row.code, row.name].some(value => normalizeMasterDataKey(value) === enterprise));
  return matches.length === 1 ? matches[0].id : '';
}

const profileInput = 'mt-1 block w-full min-w-0 rounded-lg border border-slate-200 bg-white p-2 text-sm';

export function AccountEmployeeSelect({ value, onChange, groupCode, initialEmail = '', optional = false }: {
  value: number | null;
  /** The employee record is not required (Workspace account approval). */
  optional?: boolean;
  groupCode?: string;
  /** Prefills the Workspace email and selects its employee once the list is loaded. */
  initialEmail?: string;
  onChange: (employee: AccountEmployee | null) => void;
}) {
  const inputId = useId();
  const [employees, setEmployees] = useState<AccountEmployee[]>([]);
  const [error, setError] = useState('');
  const [emailQuery, setEmailQuery] = useState(initialEmail);
  useEffect(() => {
    let active = true;
    apiClient.get('/catalogs/employees/list').then(response => {
      if (!Array.isArray(response.data.data)) throw new Error('Dữ liệu nhân viên không hợp lệ.');
      if (active) setEmployees(response.data.data);
    }).catch(() => { if (active) setError('Không tải được Danh mục nhân viên.'); });
    return () => { active = false; };
  }, []);
  const employee = employees.find(row => row.id === value);
  const eligible = employees.filter(row => ['Hoạt động', 'Đang làm việc'].includes(row.status) && (usesFixedUnitScope(groupCode) ? row.softwareRole !== REPAIR_STAFF_GROUP && !!row.complex : row.softwareRole === REPAIR_STAFF_GROUP
    ? !groupCode || groupCode === REPAIR_STAFF_GROUP
    : groupCode !== REPAIR_STAFF_GROUP && (EMPLOYEE_ACTORS.some(role => role.code === row.softwareRole) || isEmployeeDriver(row))));
  const typedEmail = emailQuery.trim().toLowerCase();
  const emailMatches = typedEmail.includes('@') ? eligible.filter(row => row.email?.trim().toLowerCase() === typedEmail) : [];
  const findByEmail = (text: string) => {
    setEmailQuery(text);
    const email = text.trim().toLowerCase();
    const matches = email.includes('@') ? eligible.filter(row => row.email?.trim().toLowerCase() === email) : [];
    if (matches.length === 1 && matches[0].id !== value) onChange(matches[0]);
  };
  useEffect(() => {
    if (initialEmail && employees.length && !value) findByEmail(initialEmail);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employees]);
  return <div className="space-y-2">
    <label className="block text-xs font-semibold">Email Workspace của người dùng
      <input type="email" aria-label="Email Workspace" autoComplete="off" value={emailQuery} onChange={event => findByEmail(event.target.value)}
        placeholder="vd: nguyen.van.a@thagrico.vn" className="mt-1 h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base sm:text-sm" />
    </label>
    {typedEmail.includes('@') && emailMatches.length !== 1 && <p role="status" className={`text-xs ${optional ? 'text-slate-500' : 'text-amber-700'}`}>{emailMatches.length
      ? 'Email này trùng trên nhiều hồ sơ nhân viên; chọn đúng nhân viên bên dưới hoặc chỉnh Danh mục nhân viên.'
      : optional ? 'Không có hồ sơ nhân viên với email này. Có thể duyệt không cần hồ sơ: chọn Khu liên hợp bên dưới.'
        : 'Không có nhân viên đang làm việc (đã phân vai trò phần mềm) với email này. Bổ sung email tại Danh mục nhân viên trước.'}</p>}
    <label htmlFor={inputId} className="block text-xs font-semibold">{optional ? 'Hồ sơ nhân viên (không bắt buộc)' : 'Nhân viên *'}</label>
    <SearchableSelect appearance="form" inputId={inputId} ariaLabel="Nhân viên tạo tài khoản"
      className="h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base text-slate-800 sm:text-sm"
      ignoreDiacritics required={!optional} emptyValue="" value={value ? String(value) : ''}
      onChange={id => onChange(employees.find(row => row.id === Number(id)) ?? null)}
      options={eligible
        .map(row => ({ value: String(row.id), label: `${row.empCode} · ${row.fullName}`, subLabel: row.email || 'Chưa khai báo email' }))}
      placeholder="Tìm theo mã hoặc họ tên từ danh mục" />
    {employee && <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
      <label className="block">Họ và tên
        <input readOnly value={employee.fullName} className={profileInput} />
      </label>
      <label className="block">Email *
        <input type="email" required readOnly value={employee.email || ''} placeholder="Chưa khai báo" className={profileInput} />
      </label>
      <label className="block">Đơn vị theo hồ sơ
        <input readOnly value={employee.team || employee.enterprise || employee.businessUnit || ''} placeholder="Chưa khai báo" className={profileInput} />
      </label>
      <p>{employee.position || 'Chưa khai báo chức danh'} · {isEmployeeDriver(employee) && (!employee.softwareRole || employee.softwareRole === 'EMPLOYEE') ? 'Tài xế' : softwareRoleLabel(employee.softwareRole)}</p>
      <p>SĐT: {employee.phone || 'Chưa khai báo'}</p>
    </div>}
    <p className="text-xs text-slate-500">Cập nhật thông tin tại <Link to="/danh-muc/nhan-vien" className="text-teal-800 underline">Danh mục nhân viên</Link>.</p>
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
  </div>;
}
