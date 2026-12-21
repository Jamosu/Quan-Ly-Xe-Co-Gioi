import { BadRequestException, ConflictException } from '@nestjs/common';
import { AlertCategory, AlertSeverity, AlertStatus, OperationalEntityType, Prisma, RentalState } from '@prisma/client';
import { RentalFieldsDto, RenewRentalDto } from '../dto/rental.dto';
import { OperationalActor } from './operational-access';
import { PrismaService } from '../../prisma/prisma.service';
import { createHash } from 'crypto';
import { normalizeMasterDataKey } from './master-data-normalization';
import { scopedManagementUnitIds } from './unit-operations-scope';

export type RentalAssetKind = 'VEHICLE' | 'IMPLEMENT';
export type RentalFilter = { ownership?: 'KLH' | 'THUÊ'; rentalStatus?: 'ACTIVE' | 'EXPIRED' | 'MISSING_DATES' | 'PAUSED' };
type RentalRecord = {
  id: number; updatedAt: Date; catalogAttributes: Prisma.JsonValue | null;
  contractStatus?: string | null;
  rentalContractNumber?: string | null;
  rentalContractor: string | null; rentalStartDate: Date | null; rentalEndDate: Date | null; rentalState: RentalState | null;
};
type RentalWhere = { catalogAttributes?: { path: string; equals: string }; rentalState?: RentalState | null; rentalStartDate?: { not: null } | null; rentalEndDate?: { lt?: Date; gte?: Date } | null; AND?: RentalWhere[]; OR?: RentalWhere[] };
const activeStatuses = [AlertStatus.OPEN, AlertStatus.IN_PROGRESS];
const rentalKeys = ['rentalContractNumber', 'rentalContractor', 'rentalStartDate', 'rentalEndDate', 'rentalState'] as const;

export const vietnamToday = (now = new Date()) => new Date(new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10));
export const rentalOwnership = (attributes: unknown): string | undefined => attributes && typeof attributes === 'object'
  ? (attributes as Record<string, string>).ownership?.normalize('NFC').trim().toLocaleUpperCase('vi-VN') : undefined;

export function rentalFilterWhere(filter: RentalFilter = {}, now = new Date()): RentalWhere {
  const where: RentalWhere = {};
  const ownership = filter.ownership || (filter.rentalStatus ? 'THUÊ' : undefined);
  if (ownership) where.catalogAttributes = { path: '$.ownership', equals: ownership };
  if (!filter.rentalStatus) return where;
  if (filter.rentalStatus === 'PAUSED') return { ...where, rentalState: RentalState.PAUSED };
  where.AND = [{ OR: [{ rentalState: RentalState.ACTIVE }, { rentalState: null }] }];
  if (filter.rentalStatus === 'MISSING_DATES') where.AND.push({ OR: [{ rentalStartDate: null }, { rentalEndDate: null }] });
  else {
    where.rentalStartDate = { not: null };
    where.rentalEndDate = filter.rentalStatus === 'EXPIRED' ? { lt: vietnamToday(now) } : { gte: vietnamToday(now) };
  }
  return where;
}

function parseRentalDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const parsed = new Date(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException('Ngày thuê phải hợp lệ và có định dạng YYYY-MM-DD.');
  }
  return parsed;
}

export function rentalData(input: RentalFieldsDto, ownership: string | undefined, current?: RentalRecord) {
  const data = {
    rentalContractNumber: input.rentalContractNumber === undefined ? undefined : input.rentalContractNumber?.trim() || null,
    rentalContractor: input.rentalContractor === undefined ? undefined : input.rentalContractor?.trim() || null,
    rentalStartDate: parseRentalDate(input.rentalStartDate),
    rentalEndDate: parseRentalDate(input.rentalEndDate),
    rentalState: input.rentalState === undefined && !current && ownership === 'THUÊ' ? RentalState.ACTIVE : input.rentalState,
  };
  const merged = { ...current, ...Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)) };
  const hasInput = rentalKeys.some((key) => input[key] !== undefined);
  if (ownership !== 'THUÊ' && hasInput && Object.values(data).some((value) => value != null)) throw new BadRequestException('Thông tin thuê chỉ áp dụng cho tài sản THUÊ.');
  const changedDetails = (['rentalContractor', 'rentalStartDate', 'rentalEndDate'] as const).some(key => data[key] !== undefined && String(data[key] ?? '') !== String(current?.[key] ?? ''));
  const requireComplete = ownership === 'THUÊ' && (!current || rentalOwnership(current.catalogAttributes) !== 'THUÊ' || changedDetails);
  if (requireComplete && (!merged.rentalContractor || !merged.rentalStartDate || !merged.rentalEndDate)) throw new BadRequestException('Hồ sơ thuê yêu cầu đơn vị cho thuê xe, ngày bắt đầu và ngày kết thúc.');
  if (ownership === 'THUÊ' && !current && !merged.rentalContractNumber) throw new BadRequestException('Hồ sơ thuê mới yêu cầu số hợp đồng thuê.');
  if (merged.rentalStartDate && merged.rentalEndDate && merged.rentalStartDate > merged.rentalEndDate) throw new BadRequestException('Ngày kết thúc thuê không được trước ngày bắt đầu.');
  return data;
}

export async function guardRentalEdit(db: PrismaService, kind: RentalAssetKind, current: RentalRecord, input: RentalFieldsDto & { contractStatus?: string | null; catalogAttributes?: { ownership?: unknown; contractStatus?: unknown } | null }, ownership: string | undefined) {
  const currentOwner = rentalOwnership(current.catalogAttributes);
  if (ownership !== currentOwner || (input.catalogAttributes?.ownership !== undefined && typeof input.catalogAttributes.ownership !== 'string')) throw new BadRequestException('Không được đổi sở hữu THUÊ/KLH khi sửa hồ sơ. Sở hữu được cố định theo nơi tạo hồ sơ.');
  const attributes = current.catalogAttributes && typeof current.catalogAttributes === 'object' && !Array.isArray(current.catalogAttributes) ? current.catalogAttributes : {};
  for (const [value, previous] of [[input.catalogAttributes?.contractStatus, attributes.contractStatus ?? current.contractStatus], [input.contractStatus, current.contractStatus]]) {
    if (value === undefined) continue;
    const name = normalizeMasterDataKey(typeof value === 'string' ? value : '');
    if (name === normalizeMasterDataKey(typeof previous === 'string' ? previous : '')) continue;
    const allowed = currentOwner === 'THUÊ' ? ['đang thuê', 'loại biên'] : currentOwner === 'KLH' ? ['klh', 'loại biên'] : [];
    if (!allowed.includes(name)) throw new BadRequestException('Chỉ được chọn tình trạng hồ sơ cùng sở hữu hiện tại hoặc Loại biên.');
  }
  const stateChanged = input.rentalState !== undefined && input.rentalState !== current.rentalState;
  if (stateChanged) throw new BadRequestException('Dùng thao tác Gia hạn hoặc Tạm dừng thuê để đổi trạng thái thuê.');
  const changesPeriod = (input.rentalStartDate !== undefined && input.rentalStartDate !== current.rentalStartDate?.toISOString().slice(0, 10)) || (input.rentalEndDate !== undefined && input.rentalEndDate !== current.rentalEndDate?.toISOString().slice(0, 10)) || ownership !== rentalOwnership(current.catalogAttributes);
  if (!changesPeriod) return;
  const expired = rentalOwnership(current.catalogAttributes) === 'THUÊ' && current.rentalState !== RentalState.PAUSED && current.rentalEndDate && current.rentalEndDate < vietnamToday();
  const activeAlert = await db.alertEvent.findFirst({ where: { dedupeKey: `RENTAL:${kind}:${current.id}`, status: { in: activeStatuses } }, select: { id: true } });
  if (expired || activeAlert || current.rentalState === RentalState.PAUSED) throw new BadRequestException('Dùng Gia hạn hoặc Tạm dừng thuê để xử lý kỳ thuê đã hết hạn/tạm dừng.');
}

export function rentalSnapshot(item: Partial<RentalRecord>) {
  return { ownership: rentalOwnership(item.catalogAttributes) || null, rentalContractorKey: normalizeMasterDataKey(item.rentalContractor) || null, ...Object.fromEntries(rentalKeys.map((key) => [key, item[key] instanceof Date ? (item[key] as Date).toISOString().slice(0, 10) : item[key] ?? null])) } as Prisma.InputJsonObject;
}

export async function recordRentalAudit(tx: Prisma.TransactionClient, kind: RentalAssetKind, id: number, actor: OperationalActor, before: Partial<RentalRecord>, after: Partial<RentalRecord>, action = 'RENTAL_UPDATE') {
  if (JSON.stringify(rentalSnapshot(before)) === JSON.stringify(rentalSnapshot(after))) return;
  if (after.rentalContractor && after.rentalContractor !== before.rentalContractor) await saveRentalContractor(tx, after.rentalContractor, actor);
  await tx.operationalAuditLog.create({ data: { entityType: kind === 'VEHICLE' ? OperationalEntityType.VEHICLE : OperationalEntityType.IMPLEMENT, entityId: id, actorId: actor.id, action, oldValue: rentalSnapshot(before), newValue: rentalSnapshot(after) } });
}

export async function nextRentalContractorCode(tx: Prisma.TransactionClient) {
  // Serialize code allocation for catalog creation and creation through asset profiles.
  const rows = await tx.$queryRaw<Array<{ code: string }>>`SELECT code FROM catalogs WHERE type = 'RENTAL_CONTRACTOR' FOR UPDATE`;
  const last = Math.max(0, ...rows.map(row => /^NT-\d+$/.test(row.code) ? Number(row.code.slice(3)) : 0));
  return `NT-${String(last + 1).padStart(3, '0')}`;
}

export async function saveRentalContractor(tx: Prisma.TransactionClient, name: string, actor: OperationalActor) {
  const normalizedKey = normalizeMasterDataKey(name);
  const suppliers = await tx.catalogItem.findMany({ where: { type: 'RENTAL_CONTRACTOR' }, select: { id: true, name: true, status: true, metadataJson: true } });
  const existing = suppliers.find(item => !(item.metadataJson as Prisma.JsonObject)?.rentalMergedIntoId && supplierNames(item).some(value => normalizeMasterDataKey(value) === normalizedKey));
  if (existing) {
    if (existing.status !== 'HOAT_DONG') throw new BadRequestException('Đơn vị cho thuê xe đã ngưng hoạt động. Chọn đơn vị đang hoạt động.');
    return;
  }
  const id = `RENTAL_CONTRACTOR-${createHash('sha256').update(normalizedKey).digest('hex')}`;
  const code = await nextRentalContractorCode(tx);
  const user = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: { username: true } });
  await tx.catalogItem.upsert({ where: { type_normalizedKey: { type: 'RENTAL_CONTRACTOR', normalizedKey } }, update: {}, create: {
    id, code, type: 'RENTAL_CONTRACTOR', name: name.normalize('NFC').trim().replace(/\s+/g, ' '), normalizedKey,
    createdUser: user.username, updatedUser: user.username,
  } });
}

function supplierNames(item: { name: string; metadataJson?: Prisma.JsonValue }) {
  const previous = (item.metadataJson as Prisma.JsonObject)?.rentalPreviousNames;
  return [item.name, ...(Array.isArray(previous) ? previous.filter((value): value is string => typeof value === 'string') : [])];
}

export async function rentalContractorHistory(db: PrismaService, actor: OperationalActor, name: string) {
  if (!name.trim()) throw new BadRequestException('Chọn đơn vị cho thuê xe để xem lịch sử.');
  const allowed = await scopedManagementUnitIds(db, actor);
  const supplier = await db.catalogItem.findFirst({ where: { type: 'RENTAL_CONTRACTOR', name: name.trim() }, select: { name: true, metadataJson: true } });
  const names = supplier ? supplierNames(supplier) : [name.trim()];
  const scope = allowed === null ? {} : { managementUnitId: { in: allowed } };
  const [vehicles, equipment] = await Promise.all([
    db.vehicle.findMany({ where: scope, select: { id: true, code: true, name: true } }),
    db.agriculturalImplement.findMany({ where: scope, select: { id: true, code: true, name: true } }),
  ]);
  const events = await db.operationalAuditLog.findMany({ where: { AND: [
    { action: { startsWith: 'RENTAL_' } },
    { OR: [{ entityType: 'VEHICLE', entityId: { in: vehicles.map(item => item.id) } }, { entityType: 'IMPLEMENT', entityId: { in: equipment.map(item => item.id) } }] },
    { OR: names.flatMap(value => [{ oldValue: { path: '$.rentalContractorKey', equals: normalizeMasterDataKey(value) } }, { newValue: { path: '$.rentalContractorKey', equals: normalizeMasterDataKey(value) } }, { oldValue: { path: '$.rentalContractor', equals: value } }, { newValue: { path: '$.rentalContractor', equals: value } }]) },
  ] }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 20,
    select: { id: true, entityType: true, entityId: true, action: true, createdAt: true, oldValue: true, newValue: true, actor: { select: { fullName: true } } },
  });
  return events.map(event => ({ ...event, rental: names.some(value => normalizeMasterDataKey((event.newValue as Prisma.JsonObject)?.rentalContractor as string) === normalizeMasterDataKey(value)) ? event.newValue : event.oldValue,
    assetCode: (event.entityType === 'VEHICLE' ? vehicles : equipment).find(item => item.id === event.entityId)?.code }));
}

export async function changeRental(db: PrismaService, kind: RentalAssetKind, current: RentalRecord, actor: OperationalActor, expectedUpdatedAt: string, renew?: RenewRentalDto) {
  if (rentalOwnership(current.catalogAttributes) !== 'THUÊ') throw new BadRequestException('Hồ sơ này không phải tài sản thuê ngoài.');
  if (!expectedUpdatedAt || new Date(expectedUpdatedAt).getTime() !== current.updatedAt.getTime()) throw new ConflictException('Hồ sơ đã thay đổi. Hãy tải lại trước khi cập nhật kỳ thuê.');
  const data = renew ? rentalData({
    rentalContractNumber: renew.rentalContractNumber,
    rentalContractor: renew.rentalContractor ?? current.rentalContractor ?? '',
    rentalStartDate: renew.rentalStartDate ?? current.rentalStartDate?.toISOString().slice(0, 10),
    rentalEndDate: renew.rentalEndDate,
    rentalState: RentalState.ACTIVE,
  }, 'THUÊ', current) : { rentalState: RentalState.PAUSED };
  if (renew) {
    const endDate = (data as ReturnType<typeof rentalData>).rentalEndDate!;
    if (endDate < vietnamToday() || (current.rentalEndDate && endDate <= current.rentalEndDate)) throw new BadRequestException('Ngày kết thúc mới phải sau ngày cũ và không trước ngày hiện tại.');
  }
  return db.$transaction(async (tx) => {
    const where = { id: current.id, updatedAt: current.updatedAt };
    const changed = kind === 'VEHICLE' ? await tx.vehicle.updateMany({ where, data }) : await tx.agriculturalImplement.updateMany({ where, data });
    if (changed.count !== 1) throw new ConflictException('Hồ sơ đã thay đổi. Hãy tải lại trước khi cập nhật kỳ thuê.');
    const updated = kind === 'VEHICLE' ? await tx.vehicle.findUniqueOrThrow({ where: { id: current.id } }) : await tx.agriculturalImplement.findUniqueOrThrow({ where: { id: current.id } });
    await recordRentalAudit(tx, kind, current.id, actor, current, updated, renew ? 'RENTAL_RENEW' : 'RENTAL_PAUSE');
    await tx.alertEvent.updateMany({ where: { dedupeKey: `RENTAL:${kind}:${current.id}`, status: { in: activeStatuses } }, data: { status: AlertStatus.RESOLVED, resolvedAt: new Date(), handledAt: new Date(), handledById: actor.id, handlingReason: renew ? 'Đã gia hạn thuê' : 'Đã tạm dừng thuê', dedupeKey: null } });
    return updated;
  });
}

export async function reconcileRentalAlerts(db: PrismaService) {
  const where = rentalFilterWhere({ ownership: 'THUÊ', rentalStatus: 'EXPIRED' });
  // Lock/recheck each profile so a concurrent renewal cannot leave a new stale alert.
  const [vehicles, equipment] = await Promise.all([
    db.vehicle.findMany({ where, select: { id: true } }),
    db.agriculturalImplement.findMany({ where, select: { id: true } }),
  ]);
  for (const [kind, records] of [['VEHICLE', vehicles], ['IMPLEMENT', equipment]] as const) {
    for (const { id } of records) await db.$transaction(async (tx) => {
      if (kind === 'VEHICLE') await tx.$queryRaw`SELECT id FROM vehicles WHERE id = ${id} FOR UPDATE`;
      else await tx.$queryRaw`SELECT id FROM agricultural_implements WHERE id = ${id} FOR UPDATE`;
      const asset = kind === 'VEHICLE' ? await tx.vehicle.findFirst({ where: { id, ...where } }) : await tx.agriculturalImplement.findFirst({ where: { id, ...where } });
      if (!asset) return;
      const dedupeKey = `RENTAL:${kind}:${id}`;
      const details = {
        title: `Hết hạn thuê: ${asset.code}`, message: `${asset.name}: kỳ thuê kết thúc ngày ${asset.rentalEndDate!.toISOString().slice(0, 10)}.`,
        targetUrl: `/doi-xe/xe-thue?assetId=${id}&assetType=${kind}`,
        metadataJson: { rentalEndDate: asset.rentalEndDate!.toISOString().slice(0, 10), assetType: kind },
        unit: asset.unit, complexCode: 'complexCode' in asset ? asset.complexCode : asset.unit,
        managementUnitId: asset.managementUnitId,
      };
      await tx.alertEvent.upsert({ where: { dedupeKey }, create: { ...details, dedupeKey, sourceType: kind === 'VEHICLE' ? 'Vehicle' : 'AgriculturalImplement', sourceId: String(id), category: AlertCategory.COMPLIANCE, alertType: 'RENTAL_EXPIRED', severity: AlertSeverity.WARNING, ...(kind === 'VEHICLE' ? { vehicleId: id } : { implementId: id }) }, update: details });
    });
  }
}
