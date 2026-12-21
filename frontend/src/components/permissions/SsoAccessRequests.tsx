import { useEffect, useState } from 'react';
import { CheckCircle2, Search, UserPlus, XCircle } from 'lucide-react';
import { apiClient } from '../../api/client';
import { DriverManagementUnit, isRegionalManagementUnit } from '../../api/driverManagementApi';
import { canAssignFleetGroup, DRIVER_GROUP, IT_GROUP, REPAIR_STAFF_GROUP, usesFixedUnitScope } from '../../../../backend/src/permissions/permission-catalog';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { SelectText } from '../common/SelectText';
import { AccountEmployee, AccountEmployeeSelect } from './AccountEmployeeSelect';
import { ComplexScopePicker } from './ComplexScopePicker';
import { ManagementUnitTree } from './ManagementUnitTree';

export interface SsoRequest {
  id: number; username: string; fullName: string; createdAt: string;
  employeeRecord?: AccountEmployee | null;
}
type Group = { id: number; code: string; name: string; isActive: boolean };

const searchKey = (value: string) => value.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/\s+/g, '');

const input = 'mt-1 block w-full rounded-lg border border-slate-200 bg-white p-2 text-sm';

/** Workspace SSO access requests: the Admin approves with name, KLH, group and area, or rejects. */
export function SsoAccessRequests({ requests, groups, units, complexes, focusId, onDone }: {
  requests: SsoRequest[];
  groups: Group[];
  units: DriverManagementUnit[];
  complexes: Array<{ code: string; name: string }>;
  focusId?: number;
  onDone: () => Promise<void> | void;
}) {
  const [query, setQuery] = useState('');
  const [match, setMatch] = useState('');
  const [filterComplex, setFilterComplex] = useState('');
  const [approving, setApproving] = useState<SsoRequest | null>(null);
  const [rejecting, setRejecting] = useState<SsoRequest | null>(null);
  const [linked, setLinked] = useState<AccountEmployee | null>(null);
  const [groupId, setGroupId] = useState(0);
  const [level, setLevel] = useState<'COMPLEX' | 'UNIT'>('COMPLEX');
  const [unitIds, setUnitIds] = useState<number[]>([]);
  const [reason, setReason] = useState('');
  const [additional, setAdditional] = useState<string[]>([]);
  const [complexCode, setComplexCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const openApprove = (request: SsoRequest) => {
    setLinked(null); setApproving(request); setGroupId(0); setLevel('COMPLEX'); setUnitIds([]); setError('');
    setComplexCode(''); setAdditional([]); setFullName(request.fullName);
  };
  useEffect(() => {
    const focused = focusId ? requests.find(request => request.id === focusId) : undefined;
    if (focused && !approving && !rejecting) openApprove(focused);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusId, requests.length]);
  if (!requests.length) return null;
  const needle = searchKey(query);
  const filtered = requests.filter(request => {
    const employee = request.employeeRecord;
    if (match && (match === 'linked') !== !!employee) return false;
    if (filterComplex && employee?.complex !== filterComplex) return false;
    return !needle || [request.username, request.fullName, employee?.fullName, employee?.empCode]
      .some(value => value && searchKey(value).includes(needle));
  });
  const filtering = !!(query || match || filterComplex);

  const options = groups.filter(group => group.isActive && ![DRIVER_GROUP, REPAIR_STAFF_GROUP].includes(group.code)
    && canAssignFleetGroup('FARM_MANAGER', undefined, group.code));
  const groupCode = groups.find(group => group.id === groupId)?.code;
  const fixedUnits = usesFixedUnitScope(groupCode);
  const scopeLevel = groupCode === IT_GROUP ? 'COMPLEX' : fixedUnits ? 'UNIT' : level;
  const employee = approving?.employeeRecord ?? (fixedUnits ? linked : null);
  const complex = employee ? employee.complex || '' : complexCode;
  const complexUnits = units.filter(unit => unit.complexCode === complex);
  const missing = fixedUnits && employee?.softwareRole !== groupCode ? 'Chọn nhân sự đã có vai trò trùng với nhóm quyền.' : !complex ? (employee ? 'Hồ sơ liên kết chưa có Khu liên hợp.' : 'Chọn Khu liên hợp của tài khoản.')
    : !employee && !fullName.trim() ? 'Nhập họ và tên.'
      : !groupId ? 'Chọn nhóm quyền.'
        : !fixedUnits && scopeLevel === 'UNIT' && !unitIds.length ? 'Chọn khu vực / đơn vị được cấp.' : '';

  const approve = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); if (!approving || missing) return;
    setSaving(true); setError('');
    try {
      const password = new FormData(event.currentTarget).get('password');
      await apiClient.post(`/permission-groups/accounts/${approving.id}/sso-approve`, {
        ...(fixedUnits && linked ? { employeeRecordId: linked.id } : employee ? {} : { complexCode, fullName: fullName.trim() }),
        ...(groupCode === IT_GROUP && additional.length ? { complexes: [complex, ...additional] } : {}),
        ...(password ? { password } : { useInitialPassword: true }),
        groupId, scopeLevel, managementUnitIds: scopeLevel === 'UNIT' ? unitIds : [],
      });
      setApproving(null); await onDone();
    } catch (err: any) { setError(String(err?.response?.data?.message || 'Không duyệt được yêu cầu.')); }
    finally { setSaving(false); }
  };
  const reject = async (event: React.FormEvent) => {
    event.preventDefault(); if (!rejecting) return;
    setSaving(true); setError('');
    try {
      await apiClient.post(`/permission-groups/accounts/${rejecting.id}/sso-reject`, reason.trim() ? { reason: reason.trim() } : {});
      setRejecting(null); setReason(''); await onDone();
    } catch (err: any) { setError(String(err?.response?.data?.message || 'Không từ chối được yêu cầu.')); }
    finally { setSaving(false); }
  };

  return <section aria-label="Yêu cầu cấp tài khoản từ Workspace" className="rounded-xl border border-b-[3px] border-amber-300 bg-amber-50/60 p-3 shadow-2xs">
    <h2 className="flex items-center gap-2 text-sm font-bold text-amber-900"><UserPlus size={16} /> Yêu cầu cấp tài khoản từ Workspace ({filtering ? filtered.length + '/' : ''}{requests.length})</h2>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <label className="relative min-w-0 flex-[2_1_18rem]">
        <Search size={16} aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input type="search" aria-label="Tìm yêu cầu cấp tài khoản" placeholder="Tìm họ tên, email, mã nhân viên…"
          className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm"
          value={query} onChange={event => setQuery(event.target.value)} />
      </label>
      <div className="min-w-0 flex-[1_1_13rem]">
        <SelectText aria-label="Trạng thái khớp hồ sơ" className={input} value={match} onChange={value => {
          setMatch(value);
          if (value === 'unlinked') setFilterComplex('');
        }}>
          <option value="">Tất cả hồ sơ</option>
          <option value="linked">Đã khớp nhân viên</option>
          <option value="unlinked">Chưa khớp nhân viên</option>
        </SelectText>
      </div>
      <div className="min-w-0 flex-[1_1_13rem]">
        <SelectText aria-label="Khu liên hợp theo hồ sơ" className={input} value={filterComplex}
          disabled={match === 'unlinked'} onChange={setFilterComplex}>
          <option value="">Tất cả Khu liên hợp</option>
          {complexes.map(row => <option key={row.code} value={row.code}>{row.name}</option>)}
        </SelectText>
      </div>
      <Button type="button" variant="outline" disabled={!filtering} onClick={() => {
        setQuery(''); setMatch(''); setFilterComplex('');
      }}>Xóa bộ lọc</Button>
    </div>
    <ul className="mt-2 divide-y divide-amber-100 rounded-lg bg-white">
      {!filtered.length && <li role="status" className="p-5 text-center text-sm text-slate-500">Không có yêu cầu phù hợp với bộ lọc.</li>}
      {filtered.map(request => <li key={request.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
        <div className="min-w-0">
          <p className="font-semibold text-slate-800">{request.employeeRecord?.fullName || request.fullName} <span className="break-all font-mono text-xs text-slate-500">{request.username}</span></p>
          <p className="text-xs text-slate-500">{request.employeeRecord ? `Nhân viên ${request.employeeRecord.empCode} · ${complexes.find(row => row.code === request.employeeRecord?.complex)?.name || request.employeeRecord.complex || 'Chưa có KLH'}` : 'Chưa khớp hồ sơ nhân viên'} · Gửi lúc {new Date(request.createdAt).toLocaleString('vi-VN')}</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" icon={<CheckCircle2 size={16} />} onClick={() => openApprove(request)}>Duyệt</Button>
          <Button type="button" variant="outline" icon={<XCircle size={16} />} onClick={() => { setRejecting(request); setReason(''); setError(''); }}>Từ chối</Button>
        </div>
      </li>)}
    </ul>

    {approving && <Modal isOpen onClose={() => !saving && setApproving(null)} title={`Duyệt yêu cầu — ${approving.username}`} size="md"><form onSubmit={approve} className="space-y-4">
      {approving.employeeRecord
        ? <p className="rounded-lg bg-slate-50 p-3 text-sm">Nhân viên: <b>{approving.employeeRecord.empCode} · {approving.employeeRecord.fullName}</b><br />Khu liên hợp: {complexes.find(row => row.code === complex)?.name || complex || 'Chưa có'}</p>
        : fixedUnits ? <AccountEmployeeSelect key={groupCode} value={linked?.id ?? null} onChange={setLinked} groupCode={groupCode} initialEmail={approving.username} /> : <>
            <label className="block text-sm">Họ và tên<input aria-label="Họ và tên tài khoản" maxLength={191} className={input} value={fullName} onChange={event => setFullName(event.target.value)} /></label>
            <label className="block text-sm">Khu liên hợp<SelectText aria-label="Khu liên hợp tài khoản" className={input} value={complexCode} onChange={value => { setComplexCode(value); setAdditional([]); setUnitIds([]); }}>
              <option value="">Chọn Khu liên hợp</option>
              {complexes.map(row => <option key={row.code} value={row.code}>{row.name}</option>)}
            </SelectText></label>
        </>}
      <label className="block text-sm">Nhóm quyền<SelectText aria-label="Nhóm quyền duyệt" className={input} value={groupId} onChange={value => { setGroupId(Number(value)); setLinked(null); setAdditional([]); setUnitIds([]); }}>
        {!groupId && <option value={0}>Chọn nhóm quyền</option>}
        {options.map(group => <option key={group.id} value={group.id}>{group.code} · {group.name}</option>)}
      </SelectText></label>
      {groupCode === IT_GROUP && complex && complexes.some(item => item.code !== complex) &&
        <ComplexScopePicker options={complexes.filter(item => item.code !== complex)} label="Cấp thêm Khu liên hợp" value={additional} onChange={setAdditional} />}
      {!fixedUnits && groupCode !== IT_GROUP && <label className="block text-sm">Khu vực được cấp<SelectText aria-label="Khu vực được cấp" className={input} value={level} onChange={value => { setLevel(value as 'COMPLEX' | 'UNIT'); setUnitIds([]); }}>
        <option value="COMPLEX">Toàn bộ đơn vị trong Khu liên hợp</option>
        <option value="UNIT">Chọn khu vực / đơn vị cụ thể</option>
      </SelectText></label>}
      {!fixedUnits && scopeLevel === 'UNIT' && complex && <ManagementUnitTree ariaLabel="Khu vực duyệt" units={complexUnits} value={unitIds} onChange={setUnitIds}
        multiple={groupCode !== 'A05'} selectableIds={groupCode === 'A05' ? complexUnits.filter(unit => !isRegionalManagementUnit(unit)).map(unit => unit.id) : undefined} />}
      <p className="text-xs text-slate-500">{groupCode === IT_GROUP ? 'A06 áp dụng các quyền của nhóm trong KLH chính và các KLH được chọn thêm.' : fixedUnits ? 'Phân công xí nghiệp tại Cơ cấu đơn vị sau khi duyệt.' : 'Quyền thao tác theo Nhóm quyền, dữ liệu theo khu vực được cấp.'} Tài xế và nhân sự sửa chữa được tạo tại Tạo tài khoản.</p>
      <label className="block text-sm">Mật khẩu Fleet khởi tạo
        <input name="password" aria-label="Mật khẩu Fleet khởi tạo" type="password" autoComplete="new-password" placeholder="Để trống để dùng mật khẩu mặc định" minLength={6} maxLength={128} className={input} />
        <span className="text-xs text-slate-500">Bỏ trống để dùng mật khẩu mặc định của Fleet. Đăng nhập qua Workspace vẫn được giữ.</span>
      </label>
      {(error || missing) && <p role="alert" className={`text-sm ${error ? 'text-red-700' : 'text-slate-500'}`}>{error || missing}</p>}
      <Button type="submit" disabled={saving || !!missing}>{saving ? 'Đang duyệt...' : 'Duyệt và kích hoạt'}</Button>
    </form></Modal>}

    {rejecting && <Modal isOpen onClose={() => !saving && setRejecting(null)} title={`Từ chối yêu cầu — ${rejecting.username}`} size="sm"><form onSubmit={reject} className="space-y-4">
      <label className="block text-sm">Lý do (không bắt buộc)<textarea aria-label="Lý do từ chối" maxLength={500} rows={3} className={input} value={reason} onChange={event => setReason(event.target.value)} /></label>
      <p className="text-xs text-slate-500">Tài khoản giữ trạng thái khóa; người dùng được báo yêu cầu đã bị từ chối khi mở lại từ Workspace.</p>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <Button type="submit" variant="outline" disabled={saving}>{saving ? 'Đang lưu...' : 'Từ chối yêu cầu'}</Button>
    </form></Modal>}
  </section>;
}
