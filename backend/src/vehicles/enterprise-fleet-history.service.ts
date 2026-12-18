import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { descendantManagementUnitIds, scopedManagementUnitIds } from '../common/utils/management-scope';
import { OperationalActor } from '../common/utils/operational-access';
import { PrismaService } from '../prisma/prisma.service';
import { allocationPermission } from './allocation-access';
import { AllocationWorkflowService, workflowActions } from './allocation-workflow.service';
import { EnterpriseHistoryFilterDto, EnterpriseHistoryKind } from './dto/enterprise-history-filter.dto';
import { FleetBorrowingsService } from './fleet-borrowings.service';
import { fleetDocumentMetadata } from './fleet-documents';
import { FleetTransfersService } from './fleet-transfers.service';

const unitsSelect = { id: true, parentId: true, name: true, complexCode: true, unitType: true } as const;
const listSelect = {
  id: true, vehicleId: true, implementId: true, assetCode: true, assetName: true,
  fromUnitName: true, toUnitName: true, stage: true, createdAt: true,
  createdBy: { select: { fullName: true } }, vehicle: { select: { plate: true } },
} as const;
const transferSelect = {
  ...listSelect, kind: true, workflowVersion: true, reason: true, requestedDate: true, receivedAt: true,
} satisfies Prisma.FleetTransferSelect;
const borrowingSelect = {
  ...listSelect, code: true, purpose: true, assetSnapshot: true, startAt: true, endAt: true, returnedAt: true, receivedAt: true,
} satisfies Prisma.FleetBorrowingSelect;
const transferKind = (kind: string): Exclude<EnterpriseHistoryKind, 'BORROWING'> => kind === 'INITIAL_ALLOCATION' ? 'ALLOCATION' : kind === 'ADMIN_BASELINE' ? kind : 'TRANSFER';
const midnight = (date: string) => new Date(date + 'T00:00:00+07:00');
const nextDay = (date: Date) => new Date(date.getTime() + 86400000);

@Injectable()
export class EnterpriseFleetHistoryService {
  constructor(
    private readonly db: PrismaService,
    private readonly workflow: AllocationWorkflowService,
    private readonly transfers: FleetTransfersService,
    private readonly borrowings: FleetBorrowingsService,
  ) { }

  private canReadTransfers(actor: OperationalActor) {
    return allocationPermission(actor, 'allocation', 'view') && allocationPermission(actor, 'menuAllocationHistory', 'view');
  }

  private async transferScope(actor: OperationalActor) {
    const legacy = await this.transfers.readScope(actor);
    const workflow = actor.role === Role.DISPATCHER ? null : await this.workflow.historyScope(actor);
    const where: Prisma.FleetTransferWhereInput = {
      OR: [
        { workflowVersion: 0, ...legacy },
        ...(workflow ? [{ workflowVersion: 1, ...workflow.where }] : []),
      ],
    };
    return { where, workflow };
  }

  async list(filter: EnterpriseHistoryFilterDto, actor: OperationalActor) {
    const canReadTransfers = this.canReadTransfers(actor);
    const canReadBorrowings = allocationPermission(actor, 'borrowing', 'view');
    if (!canReadTransfers && !canReadBorrowings) throw new ForbiddenException('Chưa được cấp quyền xem Lịch sử biến động xe.');
    if (filter.from && filter.to && filter.from > filter.to) throw new BadRequestException('Từ ngày phải trước hoặc bằng đến ngày.');
    const [transferScope, borrowerScope, units, permittedUnitIds] = await Promise.all([
      canReadTransfers ? this.transferScope(actor) : null,
      canReadBorrowings ? this.borrowings.historyScope(actor) : null,
      this.db.driverManagementUnit.findMany({ select: unitsSelect, orderBy: [{ name: 'asc' }, { id: 'asc' }] }),
      scopedManagementUnitIds(this.db, actor),
    ]);

    const unitIds = filter.unitId ? descendantManagementUnitIds(units, [filter.unitId]) : undefined;
    const search = filter.search?.trim();
    const createdAt = {
      gte: filter.from ? midnight(filter.from) : undefined,
      lt: filter.to ? nextDay(midnight(filter.to)) : undefined,
    };
    const common = { createdAt, vehicleId: filter.vehicleId, stage: filter.stage };
    const sided = unitIds ? { OR: [{ fromUnitId: { in: unitIds } }, { toUnitId: { in: unitIds } }] } : {};
    const matching = search ? [
      { assetCode: { contains: search } }, { assetName: { contains: search } },
      { vehicle: { plate: { contains: search } } },
    ] : [];
    const idMatch = search?.match(/^GN-(\d+)$/i);
    const transferId = idMatch ? Number(idMatch[1]) : 0;
    const transferWhere: Prisma.FleetTransferWhereInput = {
      ...common,
      AND: [
        transferScope?.where ?? {}, sided,
        ...(search ? [{
          OR: [
            ...matching,
            ...(transferId > 0 && transferId <= 2147483647 ? [{ id: transferId }] : []),
          ]
        }] : []),
      ],
    };
    const borrowingWhere: Prisma.FleetBorrowingWhereInput = {
      ...common,
      AND: [
        borrowerScope ?? {}, sided,
        ...(search ? [{
          OR: [
            ...matching, { code: { contains: search } }, { assetSnapshot: { path: '$.plate', string_contains: search } },
          ]
        }] : []),
      ],
    };

    const [allocation, transfer, borrowing, baseline] = await Promise.all([
      transferScope ? this.db.fleetTransfer.count({ where: { ...transferWhere, kind: 'INITIAL_ALLOCATION' } }) : 0,
      transferScope ? this.db.fleetTransfer.count({ where: { ...transferWhere, kind: { in: ['TRANSFER', 'RECALL'] } } }) : 0,
      canReadBorrowings ? this.db.fleetBorrowing.count({ where: borrowingWhere }) : 0,
      transferScope ? this.db.fleetTransfer.count({ where: { ...transferWhere, kind: 'ADMIN_BASELINE' } }) : 0,
    ]);
    const counts = { ALLOCATION: allocation, TRANSFER: transfer, BORROWING: borrowing, ADMIN_BASELINE: baseline };
    const total = filter.kind ? counts[filter.kind] : allocation + transfer + borrowing + baseline;
    const offset = (filter.page - 1) * filter.limit;
    const orderBy = [{ createdAt: filter.sortDirection }, { id: filter.sortDirection }];
    const transferRowsCount = filter.kind === 'BORROWING' ? 0 : filter.kind === 'ALLOCATION' ? allocation : filter.kind === 'TRANSFER' ? transfer : filter.kind === 'ADMIN_BASELINE' ? baseline : allocation + transfer + baseline;
    const borrowingRowsCount = filter.kind && filter.kind !== 'BORROWING' ? 0 : borrowing;
    const transferKinds = filter.kind === 'ALLOCATION' ? ['INITIAL_ALLOCATION'] :
      filter.kind === 'TRANSFER' ? ['TRANSFER', 'RECALL'] : filter.kind === 'ADMIN_BASELINE' ? ['ADMIN_BASELINE'] : ['INITIAL_ALLOCATION', 'TRANSFER', 'RECALL', 'ADMIN_BASELINE'];
    const mixed = transferRowsCount > 0 && borrowingRowsCount > 0;

    const [transferRows, borrowingRows]: [
      Prisma.FleetTransferGetPayload<{ select: typeof transferSelect }>[],
      Prisma.FleetBorrowingGetPayload<{ select: typeof borrowingSelect }>[],
    ] = offset >= total ? [[], []] : await Promise.all([
      transferRowsCount ? this.db.fleetTransfer.findMany({
        where: { ...transferWhere, kind: { in: transferKinds } }, select: transferSelect, orderBy,
        skip: mixed ? 0 : offset, take: mixed ? Math.min(offset + filter.limit, transferRowsCount) : filter.limit,
      }) : [],
      borrowingRowsCount ? this.db.fleetBorrowing.findMany({
        where: borrowingWhere, select: borrowingSelect, orderBy,
        skip: mixed ? 0 : offset, take: mixed ? Math.min(offset + filter.limit, borrowingRowsCount) : filter.limit,
      }) : [],
    ]);
    const direction = filter.sortDirection === 'desc' ? -1 : 1;
    const items = [
      ...transferRows.map(({ vehicle, createdBy, requestedDate, reason, ...row }) => ({
        ...row, kind: transferKind(row.kind), operation: row.kind, code: 'GN-' + row.id,
        source: 'transfer' as const, plate: vehicle?.plate, author: createdBy.fullName,
        periodStart: requestedDate, periodEnd: null, note: reason,
      })),
      ...borrowingRows.map(({ vehicle, createdBy, assetSnapshot, startAt, endAt, purpose, ...row }) => ({
        ...row, kind: 'BORROWING' as const, operation: 'BORROWING', source: 'borrowing' as const,
        plate: (assetSnapshot as { plate?: string } | null)?.plate ?? vehicle?.plate,
        author: createdBy.fullName, periodStart: startAt, periodEnd: endAt, note: purpose,
      })),
    ].sort((a, b) => direction * (a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id || a.source.localeCompare(b.source)));

    // The same permitted dataset is used for badges, pagination and export.
    const visibleUnits = permittedUnitIds === null
      ? units.filter(unit => actor.role !== Role.DISPATCHER || unit.complexCode === actor.unit)
      : units.filter(unit => descendantManagementUnitIds(units, [unit.id]).some(id => permittedUnitIds.includes(id)));
    const pageItems = (mixed ? items.slice(offset, offset + filter.limit) : items).map(row => ({
      ...row, recordId: row.id, id: row.source + ':' + row.id,
    }));
    return { items: pageItems, counts, total, units: visibleUnits };
  }

  async transfer(id: number, actor: OperationalActor) {
    if (!this.canReadTransfers(actor)) throw new ForbiddenException('Chưa được cấp quyền xem phiếu giao nhận.');
    const scope = await this.transferScope(actor);
    const row = await this.db.fleetTransfer.findFirst({
      where: { id, ...scope.where, kind: { in: ['INITIAL_ALLOCATION', 'TRANSFER', 'RECALL', 'ADMIN_BASELINE'] } },
      include: { documents: fleetDocumentMetadata, createdBy: { select: { fullName: true, username: true } }, vehicle: { select: { vehicleType: { select: { allowedWorkItems: { select: { id: true, name: true } } } } } }, implement: { select: { vehicleType: { select: { allowedWorkItems: { select: { id: true, name: true } } } } } } },
    });
    if (!row) throw new NotFoundException('Phiếu giao nhận không tồn tại trong phạm vi được xem.');
    const workflow = row.workflowVersion === 1 ? scope.workflow : null;
    const { vehicle, implement, ...data } = row;
    const record = workflow ? { ...data, allowedWorkItems: (vehicle || implement)?.vehicleType?.allowedWorkItems || [], allowedActions: workflowActions(row, actor, workflow.ids, workflow.broad) } : row;
    const units = workflow ? await this.db.driverManagementUnit.findMany({
      where: { status: 'ACTIVE', level: 'TEAM', ...(workflow.ids === null ? {} : { id: { in: workflow.ids } }) },
      select: { id: true, name: true, code: true, complexCode: true, unitType: true },
      orderBy: { name: 'asc' },
    }) : [];
    return { record, units };
  }
}

