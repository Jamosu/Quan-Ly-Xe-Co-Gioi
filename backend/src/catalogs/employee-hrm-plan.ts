import { Prisma } from '@prisma/client';
import { normalizeMasterDataKey } from '../common/utils/master-data-normalization';
import { HrmDirectory, HrmEmployee, hrmKey } from './employee-hrm-source';

export async function loadHrmState(db: Prisma.TransactionClient) {
  const [companies, departments, employees] = await Promise.all([
    db.companyEntity.findMany({ select: { id: true, code: true, name: true }, orderBy: { id: 'asc' } }),
    db.catalogItem.findMany({
      where: { type: 'DEPARTMENT' }, orderBy: { id: 'asc' },
      select: { id: true, code: true, name: true, status: true, metadataJson: true, normalizedKey: true },
    }),
    db.employeeRecord.findMany({
      select: {
        id: true, updatedAt: true, empCode: true, fullName: true, position: true, softwareRole: true, complex: true, isFleetDriver: true, status: true, phone: true,
        email: true, joinedDate: true, hrmLink: { select: { sourceId: true, companyId: true, departmentId: true, lastSyncedAt: true, sourceStatus: true } },
      }, orderBy: { id: 'asc' },
    }),
  ]);
  return { companies, departments, employees };
}

type HrmState = Awaited<ReturnType<typeof loadHrmState>>;
type Kind = keyof HrmState;
type Counts = { create: number; fill: number; unchanged: number; review: number };
type Review = { kind: Kind; code: string; reason: string };
const newCounts = (): Counts => ({ create: 0, fill: 0, unchanged: 0, review: 0 });
const textFields = ['fullName', 'position', 'status', 'phone', 'email', 'joinedDate'] as const;
type EmployeeFields = Partial<Pick<HrmEmployee, typeof textFields[number]>>;

function groupByCode<T>(rows: T[], code: (row: T) => string) {
  const index = new Map<string, T[]>();
  for (const row of rows) {
    const key = hrmKey(code(row));
    const group = index.get(key) || [];
    group.push(row);
    index.set(key, group);
  }
  return index;
}

export function jsonFields(value: Prisma.JsonValue | null) {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

export function buildHrmPlan(directory: HrmDirectory, rows: HrmEmployee[], state: HrmState, excludedSourceIds?: ReadonlySet<string>, resignationOnlyIds?: ReadonlySet<string>) {
  const counts = { companies: newCounts(), departments: newCounts(), employees: newCounts() };
  const reviews: Review[] = [];
  const review = (kind: Kind, code: string, reason: string) => {
    counts[kind].review++;
    if (reviews.length < 1000) reviews.push({ kind, code, reason });
  };
  const companies: { id?: number; code: string; name: string }[] = [];
  const departments: { id?: string; code: string; name: string; status: string; normalizedKey?: string; metadata: Prisma.InputJsonObject }[] = [];
  const employees: { id?: number; code: string; fields: EmployeeFields; link?: { sourceId: string; companyCode?: string; departmentCode?: string | null; sourceStatus: string } }[] = [];
  const companyCodes = new Map<string, number | null>();
  const departmentCodes = new Map<string, { id: string | null; companyCode: string | null }>();
  const existingCompanies = groupByCode(state.companies, row => row.code);
  const existingDepartments = groupByCode(state.departments, row => row.code);
  const companyNames = new Set(state.companies.map(row => normalizeMasterDataKey(row.name)).filter(Boolean));
  const departmentNames = new Set(state.departments.flatMap(row => [normalizeMasterDataKey(row.name), row.normalizedKey || '']).filter(Boolean));

  for (const source of directory.companies) {
    const [current] = existingCompanies.get(hrmKey(source.code)) || [];
    const nameKey = normalizeMasterDataKey(source.name);
    if (!current && companyNames.has(nameKey)) {
      review('companies', source.code, 'Tên pháp nhân đã tồn tại với mã khác.');
      continue;
    }
    companyCodes.set(source.code, current?.id ?? null);
    if (!current || !current.name.trim()) {
      companies.push({ id: current?.id, code: source.code, name: source.name });
      counts.companies[current ? 'fill' : 'create']++;
      companyNames.add(nameKey);
    } else {
      counts.companies.unchanged++;
      if (normalizeMasterDataKey(current.name) !== nameKey) review('companies', source.code, 'Tên pháp nhân trên Fleet khác HRM.');
    }
  }

  for (const source of directory.departments) {
    const matches = existingDepartments.get(hrmKey(source.code)) || [];
    const [current] = matches;
    const nameKey = normalizeMasterDataKey(source.name);
    if (matches.length > 1 || (!current || !current.name.trim()) && departmentNames.has(nameKey) ||
      source.companyCode && !companyCodes.has(source.companyCode)) {
      review('departments', source.code, 'Mã hoặc tên phòng ban trùng, hoặc pháp nhân chưa đối chiếu được.');
      continue;
    }
    const metadata = jsonFields(current?.metadataJson ?? null);
    const scopeConflict = metadata.hrmCompanyCode != null && metadata.hrmCompanyCode !== source.companyCode ||
      typeof metadata.hrmShared === 'boolean' && metadata.hrmShared !== !source.companyCode;
    if (scopeConflict) {
      review('departments', source.code, 'Phạm vi pháp nhân của phòng ban trên Fleet khác HRM.');
      continue;
    }
    const status = source.active ? 'HOAT_DONG' : 'NGUNG_HOAT_DONG';
    const nextMetadata = { ...metadata, hrmDirectory: true, hrmCompanyCode: source.companyCode, hrmShared: !source.companyCode };
    departmentCodes.set(source.code, { id: current?.id ?? null, companyCode: source.companyCode });
    if (!current || !current.name.trim() || !current.status.trim() || metadata.hrmDirectory !== true ||
      metadata.hrmCompanyCode !== source.companyCode || metadata.hrmShared !== !source.companyCode) {
      departments.push({ id: current?.id, code: source.code, name: current?.name.trim() ? current.name : source.name,
        status: current?.status.trim() ? current.status : status,
        normalizedKey: current?.name.trim() ? undefined : nameKey, metadata: nextMetadata });
      counts.departments[current ? 'fill' : 'create']++;
      departmentNames.add(nameKey);
    } else counts.departments.unchanged++;
    if (current && (current.name.trim() && normalizeMasterDataKey(current.name) !== nameKey ||
      current.status.trim() && current.status !== status)) review('departments', source.code, 'Tên hoặc trạng thái phòng ban trên Fleet khác HRM.');
  }

  const savedByCode = groupByCode(state.employees, row => row.empCode);
  const sourceByCode = groupByCode(rows, row => row.code);
  const savedBySourceId = new Map(state.employees.flatMap(row => row.hrmLink ? [[hrmKey(row.hrmLink.sourceId), row] as const] : []));
  const sourceIds = groupByCode(rows, row => row.sourceId);
  for (const source of [...rows].sort((a, b) => a.code.localeCompare(b.code) || a.sourceId.localeCompare(b.sourceId))) {
    const key = hrmKey(source.code), code = source.code || '—';
    const saved = savedByCode.get(key) || [];
    const currentById = savedBySourceId.get(hrmKey(source.sourceId));
    if (resignationOnlyIds?.has(hrmKey(source.sourceId))) {
      if (!currentById || source.status !== 'Đã nghỉ việc') continue;
      const fields = currentById.status === source.status ? {} : { status: source.status };
      employees.push({ id: currentById.id, code: currentById.empCode, fields,
        link: { sourceId: source.sourceId, sourceStatus: source.status } });
      counts.employees[fields.status ? 'fill' : 'unchanged']++;
      continue;
    }
    const current = currentById || saved[0];
    if (!key || !source.fullName || saved.length > 1 || sourceByCode.get(key)!.length > 1 || sourceIds.get(hrmKey(source.sourceId))!.length > 1 ||
      saved.some(row => row.id !== current?.id) || current?.hrmLink && current.hrmLink.sourceId !== source.sourceId ||
      !currentById && current?.fullName.trim() && normalizeMasterDataKey(current.fullName) !== normalizeMasterDataKey(source.fullName)) {
      review('employees', code, 'Thiếu mã/họ tên, mã bị trùng hoặc danh tính khác hồ sơ Fleet.');
      continue;
    }
    if (!source.status) {
      review('employees', code, 'HRM chưa có trạng thái làm việc hợp lệ; giữ nguyên hồ sơ đã lưu.');
      continue;
    }
    const fields: EmployeeFields = {};
    for (const name of textFields) {
      if (source[name] && source[name] !== current?.[name]) fields[name] = source[name];
    }
    const companyId = companyCodes.get(source.companyCode);
    const department = source.departmentCode ? departmentCodes.get(source.departmentCode) : undefined;
    const canLinkDepartment = !!department && (!department.companyCode || department.companyCode === source.companyCode);
    if (companyId === undefined) {
      review('employees', code, 'Pháp nhân HRM chưa đối chiếu được; giữ nguyên hồ sơ.');
      continue;
    }
    if ((source.departmentCode || source.sourceDepartmentId) && !canLinkDepartment) review('employees', code, 'Phòng ban HRM chưa đối chiếu được; giữ liên kết phòng ban cũ.');
    const link = { sourceId: source.sourceId, companyCode: source.companyCode,
      departmentCode: canLinkDepartment ? source.departmentCode! : source.departmentCode || source.sourceDepartmentId ? undefined : null,
      sourceStatus: source.status };
    const changed = !current || Object.keys(fields).length || current.empCode !== code || !current.hrmLink ||
      current.hrmLink.companyId !== companyId || canLinkDepartment && current.hrmLink.departmentId !== department?.id ||
      !source.departmentCode && !source.sourceDepartmentId && current.hrmLink?.departmentId != null;
    employees.push({ id: current?.id, code, fields, link });
    counts.employees[!current ? 'create' : changed ? 'fill' : 'unchanged']++;
  }
  const received = new Set(rows.map(row => hrmKey(row.sourceId)));
  const scopedCompanyIds = new Set([...companyCodes.values()].filter(id => id != null));
  for (const employee of state.employees) if (employee.hrmLink && scopedCompanyIds.has(employee.hrmLink.companyId) &&
    !received.has(hrmKey(employee.hrmLink.sourceId)) && !excludedSourceIds?.has(hrmKey(employee.hrmLink.sourceId))) {
    review('employees', employee.empCode, 'Chưa tìm thấy hồ sơ trong lượt HRM này; không tự kết luận nghỉ việc.');
  }
  for (const person of state.employees) if (!person.hrmLink && ['A04', 'A05'].includes(person.softwareRole) &&
    !['LUU_TRU_MAU', 'HOP_NHAT_HRM'].includes(person.status) && !employees.some(row => row.id === person.id)) {
    const matches = state.employees.filter(row => row.hrmLink && hrmKey(row.fullName) === hrmKey(person.fullName));
    review('employees', person.empCode, person.fullName + (matches.length ? ': tên khớp nhiều/chưa xác minh hồ sơ HRM (' + matches.map(row => row.empCode).join(', ') + '); chờ Admin xét liên kết.' : ': chưa khớp tên HRM; giữ nguyên hồ sơ và vai trò.'));
  }
  const resigned = employees.filter(row => row.fields.status === 'Đã nghỉ việc').length;
  return { counts, reviews, companies, departments, employees, resigned };
}
