import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { apiClient } from '../../api/client';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { isEmployeeDriver } from '../../config/employeeActors';
import type { EmployeeRecord } from '../permissions/EmployeesManagementPage';

export type DriverUnit = { id: number; name: string; code: string; complexCode: string };
const key = (s: string) => s.trim().normalize('NFC').toLocaleLowerCase('vi-VN');
export function driverInUnit(person: EmployeeRecord, unit: DriverUnit) {
  return person.complex === unit.complexCode && [person.team, person.enterprise, person.farm].some(field =>
    field?.split(' · ').some(name => [key(unit.name), key(unit.code)].includes(key(name))));
}

const selectClass = 'mt-1 w-full min-h-11 rounded-xl border border-slate-300 bg-white pl-3 pr-10 text-base font-normal text-slate-900 sm:text-sm';
const indicator = <ChevronDown aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />;
const profile = [['empCode','Mã nhân viên'], ['fullName','Họ tên'], ['position','Chức danh'], ['phone','Điện thoại'],
  ['email','Email'], ['joinedDate','Ngày vào làm'], ['idCardNumber','Số giấy tờ tùy thân']] as const;
const licenses = [['licenseClass','Hạng GPLX'], ['licenseNumber','Số GPLX'], ['licenseExpiryDate','Hạn GPLX'],
  ['healthCheckExpiryDate','Hạn khám sức khỏe']] as const;

export function DriverEditor({ editing, employees, units, close, saved }: {
  editing: EmployeeRecord | null; employees: EmployeeRecord[]; units: DriverUnit[];
  close: () => void; saved: () => void;
}) {
  const [manual, setManual] = useState(false);
  const [unitId, setUnitId] = useState(String((editing ? units.find(u => driverInUnit(editing,u)) : units.length === 1 ? units[0] : null)?.id || ''));
  const unit = units.find(u => String(u.id) === unitId);
  const [employee, setEmployee] = useState(editing);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [leader, setLeader] = useState(!!editing?.isTeamLeader);
  const candidates = unit ? employees.filter(person => !isEmployeeDriver(person) && driverInUnit(person,unit)
    && ['Hoạt động','Đang làm việc'].includes(person.status)) : [];
  const fields = [...(manual || editing && !editing.hrmSourceId ? profile : []), ...licenses];
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!unit || (!employee && !manual) || busy) return;
    const form = new FormData(event.currentTarget);
    const data = { managementUnitId: unit.id, isTeamLeader: leader, expectedUpdatedAt: employee?.updatedAt,
      ...Object.fromEntries(fields.filter(([name]) => (!employee && manual || name !== 'idCardNumber') &&
        (!employee || (employee[name] || '') !== form.get(name))).map(([name]) => [name,form.get(name)])) };
    setBusy(true); setError('');
    try {
      if (editing) await apiClient.patch('/catalogs/unit-drivers/' + editing.id, data);
      else await apiClient.post('/catalogs/unit-drivers/records', { ...data, employeeId: employee?.id });
      saved();
    } catch (failure) { setError(apiErrorMessage(failure)); setBusy(false); }
  }
  return <Modal isOpen onClose={() => !busy && close()} title={editing ? 'Sửa tài xế' : 'Thêm tài xế'} size="lg" hideFooter>
    <form onSubmit={submit} className="space-y-4 text-sm">
      {!editing && <div className="flex gap-2">
        {['Chọn nhân viên', 'Tạo hồ sơ mới'].map((text,i) => <Button type="button" key={text} disabled={busy} aria-pressed={manual === !!i}
          variant={manual === !!i ? 'primary' : 'outline'} onClick={() => { setManual(!!i); setEmployee(null); setLeader(false); setError(''); }}>{text}</Button>)}
      </div>}
      <label className="block font-semibold">Đơn vị *
        <span className="relative block"><SearchableSelect appearance="form" className={selectClass} required ignoreDiacritics ariaLabel="Đơn vị tài xế" value={unitId} disabled={busy || !!editing} placeholder="Chọn đơn vị"
          options={units.map(row => ({ value: String(row.id), searchText: row.code, label: row.name.replace(/\s+\([A-Z0-9_-]+\)\s*$/, '') }))}
          onChange={id => { setUnitId(id); setEmployee(null); setLeader(false); }} />{indicator}</span>
      </label>
      {!manual && !editing && <label className="block font-semibold">Nhân viên *
        <span className="relative block"><SearchableSelect appearance="form" className={selectClass} required ignoreDiacritics ariaLabel="Nhân viên làm tài xế" value={String(employee?.id || '')} disabled={busy || !unit}
          placeholder="Tìm theo mã hoặc họ tên" options={candidates.map(row => ({ value: String(row.id), label: row.fullName, subLabel: row.empCode }))}
          onChange={id => { setEmployee(candidates.find(p => String(p.id) === id) || null); setLeader(false); setError(''); }} />{indicator}</span>
      </label>}
      {manual && <p className="text-slate-600">Hồ sơ sẽ được lưu vào Quản lý nhân viên của đơn vị đã chọn.</p>}
      {employee && <p className="rounded-lg bg-slate-50 p-3 font-semibold">{employee.fullName} · {employee.empCode}</p>}
      {(employee || manual) && <>
        <fieldset key={employee?.id || 'manual'} disabled={busy} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {fields.filter(([name]) => name !== 'idCardNumber' || manual).map(([name,label]) => {
            const required = ['empCode','fullName'].includes(name) || !editing && ['licenseNumber','licenseExpiryDate'].includes(name);
            return <label key={name} className="font-semibold">{label}{required && ' *'}
              <input className="mt-1 block min-h-10 w-full rounded-xl border border-slate-300 px-3 font-normal" name={name}
                type={name.endsWith('Date') ? 'date' : name === 'email' ? 'email' : 'text'} maxLength={191}
                defaultValue={employee?.[name] || (name === 'position' ? 'Tài xế' : '')} required={required} />
            </label>;
          })}
        </fieldset>
        <label className="flex items-center gap-3 rounded-xl border p-3 font-semibold">
          <input type="checkbox" disabled={busy} checked={leader} onChange={event => setLeader(event.target.checked)} className="h-5 w-5 accent-emerald-700" />
          Gán tài xế làm Đội trưởng
        </label>
      </>}
      {error && <p role="alert" className="text-rose-800">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={busy} onClick={close}>Hủy</Button>
        <Button type="submit" disabled={busy || !unit || !(employee || manual)}>{busy ? 'Đang lưu…' : 'Lưu tài xế'}</Button>
      </div>
    </form>
  </Modal>;
}
