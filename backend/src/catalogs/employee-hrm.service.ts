import { ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { isUnitDispatch } from '../common/utils/application-access';
import { OperationalActor } from '../common/utils/operational-access';
import { permits } from '../permissions/permission-catalog';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogsService } from './catalogs.service';
import { buildHrmPlan, jsonFields, loadHrmState } from './employee-hrm-plan';
import { fetchHrmEmployees, HrmEmployee, hrmKey, readHrmDirectory } from './employee-hrm-source';

export type EmployeeDirectoryActor = OperationalActor & { code?: string };
const isAdmin = (actor?: EmployeeDirectoryActor) => actor?.role === Role.SUPER_ADMIN &&
  !isUnitDispatch(actor) && !String(actor.code || '').startsWith('QLTH-');

export function assertEmployeeDirectoryAdmin(actor?: EmployeeDirectoryActor) {
  if (!isAdmin(actor)) throw new ForbiddenException('Chỉ Admin hệ thống Fleet được quản lý danh mục nhân sự.');
}

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const previewAge = 15 * 60_000;
type Preview = { id: string; until: number; directoryHash: string; planHash: string; rows: HrmEmployee[] };
type Plan = ReturnType<typeof buildHrmPlan>;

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
        select: { employeeId: true, companyId: true, departmentId: true },
      });
      const [companies, departments] = await Promise.all([
        this.prisma.companyEntity.findMany({
          where: admin ? undefined : { id: { in: links.flatMap(row => row.companyId == null ? [] : [row.companyId]) } },
          select: { id: true, code: true, name: true, createdAt: true, updatedAt: true }, orderBy: { name: 'asc' },
        }),
        this.prisma.catalogItem.findMany({
          where: { type: 'DEPARTMENT', ...(admin ? {} : { id: { in: links.flatMap(row => row.departmentId ? [row.departmentId] : []) } }) },
          select: { id: true, code: true, name: true, status: true, metadataJson: true, createdUser: true,
            createdAt: true, updatedUser: true, updatedAt: true }, orderBy: { name: 'asc' },
        }),
      ]);
      const companyByCode = new Map(companies.map(row => [hrmKey(row.code), row]));
      return { links, companies, departments: departments.map(({ metadataJson, ...row }) => {
        const metadata = jsonFields(metadataJson);
        return { ...row, shared: metadata.hrmShared === true,
          company: typeof metadata.hrmCompanyCode === 'string' ? companyByCode.get(hrmKey(metadata.hrmCompanyCode))?.name ?? null : null };
      }) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2021') {
        throw new ServiceUnavailableException('Cơ sở dữ liệu Fleet chưa cập nhật danh mục HRM.');
      }
      throw error;
    }
  }

  async preview(actor: EmployeeDirectoryActor) {
    assertEmployeeDirectoryAdmin(actor);
    return this.exclusive(actor.id, async () => {
      for (const [id, item] of this.previews) if (item.until <= Date.now()) this.previews.delete(id);
      this.previews.delete(actor.id);
      const directory = await readHrmDirectory();
      const state = await loadHrmState(this.prisma);
      const { rows, scanned, excludedNationality } = await fetchHrmEmployees(directory);
      const plan = buildHrmPlan(directory, rows, state);
      const until = Date.now() + previewAge;
      const previewId = randomUUID();
      this.previews.set(actor.id, { id: previewId, until, directoryHash: digest(directory), planHash: digest(plan), rows });
      const expiry = setTimeout(() => {
        if (this.previews.get(actor.id)?.id === previewId) this.previews.delete(actor.id);
      }, previewAge);
      expiry.unref();
      return { previewId, expiresAt: new Date(until), scanned, excludedNationality, matched: rows.length,
        counts: plan.counts, reviews: plan.reviews };
    });
  }

  async apply(actor: EmployeeDirectoryActor, previewId: string) {
    assertEmployeeDirectoryAdmin(actor);
    return this.exclusive(actor.id, async () => {
      const preview = this.previews.get(actor.id);
      if (!preview || preview.id !== previewId || preview.until <= Date.now()) {
        throw new ConflictException('Bản xem trước không còn hiệu lực. Vui lòng xem trước lại.');
      }
      const directory = await readHrmDirectory();
      if (digest(directory) !== preview.directoryHash) {
        throw new ConflictException('Phạm vi HRM đã thay đổi. Vui lòng xem trước lại.');
      }
      try {
        const result = await this.prisma.$transaction(async tx => {
          const state = await loadHrmState(tx);
          const plan = buildHrmPlan(directory, preview.rows, state);
          if (digest(plan) !== preview.planHash) throw new ConflictException('Dữ liệu Fleet đã thay đổi. Vui lòng xem trước lại.');
          if (plan.employees.length || plan.companies.length || plan.departments.length) {
            await this.savePlan(tx, plan, state, actor);
            await tx.operationalAuditLog.create({
              data: { entityType: 'EMPLOYEE_RECORD', actorId: actor.id, action: 'EMPLOYEE_HRM_SYNC', newValue: plan.counts },
            });
          }
          return { counts: plan.counts };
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
      if (row.id != null && Object.keys(row.fields).length) {
        await tx.employeeRecord.update({ where: { id }, data: row.fields });
      }
      if (!row.link) continue;
      const { sourceId, companyCode, departmentCode } = row.link;
      const data = { companyId: companyCode ? companyIds.get(hrmKey(companyCode)) : undefined,
        departmentId: departmentCode ? departmentIds.get(hrmKey(departmentCode)) : undefined };
      if (savedLinks.has(id)) await tx.employeeHrmLink.update({ where: { employeeId: id }, data });
      else newLinks.push({ employeeId: id, sourceId, ...data });
    }
    for (const rows of batches(newLinks)) await tx.employeeHrmLink.createMany({ data: rows });
  }
}
