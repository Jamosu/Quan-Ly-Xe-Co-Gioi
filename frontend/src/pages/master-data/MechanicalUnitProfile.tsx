import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { X } from 'lucide-react';
import { apiErrorMessage } from '../../api/apiError';
import { driverManagementApi, type DriverManagementUnit, type MechanicalDirectoryRow, type UnitPersonnelHistory } from '../../api/driverManagementApi';
import type { OperationalLocation } from '../../api/scheduling';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { SelectText } from '../../components/common/SelectText';
import type { CatalogItem } from '../../data/catalogData';
import type { EmployeeRecord } from '../permissions/EmployeesManagementPage';
import { directoryRegions } from '../../../../backend/src/common/utils/mechanical-directory-region';
import { UnitRegionScope } from './UnitRegionScope';
import { unitTypeLabel, unitTypeLabels } from '../../data/driverCatalogData';

const input = 'min-h-10 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm';
const personnelInput = 'min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm';

export function ProfileField({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return <div className={wide ? 'min-w-0 sm:col-span-2' : 'min-w-0'}>
    <div className="mb-1 text-xs font-medium text-slate-500">{label}</div>
    <div className="min-h-8 whitespace-pre-wrap break-words text-sm text-slate-900">{children == null || children === '' ? '—' : children}</div>
  </div>;
}

export function depotSummary(unit: DriverManagementUnit | null): string {
  if (!unit) return '';
  const mainId = unit.mainDepotId ?? unit.mainDepot?.id;
  const names = unit.depots?.map(link => link.depotId === mainId ? `${link.depot.name} (Bãi chính)` : link.depot.name);
  return names?.length ? names.join(' · ') : unit.mainDepot ? `${unit.mainDepot.name} (Bãi chính)` : '';
}

function infoFor(row: MechanicalDirectoryRow, regions: CatalogItem[]) {
  const unit = row.unit;
  const mainDepotId = String(unit?.mainDepotId ?? unit?.mainDepot?.id ?? '');
  const regionId = unit?.regionCatalogId && regions.some(region => region.id === unit.regionCatalogId)
    ? unit.regionCatalogId : directoryRegions(row, regions)[0]?.id ?? '';
  return {
    name: row.name, code: unit?.managementCode ?? unit?.code ?? row.code, enterpriseId: row.enterpriseId ?? '', regionId,
    status: unit?.status ?? 'ACTIVE', unitType: unit?.unitType ?? 'XI_NGHIEP', description: unit?.description ?? '',
    depotIds: unit?.depots?.length ? unit.depots.map(link => String(link.depotId)) : mainDepotId ? [mainDepotId] : [],
    mainDepotId,
  };
}

function personnelFor(unit: DriverManagementUnit | null) {
  return { headId: String(unit?.responsibleEmployeeId ?? ''), plannerIds: unit?.planningPersonnel?.map(person => String(person.id)) ?? [], reason: '' };
}

export function planningPersonnelOptions(employees: EmployeeRecord[], unit: DriverManagementUnit, units: DriverManagementUnit[]) {
  const assignedElsewhere = new Map<number, string>();
  for (const other of units) {
    if (other.id === unit.id) continue;
    for (const person of other.planningPersonnel ?? []) assignedElsewhere.set(person.id, other.name);
  }
  return employees.filter(person => person.complex === unit.complexCode
    && person.softwareRole === 'A05' && ['Hoạt động', 'Đang làm việc'].includes(person.status))
    .map(person => {
      const assignment = assignedElsewhere.get(person.id);
      return { value: String(person.id), label: person.fullName, disabled: !!assignment,
        subLabel: assignment ? `${person.empCode} · Đã phân công tại ${assignment}` : person.empCode };
    });
}

export function MechanicalUnitProfile({ row, editing, canCreate, canGrant, complexName, regions, enterprises, employees, units, depots, refresh, onClose }: {
  row: MechanicalDirectoryRow; editing: boolean; canCreate: boolean; canGrant: boolean; complexName: string;
  regions: CatalogItem[]; enterprises: MechanicalDirectoryRow[]; employees: EmployeeRecord[]; units: DriverManagementUnit[]; depots: OperationalLocation[];
  refresh: () => Promise<MechanicalDirectoryRow[]>; onClose: () => void;
}) {
  const [current, setCurrent] = useState(row);
  const [info, setInfo] = useState(() => infoFor(row, regions));
  const [people, setPeople] = useState(() => personnelFor(row.unit));
  const [busy, setBusy] = useState<'info' | 'people' | null>(null);
  const [feedback, setFeedback] = useState<{ section: 'info' | 'people'; message: string; error?: boolean }>();
  const [history, setHistory] = useState<UnitPersonnelHistory[]>();
  const [historyError, setHistoryError] = useState('');
  const unit = current.unit;
  useEffect(() => {
    if (!unit) return;
    let active = true;
    setHistoryError('');
    setHistory(undefined);
    driverManagementApi.getPersonnelHistory(unit.id).then(rows => { if (active) setHistory(rows); })
      .catch(failure => { if (active) setHistoryError(apiErrorMessage(failure)); });
    return () => { active = false; };
  }, [unit]);

  const originalInfo = infoFor(current, regions);
  const infoDirty = JSON.stringify(info) !== JSON.stringify(originalInfo);
  const originalPeople = personnelFor(unit);
  const headChanged = people.headId !== originalPeople.headId;
  const plannersChanged = people.plannerIds.length !== originalPeople.plannerIds.length || people.plannerIds.some(id => !originalPeople.plannerIds.includes(id));
  const personnelEditable = editing && !!unit && unit.status === 'ACTIVE' && current.sourceStatus === 'HOAT_DONG'
    && (unit.depots?.length ? unit.depots.some(link => link.depot.active) : depots.some(depot => depot.active && String(depot.id) === originalInfo.mainDepotId));
  const mustConfigure = !unit || (!current.enterpriseId && !!info.enterpriseId);
  const companyIdentity = !!current.enterpriseId || !!info.enterpriseId;
  const liveDepots = depots.filter(depot => depot.complexCode === current.complexCode && depot.active);
  const depotName = (id: string) => liveDepots.find(depot => String(depot.id) === id)?.name
    ?? unit?.depots?.find(link => String(link.depotId) === id)?.depot.name ?? id;
  const selectedRegionName = regions.find(region => region.id === originalInfo.regionId)?.name
    ?? (current.enterpriseId ? 'Phạm vi xí nghiệp' : 'Chưa gắn khu vực');
  const showStatus = current.sourceStatus === 'HOAT_DONG' && unit?.status !== 'INACTIVE' ? 'Còn hoạt động' : 'Ngưng hoạt động';
  const linkLabel = current.enterpriseId
    ? current.configurationStatus === 'MATCHED' ? 'Dùng hồ sơ cơ giới hiện có' : unit ? 'Phạm vi xí nghiệp' : 'Chưa có hồ sơ cơ giới'
    : 'Đơn vị cơ giới riêng';

  const refreshCurrent = async (id: number) => {
    const rows = await refresh();
    const updated = rows.find(item => item.unit?.id === id);
    if (!updated) throw new Error('Đã lưu nhưng chưa tải lại được hồ sơ trong bộ lọc hiện tại. Mở lại hồ sơ để xem dữ liệu mới.');
    setCurrent(updated);
    return updated;
  };
  const saveInfo = async () => {
    if (!editing || busy || (mustConfigure && !info.enterpriseId) || (!mustConfigure && !infoDirty)) return;
    if (!unit && !canCreate) {
      setFeedback({ section: 'info', message: 'Cần quyền Tạo mới danh mục để lưu hồ sơ của xí nghiệp này.', error: true });
      return;
    }
    const depotChanged = info.depotIds.length !== originalInfo.depotIds.length
      || info.depotIds.some(id => !originalInfo.depotIds.includes(id)) || info.mainDepotId !== originalInfo.mainDepotId;
    const mainDepotId = info.depotIds.length === 1 ? info.depotIds[0] : info.mainDepotId;
    if ((mustConfigure || depotChanged) && !info.depotIds.includes(mainDepotId)) {
      setFeedback({ section: 'info', message: info.depotIds.length ? 'Chọn một bãi chính trong các bãi đã chọn.' : 'Chọn ít nhất một bãi giữ xe.', error: true });
      return;
    }
    if (unit && !mustConfigure && !info.code.trim()) {
      setFeedback({ section: 'info', message: 'Nhập mã đơn vị.', error: true });
      return;
    }
    if (!info.name.trim()) {
      setFeedback({ section: 'info', message: 'Nhập tên đơn vị.', error: true });
      return;
    }
    setBusy('info');
    setFeedback(undefined);
    try {
      if (mustConfigure) {
        const result = await driverManagementApi.configureEnterprise(info.enterpriseId, {
          managementUnitId: unit?.id, regionCatalogId: info.regionId || undefined,
          depotIds: info.depotIds.map(Number), mainDepotId: Number(mainDepotId),
        });
        setInfo(infoFor(await refreshCurrent(result.id), regions));
      } else if (unit) {
        await driverManagementApi.updateUnit(unit.id, {
          ...(info.code.trim() !== originalInfo.code ? { code: info.code.trim() } : {}),
          ...(!companyIdentity && info.name !== originalInfo.name ? { name: info.name.trim() } : {}),
          ...(info.unitType !== originalInfo.unitType ? { unitType: info.unitType } : {}),
          ...(info.status !== originalInfo.status ? { status: info.status } : {}),
          ...(info.description !== originalInfo.description ? { description: info.description.trim() } : {}),
          ...(info.regionId && info.regionId !== originalInfo.regionId ? { regionCatalogId: info.regionId } : {}),
          ...(depotChanged ? { depotIds: info.depotIds.map(Number), mainDepotId: Number(mainDepotId) } : {}),
        });
        setInfo(infoFor(await refreshCurrent(unit.id), regions));
      }
      setFeedback({ section: 'info', message: 'Đã lưu thông tin cơ giới.' });
    } catch (failure) {
      setFeedback({ section: 'info', message: apiErrorMessage(failure), error: true });
    } finally { setBusy(null); }
  };
  const savePersonnel = async () => {
    if (!personnelEditable || !unit || busy || (!headChanged && !plannersChanged)) return;
    if (!people.reason.trim()) {
      setFeedback({ section: 'people', message: 'Nhập lý do thay đổi nhân sự.', error: true });
      return;
    }
    setBusy('people');
    setFeedback(undefined);
    try {
      await driverManagementApi.updateUnit(unit.id, {
        ...(headChanged ? { managerEmployeeId: Number(people.headId) || null, expectedEmployeeId: unit.responsibleEmployeeId ?? null, replaceExisting: true } : {}),
        ...(plannersChanged ? { plannerEmployeeIds: people.plannerIds.map(Number), expectedPlannerEmployeeIds: originalPeople.plannerIds.map(Number) } : {}),
        reason: people.reason.trim(),
      });
      const updated = await refreshCurrent(unit.id);
      setPeople(personnelFor(updated.unit));
      setFeedback({ section: 'people', message: 'Đã lưu phân công nhân sự.' });
    } catch (failure) {
      setFeedback({ section: 'people', message: apiErrorMessage(failure), error: true });
    } finally { setBusy(null); }
  };
  const employeeOptions = (role: string) => employees.filter(person => person.complex === current.complexCode
    && person.softwareRole === role && ['Hoạt động', 'Đang làm việc'].includes(person.status))
    .map(person => ({ value: String(person.id), label: person.fullName, subLabel: person.empCode }));
  const plannerOptions = unit ? planningPersonnelOptions(employees, unit, [...units, ...enterprises.flatMap(entry => entry.unit ?? [])]) : [];
  const notice = (section: 'info' | 'people') => feedback?.section === section
    && <p role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'text-sm text-rose-700' : 'text-sm text-emerald-700'}>{feedback.message}</p>;

  return <Modal isOpen size="lg" title={`${editing ? 'Chỉnh sửa' : 'Xem'} · ${current.name}`} onClose={() => { if (!busy) onClose(); }}
    footer={<Button variant="outline" disabled={!!busy} onClick={onClose}>Đóng</Button>}>
    <div className="space-y-4">
      <section className="space-y-3 rounded-xl border border-slate-200 p-3" aria-label="Thông tin cơ giới">
        <h3 className="text-sm font-semibold">Thông tin cơ giới</h3>
        <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          {current.enterpriseId && (!editing || !unit) && <ProfileField label="Mã theo cơ cấu công ty">{current.code}</ProfileField>}
          {unit && <ProfileField label={current.enterpriseId ? 'Mã phạm vi cơ giới' : 'Mã đơn vị'}>
            {editing && !mustConfigure ? <input aria-label={current.enterpriseId ? 'Mã phạm vi cơ giới' : 'Mã đơn vị'} required maxLength={191} className={input}
              value={info.code} onChange={event => setInfo({ ...info, code: event.target.value })} /> : originalInfo.code}
          </ProfileField>}
          <ProfileField label="Khu liên hợp">{complexName}</ProfileField>
          <ProfileField label="Xí nghiệp / Đơn vị">
            {editing && unit && !companyIdentity ? <input aria-label="Tên đơn vị" className={input} value={info.name} onChange={event => setInfo({ ...info, name: event.target.value })} /> : current.name}
          </ProfileField>
          <ProfileField label="Khu vực">
            {editing && (current.enterpriseId || unit?.level === 'TEAM') ? <SelectText aria-label="Khu vực cơ giới" className={input} value={info.regionId}
              onChange={regionId => setInfo({ ...info, regionId })}>
              <option value="" disabled={!!originalInfo.regionId}>{selectedRegionName}</option>
              {regions.filter(region => region.parentCode === current.complexCode).map(region => <option key={region.id} value={region.id}>{region.name}</option>)}
            </SelectText> : selectedRegionName}
          </ProfileField>
          <ProfileField label="Loại đơn vị">
            {editing && unit && !mustConfigure ? <SelectText aria-label="Loại đơn vị" className={input} value={info.unitType} onChange={value => setInfo({ ...info, unitType: value as DriverManagementUnit['unitType'] })}>
              {info.unitType === 'DOI' && <option disabled value="DOI">{unitTypeLabel(info.unitType)}</option>}
              {Object.entries(unitTypeLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </SelectText> : unit ? unitTypeLabel(unit.unitType) : 'Xí nghiệp'}
          </ProfileField>
          <ProfileField label="Trạng thái">
            {editing && unit && !mustConfigure && current.sourceStatus === 'HOAT_DONG' ? <SelectText aria-label="Trạng thái" className={input} value={info.status}
              onChange={value => setInfo({ ...info, status: value as DriverManagementUnit['status'] })}>
              <option value="ACTIVE">Còn hoạt động</option><option value="INACTIVE">Ngưng hoạt động</option>
            </SelectText> : showStatus}
          </ProfileField>
          {unit?.parent && <ProfileField label="Đơn vị cấp trên">{unit.parent.code} · {unit.parent.name}</ProfileField>}
          {unit?.totalEquipmentCount != null && <ProfileField label="Tổng Xe/MMTB">{unit.totalEquipmentCount}</ProfileField>}
          <ProfileField label="Bãi giữ xe" wide>
            {editing ? <SearchableSelect multiple ariaLabel="Bãi giữ xe thiết lập" value={info.depotIds}
              onChange={depotIds => setInfo({ ...info, depotIds, mainDepotId: depotIds.includes(info.mainDepotId) ? info.mainDepotId : '' })}
              options={liveDepots.map(depot => ({ value: String(depot.id), label: depot.name, subLabel: depot.code }))} /> : depotSummary(unit)}
          </ProfileField>
          {editing && info.depotIds.length > 1 && <ProfileField label="Bãi chính" wide>
            <SelectText aria-label="Bãi chính thiết lập" className={input} value={info.mainDepotId} onChange={mainDepotId => setInfo({ ...info, mainDepotId })}>
              <option value="" disabled>Chọn bãi chính</option>
              {info.depotIds.map(id => <option key={id} value={id}>{depotName(id)}</option>)}
            </SelectText>
          </ProfileField>}
          <ProfileField label="Liên kết cơ cấu" wide>
            {editing && unit && !current.enterpriseId ? <SearchableSelect ariaLabel="Đơn vị công ty liên kết" value={info.enterpriseId} emptyValue=""
              emptyOptionLabel="Đơn vị cơ giới riêng" onChange={enterpriseId => setInfo({ ...info, enterpriseId })}
              options={enterprises.filter(item => item.enterpriseId && item.complexCode === current.complexCode && item.sourceStatus === 'HOAT_DONG' && !item.unit)
                .map(item => ({ value: item.enterpriseId!, label: item.name, searchText: item.code }))} /> : linkLabel}
          </ProfileField>
          <ProfileField label="Ghi chú" wide>
            {editing && unit && !mustConfigure ? <textarea aria-label="Mô tả / Ghi chú" className={input} rows={2} value={info.description}
              onChange={event => setInfo({ ...info, description: event.target.value })} /> : unit?.description}
          </ProfileField>
        </div>
        {notice('info')}
        {editing && <div className="flex justify-end"><Button size="sm" disabled={!!busy || (unit ? !infoDirty : !canCreate)}
          onClick={() => void saveInfo()}>{busy === 'info' ? 'Đang lưu…' : 'Lưu thông tin cơ giới'}</Button></div>}
      </section>
      <section className="space-y-3 rounded-xl border border-slate-200 p-3" aria-label="Nhân sự phụ trách">
        <h3 className="text-sm font-semibold">Nhân sự phụ trách</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <ProfileField label="Trưởng cơ giới">
            {personnelEditable ? <SearchableSelect appearance="form" className={personnelInput} ariaLabel="Trưởng cơ giới phân công" value={people.headId} disabled={!!busy} emptyValue=""
              emptyOptionLabel="Chưa phân công / Ngưng phân công" onChange={headId => setPeople({ ...people, headId })} options={employeeOptions('A04')} />
              : unit?.responsibleEmployee?.fullName || unit?.managerName || 'Chưa phân công'}
          </ProfileField>
          <ProfileField label="Nhân sự kế hoạch">
            {personnelEditable ? <>
              <SearchableSelect appearance="form" className={personnelInput} multiple ariaLabel="Nhân sự kế hoạch phân công" value={people.plannerIds}
                placeholder="Tìm theo mã hoặc tên để thêm" disabled={!!busy || !plannerOptions.length} clearable={false}
                onChange={plannerIds => setPeople(previous => ({ ...previous, plannerIds }))} options={plannerOptions} />
              {people.plannerIds.length > 0 && <ul aria-label="Nhân sự kế hoạch đã chọn" className="mt-2 flex flex-wrap gap-1.5">
                {people.plannerIds.map(id => {
                  const name = plannerOptions.find(option => option.value === id)?.label
                    ?? unit?.planningPersonnel?.find(person => String(person.id) === id)?.fullName ?? id;
                  return <li key={id} className="min-w-0 max-w-full">
                    <button type="button" aria-label={`Bỏ ${name}`} disabled={!!busy}
                      className="inline-flex min-h-9 max-w-full items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-left text-xs text-emerald-900 hover:bg-emerald-100 focus-visible:ring-2 focus-visible:ring-primary"
                      onClick={() => setPeople(previous => ({ ...previous, plannerIds: previous.plannerIds.filter(personId => personId !== id) }))}>
                      <span className="min-w-0 break-words">{name}</span><X size={14} className="shrink-0" aria-hidden />
                    </button>
                  </li>;
                })}
              </ul>}
              {!plannerOptions.length && <p className="mt-1 text-xs text-amber-800">
                Chưa có nhân sự Kế hoạch XN (A05) đang làm việc trong cùng Khu liên hợp.{' '}
                <Link to="?tab=managers" className="font-semibold underline">Mở Nhân sự phụ trách</Link>
              </p>}
            </>
              : unit?.planningPersonnel?.map(person => person.fullName).join(', ') || 'Chưa phân công'}
          </ProfileField>
          {(unit?.responsibleEmployee?.phone || unit?.managerPhone) && <ProfileField label="Điện thoại trưởng cơ giới">
            {unit?.responsibleEmployee?.phone || unit?.managerPhone}
          </ProfileField>}
          {personnelEditable && (headChanged || plannersChanged) && <ProfileField label="Lý do thay đổi" wide>
            <textarea aria-label="Lý do phân công" className={input} rows={2} value={people.reason} onChange={event => setPeople({ ...people, reason: event.target.value })} />
          </ProfileField>}
        </div>
        {editing && !personnelEditable && <p className="text-xs text-slate-600">Cần hồ sơ đang hoạt động và có bãi giữ xe trước khi phân công.</p>}
        {notice('people')}
        {personnelEditable && <div className="flex justify-end"><Button size="sm" disabled={!!busy || (!headChanged && !plannersChanged)}
          onClick={() => void savePersonnel()}>{busy === 'people' ? 'Đang lưu…' : 'Lưu phân công'}</Button></div>}
      </section>
      {canGrant && unit?.status === 'ACTIVE' && (editing && headChanged
        ? <p className="text-sm text-slate-600">Lưu trưởng cơ giới mới trước khi sửa phạm vi dữ liệu của người đó.</p>
        : <UnitRegionScope key={`${unit.id}:${unit.responsibleEmployeeId ?? ''}`} unitId={unit.id} editable={editing} />)}
      {unit && <details open className="rounded-xl border border-slate-200 p-3">
        <summary className="cursor-pointer text-sm font-semibold">Lịch sử phân công</summary>
        {historyError ? <p role="alert" className="mt-2 text-sm text-rose-700">{historyError}</p> : !history
          ? <p className="mt-2 text-sm text-slate-600">Đang tải lịch sử…</p>
          : history.length ? <ol className="mt-2 divide-y divide-slate-100">
            {history.map(item => <li key={item.id} className="py-2 text-sm">
              <p className="font-medium">{item.employeeName} · {item.kind === 'PLANNER' ? 'Kế hoạch' : 'Trưởng cơ giới'}</p>
              <p>{new Date(item.startedAt).toLocaleString('vi-VN')} → {item.endedAt ? new Date(item.endedAt).toLocaleString('vi-VN') : 'Đang phụ trách'}</p>
              {item.reason && <p className="text-slate-600">{item.reason}</p>}
            </li>)}
          </ol> : <p className="mt-2 text-sm text-slate-600">Chưa có lịch sử phân công.</p>}
      </details>}
    </div>
  </Modal>;
}
