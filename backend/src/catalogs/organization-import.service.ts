import { assertOwnLandWrite } from '../operational-locations/work-locations';
import { OperationalActor } from '../common/utils/operational-access';
import { ForbiddenException } from '@nestjs/common';
import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { CatalogItem, CatalogType, OperationalEntityType, Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { OrganizationImportDto, organizationTypes } from './dto/organization-import.dto';
import { isLiquidatedAssignedUnit } from '../common/utils/vehicle-lifecycle';

const key = (type: string, code: string) => `${type}:${code.normalize('NFC').trim().toUpperCase()}`;
const parentType = (type: string) => ({ REGION: 'COMPLEX', ENTERPRISE: 'COMPLEX', FARM: 'ENTERPRISE', PLOT: 'FARM', LAND_PARCEL: 'PLOT' })[type];
const metadata = (item?: CatalogItem) => (item?.metadataJson || {}) as Prisma.JsonObject;
const displayCode = (item: CatalogItem) => {
  const value = metadata(item).displayCode;
  return typeof value === 'string' && value.trim() ? value : item.code;
};
const matchesId = (item: CatalogItem, id: string) => item.id === id || (Array.isArray(metadata(item).organizationMergedIds) && (metadata(item).organizationMergedIds as string[]).includes(id));

// Pure preview is shared by validation and the transaction; apply never trusts client counts or IDs.
export function planOrganizationImport(input: OrganizationImportDto, existing: CatalogItem[]) {
  const catalog = new Map<string, CatalogItem[]>();
  for (const item of existing) {
    const stored = metadata(item).organizationSourceCodes;
    const codes = [item.code, displayCode(item), ...(Array.isArray(stored) ? stored.filter((code): code is string => typeof code === 'string') : [])];
    for (const code of new Set(codes.map(code => key(item.type, code)))) catalog.set(code, [...(catalog.get(code) || []), item]);
  }
  const aliases = new Map(input.mappings.map(mapping => [key(mapping.type, mapping.sourceCode), mapping.targetId]));
  const mappingErrors: string[] = [];
  if (aliases.size !== input.mappings.length) mappingErrors.push('Bảng đối chiếu có mã nguồn lặp.');
  for (const mapping of input.mappings) if (existing.filter(item => matchesId(item, mapping.targetId) && item.type === mapping.type).length !== 1) mappingErrors.push(`Đối chiếu ${mapping.sourceCode} không đúng cấp hoặc không tồn tại.`);
  const resolve = (type: string, code: string) => {
    const alias = aliases.get(key(type, code));
    return alias ? existing.filter(item => item.type === type && matchesId(item, alias)) : catalog.get(key(type, code)) || [];
  };
  const seen = new Set<string>(), targets = new Set<string>();
  const ordered = input.rows.map((row, index) => ({ row, index })).sort((a, b) => organizationTypes.indexOf(a.row.type) - organizationTypes.indexOf(b.row.type));
  const results = ordered.map(({ row, index }) => {
    const errors: string[] = [], warnings: string[] = [];
    const fieldErrors: Record<string, string[]> = {};
    const invalid = (fields: string[], message: string) => { errors.push(message); for (const field of fields) (fieldErrors[field] ||= []).push(message); };
    const sourceKey = key(row.type, row.code);
    if (!row.code.trim() || !row.name.trim()) invalid([!row.code.trim() ? 'code' : '', !row.name.trim() ? 'name' : ''].filter(Boolean), 'Thiếu mã hoặc tên.');
    const rowKey = row.targetId ? `${sourceKey}:${row.targetId}` : sourceKey;
    if (seen.has(rowKey)) invalid(['code'], 'Mã lặp trong gói nhập.');
    seen.add(rowKey);
    const matches = row.targetId ? existing.filter(item => item.type === row.type && matchesId(item, row.targetId) && [item.code, displayCode(item)].some(code => key(item.type, code) === sourceKey)) : resolve(row.type, row.code);
    if (row.targetId && matches.length !== 1) invalid(['targetId'], 'ID hồ sơ không khớp mã hoặc cấp.');
    if (matches.length > 1) invalid(['code'], 'Mã có nhiều hồ sơ trong DB; chọn hồ sơ đích trong Đối chiếu mã.');
    const before = matches.length === 1 ? matches[0] : undefined;
    if (row.type === 'REGION' && existing.some(item => item.type === 'REGION' && metadata(item).organizationVisibility === 'MECHANICAL_ONLY'
      && (item.id === before?.id || !row.targetId && key(item.type, item.code) === sourceKey && item.parentCode === row.parentCode))) invalid(['code'], 'Khu vực riêng của cơ giới không được cập nhật từ cơ cấu công ty.');
    if (before && targets.has(before.id)) invalid(['targetId'], 'Hai dòng nguồn cùng cập nhật một hồ sơ đích.');
    if (before) targets.add(before.id);
    const data: Prisma.CatalogItemUncheckedCreateInput = {
      id: before?.id || randomUUID(), type: row.type, code: before?.code || row.code.trim(), name: row.name.trim(),
      status: row.status || before?.status || 'HOAT_DONG',
      metadataJson: { ...metadata(before) },
    };
    for (const field of ['address', 'managerName', 'phone', 'description', 'plotStatus'] as const) if (row[field]?.trim()) data[field] = row[field].trim();
    for (const field of ['cultivatedAreaHa', 'plannedAreaHa'] as const) {
      if (row[field] != null) {
        if (!Number.isFinite(row[field]) || row[field] < 0) invalid([field], 'Diện tích phải là số không âm.');
        (data.metadataJson as Prisma.JsonObject)[field] = row[field];
      }
    }
    if (row.areaHa != null) data.areaHa = row.areaHa;
    if (row.type === 'REGION') {
      const regionCode = row.vehicleRegionCode?.trim() || metadata(before).vehicleRegionCode || data.code;
      (data.metadataJson as Prisma.JsonObject).vehicleRegionCode = regionCode;
      for (const [field, value] of [['code', data.code], ['name', data.name], ['vehicleRegionCode', regionCode]]) {
        if (isLiquidatedAssignedUnit(value)) invalid([field as string], 'Loại biên là tình trạng tài sản, không phải khu vực.');
      }
    }
    let parent: CatalogItem;
    if (row.type !== 'COMPLEX') {
      const parents = row.parentCode ? resolve(parentType(row.type), row.parentCode).filter(item => !row.parentId || matchesId(item, row.parentId)) : [];
      if (parents.length !== 1) invalid(['parentCode'], parents.length ? 'Mã cha bị trùng; cần đối chiếu hồ sơ cha.' : 'Thiếu cha đúng cấp trong DB hoặc gói nhập.');
      else {
        parent = parents[0];
        if (parent.status === 'TAM_DUNG') invalid(['parentCode'], 'Cha đang ngưng hoạt động.');
        data.parentCode = parent.code; data.parentName = parent.name;
        const sameCode = catalog.get(key(parent.type, parent.code)) || [];
        // Retain an explicit ID where legacy parent codes are ambiguous; never remove the legacy code.
        (data.metadataJson as Prisma.JsonObject).organizationParentId = parent.id;
        if (sameCode.length > 1) warnings.push('Mã cha có nhiều hồ sơ; đã giữ ID cha được đối chiếu.');
        if (before && before.parentCode !== parent.code) warnings.push(`Chuyển cha: ${before.parentCode || 'chưa có'} → ${parent.code}.`);
        let ancestor: CatalogItem = parent;
        while (ancestor && ancestor.type !== 'COMPLEX') {
          const hint = ancestor.type === 'ENTERPRISE' ? row.enterpriseCode : ancestor.type === 'FARM' ? row.farmCode : undefined;
          if (hint && !resolve(ancestor.type, hint).some(item => item.id === ancestor.id)) invalid([ancestor.type === 'ENTERPRISE' ? 'enterpriseCode' : 'farmCode'], 'Mã tổ tiên trong file không khớp đường dẫn cha.');
          const id = metadata(ancestor).organizationParentId;
          const options = existing.concat([...catalog.values()].flat()).filter(item => item.type === parentType(ancestor.type) && (id ? item.id === id : item.code === ancestor.parentCode));
          ancestor = options[0];
        }
      }
    }
    if (data.status === 'TAM_DUNG' && existing.some(item => item.parentCode === data.code && item.status === 'HOAT_DONG')) invalid(['status'], 'Còn cấp dưới đang hoạt động; không thể ngưng cha.');
    const changes = Object.entries(data).filter(([field, value]) => field !== 'id' && JSON.stringify(value) !== JSON.stringify(before?.[field]));
    const action = !before ? 'CREATE' : changes.length ? 'UPDATE' : 'UNCHANGED';
    if (!errors.length) {
      const effective = { ...before, ...data } as CatalogItem;
      const records = catalog.get(key(row.type, data.code)) || [];
      catalog.set(key(row.type, data.code), [...records.filter(item => item.id !== data.id), effective]);
      for (const alias of new Set([sourceKey, key(row.type, displayCode(effective))])) {
        const records = catalog.get(alias) || [];
        catalog.set(alias, [...records.filter(item => item.id !== data.id), effective]);
      }
    }
    return { index, source: row.source, sourceRow: row.sourceRow, type: row.type, code: row.code, targetCode: data.code, name: row.name, parentName: parent?.name, action, errors, fieldErrors, warnings, data, before };
  });
  const hash = createHash('sha256').update(JSON.stringify({ input: { rows: input.rows, mappings: input.mappings }, existing: existing.map(item => ({ ...item, updatedAt: item.updatedAt })).sort((a, b) => a.id.localeCompare(b.id)) })).digest('hex');
  return { hash, mappingErrors, results, summary: {
    total: results.length, create: results.filter(item => item.action === 'CREATE').length,
    update: results.filter(item => item.action === 'UPDATE').length, unchanged: results.filter(item => item.action === 'UNCHANGED').length,
    errors: results.filter(item => item.errors.length).length + mappingErrors.length,
  } };
}

@Injectable()
export class OrganizationImportService {
  constructor(private readonly prisma: PrismaService) {}
  private async plan(input: OrganizationImportDto, db: Prisma.TransactionClient = this.prisma) {
    const existing = await db.catalogItem.findMany({ where: { type: { in: [...organizationTypes] as CatalogType[] } } });
    return planOrganizationImport(input, existing);
  }
  private response(plan: ReturnType<typeof planOrganizationImport>) {
    return { previewHash: plan.hash, summary: plan.summary, errors: plan.mappingErrors,
      rows: plan.results.map(({ data, before, ...row }) => ({ ...row, parentCode: data.parentCode, targetId: before?.id })) };
  }
  private async assertScope(plan: ReturnType<typeof planOrganizationImport>, input: OrganizationImportDto, actor: OperationalActor, db: Prisma.TransactionClient = this.prisma) {
    if (actor.role === 'SUPER_ADMIN') return;
    if (input.rows.some(row => !['FARM', 'PLOT', 'LAND_PARCEL'].includes(row.type))) throw new ForbiddenException('Chỉ nhập Trang trại, Lô và Thửa trong đơn vị được giao.');
    const additions = plan.results.filter(row => !row.errors.length).map(row => ({ ...row.before, ...row.data })) as Parameters<typeof assertOwnLandWrite>[4];
    for (const row of plan.results) {
      if (row.errors.length) continue;
      await assertOwnLandWrite(db, actor, row.before || null, row.data, additions);
    }
    for (const mapping of input.mappings) {
      const target = await db.catalogItem.findUnique({ where: { id: mapping.targetId } });
      if (!target) throw new ForbiddenException('Không tìm thấy hồ sơ đối chiếu thuộc đơn vị.');
      await assertOwnLandWrite(db, actor, target, {}, additions);
    }
  }
  async preview(input: OrganizationImportDto, actor: OperationalActor) { const plan = await this.plan(input); await this.assertScope(plan, input, actor); return this.response(plan); }
  async apply(input: OrganizationImportDto, actor: OperationalActor & { username: string }) {
    if (!input.previewHash) throw new BadRequestException('Cần xem trước trước khi nhập.');
    return this.prisma.$transaction(async tx => {
      const plan = await this.plan(input, tx);
      await this.assertScope(plan, input, actor, tx);
      if (plan.hash !== input.previewHash) throw new ConflictException('Dữ liệu đã thay đổi. Hãy xem trước lại.');
      if (plan.summary.errors) throw new BadRequestException('Còn lỗi hoặc mã chưa đối chiếu; chưa nhập dữ liệu.');
      const date = new Date().toISOString().slice(0, 10);
      for (const row of plan.results) {
        if (row.action === 'UNCHANGED') continue;
        const data = { ...row.data, updatedUser: actor.username, updatedDate: date };
        if (row.before) await tx.catalogItem.update({ where: { id: row.before.id }, data });
        else await tx.catalogItem.create({ data: { ...data, createdUser: actor.username, createdDate: date } });
        await tx.operationalAuditLog.create({ data: {
          entityType: OperationalEntityType.HTTP_REQUEST, actorId: actor.id, action: 'ORGANIZATION_IMPORT',
          reason: `${row.source} · dòng ${row.sourceRow} · ${row.type}:${row.targetCode}`,
          oldValue: row.before ? JSON.parse(JSON.stringify(row.before)) : Prisma.JsonNull,
          newValue: JSON.parse(JSON.stringify(data)),
        } });
      }
      for (const mapping of input.mappings) {
        const candidates = (await tx.catalogItem.findMany({ where: { type: mapping.type as CatalogType } })).filter(item => matchesId(item, mapping.targetId));
        if (candidates.length !== 1) throw new ConflictException('Hồ sơ đối chiếu đã thay đổi; hãy xem trước lại.');
        const before = candidates[0];
        const previous = metadata(before).organizationSourceCodes;
        const codes = [...new Set([...(Array.isArray(previous) ? previous.filter((code): code is string => typeof code === 'string') : []), mapping.sourceCode.trim()])];
        if (JSON.stringify(previous) === JSON.stringify(codes)) continue;
        const updated = await tx.catalogItem.update({ where: { id: before.id }, data: { metadataJson: { ...metadata(before), organizationSourceCodes: codes }, updatedUser: actor.username, updatedDate: date } });
        await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.HTTP_REQUEST, actorId: actor.id, action: 'ORGANIZATION_IMPORT_MAPPING', reason: `${mapping.type}:${mapping.sourceCode} → ${before.code} (${before.id})`, oldValue: JSON.parse(JSON.stringify(before)), newValue: JSON.parse(JSON.stringify(updated)) } });
      }
      return this.response(plan);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 15000, timeout: 120000 });
  }
}
