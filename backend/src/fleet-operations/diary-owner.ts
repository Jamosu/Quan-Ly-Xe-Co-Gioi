import { FleetBorrowing, FleetTransfer } from '@prisma/client';
import { ADMIN_ALLOCATION_BASELINE, allocationBasisDuring, requiresDiaryAllocation } from '../common/utils/allocation-effective';
import { loanBlocksOwnerDiary, loanCoversDiary } from '../common/utils/fleet-borrowing';

export function diaryOwner(asset: { managementUnitId: number | null; allocationDate: Date | null; createdAt: Date; complexCode: string },
  date: string, history: FleetTransfer[], loans: FleetBorrowing[]): { unitId: number; basis: string; allocationId?: number } | null {
  const start = new Date(`${date}T00:00:00+07:00`), end = new Date(+start + 86400000);
  const received = loans.find(row => loanCoversDiary(row, start, end));
  if (received) return { unitId: received.toUnitId, basis: `Phiếu mượn ${received.code}` };
  if (loans.some(row => loanBlocksOwnerDiary(row, start, end))) return null;

  const effective = allocationBasisDuring(history, asset, start, end, requiresDiaryAllocation(asset.complexCode));
  if (effective?.unitId && effective.kind !== 'CURRENT_UNIT') {
    return effective.kind === ADMIN_ALLOCATION_BASELINE
      ? { unitId: effective.unitId, basis: 'Nháp ban đầu · Biên bản mặc định' }
      : { unitId: effective.unitId, basis: `BBBG #${effective.recordId}`, allocationId: effective.recordId };
  }
  if (effective?.unitId && !history.length && asset.allocationDate) return { unitId: effective.unitId, basis: `Ngày phân bổ ${asset.allocationDate.toISOString().slice(0, 10)}` };
  return null;
}
