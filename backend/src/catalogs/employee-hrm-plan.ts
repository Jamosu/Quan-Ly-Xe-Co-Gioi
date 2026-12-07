import { Prisma } from '@prisma/client';
import { normalizeMasterDataKey } from '../common/utils/master-data-normalization';
import { eligibleUnitPersonnel } from '../common/utils/unit-personnel';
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
        id: true, empCode: true, fullName: true, position: true, status: true, phone: true,
        email: true, joinedDate: true, hrmLink: { select: { sourceId: true, companyId: true, departmentId: true } },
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

export function buildHrmPlan(directory: HrmDirectory, rows: HrmEmployee[], state: HrmState) {
  const counts = { companies: newCounts(), departments: newCounts(), employees: newCounts() };
  const reviews: Review[] = [];
  const review = (kind: Kind, code: string, reason: string) => {
    counts[kind].review++;
    if (reviews.length < 1000) reviews.push({ kind, code, reason });
  };
  const companies: { id?: number; code: string; name: string }[] = [];
  const departments: { id?: string; code: string; name: string; status: string; normalizedKey?: string; metadata: Prisma.InputJsonObject }[] = [];
  const employees: { id?: number; code: string; fields: EmployeeFields; link?: { sourceId: string; companyCode?: string; departmentCode?: string } }[] = [];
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
    const [current] = saved;
    const currentById = savedBySourceId.get(hrmKey(source.sourceId));
    if (!key || !source.fullName || saved.length > 1 || sourceByCode.get(key)!.length > 1 || sourceIds.get(hrmKey(source.sourceId))!.length > 1 ||
      currentById && currentById.id !== current?.id || current?.hrmLink && current.hrmLink.sourceId !== source.sourceId ||
      current?.fullName.trim() && normalizeMasterDataKey(current.fullName) !== normalizeMasterDataKey(source.fullName)) {
      review('employees', code, 'Thiếu mã/họ tên, mã bị trùng hoặc danh tính khác hồ sơ Fleet.');
      continue;
    }

    const differences: string[] = [];
    const fields: EmployeeFields = {};
    for (const name of textFields) {
      if (!source[name]) continue;
      const old = current?.[name];
      if (old?.trim()) {
        if (hrmKey(old) !== hrmKey(source[name]) && !(name === 'status' && old === 'Hoạt động' && source.status === 'Đang làm việc')) differences.push(name);
      } else if (name === 'position' && eligibleUnitPersonnel({ position: source.position })) {
        differences.push('unitPersonnel');
      } else fields[name] = source[name];
    }
    const companyId = companyCodes.get(source.companyCode);
    const department = source.departmentCode ? departmentCodes.get(source.departmentCode) : undefined;
    const canLinkDepartment = !!department && (!department.companyCode || department.companyCode === source.companyCode);
    const currentLink = current?.hrmLink;
    const companyCode = currentLink?.companyId == null && companyId !== undefined ? source.companyCode : undefined;
    const departmentCode = currentLink?.departmentId == null && canLinkDepartment ? source.departmentCode! : undefined;
    if (companyId === undefined || currentLink?.companyId != null && currentLink.companyId !== companyId) differences.push('company');
    if (!canLinkDepartment || currentLink?.departmentId != null && currentLink.departmentId !== department?.id) differences.push('department');
    if (differences.length) {
      const labels: Record<string, string> = { fullName: 'họ tên', position: 'chức danh', status: 'trạng thái', phone: 'điện thoại',
        email: 'email', joinedDate: 'ngày vào làm', unitPersonnel: 'chức danh cần phân công vận hành', company: 'pháp nhân', department: 'phòng ban' };
      review('employees', code, 'Cần đối chiếu ' + differences.map(field => labels[field]).join(', ') + '.');
    }
    const link = !currentLink || companyCode || departmentCode ? { sourceId: source.sourceId, companyCode, departmentCode } : undefined;
    if (!current || Object.keys(fields).length || link) {
      employees.push({ id: current?.id, code: current?.empCode || source.code, fields, link });
      counts.employees[current ? 'fill' : 'create']++;
    } else counts.employees.unchanged++;
  }
  return { counts, reviews, companies, departments, employees };
}
