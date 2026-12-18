import { BadRequestException } from '@nestjs/common';
import { FleetBorrowing } from '@prisma/client';
import { BorrowingAction, BorrowingConditionDto } from './dto/fleet-borrowing.dto';
import { PermissionAction } from '../permissions/permission-catalog';

export interface BorrowingAdjustment {
  version: number;
  assetType: 'VEHICLE' | 'IMPLEMENT';
  assetId: number;
  assetCode: string;
  startAt: string;
  endAt: string;
  reason: string;
  proposedBy: number;
  lender?: number;
  borrower?: number;
  outcome?: 'APPROVED' | 'DECLINED' | 'REPLACED' | 'REJECTED';
  decidedAt?: string;
  decisionNote?: string;
}

export interface BorrowingWorkflow {
  version: 1;
  reason?: string;
  original?: { assetCode: string; startAt: string; endAt: string };
  adjustments?: BorrowingAdjustment[];
  handover?: BorrowingConditionDto;
  handedOverAt?: string;
  returned?: BorrowingConditionDto;
  extension?: { previousEndAt: string; requestedEndAt: string; requestedAt: string; requestedBy: number; note: string; decidedAt?: string; approved?: boolean; decidedBy?: number; decisionNote?: string; cancelledAt?: string };
  discrepancy?: { description: string; reportedAt: string; reportedBy: number; explanation?: string; explainedAt?: string; explainedBy?: number; responsibility?: string; resolution?: string; resolvedAt?: string; resolvedBy?: number };
}
export const borrowingWorkflow = (row: Pick<FleetBorrowing, 'workflow'>): BorrowingWorkflow => ({ version: 1, ...structuredClone(row.workflow as unknown as BorrowingWorkflow || {}) });
export function borrowingActionPermission(action: BorrowingAction): PermissionAction {
  if (['lender_approve', 'cg_approve', 'propose_adjustment', 'approve_extension', 'resolve_discrepancy'].includes(action)) return 'approve';
  if (['reject', 'reject_extension'].includes(action)) return 'cancel';
  return action === 'request_extension' ? 'create' : 'confirm';
}
export function assertBorrowingCondition(value?: BorrowingConditionDto) {
  if (!value?.description?.trim() || !value.accessories?.trim() || !['HOURS', 'KM'].includes(value.meterType)
    || !Number.isFinite(value.meter) || value.meter < 0 || !Number.isFinite(value.fuel) || value.fuel < 0) {
    throw new BadRequestException('Nhập đủ hiện trạng, loại/chỉ số đồng hồ, nhiên liệu và phụ kiện khi giao/trả.');
  }
  return { ...value, description: value.description.trim(), accessories: value.accessories.trim() };
}
