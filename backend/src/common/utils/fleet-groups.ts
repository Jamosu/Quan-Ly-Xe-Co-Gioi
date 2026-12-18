import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Group codes come from the catalog; inactive existing assignments remain readable/editable. */
export async function validateFleetGroup(db: Pick<Prisma.TransactionClient, 'catalogItem'>, code?: string | null, current?: string | null) {
  if (code === undefined || code === current) return;
  if (!code?.trim() || !await db.catalogItem.findFirst({ where: { type: 'VEHICLE_GROUP', code, status: 'HOAT_DONG' }, select: { id: true } })) {
    throw new BadRequestException('Nhóm Xe/MMTB không hợp lệ hoặc đã ngưng hoạt động.');
  }
}

export async function resolveAssetClassification(db: Pick<Prisma.TransactionClient, 'vehicleType'>, data: { vehicleTypeId?: number; assetGroup?: string }, current?: { vehicleTypeId?: number | null; assetGroup?: string | null }) {
  const changed = !!current && ((data.vehicleTypeId !== undefined && data.vehicleTypeId !== current.vehicleTypeId) || (data.assetGroup !== undefined && data.assetGroup !== current.assetGroup));
  const id = data.vehicleTypeId ?? (changed ? current?.vehicleTypeId : undefined);
  if (id === undefined || id === null) return { clearReview: false };
  const type = await db.vehicleType.findUnique({ where: { id } });
  if (!type || type.code.startsWith('KM_TH_') || (!type.active && (changed || type.id !== current?.vehicleTypeId))) throw new BadRequestException('Loại Xe/MMTB không hợp lệ hoặc đã ngưng hoạt động.');
  if ((!current || changed) && data.assetGroup && data.assetGroup !== type.assetGroup) throw new BadRequestException('Loại Xe/MMTB không thuộc nhóm đã chọn.');
  return { vehicleTypeId: type.id, ...(!current || changed ? { assetGroup: type.assetGroup } : {}), clearReview: changed && type.active };
}
