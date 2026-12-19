import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { VehicleStatus } from '@prisma/client';
import { OperationalActor } from '../common/utils/operational-access';
import { canPauseFleetAsset, usesFixedUnitScope } from '../permissions/permission-catalog';

export function assetStatusInput(body: Record<string, unknown>) {
  const status = body?.status as VehicleStatus;
  const reason = body?.statusChangeReason;
  if (!Object.values(VehicleStatus).includes(status) || status === VehicleStatus.HOAT_DONG ||
      typeof reason !== 'string' || !reason.trim() || reason.length > 1000 ||
      Object.keys(body).some(k => !['status', 'statusChangeReason'].includes(k)))
    throw new BadRequestException('Chỉ gửi trạng thái hợp lệ và lý do đổi trạng thái.');
  return { status, statusChangeReason: reason.trim() };
}

export function requireAssetStatusAccess(actor: OperationalActor | undefined, status?: VehicleStatus) {
  if (status === VehicleStatus.TAM_DUNG && actor?.application !== 'UNIT_DISPATCH' &&
      !canPauseFleetAsset(actor, actor?.permissionGroup?.code)) {
    throw new ForbiddenException('Chỉ Admin Fleet, A02, A03 và A06 được chọn Tạm dừng.');
  }
}

export function requireAssignedAsset(actor: OperationalActor, unitId: number | null) {
  if (usesFixedUnitScope(actor.permissionGroup?.code) && !unitId)
    throw new ForbiddenException('Xe/MMTB chưa thuộc đơn vị được giao.');
}
