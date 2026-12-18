import { BadRequestException } from '@nestjs/common';
import { CatalogType, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { FleetCatalogAttributesDto, FLEET_ATTRIBUTE_KEYS } from '../dto/fleet-catalog-attributes.dto';
import { normalizeMasterDataKey } from './master-data-normalization';
import { hasMultipleFuelQuotas } from './fuel-quota-meter';

export async function canonicalFleetAttributes(db: PrismaService, values?: FleetCatalogAttributesDto, current?: unknown, clearClassificationReview = false, legacyContractStatus?: string | null, manufactureYear?: number | string | null, purchaseCondition?: string | null) {
  if (values === undefined && !clearClassificationReview && !(manufactureYear && current && typeof current === 'object' && ('firstUseYear' in current || 'receivedYear' in current))) return undefined;
  values ||= {};
  const existing = current && typeof current === 'object' && !Array.isArray(current) ? current as Record<string, string> : {};
  const keepReceiptYears = !!existing.receiptSource && ['firstUseYear', 'receivedYear', 'usedYearsAtReception'].every(key => values[key] === undefined || values[key] === existing[key]);
  const result = Object.fromEntries(Object.entries(existing).filter(([key, value]) => !['classification', 'newClassification'].includes(key) && typeof value === 'string'));
  if (clearClassificationReview) delete result.classificationReview;
  if (values.productivity !== undefined) {
    if (typeof values.productivity !== 'string' || values.productivity.length > 191) throw new BadRequestException('Năng suất phải là chuỗi tối đa 191 ký tự.');
    result.productivity = values.productivity.trim();
  }
  for(const key of ['fuelQuotaHour','fuelQuotaKm'] as const){
    if(values[key]===undefined)continue;
    const value=values[key].trim();
    if(value!==''&&(!/^\d+(\.\d+)?$/.test(value)||!Number.isFinite(Number(value))))throw new BadRequestException('Định mức theo giờ/km phải là số không âm hoặc để trống.');
    result[key]=value===''?'':String(Number(value));
  }
  if (hasMultipleFuelQuotas({ catalogAttributes: result })) throw new BadRequestException('Mỗi xe chỉ được có một định mức: lít/giờ hoặc lít/km. Xóa định mức đang có trước khi nhập loại còn lại.');
  // Thiết bị đang lưu năm sản xuất và tình trạng nhận trong standardPurpose.
  const productionYear = typeof manufactureYear === 'string' ? Number(manufactureYear.match(/(?:^|·)\s*Năm SX:\s*(\d{4})(?=\s*(?:·|$))/u)?.[1]) : manufactureYear;
  const firstUseYear = values.firstUseYear === undefined ? existing.firstUseYear : values.firstUseYear;
  if (firstUseYear !== undefined && !keepReceiptYears) {
    if (typeof firstUseYear !== 'string') throw new BadRequestException('Năm bắt đầu sử dụng phải là chuỗi năm.');
    const year = firstUseYear.trim();
    const currentYear = Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()));
    if (year && (!/^\d{4}$/.test(year) || Number(year) < 1900 || Number(year) > currentYear)) throw new BadRequestException(`Năm bắt đầu sử dụng phải từ 1900 đến ${currentYear}.`);
    if (year && productionYear && Number(year) < productionYear) throw new BadRequestException('Năm bắt đầu sử dụng không được trước năm sản xuất.');
    result.firstUseYear = year;
  }
  for (const key of ['receivedYear', 'usedYearsAtReception'] as const) {
    if (values[key] === undefined) continue;
    if (typeof values[key] !== 'string') throw new BadRequestException('Năm nhập và số năm đã sử dụng phải là chuỗi số.');
    result[key] = values[key].trim();
  }
  const year = result.receivedYear, used = result.usedYearsAtReception;
  const currentYear = Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()));
  if (!keepReceiptYears && year && (!/^\d{4}$/.test(year) || Number(year) < 1900 || Number(year) > currentYear)) throw new BadRequestException(`Năm nhập phải từ 1900 đến ${currentYear}.`);
  if (!keepReceiptYears && year && productionYear && Number(year) < productionYear) throw new BadRequestException('Năm nhập không được trước năm sản xuất.');
  if (!keepReceiptYears && used && !/^\d{1,4}$/.test(used)) throw new BadRequestException('Số năm đã sử dụng khi nhập phải là số nguyên không âm.');
  if (!keepReceiptYears && (year || used)) {
    const condition = normalizeMasterDataKey(purchaseCondition ?? (typeof manufactureYear === 'string' ? manufactureYear.match(/(?:^|·)\s*Tình trạng (?:mua(?: sắm)?|khi tiếp nhận):\s*([^·]*)/u)?.[1] : '') ?? '');
    const isNew = ['mới', 'mua mới', 'mua mới 100%'].includes(condition);
    const isUsed = ['đqsd', 'đã qua sử dụng', 'đã qua sử dụng (đqsd)'].includes(condition);
    if (!isNew && !isUsed) throw new BadRequestException('Chọn Mua mới 100% hoặc Đã qua sử dụng.');
    if (!year) throw new BadRequestException('Nhập năm nhập xe để tính tình trạng xe.');
    if (isUsed && !used) throw new BadRequestException('Nhập số năm xe đã sử dụng khi nhập.');
  }
  const items = await db.catalogItem.findMany({ where: { type: { in: Object.keys(FLEET_ATTRIBUTE_KEYS) as CatalogType[] }, status: 'HOAT_DONG' }, select: { type: true, name: true } });
  for (const [type, key] of Object.entries(FLEET_ATTRIBUTE_KEYS)) {
    if (values[key] === undefined) continue;
    const value = values[key].normalize('NFC').trim();
    if (!value) { result[key] = ''; continue; }
    if (key === 'work') { result[key] = value; continue; }
    const item = items.find((item) => item.type === type && normalizeMasterDataKey(item.name) === normalizeMasterDataKey(value));
    const historical = existing[key] ?? (key === 'contractStatus' ? legacyContractStatus : undefined);
    if (!item && normalizeMasterDataKey(historical) !== normalizeMasterDataKey(value)) throw new BadRequestException(`Giá trị "${value}" chưa có trong danh mục đang hoạt động (${type}).`);
    result[key] = item?.name || value;
  }
  return result;
}

type OwnershipRecord = { id: number; catalogAttributes: Prisma.JsonValue | null; contractStatus?: string | null };
export async function recordOwnershipStatusAudit(tx: Prisma.TransactionClient, kind: 'VEHICLE' | 'IMPLEMENT', actorId: number, before: OwnershipRecord, after: OwnershipRecord) {
  const snapshot = (row: OwnershipRecord) => {
    const attributes = row.catalogAttributes && typeof row.catalogAttributes === 'object' && !Array.isArray(row.catalogAttributes) ? row.catalogAttributes : {};
    return { ownership: attributes.ownership ?? null, contractStatus: attributes.contractStatus ?? null, legacyContractStatus: row.contractStatus ?? null };
  };
  const oldValue = snapshot(before), newValue = snapshot(after);
  if (JSON.stringify(oldValue) === JSON.stringify(newValue)) return;
  await tx.operationalAuditLog.create({ data: { entityType: kind, entityId: before.id, actorId, action: 'ASSET_OWNERSHIP_STATUS_UPDATED', oldValue, newValue, reason: 'Cập nhật Sở hữu & tình trạng trong hồ sơ Xe/MMTB' } });
}
