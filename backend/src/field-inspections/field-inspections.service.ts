import { checkExceptionDate } from '../fleet-operations/exception-start';
import { downloadDriveFile } from '../common/utils/drive-file';
import { mechanicalUnitOptions } from '../common/utils/mechanical-unit-options';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { lockBorrowingAsset } from '../common/utils/fleet-borrowing';
import { entryComplexes } from '../permissions/entry-scope';
import { allocationPermission, assertAllocationComplex } from '../vehicles/allocation-access';
import { assembleFleetDocument, fleetDocumentContent, fleetDocumentMetadata, requireFleetFiles, saveFleetDocuments } from '../vehicles/fleet-documents';
import { CloseFieldInspectionDto, FieldInspectionDto, ImportFieldInspectionDto } from './field-inspection.dto';
import { excelKey, inspectionExcelDate, readInspectionWorkbook } from './field-inspection-excel';
import { documentUrl, httpsDocumentUrl } from '../common/utils/document-url';
import { createAutomaticExplanation, lockExceptionSource } from '../exception-explanations/explanation-automation';

const include = { documents: fleetDocumentMetadata, explanation: { select: { id: true, status: true } } };
const classifications: Record<string, string> = { vanhanh: 'VAN_HANH', bdc1: 'BDC1', baoduongcap1: 'BDC1', khac: 'KHAC' };
const codeKey = (value: unknown) => String(value ?? '').trim().normalize('NFC').toUpperCase();
const text = (value: unknown) => String(value ?? '').trim();

@Injectable()
export class FieldInspectionsService {
  constructor(private readonly db: PrismaService) {}

  private permit(actor: OperationalActor, action: 'view' | 'create' | 'edit' | 'approve' | 'import') {
    if (!allocationPermission(actor, 'fieldInspections', action)) throw new ForbiddenException('Chưa được cấp quyền kiểm tra hiện trường.');
  }

  private async scope(actor: OperationalActor) {
    const ids = await scopedManagementUnitIds(this.db, actor);
    const complexes = await entryComplexes(this.db, actor);
    return ids === null ? {} : { OR: [{ managementUnitId: { in: ids } }, { complexCode: { in: complexes } }] };
  }

  async list(actor: OperationalActor) {
    this.permit(actor, 'view');
    return this.db.fleetFieldInspection.findMany({ where: await this.scope(actor), include, orderBy: [{ inspectedAt: 'desc' }, { id: 'desc' }] });
  }

  async detail(id: number, actor: OperationalActor) {
    this.permit(actor, 'view');
    const row = await this.db.fleetFieldInspection.findFirst({ where: { id, ...await this.scope(actor) }, include });
    if (!row) throw new NotFoundException('Không có biên bản trong phạm vi được cấp.');
    return row;
  }

  async context(actor: OperationalActor) {
    this.permit(actor, 'view');
    const idsInScope = await scopedManagementUnitIds(this.db, actor);
    const complexes = await entryComplexes(this.db, actor);
    const units = await this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(idsInScope === null ? {} : { OR: [{ id: { in: idsInScope } }, { complexCode: { in: complexes } }] }) }, select: { id: true, code: true, name: true, level: true, complexCode: true } });
    const ids = units.map(unit => unit.id);
    const [vehicles, equipment] = await Promise.all([
      this.db.vehicle.findMany({ where: { managementUnitId: { in: ids } }, select: { id: true, code: true, name: true, managementUnitId: true } }),
      this.db.agriculturalImplement.findMany({ where: { managementUnitId: { in: ids } }, select: { id: true, code: true, name: true, managementUnitId: true } }),
    ]);
    return { units: mechanicalUnitOptions(units), automaticExplanations: true, assets: [...vehicles.map(row => ({ ...row, assetType: 'VEHICLE' })), ...equipment.map(row => ({ ...row, assetType: 'IMPLEMENT' }))] };
  }

  async importExcel(file: Express.Multer.File | undefined, defaults: ImportFieldInspectionDto, actor: OperationalActor, preview: boolean) {
    this.permit(actor, 'import');
    this.permit(actor, 'create');
    const source = defaults.sourceUrl ? await downloadDriveFile(defaults.sourceUrl, 'excel') : file;
    const workbook = readInspectionWorkbook(source);
    const context = await this.context(actor);
    const units = new Map(context.units.filter(unit => !defaults.complexCode || unit.complexCode === defaults.complexCode).map(unit => [unit.id, unit]));
    const assets = new Map<string, typeof context.assets>();
    for (const asset of context.assets) {
      if (!units.has(asset.managementUnitId)) continue;
      const key = codeKey(asset.code);
      const matches = assets.get(key) ?? [];
      matches.push(asset);
      assets.set(key, matches);
    }
    const now = new Date();
    const rows = workbook.rows.map(({ line, values }) => {
      const errors: string[] = [];
      const fieldErrors: Record<string, string[]> = {};
      const invalid = (fields: string[], message: string) => { errors.push(message); for (const field of fields) (fieldErrors[field] ||= []).push(message); };
      const typedUnit = excelKey(values.unit);
      const matchingCode = assets.get(codeKey(values.assetCode)) ?? [];
      const candidates = typedUnit ? matchingCode.filter(asset => {
        const unit = units.get(asset.managementUnitId)!;
        return [excelKey(unit.code), excelKey(unit.name)].includes(typedUnit);
      }) : matchingCode;
      const asset = candidates.length === 1 ? candidates[0] : undefined;
      const unit = asset ? units.get(asset.managementUnitId) : undefined;
      if (candidates.length > 1) invalid(['assetCode', 'unitName'], 'Mã MMTB có nhiều kết quả. Điền đúng tên hoặc mã đơn vị.');
      else if (!asset) invalid(matchingCode.length ? ['unitName'] : ['assetCode'], matchingCode.length ? 'Đơn vị trong Excel không khớp đơn vị đang sử dụng xe/MMTB.' : 'Mã MMTB trống, không tồn tại hoặc ngoài phạm vi nhập.');
      const inspectedAt = inspectionExcelDate(values.inspectedAt, workbook.date1904);
      if (!inspectedAt || new Date(inspectedAt) > now) invalid(['inspectedAt'], 'Thời gian phải là ngày hợp lệ và không ở tương lai.');
      const classification = classifications[excelKey(values.classification)];
      if (!classification) invalid(['classification'], 'Phân loại phải là Vận hành, BDC1 hoặc Khác.');
      if (!text(values.description)) invalid(['description'], 'Điền tóm tắt nội dung.');
      let documentUrls: string[] = [];
      try {
        documentUrls = [...new Set(text(values.document).split(/\r?\n/).filter(url => url.trim()).map(actor.application === 'FLEET' ? httpsDocumentUrl : documentUrl))];
        if (documentUrls.length) requireFleetFiles([], documentUrls);
      } catch {
        invalid(['documentUrls'], 'Tối đa 5 đường dẫn biên bản hoặc hình ảnh hợp lệ, mỗi đường dẫn một dòng. Với Fleet, dùng liên kết HTTPS.');
      }
      if (inspectedAt) {
        try { checkExceptionDate(new Date(inspectedAt)); }
        catch (error) { invalid(['inspectedAt'], (error as Error).message); }
      }
      const dto = plainToInstance(FieldInspectionDto, { assetType: asset?.assetType, assetId: asset?.id, inspectedAt, classification,
        description: text(values.description), directResponsible: text(values.directResponsible),
        indirectResponsible1: text(values.indirectResponsible1), indirectResponsible2: text(values.indirectResponsible2),
        operationsManager: text(values.operationsManager), notes: text(values.notes), documentUrls });
      if (!errors.length) {
        const fieldNames: Record<string, string> = { description: 'Tóm tắt nội dung',
          directResponsible: 'Trách nhiệm trực tiếp', indirectResponsible1: 'Gián tiếp 1', indirectResponsible2: 'Gián tiếp 2', operationsManager: 'P.QLVH',
          notes: 'Ghi chú', documentUrls: 'Tệp biên bản' };
        for (const field of validateSync(dto)) invalid([field.property], `${fieldNames[field.property] || field.property} vượt giới hạn hoặc không hợp lệ.`);
      }
      return { line, assetCode: asset?.code || text(values.assetCode), assetName: asset?.name || text(values.assetName),
        unitName: unit?.name || text(values.unit), unitId: unit?.id, dto, errors, fieldErrors, values: { ...values, unitName: values.unit, documentUrls: values.document },
        columns: { ...workbook.columns, unitName: workbook.columns.unit, documentUrls: workbook.columns.document } };
    });
    if (preview) return { sheet: workbook.sheet, sourceHash: createHash('sha256').update(source.buffer).digest('hex'), rows: rows.map(({ unitId, dto, ...row }) => ({ ...row, ...dto })) };
    const invalid = rows.filter(row => row.errors.length);
    if (invalid.length) throw new BadRequestException(`Còn ${invalid.length} dòng cần sửa. Dòng ${invalid[0].line}: ${invalid[0].errors[0]}`);
    const sorted = [...rows].sort((a, b) => a.dto.assetType.localeCompare(b.dto.assetType) || a.dto.assetId - b.dto.assetId);
    return this.db.$transaction(async tx => {
      let created = 0, skipped = 0;
      for (const entry of sorted) {
        const { dto } = entry;
        await lockBorrowingAsset(tx, dto.assetType, dto.assetId);
        const importKey = createHash('sha256').update(JSON.stringify(dto)).digest('hex');
        const existing = await tx.fleetFieldInspection.findMany({
          where: {
            ...(dto.assetType === 'VEHICLE' ? { vehicleId: dto.assetId } : { implementId: dto.assetId }),
            managementUnitId: entry.unitId, inspectedAt: new Date(dto.inspectedAt), classification: dto.classification,
          },
          select: { detailsJson: true, documents: { select: { externalUrl: true } } },
        });
        const fields = ['description', 'directResponsible', 'indirectResponsible1', 'indirectResponsible2', 'operationsManager', 'notes'] as const;
        const urls = [...(dto.documentUrls ?? [])].sort();
        const duplicate = existing.some(row => {
          const details = row.detailsJson as Prisma.JsonObject;
          if (details.importKey === importKey) return true;
          return fields.every(field => text(details[field]) === text(dto[field])) &&
            JSON.stringify(row.documents.map(doc => doc.externalUrl).sort()) === JSON.stringify(urls);
        });
        if (duplicate) { skipped++; continue; }
        await this.saveRow(tx, null, dto, actor, [], {}, { key: importKey, unitId: entry.unitId! });
        created++;
      }
      return { created, skipped };
    }, { timeout: 60000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  async save(id: number | null, dto: FieldInspectionDto, actor: OperationalActor, files: Express.Multer.File[] = []) {
    this.permit(actor, id === null ? 'create' : 'edit');
    const scope = await this.scope(actor);
    return this.db.$transaction(tx => this.saveRow(tx, id, dto, actor, files, scope), { timeout: 20000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private async saveRow(tx: Prisma.TransactionClient, id: number | null, dto: FieldInspectionDto, actor: OperationalActor, files: Express.Multer.File[], scope: Prisma.FleetFieldInspectionWhereInput, imported?: { key: string; unitId: number }) {
    if (!dto.description.trim()) throw new BadRequestException('Nhập tóm tắt nội dung.');
    const inspectedAt = new Date(dto.inspectedAt);
    checkExceptionDate(inspectedAt);
    if (inspectedAt > new Date()) throw new BadRequestException('Thời gian kiểm tra không được ở tương lai.');
    const requestedDueAt = dto.dueAt ? new Date(dto.dueAt) : undefined;
    if (requestedDueAt && requestedDueAt < inspectedAt) throw new BadRequestException('Hạn khắc phục phải từ thời gian kiểm tra trở đi.');
    if (files.length || dto.documentUrls?.length) requireFleetFiles(files, dto.documentUrls);
    const previous = id === null ? null : await tx.fleetFieldInspection.findFirst({ where: { id, ...scope }, include });
    if (id !== null && !previous) throw new NotFoundException('Không có biên bản trong phạm vi được cấp.');
    if (previous && (previous.status !== 'OPEN' || previous.version !== dto.expectedVersion)) throw new ConflictException('Biên bản đã đóng hoặc đã thay đổi. Hãy mở lại trước khi sửa.');
    if (previous && (previous.vehicleId !== (dto.assetType === 'VEHICLE' ? dto.assetId : null) || previous.implementId !== (dto.assetType === 'IMPLEMENT' ? dto.assetId : null))) throw new BadRequestException('Biên bản đã lập phải giữ đúng xe được kiểm tra.');
    const requestingExplanation = !previous || dto.requiresExplanation === true && !previous.requiresExplanation;
    if (requestingExplanation && (!allocationPermission(actor, 'exceptionExplanations', 'view') || !allocationPermission(actor, 'exceptionExplanations', 'create')))
      throw new ForbiddenException('Chưa được cấp quyền yêu cầu giải trình.');
    const linkedAlertId = previous?.alertEventId ?? dto.alertEventId;
    if (requestingExplanation && linkedAlertId) {
      if (!allocationPermission(actor, 'workExceptions', 'view')) throw new ForbiddenException('Chưa được cấp quyền xem ngoại lệ nguồn.');
      await lockExceptionSource(tx, linkedAlertId);
    }
    const primary = dto.assetType + ':' + dto.assetId;
    const extra = dto.additionalAssetKeys || [];
    if (extra.length && (previous || extra.includes(primary))) throw new BadRequestException('Không lặp xe hoặc thay đổi danh sách xe sau khi lập biên bản.');
    const keys = [primary, ...extra].map(key => {
      const [type, id] = key.split(':');
      return { assetType: type as 'VEHICLE' | 'IMPLEMENT', id: Number(id) };
    });
    if (!imported) for (const key of [...keys].sort((a, b) => a.assetType.localeCompare(b.assetType) || a.id - b.id))
      await lockBorrowingAsset(tx, key.assetType, key.id);
    const asset = dto.assetType === 'VEHICLE' ? await tx.vehicle.findUnique({ where: { id: dto.assetId } }) : await tx.agriculturalImplement.findUnique({ where: { id: dto.assetId } });
    if (!asset) throw new NotFoundException('Không có xe/MMTB.');
    let sourceUnitId: number | undefined;
    if (!previous && dto.alertEventId != null) {
      if (!allocationPermission(actor, 'workExceptions', 'view')) throw new ForbiddenException('Chưa được cấp quyền xem ngoại lệ nguồn.');
      const source = await tx.alertEvent.findFirst({ where: {
        id: dto.alertEventId, sourceType: 'FLEET_UC19', managementUnitId: { not: null },
        vehicleId: dto.assetType === 'VEHICLE' ? dto.assetId : null,
        implementId: dto.assetType === 'IMPLEMENT' ? dto.assetId : null,
      }, select: { managementUnitId: true } });
      if (!source?.managementUnitId) throw new BadRequestException('Ngoại lệ nguồn phải thuộc đúng xe/MMTB và có xí nghiệp ghi nhận.');
      sourceUnitId = source.managementUnitId;
    }
    const unitId = previous?.managementUnitId ?? sourceUnitId ?? asset.managementUnitId;
    const unit = unitId ? await tx.driverManagementUnit.findUnique({ where: { id: unitId } }) : null;
    if (!unit) throw new BadRequestException('Chọn xe/MMTB đã có đơn vị sử dụng để lập biên bản.');
    if (imported && unit.id !== imported.unitId) throw new ConflictException('Đơn vị sử dụng xe/MMTB đã thay đổi. Hãy kiểm tra lại file.');
    if (!previous) {
      const ids = await scopedManagementUnitIds(tx, actor);
      const complexes = await entryComplexes(tx, actor);
      if (ids !== null && !ids.includes(unit.id) && !complexes.includes(unit.complexCode)) throw new ForbiddenException('Xe/MMTB ngoài phạm vi được cấp.');
    }
    if (previous && dto.alertEventId !== undefined && dto.alertEventId !== previous.alertEventId) {
      throw new BadRequestException('Giữ nguyên ngoại lệ nguồn sau khi lập biên bản.');
    }
    const assets = [{ ...keys[0], code: asset.code, name: asset.name }];
    for (const key of keys.slice(1)) {
      const where = { id: key.id, managementUnitId: unit.id };
      const select = { code: true, name: true };
      const other = key.assetType === 'VEHICLE' ? await tx.vehicle.findFirst({ where, select }) : await tx.agriculturalImplement.findFirst({ where, select });
      if (!other) throw new BadRequestException('Các xe trong biên bản phải cùng xí nghiệp.');
      assets.push({ ...key, ...other });
    }
    const author = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: { fullName: true, username: true } });
    const authorName = `${author.fullName} (${author.username})`;
    const { additionalAssetKeys, documentUrls, expectedVersion, assetType, assetId, alertEventId, requiresExplanation, inspectedAt: dateText, dueAt: dueText, classification, conclusion: requestedConclusion, ...details } = dto;
    const documents = files.length || documentUrls?.length
      ? await saveFleetDocuments(tx, files, actor.id, 'Minh chứng kiểm tra hiện trường', documentUrls)
      : [];
    const dueAt = requestedDueAt ?? previous?.dueAt ?? null;
    const conclusion = requestedConclusion ?? previous?.conclusion ?? '';
    const previousDetails = (previous?.detailsJson as Prisma.JsonObject | undefined) ?? {};
    const data = { inspectedAt, dueAt, classification, conclusion, requiresExplanation: requestingExplanation || !!previous?.requiresExplanation, detailsJson: {
      ...previousDetails, ...Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined)),
      ...(extra.length ? { assets, assetSearch: assets.map(a => a.code + ' ' + a.name).join(' ') } : {}),
      ...(imported ? { importKey: imported.key } : {}),
    } as Prisma.InputJsonValue, updatedByName: authorName,
      events: [...(previous?.events as Prisma.JsonArray || []), { action: previous ? 'edit' : 'create', actorName: authorName, at: new Date().toISOString() }], documents: { connect: documents } };
    let row;
    if (previous) {
      const changed = await tx.fleetFieldInspection.updateMany({ where: { id: previous.id, version: dto.expectedVersion, status: 'OPEN' }, data: { inspectedAt, dueAt, classification, conclusion, requiresExplanation: data.requiresExplanation, detailsJson: data.detailsJson, updatedByName: authorName, events: data.events, version: { increment: 1 } } });
      if (changed.count !== 1) throw new ConflictException('Biên bản đã thay đổi. Hãy tải lại.');
      row = await tx.fleetFieldInspection.update({ where: { id: previous.id }, data: { documents: data.documents }, include });
    } else {
      row = await tx.fleetFieldInspection.create({ data: { ...data, alertEventId, vehicleId: assetType === 'VEHICLE' ? assetId : null, implementId: assetType === 'IMPLEMENT' ? assetId : null, managementUnitId: unit.id, complexCode: unit.complexCode, unitName: unit.name, assetCode: asset.code, assetName: asset.name, createdById: actor.id, createdByName: authorName }, include });
    }
    if (requestingExplanation && row.explanation) {
      if (row.explanation.status === 'CLOSED') throw new ConflictException('Phiếu giải trình của biên bản đã đóng sổ.');
      await tx.fleetExceptionExplanation.update({ where: { id: row.explanation.id }, data: { automatic: true, assignmentCheckedAt: null, version: { increment: 1 } } });
    } else if (requestingExplanation && !row.sharedExplanationId) {
      await createAutomaticExplanation(tx, row);
      row = await tx.fleetFieldInspection.findUniqueOrThrow({ where: { id: row.id }, include });
      if (!row.explanation) throw new ConflictException('Chưa tạo được phiếu giải trình của biên bản.');
    }
    const recorded = (row.detailsJson as { assets?: typeof assets }).assets || assets;
    for (const item of recorded) await tx.operationalAuditLog.create({ data: { entityType: item.assetType, entityId: item.id, actorId: actor.id, action: previous ? 'FIELD_INSPECTION_EDIT' : 'FIELD_INSPECTION_CREATE', oldValue: previous ? JSON.parse(JSON.stringify(previous)) : {}, newValue: JSON.parse(JSON.stringify(row)), reason: imported ? 'Nhập Excel kiểm tra hiện trường' : 'Lập/cập nhật biên bản kiểm tra hiện trường' } });
    return row;
  }

  async close(id: number, dto: CloseFieldInspectionDto, actor: OperationalActor) {
    this.permit(actor, 'approve');
    if (!dto.note.trim()) throw new BadRequestException('Nhập đánh giá trước khi đóng biên bản.');
    const scope = await this.scope(actor);
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM fleet_field_inspections WHERE id = ${id} FOR UPDATE`;
      const row = await tx.fleetFieldInspection.findFirst({ where: { id, ...scope }, include });
      if (!row) throw new NotFoundException('Không có biên bản trong phạm vi được cấp.');
      if (row.explanation && row.explanation.status !== 'CLOSED' || row.sharedExplanationId)
        throw new ConflictException('Hoàn thành biên bản từ phiếu Giải trình ngoại lệ.');
      await assertAllocationComplex(tx, actor, row.complexCode);
      const author = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: { fullName: true, username: true } });
      const authorName = `${author.fullName} (${author.username})`;
      const changed = await tx.fleetFieldInspection.updateMany({ where: { id, status: 'OPEN', version: dto.expectedVersion }, data: { status: 'CLOSED', version: { increment: 1 }, updatedByName: authorName, events: [...row.events as Prisma.JsonArray, { action: 'close', note: dto.note.trim(), actorName: authorName, at: new Date().toISOString() }] } });
      if (changed.count !== 1) throw new ConflictException('Biên bản đã đóng hoặc thay đổi. Hãy tải lại.');
      await tx.operationalAuditLog.create({ data: { entityType: row.vehicleId ? 'VEHICLE' : 'IMPLEMENT', entityId: row.vehicleId || row.implementId, actorId: actor.id, action: 'FIELD_INSPECTION_CLOSE', oldValue: { inspectionId: id, status: row.status }, newValue: { inspectionId: id, status: 'CLOSED', note: dto.note.trim() }, reason: dto.note.trim() } });
      return tx.fleetFieldInspection.findUniqueOrThrow({ where: { id }, include });
    });
  }

  async document(id: number, documentId: number, actor: OperationalActor) {
    this.permit(actor, 'view');
    const row = await this.db.fleetFieldInspection.findFirst({ where: { id, ...(await this.scope(actor)) }, select: { id: true } });
    if (!row) throw new NotFoundException('Không có biên bản trong phạm vi được cấp.');
    const document = await this.db.fleetDocument.findFirst({ where: { id: documentId, fieldInspections: { some: { id } } }, select: fleetDocumentContent });
    if (!document) throw new NotFoundException('Không có minh chứng thuộc biên bản này.');
    return assembleFleetDocument(document);
  }
}
