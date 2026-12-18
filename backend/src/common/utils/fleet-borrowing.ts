import { allocationOwnerDuring, allocationResourceScope, requiresDiaryAllocation } from './allocation-effective';
import { ConflictException } from '@nestjs/common';
import { FleetBorrowing, Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export type BorrowingDb = PrismaService | Prisma.TransactionClient;
export const RESERVED_BORROWING_STAGES = ['PENDING_HANDOVER', 'HANDED_OVER', 'BORROWED', 'RETURN_REQUESTED'];
export const PHYSICAL_BORROWING_STAGES = ['HANDED_OVER', 'BORROWED', 'RETURN_REQUESTED'];
export const borrowingAssetWhere = (type: 'VEHICLE' | 'IMPLEMENT', id: number) => type === 'VEHICLE' ? { vehicleId: id } : { implementId: id };
type BorrowingUsage = 'ORDER' | 'DAILY_REPORT';
const loanWhere = (usage: BorrowingUsage): Prisma.FleetBorrowingWhereInput => usage === 'DAILY_REPORT'
  ? { OR: [{ stage: { in: PHYSICAL_BORROWING_STAGES } }, { stage: 'COMPLETED', returnedAt: { not: null } }] }
  : { stage: { in: RESERVED_BORROWING_STAGES } };
type LoanWindow = Pick<FleetBorrowing, 'stage' | 'workflow' | 'startAt' | 'endAt' | 'receivedAt' | 'returnedAt'>;

export const loanCoversDiary = (row: LoanWindow, startAt: Date, endAt: Date) =>
  ['BORROWED', 'RETURN_REQUESTED', 'COMPLETED'].includes(row.stage) && !!row.receivedAt && row.receivedAt <= startAt &&
  ((row.workflow as Prisma.JsonObject | null)?.termPolicy !== 'WEEKLY' || row.endAt >= endAt) &&
  (row.returnedAt ? row.returnedAt >= endAt : row.stage !== 'COMPLETED');

export function loanBlocksOwnerDiary(row: LoanWindow, startAt: Date, endAt: Date) {
  const handover = (row.workflow as Prisma.JsonObject | null)?.handedOverAt;
  const custodyAt = typeof handover === 'string' ? new Date(handover) : row.receivedAt ?? row.startAt;
  return custodyAt < endAt && (row.returnedAt ? row.returnedAt > startAt : PHYSICAL_BORROWING_STAGES.includes(row.stage));
}

const coversLoan = (row: FleetBorrowing, startAt: Date, endAt: Date, usage: BorrowingUsage) => usage === 'DAILY_REPORT'
  ? loanCoversDiary(row, startAt, endAt)
  : row.startAt <= startAt && !!row.receivedAt && row.receivedAt <= startAt && row.stage === 'BORROWED' && row.endAt >= endAt;
const blocksOwner = (row: FleetBorrowing, startAt: Date, endAt: Date, usage: BorrowingUsage) => usage === 'DAILY_REPORT'
  ? loanBlocksOwnerDiary(row, startAt, endAt)
  : row.startAt < endAt && (PHYSICAL_BORROWING_STAGES.includes(row.stage) || row.endAt > startAt);

export async function borrowingResourceScope(db: BorrowingDb, type: 'VEHICLE' | 'IMPLEMENT', unitIds: number[], startAt: Date, endAt: Date, usage: BorrowingUsage = 'ORDER', complexCode = '') {
  const rows = await db.fleetBorrowing.findMany({ where: { AND: [loanWhere(usage), { OR: [{ fromUnitId: { in: unitIds } }, { toUnitId: { in: unitIds } }] }] } });
  const field = type === 'VEHICLE' ? 'vehicleId' : 'implementId';
  const blocked = rows.filter(row => row[field] && unitIds.includes(row.fromUnitId) && blocksOwner(row, startAt, endAt, usage)).map(row => row[field]!);
  const received = rows.filter(row => row[field] && unitIds.includes(row.toUnitId) && coversLoan(row, startAt, endAt, usage)).map(row => row[field]!);
  return { OR: [{ AND: [await allocationResourceScope(db, type, unitIds, startAt, endAt, usage === 'DAILY_REPORT' && requiresDiaryAllocation(complexCode), usage === 'DAILY_REPORT'), { id: { notIn: blocked } }] }, { id: { in: received } }] };
}

export async function assertBorrowingResourceUse(db: BorrowingDb, type: 'VEHICLE' | 'IMPLEMENT', asset: { id: number; managementUnitId: number | null; createdAt?: Date; allocationDate?: Date | null; complexCode?: string; unit?: string }, unitIds: number[], startAt: Date, endAt: Date, preloaded?: FleetBorrowing[], usage: BorrowingUsage = 'ORDER') {
  const rows = preloaded ?? await db.fleetBorrowing.findMany({ where: { ...borrowingAssetWhere(type, asset.id), ...loanWhere(usage) } });
  const loan = rows.find(row => unitIds.includes(row.toUnitId) && coversLoan(row, startAt, endAt, usage));
  if (loan) return;
  const blocked = rows.some(row => blocksOwner(row, startAt, endAt, usage));
  const strict = usage === 'DAILY_REPORT' && requiresDiaryAllocation(asset.complexCode || asset.unit || '');
  const ownershipAsset = usage === 'DAILY_REPORT' ? asset : { id: asset.id, managementUnitId: asset.managementUnitId };
  const owner = await allocationOwnerDuring(db, type, ownershipAsset, startAt, endAt, strict);
  if (!owner || !unitIds.includes(owner) || blocked) {
    throw new ConflictException({ code: 'BORROWING_RESOURCE_UNAVAILABLE', message: strict ? 'Xe/MMTB chưa có biên bản bàn giao hoặc phiếu mượn hiệu lực cho đơn vị trong thời gian báo cáo.' : 'Tài sản không thuộc đơn vị, đang cho mượn, chưa nhận bàn giao hoặc lệnh nằm ngoài thời hạn mượn.' });
  }
}

export async function lockBorrowingAsset(db: BorrowingDb, type: 'VEHICLE' | 'IMPLEMENT', id: number) {
  if (type === 'VEHICLE') await db.$queryRaw`SELECT id FROM vehicles WHERE id = ${id} FOR UPDATE`;
  else await db.$queryRaw`SELECT id FROM agricultural_implements WHERE id = ${id} FOR UPDATE`;
}
