import { BadRequestException } from '@nestjs/common';
import { Prisma, Unit } from '@prisma/client';

export const complexCodePattern = /^[A-Z0-9_-]{1,100}$/;

export async function requireActiveComplex(db: Prisma.TransactionClient, code?: string | null) {
  if (!code || code === Unit.TOAN_KLH || !complexCodePattern.test(code)) {
    throw new BadRequestException('Chọn Khu liên hợp đang hoạt động trong danh mục.');
  }
  const row = await db.catalogItem.findFirst({
    where: { type: 'COMPLEX', code, status: 'HOAT_DONG' },
    select: { code: true, metadataJson: true },
  });
  if (!row || row.code !== code || (row.metadataJson as Prisma.JsonObject | null)?.retiredBy) {
    throw new BadRequestException('Chọn Khu liên hợp đang hoạt động trong danh mục.');
  }
  return row.code;
}
