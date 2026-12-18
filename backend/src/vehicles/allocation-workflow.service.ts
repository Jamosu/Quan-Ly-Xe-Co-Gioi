import { ADMIN_ALLOCATION_BASELINE, effectiveAllocation } from '../common/utils/allocation-effective';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DailyReportStatus, FleetTransfer, Prisma } from '@prisma/client';
import { withdrawFleetWork } from '../common/utils/withdraw-fleet-work';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/management-scope';
import { borrowingAssetWhere, lockBorrowingAsset } from '../common/utils/fleet-borrowing';
import { isLiquidatedAssignedUnit } from '../common/utils/vehicle-lifecycle';
import { AllocationActionDto, AllocationBaselineDto, DirectAllocationDto, CreateVehicleRequestDto, PlanVehicleRequestDto, ProposeAllocationDto } from './dto/allocation-workflow.dto';
import { allocationPermission as can, assertAllocationComplex } from './allocation-access';
import { fleetDocumentMetadata, fleetDocumentContent, assembleFleetDocument, requireFleetFiles, saveFleetDocuments } from './fleet-documents';
import { assertVehicleRequestLink, assertVehicleRequestWorkWindow, fulfillVehicleRequest, vehicleRequestWorkWindow } from './vehicle-request-links';
import { notifyAllocation } from './allocation-notifications';
import { headerViewScope } from '../common/utils/header-view-scope';
import { resolveTransferRegion } from './fleet-transfer-route';
import { allocationDecisionPermission } from '../permissions/permission-catalog';

export interface AllocationWorkflow extends Prisma.JsonObject {
  version: number;
  purpose: string;
  purposeJobIds?: string[];
  proposedUnitId: number | null;
  decision?: Prisma.JsonObject;
  proposedPurpose?: string;
  proposedJobIds?: string[];
  condition?: Prisma.JsonObject;
}
const allocationDay = (value: string) => new Date(value.slice(0, 10) + 'T00:00:00+07:00');
const today = () => allocationDay(new Date(Date.now() + 7 * 3600000).toISOString());
export function workflowActions(row: FleetTransfer, actor: OperationalActor, units: number[] | null, broad: string[]) {
  const ban = units === null || broad.includes(row.complexCode || '');
  const unitConfirmation = units === null || !ban;
  const from = unitConfirmation && (units === null || row.fromUnitId !== null && units.includes(row.fromUnitId));
  const to = row.kind === 'RECALL' ? ban : unitConfirmation && (units === null || row.toUnitId !== null && units.includes(row.toUnitId));
  const actions: string[] = [];
  if (ban && can(actor, 'allocation', 'edit') && ['PROPOSED', 'REVIEWED'].includes(row.stage)) actions.push('review', 'return');
  if (ban && can(actor, 'allocation', allocationDecisionPermission(actor.permissionGroup?.code)) && row.stage === 'REVIEWED') actions.push('decision');
  if (ban && can(actor, 'allocation', 'approve') && row.stage === 'DECIDED') actions.push('prepare_handover');
  if (from && can(actor, 'allocation', 'confirm') && row.stage === 'READY_TO_HANDOVER') actions.push('handover');
  if (to && can(actor, 'allocation', 'confirm') && row.stage === 'HANDED_OVER') actions.push('receive', 'discrepancy');
  if (ban && can(actor, 'allocation', 'approve') && row.stage === 'DISCREPANCY') actions.push('resolve');
  return actions;
}

@Injectable()
export class AllocationWorkflowService {
  constructor(private readonly db: PrismaService) {}
  async decisions(actor: OperationalActor) {
    if (!can(actor,'allocation','view') || !can(actor,'menuAllocationDecisions','view')) throw new ForbiddenException('Chưa được cấp menu Quyết định TGĐ.');
    const { ids, broad } = await this.scope(actor);
    if (ids !== null && !broad.length) throw new ForbiddenException('Hàng chờ quyết định cần phạm vi Ban Cơ giới toàn KLH được cấp.');
    const complexWhere = ids === null ? {} : { complexCode: { in: broad } };
    const [units, records] = await Promise.all([
      this.db.driverManagementUnit.findMany({where:{status:'ACTIVE',level:'TEAM',...complexWhere},select:{id:true,name:true,code:true,complexCode:true,unitType:true}}),
      this.db.fleetTransfer.findMany({where:{workflowVersion:1,stage:{in:['PROPOSED','REVIEWED']},...complexWhere},include:{documents:fleetDocumentMetadata,createdBy:{select:{id:true,fullName:true,username:true}}, vehicle: { select: { vehicleType: { select: { allowedWorkItems: { select: { id: true, name: true } } } } } }, implement: { select: { vehicleType: { select: { allowedWorkItems: { select: { id: true, name: true } } } } } }},orderBy:[{createdAt:'asc'},{id:'asc'}]}),
    ]);
    const directAllowed = this.canDirect(actor);
    const selection = directAllowed ? await this.assetSelection(complexWhere, ids === null ? {} : { unit: { in: broad as never[] } }) : { assets: [], types: [] };
    return { units, records: records.map(({ vehicle, implement, ...row }) => ({ ...row, allowedWorkItems: (vehicle || implement)?.vehicleType?.allowedWorkItems || [], allowedActions: workflowActions(row, actor, ids, broad) })), ...selection, directAllowed, requests: [] };
  }
  async notifications(actor: OperationalActor, complexCode?: string) {
    if (!can(actor, 'allocation', 'view') || !can(actor, 'menuAllocationHistory', 'view')) throw new ForbiddenException('Chưa có quyền xem lịch sử giao nhận.');
    const { ids, broad } = await this.scope(actor);
    const records = await this.db.fleetTransfer.findMany({ where: { workflowVersion: 1, ...(complexCode && complexCode !== 'ALL' ? { complexCode } : {}), ...(ids === null ? {} : { OR: [{ fromUnitId: { in: ids } }, { toUnitId: { in: ids } }, { complexCode: { in: broad } }] }) }, select: { id: true } });
    // The transfer already intersects the user's permissions and header filters, including both units.
    const items = await headerViewScope.exit(async () => await this.db.alertEvent.findMany({
      where: { alertType: 'ALLOCATION_WORKFLOW', sourceType: 'FLEET_TRANSFER', sourceId: { in: records.map(r => String(r.id)) } },
      orderBy: { createdAt: 'desc' }, take: 50,
      select: { id: true, title: true, message: true, targetUrl: true, createdAt: true, severity: true, category: true, sourceId: true },
    }));
    return { items: items.map(item => ({ ...item, id: `ALLOCATION:${item.id}`, sourceType: 'FLEET_ALLOCATION_NOTICE', isRead: false })) };
  }
  private async scope(actor: OperationalActor) {
    const ids = await scopedManagementUnitIds(this.db, actor);
    const broad = actor.permissionGroup?.code === 'A04' ? [] : (await this.db.driverManagementAccessScope.findMany({ where: { userId: actor.id, managementUnitId: null, isManagerProjection: false } })).map(r => r.complexCode);
    return { ids, broad };
  }
  async historyScope(actor: OperationalActor) {
    const { ids, broad } = await this.scope(actor);
    const where: Prisma.FleetTransferWhereInput = ids === null ? {} : {
      OR: [{ fromUnitId: { in: ids } }, { toUnitId: { in: ids } }, { complexCode: { in: broad } }],
    };
    return { ids, broad, where };
  }
  private event(actor: OperationalActor, action: string, note: string) {
    return { actorId: actor.id, action, note, at: new Date().toISOString() };
  }
  private async audit(tx: Prisma.TransactionClient, actor: OperationalActor, id: number, action: string, oldValue: Prisma.InputJsonValue, newValue: Prisma.InputJsonValue) {
    const person = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: { id: true, fullName: true, username: true } });
    await tx.operationalAuditLog.create({ data: { entityType: 'FLEET_TRANSFER', entityId: id, actorId: actor.id, action, oldValue, newValue: { ...(newValue as Prisma.InputJsonObject), actor: { ...person, groupCode: actor.permissionGroup?.code || null } }, reason: `Người thực hiện: ${person.fullName} (${person.username})` } });
  }
  private async assertNoActiveWork(tx: Prisma.TransactionClient, type: 'VEHICLE' | 'IMPLEMENT', assetId: number) {
    const where = borrowingAssetWhere(type, assetId);
        const dispatch = await tx.dispatchOrder.findFirst({ where: { ...where, status: { in: ['APPROVED', 'ASSIGNED', 'DRIVER_ACCEPTED', 'DEPARTED', 'AT_WORKSITE', 'WORKING', 'RETURNING_TO_DEPOT'] } }, select: { id: true } });
        const transport = await tx.transportOrder.findFirst({ where: { ...(type === 'VEHICLE' ? { vehicleId: assetId } : { trailerId: assetId }), status: { in: ['APPROVED', 'ASSIGNED', 'DRIVER_ACCEPTED', 'AT_PICKUP', 'LOADING', 'DEPARTED', 'IN_TRANSIT', 'AT_DELIVERY', 'UNLOADING', 'RETURNING_TO_DEPOT', 'AT_DEPOT'] } }, select: { id: true } });
        const execution = type === 'VEHICLE' ? await tx.workExecutionSegment.findFirst({ where: { vehicleId: assetId, endedAt: null }, select: { id: true } }) : null;
        if (dispatch || transport || execution) throw new ConflictException('Xe còn lệnh hoặc phiên vận hành mở. Kết thúc công việc trước khi thay đổi đơn vị.');
  }
  async context(actor: OperationalActor) {
    const { ids, broad, where } = await this.historyScope(actor);
    const units = await this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', level: 'TEAM', ...(ids === null ? {} : { id: { in: ids } }) }, select: { id: true, name: true, code: true, complexCode: true, unitType: true } });
    const broadWhere = ids === null ? {} : { complexCode: { in: broad } };
    const [types, vehicles, equipment, records, requests] = await Promise.all([
      this.db.vehicleType.findMany({ where: { active: true }, select: { id: true, code: true, name: true, allowedWorkItems: { select: { id: true, name: true } } } }),
      can(actor, 'allocation', 'create') && can(actor, 'menuAllocation', 'view') ? this.db.vehicle.findMany({ where: broadWhere, select: { id: true, code: true, name: true, managementUnitId: true, complexCode: true, vehicleTypeId: true, status: true }, orderBy: { code: 'asc' } }) : [],
      can(actor, 'allocation', 'create') && can(actor, 'menuAllocation', 'view') ? this.db.agriculturalImplement.findMany({ where: ids === null ? {} : { unit: { in: broad as never[] } }, select: { id: true, code: true, name: true, managementUnitId: true, unit: true, vehicleTypeId: true, status: true }, orderBy: { code: 'asc' } }) : [],
      can(actor, 'allocation', 'view') && can(actor, 'menuAllocationHistory', 'view') ? this.db.fleetTransfer.findMany({ where: { workflowVersion: 1, ...where }, include: { documents: fleetDocumentMetadata, createdBy: { select: { fullName: true, username: true } } }, orderBy: { id: 'desc' } }) : [],
      can(actor, 'vehicleRequests', 'view') ? this.db.fleetVehicleRequest.findMany({ where: ids === null ? {} : { managementUnitId: { in: ids } }, include: { documents: fleetDocumentMetadata, managementUnit: { select: { name: true, complexCode: true } }, vehicleType: { select: { name: true } }, transfers: { select: { id: true, stage: true, kind: true } }, borrowings: { select: { id: true, stage: true, code: true } } }, orderBy: { id: 'desc' } }) : [],
    ]);
    return { units, types, assets: [...vehicles.map(v => ({ ...v, assetType: 'VEHICLE', key: `VEHICLE:${v.id}` })), ...equipment.map(v => ({ ...v, complexCode: v.unit, assetType: 'IMPLEMENT', key: `IMPLEMENT:${v.id}` }))], records: records.map(r => ({ ...r, allowedActions: workflowActions(r, actor, ids, broad) })), requests };
  }
  private canDirect(actor: OperationalActor) {
    return (actor.role === 'SUPER_ADMIN' || actor.permissionGroup?.code === 'A02') &&
      can(actor, 'menuAllocationDecisions', 'view') && can(actor, 'allocation', 'approve');
  }

  private async assetSelection(vehicleScope: Prisma.VehicleWhereInput, implementScope: Prisma.AgriculturalImplementWhereInput) {
    const [vehicles, equipment, types] = await Promise.all([
      this.db.vehicle.findMany({ where: vehicleScope, select: { id: true, code: true, name: true, complexCode: true, managementUnitId: true, assignedUnitCode: true, vehicleTypeId: true, status: true }, orderBy: { code: 'asc' } }),
      this.db.agriculturalImplement.findMany({ where: implementScope, select: { id: true, code: true, name: true, unit: true, managementUnitId: true, assignedUnitCode: true, vehicleTypeId: true, status: true }, orderBy: { code: 'asc' } }),
      this.db.vehicleType.findMany({ where: { active: true }, select: { id: true, code: true, name: true, allowedWorkItems: { select: { id: true, name: true } } } }),
    ]);
    return { types, assets: [
      ...vehicles.map(asset => ({ ...asset, assetType: 'VEHICLE', key: `VEHICLE:${asset.id}` })),
      ...equipment.map(asset => ({ ...asset, complexCode: asset.unit, assetType: 'IMPLEMENT', key: `IMPLEMENT:${asset.id}` })),
    ].filter(asset => !isLiquidatedAssignedUnit(asset.assignedUnitCode) && asset.status !== 'TAM_DUNG') };
  }

  async baselines(actor: OperationalActor, complexCode?: string) {
    this.assertBaselineAdmin(actor);
    const at = today();
    const current: Prisma.FleetTransferWhereInput = {
      workflowVersion: 1, stage: 'COMPLETED', requestedDate: { lte: at },
      OR: [{ effectiveTo: null }, { effectiveTo: { gt: at } }],
    };
    const scoped = complexCode && complexCode !== 'ALL';
    const [vehicles, equipment] = await Promise.all([
      this.db.vehicle.findMany({
        where: { managementUnitId: { not: null }, status: { not: 'TAM_DUNG' }, fleetTransfers: { none: current }, ...(scoped ? { complexCode } : {}) },
        select: { id: true, code: true, name: true, assignedUnitCode: true, managementUnit: { select: { name: true } } }, orderBy: { code: 'asc' },
      }),
      this.db.agriculturalImplement.findMany({
        where: { managementUnitId: { not: null }, status: { not: 'TAM_DUNG' }, fleetTransfers: { none: current }, ...(scoped ? { unit: complexCode as never } : {}) },
        select: { id: true, code: true, name: true, assignedUnitCode: true, managementUnit: { select: { name: true } } }, orderBy: { code: 'asc' },
      }),
    ]);
    return [...vehicles.map(asset => ({ ...asset, assetType: 'VEHICLE' })), ...equipment.map(asset => ({ ...asset, assetType: 'IMPLEMENT' }))]
      .filter(asset => !isLiquidatedAssignedUnit(asset.assignedUnitCode))
      .map(asset => ({ id: asset.id, assetType: asset.assetType, code: asset.code, name: asset.name, unitName: asset.managementUnit?.name }));
  }

  async diaryAllocationReview(actor: OperationalActor, complexCode?: string, managementUnitId?: number) {
    this.assertBaselineAdmin(actor);
    const at = today();
    const scoped = complexCode && complexCode !== 'ALL' && complexCode !== 'ALL_KLH' && complexCode !== 'TOAN_KLH';
    const byUnit = managementUnitId ? { managementUnitId } : { managementUnitId: { not: null } };
    const select = {
      id: true, code: true, name: true, assignedUnitCode: true, managementUnitId: true,
      managementUnit: { select: { name: true, complexCode: true, status: true } },
      fleetTransfers: {
        where: { stage: 'COMPLETED' },
        select: { id: true, workflowVersion: true, requestedDate: true, effectiveTo: true, toUnitId: true },
        orderBy: [{ requestedDate: 'desc' as const }, { id: 'desc' as const }],
      },
      fleetBorrowings: {
        where: { stage: { in: ['BORROWED', 'RETURN_REQUESTED'] }, receivedAt: { not: null }, returnedAt: null },
        select: { code: true, toUnitName: true },
      },
    };
    const [vehicles, equipment] = await Promise.all([
      this.db.vehicle.findMany({ where: { ...byUnit, status: { not: 'TAM_DUNG' }, ...(scoped ? { complexCode } : {}) }, select: { ...select, complexCode: true } }),
      this.db.agriculturalImplement.findMany({ where: { ...byUnit, status: { not: 'TAM_DUNG' }, ...(scoped ? { unit: complexCode as never } : {}) }, select: { ...select, unit: true } }),
    ]);
    const assets = [...vehicles.map(asset => ({ ...asset, assetType: 'VEHICLE' })), ...equipment.map(asset => ({ ...asset, complexCode: asset.unit, assetType: 'IMPLEMENT' }))]
      .filter(asset => !isLiquidatedAssignedUnit(asset.assignedUnitCode));
    const where = {
      OR: [{ vehicleId: { in: vehicles.map(asset => asset.id) } }, { implementId: { in: equipment.map(asset => asset.id) } }],
      reportDate: { lt: new Date(+at + 7 * 3600000) },
      status: { in: [DailyReportStatus.DRAFT, DailyReportStatus.SUBMITTED_ON_TIME, DailyReportStatus.REVISION_REQUESTED] },
    };
    const [work, activity] = await Promise.all([
      this.db.fleetDailyReport.findMany({ where, select: { id: true, vehicleId: true, implementId: true, reportDate: true } }),
      this.db.fleetVehicleDayReport.findMany({ where, select: { id: true, vehicleId: true, implementId: true, reportDate: true } }),
    ]);
    const pendingByAsset = new Map<string, { id: number; date: string; kind: string }[]>();
    for (const row of [...work.map(entry => ({ ...entry, kind: 'WORK' })), ...activity.map(entry => ({ ...entry, kind: 'ACTIVITY' }))]) {
      const key = row.vehicleId != null ? `VEHICLE:${row.vehicleId}` : `IMPLEMENT:${row.implementId}`;
      const list = pendingByAsset.get(key) ?? [];
      list.push({ id: row.id, date: row.reportDate.toISOString().slice(0, 10), kind: row.kind });
      pendingByAsset.set(key, list);
    }
    return assets.map(asset => {
      const current = asset.fleetTransfers.find(row => row.workflowVersion === 1 && row.requestedDate <= at && (!row.effectiveTo || row.effectiveTo > at));
      const state = current?.toUnitId === asset.managementUnitId ? 'READY'
        : asset.fleetTransfers.length || asset.managementUnit?.status !== 'ACTIVE' || asset.managementUnit?.complexCode !== asset.complexCode ? 'REVIEW' : 'ISSUABLE';
      return { id: asset.id, code: asset.code, name: asset.name, assetType: asset.assetType, complexCode: asset.complexCode,
        managementUnitId: asset.managementUnitId, unitName: asset.managementUnit?.name, state, loans: asset.fleetBorrowings,
        pending: pendingByAsset.get(`${asset.assetType}:${asset.id}`) ?? [] };
    }).sort((a, b) => a.complexCode.localeCompare(b.complexCode) || a.code.localeCompare(b.code));
  }

  private assertBaselineAdmin(actor: OperationalActor) {
    if (actor.role !== 'SUPER_ADMIN') throw new ForbiddenException('Chỉ Admin được cấp biên bản mặc định.');
  }

  async issueBaselines(assets: AllocationBaselineDto['assets'], actor: OperationalActor) {
    this.assertBaselineAdmin(actor);
    return this.db.$transaction(async tx => {
      const person = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: { fullName: true, username: true } });
      const records: FleetTransfer[] = [];
      const regions = await tx.catalogItem.findMany({ where: { type: 'REGION' } });
      for (const { assetType, assetId } of [...assets].sort((a, b) => a.assetType.localeCompare(b.assetType) || a.assetId - b.assetId)) {
        await lockBorrowingAsset(tx, assetType, assetId);
        const asset = assetType === 'VEHICLE' ? await tx.vehicle.findUnique({ where: { id: assetId } }) : await tx.agriculturalImplement.findUnique({ where: { id: assetId } });
        if (!asset?.managementUnitId || asset.status === 'TAM_DUNG' || isLiquidatedAssignedUnit(asset.assignedUnitCode)) throw new BadRequestException('Chỉ cấp biên bản mặc định cho hồ sơ còn sử dụng và đã liên kết đơn vị.');
        const complexCode = 'complexCode' in asset ? asset.complexCode : asset.unit;
        const target = await tx.driverManagementUnit.findUnique({ where: { id: asset.managementUnitId }, include: { parent: true } });
        if (!target || target.status !== 'ACTIVE' || target.complexCode !== complexCode) throw new BadRequestException('Đơn vị hiện tại chưa hợp lệ. Cần đối chiếu hồ sơ.');
        const current = await effectiveAllocation(tx, assetType, assetId, today());
        if (current) {
          if (current.toUnitId !== target.id) throw new ConflictException('Biên bản hiệu lực và đơn vị hiện tại khác nhau.');
          records.push(current);
          continue;
        }
        const previous = await tx.fleetTransfer.findFirst({ where: { ...borrowingAssetWhere(assetType, assetId), stage: 'COMPLETED' }, select: { id: true } });
        if (previous) throw new ConflictException('Xe có lịch sử bàn giao cần đối chiếu trước khi cấp biên bản mặc định.');
        const region = resolveTransferRegion(regions, target);
        const note = 'Biên bản mặc định do Admin cấp từ đơn vị sử dụng hiện tại';
        const record = await tx.fleetTransfer.create({ data: {
          ...borrowingAssetWhere(assetType, assetId), workflowVersion: 1, kind: ADMIN_ALLOCATION_BASELINE, stage: 'COMPLETED', complexCode,
          assetCode: asset.code, assetName: asset.name, toUnitId: target.id, toUnitCode: target.code, toUnitName: target.name,
          requestedDate: today(), receiverPerson: '', reason: note, createdById: actor.id,
          workflow: { version: 0, purpose: '', proposedUnitId: null, baseline: { issuedAt: new Date().toISOString(), issuedBy: actor.id, source: 'CURRENT_UNIT' } },
          sourceSnapshot: { managementUnitId: target.id, assignedUnitCode: asset.assignedUnitCode, allocationDate: 'allocationDate' in asset ? asset.allocationDate?.toISOString() || null : null, toRegion: region },
          events: [{ ...this.event(actor, 'issue_baseline', note), actorName: person.fullName, actorUsername: person.username }],
        } });
        await this.audit(tx, actor, record.id, 'ALLOCATION_ISSUE_BASELINE', {}, { toUnitId: target.id, basis: 'CURRENT_UNIT' });
        records.push(record);
      }
      return records;
    }, { timeout: 45000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  direct(dto: DirectAllocationDto, actor: OperationalActor, files?: Express.Multer.File[]) {
    if (!this.canDirect(actor)) throw new ForbiddenException('Chưa có quyền lập phiếu theo chỉ đạo TGĐ.');
    if (!dto.decisionBy.trim() || !dto.decisionRef.trim() || !dto.decisionNote.trim() || allocationDay(dto.decisionDate) > today()) {
      throw new BadRequestException('Nhập đủ người, ngày và căn cứ quyết định hợp lệ.');
    }
    requireFleetFiles(files, dto.documentUrls);
    return this.createAllocation(dto, actor, files, dto);
  }

  async propose(dto: ProposeAllocationDto, actor: OperationalActor, files?: Express.Multer.File[]) {
    if (!can(actor, 'allocation', 'create')) throw new ForbiddenException('Chưa có quyền chuẩn bị hồ sơ giao nhận.');
    return this.createAllocation(dto, actor, files);
  }

  private async createAllocation(dto: ProposeAllocationDto, actor: OperationalActor, files?: Express.Multer.File[], direct?: DirectAllocationDto) {
    if (!dto.reason.trim() || !dto.purpose.trim()) throw new BadRequestException('Nhập căn cứ và mục đích bàn giao.');
    if (new Set(dto.assets.map(a => `${a.assetType}:${a.assetId}`)).size !== dto.assets.length) throw new BadRequestException('Trùng tài sản.');
    if (files?.length || dto.documentUrls?.length) requireFleetFiles(files, dto.documentUrls);
    return this.db.$transaction(async tx => {
      const purposeJobIds = [...new Set(dto.purposeJobIds || [])];
      if (purposeJobIds.length && await tx.catalogItem.count({ where: { id: { in: purposeJobIds }, type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', deletedUser: null, metadataJson: { path: '$.usage', equals: 'WORK' } } }) !== purposeJobIds.length) throw new BadRequestException('Công việc trong mục đích bàn giao phải đang hoạt động.');
      const docs = files?.length || dto.documentUrls?.length ? await saveFleetDocuments(tx, files, actor.id, undefined, dto.documentUrls) : [];
      const author = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: { fullName: true, username: true } });
      const records: FleetTransfer[] = [];
      for (const item of [...dto.assets].sort((a, b) => a.assetType.localeCompare(b.assetType) || a.assetId - b.assetId)) {
        await lockBorrowingAsset(tx, item.assetType, item.assetId);
        const asset = item.assetType === 'VEHICLE' ? await tx.vehicle.findUnique({ where: { id: item.assetId } }) : await tx.agriculturalImplement.findUnique({ where: { id: item.assetId } });
        if (!asset || isLiquidatedAssignedUnit(asset.assignedUnitCode)) throw new BadRequestException('Tài sản không tồn tại hoặc đã loại biên.');
        const complex = 'complexCode' in asset ? asset.complexCode : asset.unit;
        await assertAllocationComplex(tx, actor, complex);
        const initial = !asset.managementUnitId && (!asset.assignedUnitCode?.trim() || asset.assignedUnitCode === 'Chưa phân bổ');
        if (!initial && !asset.managementUnitId) throw new BadRequestException('Hồ sơ cũ chưa liên kết đơn vị sử dụng. Cần đối chiếu đơn vị trước khi lập phiếu.');
        const kind = initial ? 'INITIAL_ALLOCATION' : dto.toUnitId ? 'TRANSFER' : 'RECALL';
        if (dto.kind && dto.kind !== kind) throw new BadRequestException('Nghiệp vụ không khớp đơn vị đi/đến.');
        const target = kind === 'RECALL' ? null : await tx.driverManagementUnit.findUnique({ where: { id: dto.toUnitId || 0 } });
        if (kind !== 'RECALL' && (!target || target.status !== 'ACTIVE' || target.level !== 'TEAM' || target.complexCode !== complex || target.id === asset.managementUnitId)) throw new BadRequestException('Chọn XN nhận khác XN hiện tại trong cùng KLH.');
        const where = borrowingAssetWhere(item.assetType, item.assetId);
        if (!initial) {
          const sourceBasis = await effectiveAllocation(tx, item.assetType, item.assetId, today());
          if (sourceBasis?.toUnitId !== asset.managementUnitId) throw new ConflictException('Xe chưa có biên bản hiệu lực đúng đơn vị. Admin cần cấp biên bản mặc định hoặc đối chiếu hồ sơ.');
        }
        if (await tx.fleetBorrowing.findFirst({ where: { ...where, stage: { notIn: ['COMPLETED', 'REJECTED'] } } })) throw new ConflictException('Xe còn phiếu mượn mở.');
        await this.assertNoActiveWork(tx, item.assetType, item.assetId);
        if (await tx.fleetTransfer.findFirst({ where: { ...where, stage: { notIn: ['COMPLETED', 'RETURNED'] } } })) throw new ConflictException('Xe có hồ sơ giao nhận đang xử lý.');
        if (dto.requestId) {
          const request = await assertVehicleRequestLink(tx, dto.requestId, kind, target?.id || null, asset.vehicleTypeId, 1);
          await assertVehicleRequestWorkWindow(tx, item.assetType, item.assetId, vehicleRequestWorkWindow(request));
        }
        const source = asset.managementUnitId ? await tx.driverManagementUnit.findUnique({ where: { id: asset.managementUnitId }, include: { parent: true } }) : null;
        const regions = await tx.catalogItem.findMany({ where: { type: 'REGION' } });
        if (records.length && (records[0].fromUnitId !== asset.managementUnitId || records[0].complexCode !== complex)) throw new BadRequestException('Một lô phải cùng bên giao và KLH.');
        const row = await tx.fleetTransfer.create({ data: { ...where, workflowVersion: 1, kind, stage: direct ? 'DECIDED' : 'PROPOSED', complexCode: complex, assetCode: asset.code, assetName: asset.name, fromUnitId: asset.managementUnitId, fromUnitCode: source?.code, fromUnitName: source?.name || 'Chưa phân bổ', toUnitId: target?.id, toUnitName: target?.name || 'Chưa phân bổ', toUnitCode: target?.code || 'UNASSIGNED', requestedDate: allocationDay(dto.requestedDate), reason: dto.reason.trim(), receiverPerson: '', destination: dto.destination, createdById: actor.id, requestId: dto.requestId, workflow: { version: 0, purpose: dto.purpose.trim(), purposeJobIds, plannedDate: dto.requestedDate, proposedUnitId: direct ? null : target?.id || null, ...(direct ? { decision: { result: 'DIRECT', by: direct.decisionBy.trim(), date: direct.decisionDate, reference: direct.decisionRef.trim(), note: direct.decisionNote.trim(), adjusted: false, recordedBy: { ...author, id: actor.id }, recordedByGroupCode: actor.permissionGroup?.code || null } } : {}) }, sourceSnapshot: { fromRegion: source ? resolveTransferRegion(regions, source) : null, toRegion: target ? resolveTransferRegion(regions, target) : null, managementUnitId: asset.managementUnitId, assignedUnitCode: asset.assignedUnitCode, allocationDate: 'allocationDate' in asset ? asset.allocationDate?.toISOString() || null : null }, events: [{ ...this.event(actor, direct ? 'direct_decision' : 'propose', direct?.decisionNote ?? dto.reason), actorName: author.fullName, actorUsername: author.username, actorGroupCode: actor.permissionGroup?.code || null }], documents: { connect: docs } } });
        await this.audit(tx, actor, row.id, direct ? 'ALLOCATION_DIRECT_DECISION' : 'PROPOSE_ALLOCATION', {}, { kind: row.kind, toUnitId: row.toUnitId, ...(direct ? { workflow: row.workflow } : {}) });
        records.push(row);
        await notifyAllocation(tx, row, direct ? 'DECIDED' : 'PROPOSED');
      }
      return records;
    }, { timeout: 20000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }
  async advance(id: number, dto: AllocationActionDto, actor: OperationalActor, files?: Express.Multer.File[]) {
    const scope = await this.scope(actor);
    if (!dto.note.trim()) throw new BadRequestException('Nhập nội dung thao tác.');
    if (files?.length || dto.documentUrls?.length) requireFleetFiles(files, dto.documentUrls);
    return this.db.$transaction(async tx => {
      // Lock the asset first, consistently with creation and other resource operations.
      const reference = await tx.fleetTransfer.findUnique({ where: { id } });
      if (!reference || reference.workflowVersion !== 1) throw new NotFoundException('Không tìm thấy hồ sơ UC10–14.');
      const type = reference.vehicleId ? 'VEHICLE' : 'IMPLEMENT';
      const assetId = reference.vehicleId || reference.implementId!;
      await lockBorrowingAsset(tx, type, assetId);
      const row = await tx.fleetTransfer.findUniqueOrThrow({ where: { id }, include: { documents: { select: { id: true } } } });
      if (!workflowActions(row, actor, scope.ids, scope.broad).includes(dto.action)) throw new ForbiddenException('Không có quyền/bước giao nhận cho đơn vị này.');
      const workflow = structuredClone(row.workflow) as AllocationWorkflow;
      if (workflow.version !== dto.expectedVersion) throw new ConflictException('Hồ sơ đã thay đổi. Hãy mở lại trước khi thao tác.');
      const data: Prisma.FleetTransferUncheckedUpdateInput = {};
      let stage = row.stage;
      if (dto.action === 'review') stage = 'REVIEWED';
      if (dto.action === 'return') stage = 'RETURNED';
      if (dto.action === 'decision') {
        if (!dto.decision || !dto.decisionBy?.trim() || !dto.decisionDate || !dto.decisionRef?.trim()) throw new BadRequestException('Nhập kết quả, người/ngày quyết định và căn cứ văn bản/chỉ đạo.');
        if (allocationDay(dto.decisionDate) > today()) throw new BadRequestException('Ngày quyết định không được ở tương lai.');
        const targetId = row.kind === 'RECALL' ? null : dto.toUnitId || row.toUnitId;
        const changed = targetId !== workflow.proposedUnitId;
        if (dto.decision === 'DIRECT') throw new BadRequestException('Dùng Lập phiếu theo chỉ đạo TGĐ để ghi nhận chỉ đạo trực tiếp.');
        if (changed !== (dto.decision === 'ADJUSTED') && dto.decision !== 'REJECTED') throw new BadRequestException('Đơn vị khác đề xuất phải ghi Điều chỉnh theo chỉ đạo.');
        if (row.kind !== 'RECALL') {
          const target = await tx.driverManagementUnit.findUnique({ where: { id: targetId || 0 } });
          if (!target || target.status !== 'ACTIVE' || target.level !== 'TEAM' || target.complexCode !== row.complexCode || target.id === row.fromUnitId) throw new BadRequestException('XN quyết định không hợp lệ.');
          if (row.requestId && target.id !== row.toUnitId) throw new BadRequestException('Phiếu liên kết nhu cầu phải giữ XN yêu cầu; xử lý lại phương án trước khi đổi XN.');
          Object.assign(data, { toUnitId: target.id, toUnitName: target.name, toUnitCode: target.code });
        }
        if (dto.decision === 'ADJUSTED') {
          if (!dto.decidedPurpose?.trim() || dto.decidedJobIds === undefined) throw new BadRequestException('Nhập mục đích và xác nhận công việc được phép tại XN nhận mới.');
          const jobs = [...new Set(dto.decidedJobIds)];
          const assetType = type === 'VEHICLE'
            ? await tx.vehicle.findUnique({ where: { id: assetId }, select: { vehicleTypeId: true } })
            : await tx.agriculturalImplement.findUnique({ where: { id: assetId }, select: { vehicleTypeId: true } });
          if (jobs.length && (!assetType?.vehicleTypeId || !await tx.vehicleType.findFirst({ where: { id: assetType.vehicleTypeId, AND: jobs.map(id => ({ allowedWorkItems: { some: { id } } })) }, select: { id: true } }))) throw new BadRequestException('Công việc đã chọn không phù hợp công năng loại xe.');
          if (jobs.length && await tx.catalogItem.count({ where: { id: { in: jobs }, type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', deletedUser: null, metadataJson: { path: '$.usage', equals: 'WORK' } } }) !== jobs.length) throw new BadRequestException('Công việc trong mục đích bàn giao phải đang hoạt động.');
          workflow.proposedPurpose ??= workflow.purpose;
          workflow.proposedJobIds ??= workflow.purposeJobIds || [];
          workflow.purpose = dto.decidedPurpose.trim();
          workflow.purposeJobIds = jobs;
        }
        const recorder = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: { id: true, username: true, fullName: true } });
        workflow.decision = { result: dto.decision, by: dto.decisionBy.trim(), date: dto.decisionDate, reference: dto.decisionRef.trim(), note: dto.note, adjusted: changed, recordedBy: recorder, recordedByGroupCode: actor.permissionGroup?.code || null, recordedForGroupCode: actor.permissionGroup?.code === 'A03' ? 'A02' : null };
        stage = dto.decision === 'REJECTED' ? 'RETURNED' : 'DECIDED';
      }
      if (dto.action === 'prepare_handover') {
        const needsHandoverProof = !row.documents.length || workflow.decision?.result === 'DIRECT' && !workflow.condition;
        if (needsHandoverProof && !files?.length && !dto.documentUrls?.length) throw new BadRequestException('Bắt buộc đính kèm biên bản bàn giao/thu hồi.');
        if (!dto.handoverRef?.trim() || !dto.handoverDate || !dto.handoverPerson?.trim() || !dto.receiverPerson?.trim() || !dto.condition?.trim() || !dto.meterType || !Number.isFinite(dto.meter) || !Number.isFinite(dto.fuel) || !dto.accessories?.trim()) throw new BadRequestException('Nhập đủ số biên bản, ngày giao, người giao/nhận, tình trạng, đồng hồ, nhiên liệu và phụ kiện (ghi Không có nếu không có).');
        workflow.condition = { reference: dto.handoverRef.trim(), description: dto.condition, meterType: dto.meterType, meter: dto.meter!, fuel: dto.fuel!, accessories: dto.accessories };
        Object.assign(data, { requestedDate: allocationDay(dto.handoverDate), handoverPerson: dto.handoverPerson.trim(), receiverPerson: dto.receiverPerson.trim() });
        stage = row.kind === 'INITIAL_ALLOCATION' ? 'HANDED_OVER' : 'READY_TO_HANDOVER';
      }
      if (dto.action === 'handover') stage = 'HANDED_OVER';
      if (dto.action === 'discrepancy') stage = 'DISCREPANCY';
      if (dto.action === 'resolve') stage = 'DECIDED';
      if (dto.action === 'receive') {
        if (row.requestedDate > today()) throw new BadRequestException('Chỉ xác nhận nhận từ ngày bàn giao thực tế, không nhận trước ngày hiệu lực.');
        const asset = type === 'VEHICLE' ? await tx.vehicle.findUniqueOrThrow({ where: { id: assetId } }) : await tx.agriculturalImplement.findUniqueOrThrow({ where: { id: assetId } });
        const original = row.sourceSnapshot as { managementUnitId: number | null; assignedUnitCode: string | null };
        if (asset.managementUnitId !== original.managementUnitId || asset.assignedUnitCode !== original.assignedUnitCode || isLiquidatedAssignedUnit(asset.assignedUnitCode)) throw new ConflictException('Đơn vị hoặc tình trạng xe đã đổi, cần lập lại hồ sơ.');
        const where = borrowingAssetWhere(type, assetId);
        if (row.kind !== 'INITIAL_ALLOCATION') {
          const basis = await effectiveAllocation(tx, type, assetId, row.requestedDate);
          if (basis?.toUnitId !== row.fromUnitId) throw new ConflictException('Biên bản nguồn không hiệu lực tại ngày giao nhận.');
        }
        if (await tx.fleetBorrowing.findFirst({ where: { ...where, stage: { notIn: ['COMPLETED', 'REJECTED'] } } })) throw new ConflictException('Xe còn phiếu mượn mở.');
        if (await tx.fleetDailyReport.findFirst({ where: { ...where, reportDate: { gte: row.requestedDate }, ...(row.toUnitId ? { managementUnitId: { not: row.toUnitId } } : {}) } })) throw new ConflictException('Có nhật ký từ ngày hiệu lực tại đơn vị khác; xử lý nhật ký trước khi chốt hồi tố.');
        await this.assertNoActiveWork(tx, type, assetId);
        const withdrawnAssignments = await withdrawFleetWork(tx, type, assetId, row.requestedDate, actor.id, row.id);
        workflow.withdrawnAssignmentIds = withdrawnAssignments;
        const previous = await tx.fleetTransfer.findFirst({ where: { ...where, stage: 'COMPLETED' }, orderBy: [{ requestedDate: 'desc' }, { id: 'desc' }] });
        if (previous && previous.requestedDate > row.requestedDate) throw new ConflictException('Ngày hiệu lực phải sau lần giao nhận gần nhất.');
        if (type === 'VEHICLE' && await tx.agriculturalImplement.count({ where: { currentVehicleId: assetId } }) || type === 'IMPLEMENT' && 'currentVehicleId' in asset && asset.currentVehicleId) throw new ConflictException('Tháo nông cụ đang gắn trước khi chốt thay đổi đơn vị.');
        const target = row.toUnitId ? await tx.driverManagementUnit.findUnique({ where: { id: row.toUnitId }, include: { mainDepot: true, responsibleEmployee: true, parent: true } }) : null;
        if (row.kind !== 'RECALL' && (!target || target.status !== 'ACTIVE')) throw new BadRequestException('XN nhận đã ngưng hoạt động.');
        const common = { managementUnitId: target?.id || null, assignedUnitCode: target?.code || null, managerName: target?.responsibleEmployee?.fullName || null, managerPhone: target?.responsibleEmployee?.phone || null };
        const regions = await tx.catalogItem.findMany({ where: { type: 'REGION' } });
        const toRegion = target ? resolveTransferRegion(regions, target) : null;
        data.sourceSnapshot = { ...row.sourceSnapshot as Prisma.JsonObject, toRegion };
        if (type === 'VEHICLE') await tx.vehicle.update({ where: { id: assetId }, data: { ...common, ...(row.kind === 'RECALL' && ['HOAT_DONG', 'CHO_PHAN_CONG'].includes(asset.status) ? { status: 'CHO_PHAN_CONG' as const } : {}), regionCode: toRegion?.vehicleRegionCode || null, allocationDate: row.kind === 'RECALL' ? null : row.requestedDate, homeDepotId: target?.mainDepotId || null, currentLocationName: row.destination || target?.mainDepot?.name || null } });
        else await tx.agriculturalImplement.update({ where: { id: assetId }, data: { ...common, gatheringLocation: row.destination || target?.mainDepot?.name || null } });
        if (previous) await tx.fleetTransfer.update({ where: { id: previous.id }, data: { effectiveTo: row.requestedDate } });
        workflow.receipt = { ...(workflow.condition || {}), confirmedMatch: true, note: dto.note, actorId: actor.id };
        Object.assign(data, { receivedAt: new Date() }); stage = 'COMPLETED';
      }
      const docs = files?.length || dto.documentUrls?.length ? await saveFleetDocuments(tx, files, actor.id, dto.note, dto.documentUrls) : [];
      const person = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: { fullName: true, username: true } });
      const updated = await tx.fleetTransfer.update({ where: { id }, data: { ...data, stage, workflow: { ...workflow, version: workflow.version + 1 }, events: [...row.events as Prisma.JsonArray, { ...this.event(actor, dto.action, dto.note), actorName: person.fullName, actorUsername: person.username, actorGroupCode: actor.permissionGroup?.code || null }], documents: { connect: docs } } });
      await this.audit(tx, actor, id, `ALLOCATION_${dto.action.toUpperCase()}`, { stage: row.stage, workflow: row.workflow }, { stage, workflow: updated.workflow });
      if (stage === 'COMPLETED') await fulfillVehicleRequest(tx, row.requestId);
      if (stage === 'COMPLETED' || ['prepare_handover', 'discrepancy'].includes(dto.action)) await notifyAllocation(tx, updated, stage === 'COMPLETED' ? stage : dto.action);
      return updated;
    }, { timeout: 20000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }
  async createRequest(dto: CreateVehicleRequestDto, actor: OperationalActor, files?: Express.Multer.File[]) {
    if (!can(actor, 'vehicleRequests', 'create')) throw new ForbiddenException('Chưa có quyền gửi nhu cầu bổ sung xe.');
    if (new Date(dto.endAt) < new Date(dto.startAt) || !dto.purpose.trim() || !dto.reason.trim()) throw new BadRequestException('Kiểm tra thời gian, công việc và lý do.');
    if (files?.length || dto.documentUrls?.length) requireFleetFiles(files, dto.documentUrls);
    return this.db.$transaction(async tx => {
      const unit = await assertManagementUnitAccess(tx, actor, dto.managementUnitId);
      if (unit.level !== 'TEAM' || unit.unitType !== 'XI_NGHIEP') throw new BadRequestException('Chọn XN yêu cầu đang hoạt động.');
      if (!await tx.vehicleType.findFirst({ where: { id: dto.vehicleTypeId, active: true } })) throw new BadRequestException('Chọn loại xe đang hoạt động.');
      const documents = files?.length || dto.documentUrls?.length ? await saveFleetDocuments(tx, files, actor.id, undefined, dto.documentUrls) : [];
      const author = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: { fullName: true, username: true } });
      const { documentUrls, ...requestData } = dto;
      return tx.fleetVehicleRequest.create({ data: { ...requestData, startAt: new Date(dto.startAt), endAt: new Date(dto.endAt), createdById: actor.id, documents: { connect: documents }, events: [{ ...this.event(actor, 'submit', dto.reason), actorName: author.fullName, actorUsername: author.username, actorGroupCode: actor.permissionGroup?.code || null }] } });
    });
  }
  async planRequest(id: number, dto: PlanVehicleRequestDto, actor: OperationalActor) {
    const statusAction = ['mark_seen', 'consider'].includes(dto.action);
    if (!can(actor, 'vehicleRequests', statusAction ? 'confirm' : dto.action === 'decide' ? 'approve' : 'edit')) throw new ForbiddenException('Chưa được cấp thao tác xử lý nhu cầu.');
    if (!dto.note.trim()) throw new BadRequestException('Nhập căn cứ phương án.');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM fleet_vehicle_requests WHERE id = ${id} FOR UPDATE`;
      const row = await tx.fleetVehicleRequest.findUnique({ where: { id }, include: { managementUnit: true } });
      if (!row) throw new NotFoundException('Không có yêu cầu.');
      if (statusAction) await assertManagementUnitAccess(tx, actor, row.managementUnitId);
      else await assertAllocationComplex(tx, actor, row.managementUnit.complexCode);
      if (row.updatedAt.toISOString() !== dto.expectedUpdatedAt) throw new ConflictException('Yêu cầu đã đổi. Hãy tải lại.');
      const author = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: { fullName: true, username: true } });
      if (statusAction) {
        const permitted = dto.action === 'mark_seen' ? ['SUBMITTED'] : ['SUBMITTED', 'SEEN'];
        if (!permitted.includes(row.stage)) throw new ConflictException('Yêu cầu đã chuyển bước; tải lại trước khi xử lý.');
        return tx.fleetVehicleRequest.update({ where: { id }, data: { stage: dto.action === 'mark_seen' ? 'SEEN' : 'CONSIDERING', events: [...row.events as Prisma.JsonArray, { ...this.event(actor, dto.action, dto.note), actorName: author.fullName, actorUsername: author.username, actorGroupCode: actor.permissionGroup?.code || null, fromStage: row.stage }] } });
      }
      if (!dto.plan) throw new BadRequestException('Chọn phương án xử lý nhu cầu.');
      if (!(dto.action === 'reopen' ? ['UNMET'] : ['SUBMITTED', 'SEEN', 'CONSIDERING', 'PROPOSED']).includes(row.stage)) throw new ConflictException('Phương án đã chốt; không sửa đè.');
      const stage = dto.action === 'reopen' ? 'SUBMITTED' : dto.action === 'propose' ? 'PROPOSED' : dto.plan === 'UNMET' ? 'UNMET' : 'APPROVED';
      return tx.fleetVehicleRequest.update({ where: { id }, data: { stage, plan: dto.action === 'reopen' ? null : dto.plan, ...(dto.action === 'propose' ? { proposal: dto.note } : { decisionNote: dto.note }), events: [...row.events as Prisma.JsonArray, { ...this.event(actor, dto.action, dto.note), actorName: author.fullName, actorUsername: author.username, actorGroupCode: actor.permissionGroup?.code || null, fromStage: row.stage }] } });
    });
  }
  async requestDocument(id: number, documentId: number, actor: OperationalActor) {
    const row = await this.db.fleetVehicleRequest.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Không có yêu cầu.');
    await assertManagementUnitAccess(this.db, actor, row.managementUnitId);
    const file = await this.db.fleetDocument.findFirst({ where: { id: documentId, requests: { some: { id } } }, select: fleetDocumentContent });
    if (!file) throw new NotFoundException('Không tìm thấy minh chứng của yêu cầu.');
    return assembleFleetDocument(file);
  }
}
