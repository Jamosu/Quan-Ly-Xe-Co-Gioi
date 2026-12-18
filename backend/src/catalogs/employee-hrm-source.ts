import { createHmac } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { BadGatewayException, ServiceUnavailableException } from '@nestjs/common';

type DirectoryItem = { code: string; name: string; active: boolean };
type SourceCompany = { code: string; sourceId: string; hrmCodes?: string[]; hrmPrefixes?: string[]; departmentSourceIds?: string[] };
export type HrmDirectory = {
  companies: DirectoryItem[];
  departments: (DirectoryItem & { companyCode: string | null })[];
  aliases: { sourceId: string; code: string; active: boolean }[];
  scope: { companies: SourceCompany[]; activeOnly: boolean; employeeCodes: string[] };
};
export type HrmEmployee = {
  sourceId: string; code: string; fullName: string; companyCode: string; departmentCode: string | null;
  sourceDepartmentId?: string; sourceDepartmentCode?: string; position: string; status: string; phone: string; email: string; joinedDate: string;
  personnelGroup?: FleetPersonnelGroup;
};

export const hrmKey = (value: string) => value.normalize('NFC').trim().toLocaleLowerCase('vi-VN');
export const hrmTitleKey = (value: string) => hrmKey(value).replace(/\s+/g, ' ');
export const HRM_SETTING_PREFIXES = {
  company: 'FLEET-HRM-COMPANY-', title: 'FLEET-HRM-TITLE-', department: 'FLEET-HRM-DEPARTMENT-', employee: 'FLEET-HRM-EMPLOYEE-',
} as const;
type FleetPersonnelGroup = 'DRIVING' | 'MECHANICAL' | 'PLANNING_KPI' | 'LEADERSHIP';
const personnelKey = (value: string) => hrmKey(value).normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, ' ').trim();
const mobileMachine = '(?:xe|may (?:cay|keo|dao|ui|xuc|lu|nang|phun thuoc|thu hoach)|cau)';
const machineOperation = new RegExp(`\\b(?:lai|van hanh|dieu khien) ${mobileMachine}\\b`);
const machineMaintenance = new RegExp(`\\b(?:sua chua|bao tri|bao duong) ${mobileMachine}\\b`);

export function fleetPersonnelGroup(position: string, department: string): FleetPersonnelGroup | undefined {
  const title = personnelKey(position);
  const unit = personnelKey(department);
  const actualLeadership = /\b(?:ban lanh dao|ban (?:tong )?giam doc|hoi dong quan tri|hoi dong thanh vien)\b/;
  const fleetUnit = /\b(?:co gioi|o to|ptvc|phuong tien van chuyen|doi xe|kho xe|doi van tai)\b/;
  const fleetWork = /\b(?:co gioi|o to|ptvc|phuong tien van chuyen|may gam|mmtb|kho xe|doi xe|dieu xe|dieu do xe|cap nhien lieu xe|to xe|giao nhan van chuyen)\b/;
  if (machineOperation.test(title) || /\b(?:tai xe|driver)\b/.test(title)) return 'DRIVING';
  if (/\b(?:ke hoach|quan tri|qtsx|qtht)\b.*\bkpi\b|\bquan tri kpi\b/.test(title) ||
    /\b(?:ke hoach|quan tri san xuat)\b.*\bkpi\b/.test(unit) ||
    /\bke hoach (?:co gioi|xi nghiep|xn|nong truong|tong hop)\b/.test(title) ||
    /\bke hoach\b/.test(title) && /\b(?:xi nghiep|nong truong|gnvc|bao tri sua chua|nha may co khi)\b/.test(unit) &&
      !/\b(?:nhan su|an sinh|xay dung|vat tu|phien dich|chan nuoi)\b/.test(title)) return 'PLANNING_KPI';
  if (fleetWork.test(title) || fleetUnit.test(unit) || machineMaintenance.test(title) ||
    /\b(?:bao duong phuong tien|sua chua dong son|quan ly van tai|dieu phoi van tai)\b/.test(title)) return 'MECHANICAL';
  if (actualLeadership.test(unit) || actualLeadership.test(title) || /\b(?:tong giam doc|chu tich)\b/.test(title) ||
    /^(?:pho )?giam doc(?:$| (?:cong ty|khu lien hop|klh|xi nghiep)\b)/.test(title)) return 'LEADERSHIP';
}

const stringField = (value: unknown, length = 191) => typeof value === 'string' && value.trim().length <= length ? value.normalize('NFC').trim() : '';
const isStringList = (value: unknown) => Array.isArray(value) && value.every(item => typeof item === 'string' && item.trim());
const validDirectory = (rows: DirectoryItem[]) => Array.isArray(rows) && rows.every(row =>
  row && stringField(row.code) && stringField(row.name) && typeof row.active === 'boolean',
) && new Set(rows.map(row => hrmKey(row.code))).size === rows.length;

export async function readHrmDirectory(): Promise<HrmDirectory> {
  try {
    const value: HrmDirectory = JSON.parse(await readFile(process.env.FLEET_HRM_DIRECTORY_FILE || '', 'utf8'));
    if (!validDirectory(value.companies) || !validDirectory(value.departments)) throw new Error();
    const companies = new Set(value.companies.map(row => row.code));
    const departments = new Set(value.departments.map(row => row.code));
    if (value.departments.some(row => row.companyCode !== null && !companies.has(row.companyCode)) ||
      !Array.isArray(value.aliases) || value.aliases.some(row => !row || !stringField(row.sourceId, 64) || !departments.has(row.code) || typeof row.active !== 'boolean') ||
      new Set(value.aliases.map(row => row.sourceId)).size !== value.aliases.length ||
      !value.scope || typeof value.scope.activeOnly !== 'boolean' || !isStringList(value.scope.employeeCodes) ||
      !Array.isArray(value.scope.companies) || !value.scope.companies.length || value.scope.companies.some(row =>
        !row || !companies.has(row.code) || !stringField(row.sourceId, 64) ||
        [row.hrmCodes, row.hrmPrefixes, row.departmentSourceIds].some(list => list !== undefined && (!isStringList(list) || !list.length)),
      ) || new Set(value.scope.companies.map(row => row.sourceId)).size !== value.scope.companies.length) throw new Error();
    return value;
  } catch {
    throw new ServiceUnavailableException('Chưa có tệp phạm vi HRM hợp lệ từ Quản lý nghỉ phép.');
  }
}

const employment = {
  'đang làm việc': 'Đang làm việc',
  'đang nghỉ phép': 'Tạm nghỉ / Đang nghỉ phép',
  'nghỉ việc': 'Đã nghỉ việc',
  'đã nghỉ việc': 'Đã nghỉ việc',
};

function employeeStatus(value: unknown) {
  return employment[hrmKey(stringField(value, 80)) as keyof typeof employment] || '';
}

function joinedDate(value: unknown) {
  const day = stringField(value).match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/)?.[1];
  if (!day) return '';
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === day ? day : '';
}

function authorization(key: string, secret: string) {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const token = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + encode({ appKey: key, iat: Math.floor(Date.now() / 1000) });
  return 'JWTBear ' + token + '.' + createHmac('sha256', secret).update(token).digest('base64url');
}

export async function fetchHrmEmployees(directory: HrmDirectory, fetcher = fetch, options?: {
  titleOverrides?: ReadonlyMap<string, boolean>; includeAll?: boolean;
}) {
  const { VE_PHEP_URL, VE_PHEP_API_KEY: key, VE_PHEP_SECRECT_KEY: secret } = process.env;
  let source: URL;
  try {
    source = new URL(VE_PHEP_URL || '');
    if (source.protocol !== 'https:' || source.username || source.password || source.hash || !key || !secret) throw new Error();
  } catch {
    throw new ServiceUnavailableException('Chưa cấu hình kết nối API nhân sự HRM trên máy chủ.');
  }
  const aliases = new Map(directory.aliases.map(row => [row.sourceId, row]));
  const departments = new Map(directory.departments.map(row => [row.code, row.name]));
  const seen = new Set<string>();
  const excludedSourceIds = new Set<string>();
  const rows: HrmEmployee[] = [];
  const allRows: HrmEmployee[] = [];
  let scanned = 0, requestedPages = 0;
  const timeout = AbortSignal.timeout(240_000);
  for (const company of directory.scope.companies) {
    let expected: number | undefined, received = 0;
    for (let page = 1; expected === undefined || received < expected; page++) {
      if (++requestedPages > 500) throw new BadGatewayException('Vượt giới hạn số trang HRM. Vui lòng xem trước lại.');
      const url = new URL(source);
      url.searchParams.set('order', 'D_updatedAt');
      url.searchParams.set('page', String(page));
      url.searchParams.set('count', '1000');
      url.searchParams.set('congTy', company.sourceId);
      if (directory.scope.activeOnly) url.searchParams.set('trangThai', 'Đang làm việc');
      let data: { count: number; items: Record<string, unknown>[] };
      try {
        const response = await fetcher(url, {
          headers: { Authorization: authorization(key, secret), Accept: 'application/json' },
          redirect: 'error', signal: AbortSignal.any([timeout, AbortSignal.timeout(30_000)]),
        });
        if (!response.ok) throw new BadGatewayException(`API nhân sự trả HTTP ${response.status}.`);
        data = await response.json();
      } catch (error) {
        if (error instanceof BadGatewayException) throw error;
        throw new BadGatewayException('Không đọc được dữ liệu từ API nhân sự HRM.');
      }
      if (!Number.isSafeInteger(data?.count) || data.count < 0 || !Array.isArray(data.items) || data.items.length > 1000 ||
        (expected !== undefined && expected !== data.count) || received + data.items.length > data.count ||
        (received + data.items.length < data.count && data.items.length < 1000)) {
        throw new BadGatewayException('API HRM trả thiếu trang hoặc thay đổi tổng số trong khi tải. Vui lòng xem trước lại.');
      }
      expected = data.count;
      received += data.items.length;
      scanned += data.items.length;
      for (const item of data.items) {
        const id = typeof item?.id === 'number' && Number.isSafeInteger(item.id) && item.id > 0 ? String(item.id) : stringField(item?.id, 64);
        const status = employeeStatus(item?.trangThai);
        if (!id || seen.has(id) || item.congTy !== company.sourceId || directory.scope.activeOnly && status !== 'Đang làm việc') {
          throw new BadGatewayException('API HRM trả ID trùng, thiếu ID hoặc hồ sơ ngoài phạm vi pháp nhân và trạng thái đã yêu cầu.');
        }
        seen.add(id);
        if (item.deletedAt) continue;
        const code = stringField(item.maNV);
        const departmentId = stringField(item.phongBanIdHrm, 64);
        const alias = aliases.get(departmentId);
        const position = stringField(item.chucVu);
        const personnelGroup = fleetPersonnelGroup(position, alias ? departments.get(alias.code) || '' : '');
        const enabled = options?.titleOverrides?.get(hrmTitleKey(position)) ?? !!personnelGroup;
        if (!enabled) excludedSourceIds.add(hrmKey(id));
        if (!options?.includeAll && !enabled) continue;
        const email = stringField(item.email).toLowerCase();
        const phone = stringField(item.dienThoai, 40);
        const row: HrmEmployee = {
          sourceId: id, code, fullName: stringField(item.name), companyCode: company.code,
          departmentCode: alias?.active ? alias.code : null, sourceDepartmentId: departmentId, sourceDepartmentCode: stringField(item.phongBanHrm, 80),
          position, status, personnelGroup,
          phone: /^\+?[\d ().-]{7,40}$/.test(phone) && /\d{6,}/.test(phone.replace(/\D/g, '')) ? phone : '',
          email: /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ? email : '',
          joinedDate: joinedDate(item.ngayVaoLam),
        };
        if (enabled) rows.push(row);
        if (options?.includeAll) allRows.push(row);
      }
    }
  }
  return { rows, scanned, excludedSourceIds, allRows };
}
