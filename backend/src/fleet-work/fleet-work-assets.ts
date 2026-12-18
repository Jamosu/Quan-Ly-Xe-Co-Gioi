import { BadRequestException, HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { assertBorrowingResourceUse } from '../common/utils/fleet-borrowing';

export async function assertWorkAssetUnit(field: 'vehicleCode' | 'supplementalCode', ...args: Parameters<typeof assertBorrowingResourceUse>) {
  try {
    await assertBorrowingResourceUse(...args);
  } catch (error) {
    if (!(error instanceof HttpException)) throw error;
    const response = error.getResponse();
    throw new HttpException({
      ...(typeof response === 'object' ? response : { message: response }),
      fieldErrors: { [field]: [error.message] },
    }, error.getStatus());
  }
}

export const primaryWorkGroups = ['MAY_CONG_TRINH', 'MAY_NONG_NGHIEP', 'XE_VAN_TAI_CONG_VU'];
export const attachedWorkGroup = 'THIET_BI_PHU_TRO';
export const otherWorkGroups = [attachedWorkGroup, 'TAI_SAN_KHAC'];
export const workAssetGroup = (asset: { assetGroup?: string | null; vehicleType?: { assetGroup?: string | null } | null }) => asset.assetGroup ?? asset.vehicleType?.assetGroup ?? '';
export const workSupplementalKey = (snapshot: Prisma.JsonValue) => {
  const value = snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot.supplementalAssetKey : null;
  return typeof value === 'string' ? value : null;
};
export function parseWorkAssetKey(value: string) {
  const match = /^(VEHICLE|IMPLEMENT):([1-9]\d*)$/.exec(value);
  if (!match || Number(match[2]) > 2147483647) throw new BadRequestException('Chọn tài sản Khác xe hợp lệ.');
  return { type: match[1] as 'VEHICLE' | 'IMPLEMENT', id: Number(match[2]) };
}
export const workAssetWhere = (type: 'VEHICLE' | 'IMPLEMENT', id: number): Prisma.FleetWorkAssignmentWhereInput => ({
  OR: [type === 'VEHICLE' ? { vehicleId: id } : { implementId: id }, { snapshotJson: { path: '$.supplementalAssetKey', equals: `${type}:${id}` } }],
});
