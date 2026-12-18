import { syncEmployeePersonnel } from '../common/utils/unit-personnel';
import { ConflictException, ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { isUnitDispatch } from '../common/utils/application-access';
import { normalizeMasterDataKey } from '../common/utils/master-data-normalization';
import { OperationalActor } from '../common/utils/operational-access';
import { delegatedAdministration, PermissionAction, permits } from '../permissions/permission-catalog';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogsService } from './catalogs.service';
import { buildHrmPlan, jsonFields, loadHrmState } from './employee-hrm-plan';
import { fetchHrmEmployees, fleetPersonnelGroup, HrmDirectory, HrmEmployee, hrmKey, HRM_SETTING_PREFIXES, hrmTitleKey, readHrmDirectory } from './employee-hrm-source';

export type EmployeeDirectoryActor = OperationalActor & { code?: string };
const isAdmin = (actor?: EmployeeDirectoryActor) => actor?.role === Role.SUPER_ADMIN &&
  !isUnitDispatch(actor) && !String(actor.code || '').startsWith('QLTH-');

export function assertEmployeeDirectoryAdmin(actor?: EmployeeDirectoryActor, action?: PermissionAction) {
  if (action && delegatedAdministration(actor, 'employeeHrmSync', action)) return;
  if (!isAdmin(actor)) throw new ForbiddenException('Chỉ Admin hệ thống Fleet được quản lý danh mục nhân sự.');
}

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const previewAge = 15 * 60_000;
type DirectoryPerson = Pick<HrmEmployee, 'sourceId' | 'code' | 'fullName' | 'position' | 'status' | 'companyCode' |
  'departmentCode' | 'sourceDepartmentCode' | 'personnelGroup'>;
type TitleSource = { directory?: HrmDirectory; rows: DirectoryPerson[]; snapshotSavedAt?: Date };
type Preview = {
  id: string; until: number; directoryHash: string; settingsHash: string; stateHash: string; planHash: string;
  snapshotVersion: string | null; snapshotPeople: DirectoryPerson[]; rows: HrmEmployee[];
  excludedSourceIds: Set<string>; resignationOnlyIds: Set<string>;
};
const directorySnapshotId = 1;
type Plan = ReturnType<typeof buildHrmPlan>;
const activeSetting = 'HOAT_DONG';
const loadSettings = (db: Prisma.TransactionClient) => db.catalogItem.findMany({
  where: { type: 'POSITION', OR: Object.values(HRM_SETTING_PREFIXES).map(prefix => ({ code: { startsWith: prefix } })) }, orderBy: { code: 'asc' },
  select: { code: true, name: true, status: true, createdUser: true, createdDate: true, updatedUser: true, updatedDate: true },
});
type Settings = Awaited<ReturnType<typeof loadSettings>>;
const titleOverrides = (settings: Settings) => new Map(settings.filter(item => item.code.startsWith(HRM_SETTING_PREFIXES.title))
  .map(item => [hrmTitleKey(item.name), item.status === activeSetting]));
const disabledSettings = (settings: Settings, kind: 'department' | 'employee') => settings.filter(item =>
  item.code.startsWith(HRM_SETTING_PREFIXES[kind]) && item.status !== activeSetting);
const companySettings = (settings: Settings) => new Map(settings.filter(item => item.code.startsWith(HRM_SETTING_PREFIXES.company))
  .map(item => [hrmKey(item.name), item]));

function batches<T>(rows: T[]) {
  const chunks: T[][] = [];
  for (let index = 0; index < rows.length; index += 400) chunks.push(rows.slice(index, index + 400));
  return chunks;
}

@Injectable()
export class EmployeeHrmService {
  private readonly previews = new Map<number, Preview>();
  private readonly running = new Set<number>();

  constructor(private readonly prisma: PrismaService, private readonly catalogs: CatalogsService) {}

  async directory(actor: EmployeeDirectoryActor) {
    const admin = isAdmin(actor);
    const canManageTitles = admin || delegatedAdministration(actor, 'employeeHrmSync', 'titles');
    const permissions = actor?.permissionGroup?.permissions;
    const canView = actor?.permissionGroup?.isActive && permits(permissions, 'catalogs', 'view') &&
      permits(permissions, 'menuCatalogEmployees', 'view');
    if (!actor || isUnitDispatch(actor) || !admin && !canView && actor.role !== Role.SUPER_ADMIN) {
      throw new ForbiddenException('Cần quyền xem danh mục nhân sự.');
    }

    try {
      const visible = admin ? null : (await this.catalogs.findAllEmployees(actor)).map(row => Number(row.id));
      const links = visible?.length === 0 ? [] : await this.prisma.employeeHrmLink.findMany({
        where: visible ? { employeeId: { in: visible } } : undefined,
        select: { employeeId: true, companyId: true, departmentId: true, employee: { select: { position: true } } },
      });
      const [savedCompanies, departments, settings, titleSource] = await Promise.all([
        this.prisma.companyEntity.findMany({
          where: admin ? undefined : { id: { in: links.flatMap(row => row.companyId == null ? [] : [row.companyId]) } },
          select: { id: true, code: true, name: true, createdAt: true, updatedAt: true }, orderBy: { name: 'asc' },
        }),
        this.prisma.catalogItem.findMany({
          where: { type: 'DEPARTMENT', ...(admin ? {} : { id: { in: links.flatMap(row => row.departmentId ? [row.departmentId] : []) } }) },
          select: { id: true, code: true, name: true, status: true, metadataJson: true, createdUser: true,
            createdAt: true, updatedUser: true, updatedAt: true }, orderBy: { name: 'asc' },
        }),
        loadSettings(this.prisma),
        canManageTitles ? this.titleSource() : this.savedDirectory().then(directory => ({ directory, rows: [] } as TitleSource)),
      ]);
      const { directory, rows } = titleSource;
      const titles = canManageTitles ? await this.buildTitles(rows, settings, directory) : undefined;
      const sourceCompanies = new Map<string, HrmDirectory['companies'][number]>((directory?.companies ?? []).map(row => [hrmKey(row.code), row]));
      const connectedCodes = directory && new Set(directory.scope.companies.map(row => hrmKey(row.code)));
      const companyScope = companySettings(settings);
      const savedCodes = new Set(savedCompanies.map(row => hrmKey(row.code)));
      const companies = [...savedCompanies, ...(admin ? [...sourceCompanies.values()].filter(row => !savedCodes.has(hrmKey(row.code)))
        .map(row => ({ id: `hrm:${row.code}`, code: row.code, name: row.name, createdAt: null, updatedAt: null })) : [])]
        .map(row => {
          const key = hrmKey(row.code);
          const setting = companyScope.get(key);
          return { ...row, enabled: setting ? setting.status === activeSetting : connectedCodes?.has(key) ?? true,
            hrmConnected: connectedCodes?.has(key), createdUser: setting?.createdUser, updatedUser: setting?.updatedUser,
            createdAt: row.createdAt ?? setting?.createdDate, updatedAt: setting?.updatedDate ?? row.updatedAt };
        }).sort((a, b) => a.name.localeCompare(b.name, 'vi'));
      const companyByCode = new Map(companies.map(row => [hrmKey(row.code), row]));
      const companyById = new Map(companies.map(row => [row.id, row]));
      const departmentById = new Map(departments.map(row => [row.id, row]));
      const overrides = titleOverrides(settings);
      const disabledDepartments = new Set(disabledSettings(settings, 'department').map(row => row.name));
      const visibleIds = visible && new Set(visible);
      const employeeSettings = settings.filter(row => row.code.startsWith(HRM_SETTING_PREFIXES.employee))
        .filter(row => !visibleIds || visibleIds.has(Number(row.name))).map(row => ({
          employeeId: Number(row.name), enabled: row.status === activeSetting, createdUser: row.createdUser, createdDate: row.createdDate,
          updatedUser: row.updatedUser, updatedDate: row.updatedDate,
        }));
      const departmentSettings = new Map(settings.filter(row => row.code.startsWith(HRM_SETTING_PREFIXES.department)).map(row => [row.name, row]));
      const latest = admin ? await this.prisma.operationalAuditLog.findFirst({ where: { action: 'EMPLOYEE_HRM_SYNC' }, orderBy: { id: 'desc' }, select: { createdAt: true } }) : null;
      return { links: links.map(({ employee, departmentId, ...link }) => {
        const title = employee.position || '';
        const department = departmentById.get(departmentId ?? '');
        return { ...link, departmentId, companyEnabled: companyById.get(link.companyId ?? '')?.enabled !== false,
          departmentEnabled: !department || !disabledDepartments.has(department.code),
          positionEnabled: overrides.get(hrmTitleKey(title)) ?? !!fleetPersonnelGroup(title, department?.name || '') };
      }), employeeSettings, companies, titles, titleSnapshotAt: titleSource.snapshotSavedAt, lastSyncedAt: latest?.createdAt || null, departments: departments.map(({ metadataJson, ...row }) => {
        const metadata = jsonFields(metadataJson);
        const setting = departmentSettings.get(row.code);
        return { ...row, enabled: !disabledDepartments.has(row.code), updatedUser: setting?.updatedUser ?? row.updatedUser,
          updatedAt: setting?.updatedDate ?? row.updatedAt, shared: metadata.hrmShared === true,
          company: typeof metadata.hrmCompanyCode === 'string' ? companyByCode.get(hrmKey(metadata.hrmCompanyCode))?.name ?? null : null };
      }) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2021') {
        throw new ServiceUnavailableException('Cơ sở dữ liệu Fleet chưa cập nhật danh mục HRM.');
      }
      throw error;
    }
  }

  private async scopeFilter(settings: Settings, directory?: HrmDirectory) {
    const companies = new Set(directory?.scope.companies.map(company => hrmKey(company.code)));
    for (const [code, setting] of companySettings(settings)) {
      if (setting.status === activeSetting) companies.add(code);
      else companies.delete(code);
    }
    const departments = new Set(disabledSettings(settings, 'department').map(row => row.name));
    const employees = disabledSettings(settings, 'employee').map(row => Number(row.name));
    const records = employees.length ? await this.prisma.employeeRecord.findMany({ where: { id: { in: employees } },
      select: { empCode: true, fullName: true, hrmLink: { select: { sourceId: true } } },
    }) : [];
    const sourceIds = new Set(records.flatMap(row => row.hrmLink ? [hrmKey(row.hrmLink.sourceId)] : []));
    const unlinked = new Map(records.filter(row => !row.hrmLink).map(row => [hrmKey(row.empCode), normalizeMasterDataKey(row.fullName)]));
    return (row: DirectoryPerson) => (!row.companyCode || !directory || companies.has(hrmKey(row.companyCode))) &&
      !departments.has(row.departmentCode ?? '') && !sourceIds.has(hrmKey(row.sourceId)) &&
      unlinked.get(hrmKey(row.code)) !== normalizeMasterDataKey(row.fullName);
  }

  private async savedDirectory() {
    const snapshot = await this.prisma.employeeHrmDirectorySnapshot.findUnique({
      where: { id: directorySnapshotId }, select: { directory: true },
    });
    return snapshot ? snapshot.directory as unknown as HrmDirectory : readHrmDirectory().catch(() => undefined);
  }

  private async titleSource(): Promise<TitleSource> {
    const snapshot = await this.prisma.employeeHrmDirectorySnapshot.findUnique({
      where: { id: directorySnapshotId }, select: { directory: true, people: true, savedAt: true },
    });
    if (snapshot) return {
      directory: snapshot.directory as unknown as HrmDirectory,
      rows: snapshot.people as DirectoryPerson[],
      snapshotSavedAt: snapshot.savedAt,
    };

    // A Fleet installation with no confirmed snapshot can still show its saved positions.
    const [directory, employees] = await Promise.all([
      readHrmDirectory().catch(() => undefined),
      this.prisma.employeeRecord.findMany({
        where: { position: { not: null }, status: { notIn: ['HOP_NHAT_HRM', 'LUU_TRU_MAU'] } },
        select: { id: true, empCode: true, fullName: true, position: true, status: true,
          hrmLink: { select: { sourceId: true, company: { select: { code: true } }, department: { select: { code: true, name: true } } } } },
      }),
    ]);
    const rows = employees.map(({ hrmLink, ...row }): DirectoryPerson => ({
      sourceId: hrmLink?.sourceId || `fleet:${row.id}`, code: row.empCode, fullName: row.fullName,
      position: row.position || '', status: row.status, companyCode: hrmLink?.company?.code || '',
      departmentCode: hrmLink?.department?.code || null,
      personnelGroup: fleetPersonnelGroup(row.position || '', hrmLink?.department?.name || ''),
    }));
    return { directory, rows };
  }

  async titles(actor: EmployeeDirectoryActor) {
    assertEmployeeDirectoryAdmin(actor, 'titles');
    const [{ directory, rows }, settings] = await Promise.all([this.titleSource(), loadSettings(this.prisma)]);
    return this.buildTitles(rows, settings, directory);
  }

  private async buildTitles(rows: DirectoryPerson[], settings: Settings, directory?: HrmDirectory) {
    const saved = new Map(settings.filter(item => item.code.startsWith(HRM_SETTING_PREFIXES.title)).map(item => [hrmTitleKey(item.name), item]));
    const withinScope = await this.scopeFilter(settings, directory);
    const titles = new Map<string, { id: string; name: string; total: number; eligible: number; visible: number }>();
    for (const row of rows) {
      const id = hrmTitleKey(row.position);
      if (!id) continue;
      const title = titles.get(id) ?? { id, name: row.position, total: 0, eligible: 0, visible: 0 };
      title.total++;
      if (row.personnelGroup) title.eligible++;
      const setting = saved.get(id);
      if ((setting ? setting.status === activeSetting : !!row.personnelGroup) && withinScope(row)) title.visible++;
      titles.set(id, title);
    }
    return [...titles.values()].map(({ eligible, ...title }) => {
      const setting = saved.get(title.id);
      return { ...title, enabled: setting ? setting.status === activeSetting : eligible > 0, updatedUser: setting?.updatedUser, updatedDate: setting?.updatedDate,
        createdUser: setting?.createdUser, createdDate: setting?.createdDate };
    }).sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name, 'vi'));
  }

  async titleEmployees(actor: EmployeeDirectoryActor, title: string) {
    assertEmployeeDirectoryAdmin(actor, 'titles');
    const [{ directory, rows }, settings] = await Promise.all([this.titleSource(), loadSettings(this.prisma)]);
    const withinScope = await this.scopeFilter(settings, directory);
    const key = hrmTitleKey(title);
    const enabled = titleOverrides(settings).get(key);
    const departments = new Map(directory?.departments.map(item => [item.code, item.name]));
    const companies = new Map(directory?.companies.map(item => [item.code, item.name]));
    return rows.filter(row => hrmTitleKey(row.position) === key && (enabled ?? !!row.personnelGroup) && withinScope(row)).map(row => ({
      id: row.sourceId, code: row.code, fullName: row.fullName, position: row.position, status: row.status,
      company: companies.get(row.companyCode), department: departments.get(row.departmentCode ?? '') || row.sourceDepartmentCode,
    })).sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi') || a.code.localeCompare(b.code));
  }

  async setTitle(actor: EmployeeDirectoryActor, name: string, enabled: boolean) {
    assertEmployeeDirectoryAdmin(actor, 'titles');
    const { rows } = await this.titleSource();
    const key = hrmTitleKey(name);
    const position = key && rows.find(row => hrmTitleKey(row.position) === key)?.position;
    if (!position) throw new NotFoundException('Chức danh chưa có trong dữ liệu HRM.');
    return this.saveSetting(actor, 'title', key, position, enabled);
  }

  async setDepartment(actor: EmployeeDirectoryActor, id: string, enabled: boolean) {
    assertEmployeeDirectoryAdmin(actor, 'status');
    const department = await this.prisma.catalogItem.findFirst({ where: { id, type: 'DEPARTMENT' }, select: { code: true } });
    if (!department) throw new NotFoundException('Không tìm thấy phòng ban.');
    return this.saveSetting(actor, 'department', department.code, department.code, enabled);
  }

  async setCompany(actor: EmployeeDirectoryActor, code: string, enabled: boolean) {
    assertEmployeeDirectoryAdmin(actor, 'status');
    const key = hrmKey(code);
    const saved = await this.prisma.companyEntity.findUnique({ where: { code: code.trim() }, select: { code: true } });
    if (!saved && !(await this.savedDirectory())?.companies.some(company => hrmKey(company.code) === key)) {
      throw new NotFoundException('Không tìm thấy pháp nhân.');
    }
    return this.saveSetting(actor, 'company', key, key, enabled);
  }

  async setEmployee(actor: EmployeeDirectoryActor, id: number, enabled: boolean) {
    assertEmployeeDirectoryAdmin(actor, 'status');
    if (!isAdmin(actor)) await this.catalogs.assertEmployeeScope(actor, id);
    const employee = await this.prisma.employeeRecord.findUnique({ where: { id }, select: { id: true } });
    if (!employee) throw new NotFoundException('Không tìm thấy hồ sơ nhân sự.');
    return this.saveSetting(actor, 'employee', String(id), String(id), enabled);
  }

  private async saveSetting(actor: EmployeeDirectoryActor, kind: keyof typeof HRM_SETTING_PREFIXES, key: string, name: string, enabled: boolean) {
    const code = HRM_SETTING_PREFIXES[kind] + digest(key);
    const owner = actor.code || String(actor.id), date = new Date().toISOString();
    const status = enabled ? activeSetting : 'NGUNG_HOAT_DONG';
    await this.prisma.catalogItem.upsert({
      where: { id: code },
      create: { id: code, type: 'POSITION', code, name, status, createdUser: owner, createdDate: date, updatedUser: owner, updatedDate: date },
      update: { status, updatedUser: owner, updatedDate: date },
    });
    this.previews.clear();
    return { enabled, updatedUser: owner, updatedDate: date };
  }

  async preview(actor: EmployeeDirectoryActor) {
    assertEmployeeDirectoryAdmin(actor, 'sync');
    return this.exclusive(actor.id, async () => {
      for (const [id, item] of this.previews) if (item.until <= Date.now()) this.previews.delete(id);
      this.previews.delete(actor.id);
      const configuredDirectory = await readHrmDirectory();
      const directory = { ...configuredDirectory, scope: { ...configuredDirectory.scope, activeOnly: false } };
      const [state, settings, snapshot] = await Promise.all([
        loadHrmState(this.prisma), loadSettings(this.prisma),
        this.prisma.employeeHrmDirectorySnapshot.findUnique({ where: { id: directorySnapshotId }, select: { version: true } }),
      ]);
      const withinScope = await this.scopeFilter(settings, directory);
      const source = await fetchHrmEmployees(directory, undefined, { titleOverrides: titleOverrides(settings), includeAll: true });
      const { scanned, excludedSourceIds } = source;
      const linked = new Set(state.employees.flatMap(row => row.hrmLink ? [hrmKey(row.hrmLink.sourceId)] : []));
      const imported = new Set(source.rows.map(row => hrmKey(row.sourceId)));
      const resignationOnlyIds = new Set<string>();
      const rows = source.allRows.filter(row => {
        const id = hrmKey(row.sourceId);
        if (imported.has(id) && withinScope(row)) return true;
        if (linked.has(id) && row.status === 'Đã nghỉ việc') {
          excludedSourceIds.delete(id);
          resignationOnlyIds.add(id);
          return true;
        }
        excludedSourceIds.add(id);
        return false;
      });
      const snapshotPeople = source.allRows.map(({ sourceId, code, fullName, position, status, companyCode, departmentCode, sourceDepartmentCode, personnelGroup }) => ({
        sourceId, code, fullName, position, status, companyCode, departmentCode,
        sourceDepartmentCode: sourceDepartmentCode ?? '', ...(personnelGroup ? { personnelGroup } : {}),
      }));
      const plan = buildHrmPlan(directory, rows, state, excludedSourceIds, resignationOnlyIds);
      const until = Date.now() + previewAge;
      const previewId = randomUUID();
      this.previews.set(actor.id, {
        id: previewId, until, directoryHash: digest(directory), settingsHash: digest(settings), stateHash: digest(state),
        planHash: digest(plan), snapshotVersion: snapshot?.version ?? null, snapshotPeople, rows, excludedSourceIds, resignationOnlyIds,
      });
      const expiry = setTimeout(() => {
        if (this.previews.get(actor.id)?.id === previewId) this.previews.delete(actor.id);
      }, previewAge);
      expiry.unref();
      return { previewId, expiresAt: new Date(until), scanned, excludedPersonnel: excludedSourceIds.size, matched: rows.length - resignationOnlyIds.size,
        counts: plan.counts, reviews: plan.reviews, resigned: plan.resigned };
    });
  }

  async apply(actor: EmployeeDirectoryActor, previewId: string) {
    assertEmployeeDirectoryAdmin(actor, 'sync');
    return this.exclusive(actor.id, async () => {
      const preview = this.previews.get(actor.id);
      if (!preview || preview.id !== previewId || preview.until <= Date.now()) {
        throw new ConflictException('Bản xem trước không còn hiệu lực. Vui lòng xem trước lại.');
      }
      const configuredDirectory = await readHrmDirectory();
      const directory = { ...configuredDirectory, scope: { ...configuredDirectory.scope, activeOnly: false } };
      if (digest(directory) !== preview.directoryHash) {
        throw new ConflictException('Phạm vi HRM đã thay đổi. Vui lòng xem trước lại.');
      }
      try {
        const result = await this.prisma.$transaction(async tx => {
          const state = await loadHrmState(tx);
          if (digest(await loadSettings(tx)) !== preview.settingsHash) throw new ConflictException('Phạm vi đồng bộ đã thay đổi. Vui lòng xem trước lại.');
          const snapshot = await tx.employeeHrmDirectorySnapshot.findUnique({ where: { id: directorySnapshotId }, select: { version: true } });
          if ((snapshot?.version ?? null) !== preview.snapshotVersion) throw new ConflictException('Đã có lượt đồng bộ khác. Vui lòng xem trước lại.');
          const plan = buildHrmPlan(directory, preview.rows, state, preview.excludedSourceIds, preview.resignationOnlyIds);
          if (digest(state) !== preview.stateHash || digest(plan) !== preview.planHash) throw new ConflictException('Dữ liệu Fleet đã thay đổi. Vui lòng xem trước lại.');
          if (plan.employees.length || plan.companies.length || plan.departments.length) await this.savePlan(tx, plan, state, actor);
          const snapshotData = {
            version: preview.id, directory: directory as unknown as Prisma.InputJsonObject,
            people: preview.snapshotPeople as Prisma.InputJsonArray, savedAt: new Date(),
          };
          await tx.employeeHrmDirectorySnapshot.upsert({
            where: { id: directorySnapshotId },
            create: { id: directorySnapshotId, ...snapshotData }, update: snapshotData,
          });
          await tx.operationalAuditLog.create({
            data: { entityType: 'EMPLOYEE_RECORD', actorId: actor.id, action: 'EMPLOYEE_HRM_SYNC',
              newValue: { counts: plan.counts, resigned: plan.resigned, syncedAt: snapshotData.savedAt.toISOString() } },
          });
          return { counts: plan.counts, resigned: plan.resigned };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, timeout: 120_000 });
        this.previews.delete(actor.id);
        return result;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2003', 'P2034'].includes(error.code)) {
          this.previews.delete(actor.id);
          throw new ConflictException('Có dữ liệu trùng hoặc thay đổi trong lúc đồng bộ. Vui lòng xem trước lại.');
        }
        throw error;
      }
    });
  }

  private async exclusive<T>(id: number, run: () => Promise<T>): Promise<T> {
    if (this.running.has(id)) throw new ConflictException('Yêu cầu đồng bộ trước đó đang được xử lý.');
    this.running.add(id);
    try { return await run(); } finally { this.running.delete(id); }
  }

  private async savePlan(tx: Prisma.TransactionClient, plan: Plan, state: Awaited<ReturnType<typeof loadHrmState>>, actor: EmployeeDirectoryActor) {
    const companyIds = new Map(state.companies.map(row => [hrmKey(row.code), row.id]));
    const departmentIds = new Map(state.departments.map(row => [hrmKey(row.code), row.id]));
    for (const { id, code, name } of plan.companies) {
      if (id != null) await tx.companyEntity.update({ where: { id }, data: { name } });
      else {
        const row = await tx.companyEntity.create({ data: { code, name, address: '', field: '', businessLicense: '', charterCapital: '' } });
        companyIds.set(hrmKey(code), row.id);
      }
    }
    const owner = actor.code || String(actor.id);
    for (const { id, code, name, status, normalizedKey, metadata } of plan.departments) {
      const data = { name, status, metadataJson: metadata, normalizedKey, updatedUser: owner };
      if (id) await tx.catalogItem.update({ where: { id }, data });
      else {
        const newId = randomUUID();
        await tx.catalogItem.create({ data: { ...data, id: newId, code, type: 'DEPARTMENT', createdUser: owner } });
        departmentIds.set(hrmKey(code), newId);
      }
    }
    const now = new Date();
    const byCode = new Map<string, number>();
    for (const rows of batches(plan.employees.filter(row => row.id == null))) {
      await tx.employeeRecord.createMany({
        data: rows.map(row => ({ empCode: row.code, ...row.fields, fullName: row.fields.fullName! })),
      });
      const saved = await tx.employeeRecord.findMany({
        where: { empCode: { in: rows.map(row => row.code) } }, select: { id: true, empCode: true },
      });
      saved.forEach(row => byCode.set(row.empCode, row.id));
    }
    const savedLinks = new Set(state.employees.filter(row => row.hrmLink).map(row => row.id));
    const newLinks: Prisma.EmployeeHrmLinkCreateManyInput[] = [];
    for (const row of plan.employees) {
      const id = row.id ?? byCode.get(row.code);
      if (id == null) throw new ConflictException('Không xác định được hồ sơ vừa tạo. Vui lòng xem trước lại.');
      const previous = row.id != null ? state.employees.find(employee => employee.id === id) : null;
      const changed = previous && (Object.keys(row.fields).length || previous.empCode !== row.code);
      const employee = previous ? changed
        ? await tx.employeeRecord.update({ where: { id }, data: { empCode: row.code, ...row.fields } })
        : previous
        : await tx.employeeRecord.findUniqueOrThrow({ where: { id } });
      if (employee.status === 'Đã nghỉ việc') {
        await tx.user.updateMany({ where: { employeeRecordId: id, application: 'FLEET', isActive: true }, data: { isActive: false } });
      }
      if (changed || employee.status === 'Đã nghỉ việc') await syncEmployeePersonnel(tx, employee);
      if (!row.link) continue;
      const { sourceId, companyCode, departmentCode } = row.link;
      const data = { lastSyncedAt: now, sourceStatus: row.link.sourceStatus, companyId: companyCode ? companyIds.get(hrmKey(companyCode)) : undefined,
        departmentId: departmentCode === null ? null : departmentCode ? departmentIds.get(hrmKey(departmentCode)) : undefined };
      if (changed || !previous || data.companyId !== undefined && previous.hrmLink?.companyId !== data.companyId || data.departmentId !== undefined && previous.hrmLink?.departmentId !== data.departmentId) await tx.operationalAuditLog.create({ data: {
        entityType: 'EMPLOYEE_RECORD', entityId: id, actorId: actor.id, action: 'EMPLOYEE_HRM_UPDATE',
        oldValue: previous ? JSON.parse(JSON.stringify(previous)) : Prisma.JsonNull,
        newValue: JSON.parse(JSON.stringify({ ...employee, hrmLink: { sourceId, ...data } })), reason: 'Cập nhật hồ sơ từ HRM; giữ nguyên vai trò phần mềm và lịch sử.',
      } });
      if (savedLinks.has(id)) await tx.employeeHrmLink.update({ where: { employeeId: id }, data });
      else newLinks.push({ employeeId: id, sourceId, ...data });
    }
    for (const rows of batches(newLinks)) await tx.employeeHrmLink.createMany({ data: rows });
  }
}
