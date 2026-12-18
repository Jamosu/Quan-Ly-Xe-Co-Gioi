import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../../api/client';
import { SearchableSelect } from '../common/SearchableSelect';

export interface AccountEmployee {
  id: number;
  empCode: string;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  complex?: string | null;
  enterprise?: string | null;
  team?: string | null;
  position?: string | null;
  status: string;
}

export function AccountEmployeeSelect({ value, onChange }: {
  value: number | null;
  onChange: (employee: AccountEmployee | null) => void;
}) {
  const [employees, setEmployees] = useState<AccountEmployee[]>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    apiClient.get('/catalogs/employees/list').then(response => {
      if (!Array.isArray(response.data.data)) throw new Error('Dữ liệu nhân viên không hợp lệ.');
      if (active) setEmployees(response.data.data);
    }).catch(() => { if (active) setError('Không tải được Danh mục nhân viên.'); });
    return () => { active = false; };
  }, []);
  const employee = employees.find(row => row.id === value);
  return <div className="space-y-2">
    <label className="block text-xs font-semibold">Nhân viên *</label>
    <SearchableSelect ariaLabel="Nhân viên tạo tài khoản" value={value ? String(value) : ''}
      onChange={id => onChange(employees.find(row => row.id === Number(id)) ?? null)}
      options={employees.filter(row => ['Hoạt động', 'Đang làm việc'].includes(row.status))
        .map(row => ({ value: String(row.id), label: `${row.empCode} · ${row.fullName}`, subLabel: row.email || 'Chưa khai báo email' }))}
      placeholder="Chọn từ Danh mục nhân viên" />
    {employee && <div className="rounded-xl bg-slate-50 p-3 text-xs">
      <p>{employee.team || employee.enterprise || employee.complex || 'Chưa khai báo đơn vị'} · {employee.position || 'Chưa khai báo chức danh'}</p>
      <label className="mt-2 block">Email *
        <input type="email" required readOnly value={employee.email || ''} placeholder="Chưa khai báo"
          className="mt-1 block w-full rounded-lg border border-slate-200 bg-white p-2 text-sm" />
      </label>
      <p className="mt-1">SĐT: {employee.phone || 'Chưa khai báo'}</p>
    </div>}
    <p className="text-xs text-slate-500">Cập nhật email và thông tin nhân viên tại <Link to="/danh-muc/nhan-vien" className="text-teal-800 underline">Danh mục nhân viên</Link>.</p>
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
  </div>;
}
