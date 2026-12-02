import { allocationPermission, assertAllocationComplex } from './allocation-access';
import { assertVehicleRequestLink, assertVehicleRequestWorkWindow, fulfillVehicleRequest } from './vehicle-request-links';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { Application, FleetBorrowing, OperationalEntityType, Prisma, Role, Unit } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { permits } from '../permissions/permission-catalog';
import { assertBorrowingCondition, borrowingActionPermission, borrowingWorkflow, type BorrowingAdjustment } from './borrowing-workflow';
import { borrowingAssetWhere, lockBorrowingAsset, PHYSICAL_BORROWING_STAGES, RESERVED_BORROWING_STAGES } from '../common/utils/fleet-borrowing';
import { isLiquidatedAssignedUnit } from '../common/utils/vehicle-lifecycle';
import { AdvanceFleetBorrowingDto, BorrowingAction, CreateFleetBorrowingDto, FleetBorrowingFilterDto } from './dto/fleet-borrowing.dto';
import { assembleFleetDocument, fleetDocumentContent, fleetDocumentMetadata, requireFleetFiles, saveFleetDocuments } from './fleet-documents';
import { workAssetWhere } from '../fleet-work/fleet-work-assets';
import { canReadLinkedFleetProfile } from './fleet-profile-history-access';

const transitions: Record<string, { from: string; to: string; side: 'LENDER' | 'BORROWER' | 'CG' }> = {
  lender_approve: { from: 'PENDING_LENDER', to: 'PENDING_CG', side: 'LENDER' },
  cg_approve: { from: 'PENDING_CG', to: 'PENDING_HANDOVER', side: 'CG' },
  handover: { from: 'PENDING_HANDOVER', to: 'HANDED_OVER', side: 'LENDER' },
  receive: { from: 'HANDED_OVER', to: 'BORROWED', side: 'BORROWER' },
  request_return: { from: 'BORROWED', to: 'RETURN_REQUESTED', side: 'BORROWER' },
  receive_return: { from: 'RETURN_REQUESTED', to: 'COMPLETED', side: 'LENDER' },
  complete: { from: 'PENDING_CLOSE', to: 'COMPLETED', side: 'LENDER' },
};
const borrowingPendingLabels: Record<string, string> = {
  PENDING_LENDER: 'Chờ bên cho mượn duyệt', PENDING_CG: 'Chờ Ban Cơ giới duyệt', PENDING_HANDOVER: 'Chờ bàn giao',
  HANDED_OVER: 'Chờ xác nhận nhận xe', BORROWED: 'Chờ duyệt gia hạn', RETURN_REQUESTED: 'Chờ xác nhận trả', PENDING_CLOSE: 'Chờ đóng phiếu',
};
const includeEvents = { events: { orderBy: { id: 'asc' as const } }, documents: fleetDocumentMetadata };

@Injectable()
export class FleetBorrowingsService {
  constructor(private readonly prisma: PrismaService) {}

  private assertRole(actor: OperationalActor) {
    if (!new Set<Role>([Role.SUPER_ADMIN, Role.FARM_MANAGER, Role.DISPATCHER]).has(actor.role)) throw new ForbiddenException('Không có quyền quản lý mượn Xe/MMTB.');
  }
  private isCg(actor: OperationalActor) { return allocationPermission(actor, 'borrowing', 'approve') && actor.permissionGroup?.code !== 'A04'; }
  private async scope(actor: OperationalActor) {
    this.assertRole(actor);
    const ids = actor.role === Role.SUPER_ADMIN ? null : await scopedManagementUnitIds(this.prisma, actor);
    // Dispatcher is not an implicit administrator of borrowing records.
    if (ids === null && actor.role !== Role.SUPER_ADMIN) {
      const units = await this.prisma.driverManagementUnit.findMany({ where: { complexCode: actor.unit, status: 'ACTIVE' }, select: { id: true } });
      return units.map(row => row.id);
    }
    return ids;
  }
  async historyScope(actor: OperationalActor): Promise<Prisma.FleetBorrowingWhereInput> {
    const ids = await this.scope(actor);
    return ids === null ? {} : { OR: [{ fromUnitId: { in: ids } }, { toUnitId: { in: ids } }] };
  }
  private actions(row: FleetBorrowing, actor: OperationalActor, ids: number[] | null): BorrowingAction[] {
    if (actor.role !== Role.SUPER_ADMIN && actor.role !== Role.FARM_MANAGER) return [];
    const owns = (side: 'LENDER' | 'BORROWER' | 'CG') => side === 'CG' ? this.isCg(actor) : !this.isCg(actor) && (ids === null || ids.includes(side === 'LENDER' ? row.fromUnitId : row.toUnitId));
    const actions = Object.entries(transitions).filter(([, t]) => row.stage === t.from && owns(t.side)).map(([key]) => key as BorrowingAction);
    if (row.stage === 'PENDING_LENDER' && owns('LENDER') || row.stage === 'PENDING_CG' && owns('CG')) actions.push('reject');
    const workflow = borrowingWorkflow(row);
    if (row.stage === 'PENDING_CG') {
      const proposal = workflow.adjustments?.at(-1);
      const canAdjust = owns('CG') && (actor.role === Role.SUPER_ADMIN || actor.permissionGroup?.code === 'A02');
      if (canAdjust) actions.push('propose_adjustment');
      if (proposal && !proposal.outcome) {
        if (!canAdjust || !proposal.lender || !proposal.borrower) {
          const index = actions.indexOf('cg_approve');
          if (index !== -1) actions.splice(index, 1);
        }
        if (owns('LENDER') && !proposal.lender && proposal.borrower !== actor.id) actions.push('confirm_adjustment_lender', 'decline_adjustment_lender');
        if (owns('BORROWER') && !proposal.borrower && proposal.lender !== actor.id) actions.push('confirm_adjustment_borrower', 'decline_adjustment_borrower');
      }
    }
    const pendingExtension = workflow.extension && !workflow.extension.decidedAt && !workflow.extension.cancelledAt;
    if (row.stage === 'BORROWED') {
      if (owns('BORROWER') && !pendingExtension && row.endAt > new Date()) actions.push('request_extension');
      if (owns('CG') && pendingExtension) actions.push('approve_extension', 'reject_extension');
    }
    if (row.stage === 'RETURN_REQUESTED') {
      if (owns('LENDER')) actions.push('report_discrepancy');
      if (workflow.discrepancy && !workflow.discrepancy.resolvedAt) {
        const receipt = actions.indexOf('receive_return'); if (receipt >= 0) actions.splice(receipt, 1);
        if (owns('BORROWER')) actions.push('explain_discrepancy');
        if (owns('CG') && workflow.discrepancy.explanation) actions.push('resolve_discrepancy');
      }
    }
    return actions.filter(action => !actor.permissionGroupId || !!actor.permissionGroup?.isActive && permits(actor.permissionGroup.permissions, 'borrowing', borrowingActionPermission(action)));
  }
  private decorate<T extends FleetBorrowing>(row: T, actor: OperationalActor, ids: number[] | null) {
    return { ...row, allowedActions: this.actions(row, actor, ids), overdue: PHYSICAL_BORROWING_STAGES.includes(row.stage) && row.endAt < new Date() };
  }
  async reminders(actor: OperationalActor, complexCode?: string) {
    const ids = await this.scope(actor);
    const now = new Date();
    const dueBefore = new Date(now.getTime() + 86400000);
    const rows = await this.prisma.fleetBorrowing.findMany({
      where: {
        AND: [
          { OR: [{ stage: { in: Object.keys(borrowingPendingLabels) } }, { stage: { in: PHYSICAL_BORROWING_STAGES }, endAt: { lte: dueBefore } }] },
          ...(ids === null ? [] : [{ OR: [{ fromUnitId: { in: ids } }, { toUnitId: { in: ids } }] }]),
        ],
        ...(complexCode && complexCode !== 'ALL' ? { complexCode } : {}),
      },
      orderBy: { endAt: 'asc' },
    });
    return { items: rows.flatMap(row => {
      const due = PHYSICAL_BORROWING_STAGES.includes(row.stage) && row.endAt <= dueBefore;
      const actions = this.actions(row, actor, ids);
      const pending = row.stage === 'BORROWED' ? actions.includes('approve_extension') : actions.length > 0;
      if (!due && !pending) return [];
      const label = due ? (row.endAt <= now ? 'Quá hạn trả' : 'Sắp đến hạn trả (24 giờ)') : borrowingPendingLabels[row.stage];
      return [{ id: `BORROWING:${row.id}:${row.endAt.toISOString()}:${due ? row.endAt <= now ? 'OVERDUE' : 'DUE' : row.stage}`,
        sourceType: 'FLEET_BORROWING_REMINDER', sourceId: String(row.id), category: 'SYSTEM', severity: due ? 'WARNING' : 'INFO',
        title: `${label} · ${row.assetCode}`, message: `${row.code} · ${row.fromUnitName} → ${row.toUnitName}.${due ? ` Hạn trả: ${row.endAt.toLocaleString('vi-VN', { timeZone: 'Asia/Bangkok' })}.` : ''}`,
        unit: row.toUnitName, targetUrl: `/doi-xe/tiep-nhan?borrowingId=${row.id}`, createdAt: row.updatedAt.toISOString(), isRead: false }];
    }) };
  }
  async context(actor: OperationalActor, complexCode?: string) {
    const manageableUnitIds = await this.scope(actor);
    const ownUnits = manageableUnitIds === null ? [] : await this.prisma.driverManagementUnit.findMany({ where: { id: { in: manageableUnitIds } }, select: { complexCode: true } });
    const complexes = [...new Set(ownUnits.map(row => row.complexCode))];
    if (manageableUnitIds !== null && complexCode && complexCode !== 'ALL' && !complexes.includes(complexCode)) throw new ForbiddenException('Khu liên hợp nằm ngoài phạm vi được cấp.');
    const scope = complexCode && complexCode !== 'ALL' ? { complexCode } : manageableUnitIds === null ? {} : { complexCode: { in: complexes } };
    const units = await this.prisma.driverManagementUnit.findMany({ where: { ...scope, status: 'ACTIVE' }, include: { parent: true, mainDepot: true }, orderBy: { name: 'asc' } });
    const codes = [...new Set(units.map(row => row.complexCode))];
    const [vehicles, implementsList] = await Promise.all([
      this.prisma.vehicle.findMany({ where: { complexCode: { in: codes } }, select: { id: true, code: true, name: true, plate: true, complexCode: true, managementUnitId: true, assignedUnitCode: true, status: true, assetGroup: true, vehicleTypeId: true, regionCode: true, allocationDate: true, currentLocationName: true, managerName: true, managerPhone: true, conditionStatus: true, gpsImei: true, inspectionDate: true, inspectionExpiryDate: true, notes: true, transferHistory: true, createdAt: true, updatedAt: true, catalogAttributes: true, vehicleType: { select: { name: true, code: true, isAssignable: true } } }, orderBy: { code: 'asc' } }),
      this.prisma.agriculturalImplement.findMany({ where: { unit: { in: codes as Unit[] } }, select: { id: true, code: true, name: true, unit: true, managementUnitId: true, assignedUnitCode: true, status: true, assetGroup: true, vehicleTypeId: true, category: true, gatheringLocation: true, managerName: true, managerPhone: true, usageMode: true, sourceGroup: true, currentVehicle: { select: { code: true, name: true } }, createdAt: true, updatedAt: true, catalogAttributes: true }, orderBy: { code: 'asc' } }),
    ]);
    const resolveUnit = (id: number | null, code: string | null, complex: string) => units.find(unit => unit.id === id) ?? units.find(unit => unit.complexCode === complex && [unit.code, unit.name].includes(code || ''));
    const categories = await this.prisma.catalogItem.findMany({ where: { type: 'VEHICLE_CATEGORY' }, select: { code: true, name: true } });
    const assets = [
      ...vehicles.map(v => ({ ...v, key: `VEHICLE:${v.id}`, assetType: 'VEHICLE', typeName: v.vehicleType?.name || '', group: v.assetGroup || '', typeCode: v.vehicleType?.code || '', location: v.currentLocationName, technicalCondition: v.conditionStatus, isAssignable: v.vehicleType?.isAssignable !== false, inspectionDate: v.inspectionDate, inspectionExpiry: v.inspectionExpiryDate, hasInspection: !!v.inspectionExpiryDate, legacyHistory: v.transferHistory, ownership: (v.catalogAttributes as Prisma.JsonObject)?.ownership || 'KLH', unitName: resolveUnit(v.managementUnitId, v.assignedUnitCode, v.complexCode)?.name, liquidated: isLiquidatedAssignedUnit(v.assignedUnitCode), managementUnitId: resolveUnit(v.managementUnitId, v.assignedUnitCode, v.complexCode)?.id ?? null })),
      ...implementsList.map(v => ({ ...v, key: `IMPLEMENT:${v.id}`, assetType: 'IMPLEMENT', typeName: categories.find(category => category.code === v.category)?.name || v.category, complexCode: v.unit, group: v.assetGroup || '', typeCode: v.category, location: v.gatheringLocation, attachedVehicleCode: v.currentVehicle?.code, attachedVehicleName: v.currentVehicle?.name, ownership: (v.catalogAttributes as Prisma.JsonObject)?.ownership || 'KLH', unitName: resolveUnit(v.managementUnitId, v.assignedUnitCode, v.unit)?.name, liquidated: isLiquidatedAssignedUnit(v.assignedUnitCode), managementUnitId: resolveUnit(v.managementUnitId, v.assignedUnitCode, v.unit)?.id ?? null })),
    ];
    if (actor.permissionGroup?.code === 'A04') {
      const ownIds = manageableUnitIds || [];
      return {
        units: units.filter(unit => unit.level === 'TEAM').map(({ id, name, code, complexCode, level, status, parentId, unitType }) => ({ id, name, code, complexCode, level, status, parentId, unitType })),
        assets: assets.filter(asset => asset.managementUnitId && !asset.liquidated)
          .map(({ key, id, assetType, code, name, complexCode, managementUnitId, group, typeName, status }) => ({ key, id, assetType, code, name, complexCode, managementUnitId, group, typeName, status })),
        manageableUnitIds, canApproveCg: false,
      };
    }
    return { units: units.filter(unit => !(unit.level === 'OWNER' && unit.name.trim().toLocaleLowerCase('vi').startsWith('khu vực '))), assets, manageableUnitIds, canApproveCg: this.isCg(actor) };
  }
  async list(filter: FleetBorrowingFilterDto, actor: OperationalActor) {
    const ids = await this.scope(actor);
    if (filter.managementUnitId && ids !== null && !ids.includes(filter.managementUnitId)) throw new ForbiddenException('Đơn vị ngoài phạm vi được cấp.');
    const side = filter.direction === 'LENT' ? 'fromUnitId' : 'toUnitId';
    const assetHistory = !filter.direction;
    const canReadProfile = ids !== null && assetHistory && await canReadLinkedFleetProfile(this.prisma, actor, filter, ids);
    const where: Prisma.FleetBorrowingWhereInput = {
      ...(filter.vehicleId ? { vehicleId: filter.vehicleId } : {}),
      ...(filter.implementId ? { implementId: filter.implementId } : {}),
      ...(ids !== null && !canReadProfile ? assetHistory
        ? { AND: [{ OR: [{ fromUnitId: { in: ids } }, { toUnitId: { in: ids } }] }] }
        : { [side]: { in: ids } } : {}),
      ...(filter.managementUnitId ? { [side]: filter.managementUnitId } : {}),
      ...(filter.complexCode && filter.complexCode !== 'ALL' ? { complexCode: filter.complexCode } : {}),
      ...(filter.stage ? { stage: filter.stage } : {}),
      ...(filter.search ? { OR: ['code', 'assetCode', 'assetName', 'fromUnitName', 'toUnitName', 'purpose'].map(key => ({ [key]: { contains: filter.search } })) } : {}),
    };
    const page = filter.page ?? 1, limit = filter.limit ?? 100;
    const documents = canReadProfile ? { ...fleetDocumentMetadata, where: {
      borrowings: { every: { vehicleId: filter.vehicleId ?? null, implementId: filter.implementId ?? null } }, transfers: { none: {} }, requests: { none: {} },
    } } : fleetDocumentMetadata;
    const [items, total] = await Promise.all([this.prisma.fleetBorrowing.findMany({ where, include: { ...includeEvents, documents }, orderBy: { id: 'desc' }, skip: (page - 1) * limit, take: limit }), this.prisma.fleetBorrowing.count({ where })]);
    return { items: items.map(row => this.decorate(row, actor, ids)), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }
  async detail(id: number, actor: OperationalActor) {
    const ids = await this.scope(actor);
    const row = await this.prisma.fleetBorrowing.findUnique({ where: { id }, include: includeEvents });
    if (!row) throw new NotFoundException('Không tìm thấy phiếu mượn.');
    if (ids !== null && !ids.includes(row.fromUnitId) && !ids.includes(row.toUnitId)) throw new ForbiddenException('Phiếu không thuộc đơn vị được cấp.');
    return this.decorate(row, actor, ids);
  }

  async document(id: number, documentId: number, actor: OperationalActor) {
    const ids = await this.scope(actor);
    const borrowing = await this.prisma.fleetBorrowing.findUnique({ where: { id }, select: { vehicleId: true, implementId: true, fromUnitId: true, toUnitId: true } });
    if (!borrowing) throw new NotFoundException('Không tìm thấy phiếu mượn.');
    const permissions = actor.permissionGroup?.permissions;
    const canReadOperational = (!actor.permissionGroupId || permits(permissions, 'borrowing', 'view') || permits(permissions, 'reports', 'view')) &&
      (ids === null || ids.includes(borrowing.fromUnitId) || ids.includes(borrowing.toUnitId));
    if (!canReadOperational && !await canReadLinkedFleetProfile(this.prisma, actor, borrowing, ids ?? []))
      throw new ForbiddenException('Phiếu không thuộc đơn vị được cấp.');
    const profileAsset = canReadOperational ? undefined : { vehicleId: borrowing.vehicleId, implementId: borrowing.implementId };
    const document = await this.prisma.fleetDocument.findFirst({
      where: { id: documentId, borrowings: { some: { id }, ...(profileAsset ? { every: profileAsset } : {}) },
        ...(profileAsset ? { transfers: { none: {} }, requests: { none: {} } } : {}) },
      select: fleetDocumentContent,
    });
    if (!document) throw new NotFoundException('Không tìm thấy tệp trong phiếu mượn.');
    return assembleFleetDocument(document);
  }

  async addDocument(id: number, files: Express.Multer.File[] | undefined, note: string, actor: OperationalActor, documentUrls: string[] = []) {
    requireFleetFiles(files, documentUrls);
    if (!note.trim()) throw new BadRequestException('Nhập lý do bổ sung chứng từ.');
    await this.detail(id, actor);
    return this.prisma.$transaction(async tx => {
      const documents = await saveFleetDocuments(tx, files, actor.id, note.trim(), documentUrls);
      await tx.fleetBorrowing.update({ where: { id }, data: { documents: { connect: documents } } });
      await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.FLEET_BORROWING, entityId: id, actorId: actor.id, action: 'ADD_DOCUMENT', newValue: { documentIds: documents.map(document => document.id) }, reason: note.trim() } });
    }, { timeout: 20000 });
  }
  private async event(tx: Prisma.TransactionClient, row: FleetBorrowing, actor: OperationalActor, action: string, fromStage: string | null, note: string, side: string, before?: FleetBorrowing) {
    const person = await tx.user.findUniqueOrThrow({ where: { id: actor.id }, select: { id: true, code: true, username: true, fullName: true, role: true, application: true, unit: true } });
    const snapshot = { ...person, actingSide: side, actingUnitId: side === 'LENDER' ? row.fromUnitId : side === 'BORROWER' ? row.toUnitId : null, actingUnitName: side === 'LENDER' ? row.fromUnitName : side === 'BORROWER' ? row.toUnitName : 'Ban quản lý KLH' };
    await tx.fleetBorrowingEvent.create({ data: { borrowingId: row.id, actorId: actor.id, actorSnapshot: snapshot, action, fromStage, toStage: row.stage, note } });
    await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.FLEET_BORROWING, entityId: row.id, actorId: actor.id, action, oldValue: { stage: fromStage, ...(before ? { workflow: before.workflow ?? null, endAt: before.endAt.toISOString(), version: before.version } : {}) }, newValue: { stage: row.stage, actor: snapshot, workflow: row.workflow ?? null, endAt: row.endAt.toISOString(), version: row.version }, reason: note } });
  }
  async create(dto: CreateFleetBorrowingDto, actor: OperationalActor, files?: Express.Multer.File[]) {
    if (![Role.SUPER_ADMIN, Role.FARM_MANAGER].some(role => role === actor.role)) throw new ForbiddenException('Tài khoản chỉ có quyền tra cứu phiếu mượn.');
    const ids = await this.scope(actor);
    if (ids !== null && !ids.includes(dto.toUnitId)) throw new ForbiddenException('Chỉ được lập phiếu cho đơn vị mượn được cấp.');
    const startAt = new Date(dto.startAt), endAt = new Date(dto.endAt);
    if (!Number.isFinite(startAt.getTime()) || !Number.isFinite(endAt.getTime()) || endAt <= startAt || !dto.purpose.trim() || !dto.reason?.trim()) throw new BadRequestException('Kiểm tra thời gian mượn, công việc và lý do.');
    if (new Set(dto.assets.map(a => `${a.assetType}:${a.assetId}`)).size !== dto.assets.length) throw new BadRequestException('Danh sách tài sản bị trùng.');
    requireFleetFiles(files, dto.documentUrls);
    return this.prisma.$transaction(async tx => {
      const [from, to] = await Promise.all([tx.driverManagementUnit.findUnique({ where: { id: dto.fromUnitId } }), tx.driverManagementUnit.findUnique({ where: { id: dto.toUnitId } })]);
      if (!from || !to || from.status !== 'ACTIVE' || to.status !== 'ACTIVE' || from.id === to.id || from.complexCode !== to.complexCode || [from, to].some(u => u.level === 'OWNER' && u.name.trim().toLocaleLowerCase('vi').startsWith('khu vực '))) throw new BadRequestException('Chọn hai đơn vị sử dụng khác nhau trong cùng KLH.');
      const documents = await saveFleetDocuments(tx, files, actor.id, undefined, dto.documentUrls);
      const records: FleetBorrowing[] = [];
      // Stable lock ordering also makes a multi-asset request atomic.
      for (const item of [...dto.assets].sort((a, b) => a.assetType.localeCompare(b.assetType) || a.assetId - b.assetId)) {
        await lockBorrowingAsset(tx, item.assetType, item.assetId);
        const asset = item.assetType === 'VEHICLE' ? await tx.vehicle.findUnique({ where: { id: item.assetId } }) : await tx.agriculturalImplement.findUnique({ where: { id: item.assetId } });
        if (!asset || isLiquidatedAssignedUnit(asset.assignedUnitCode)) throw new BadRequestException('Tài sản không tồn tại hoặc đã loại biên.');
        const complex = 'complexCode' in asset ? asset.complexCode : asset.unit;
        const source = asset.managementUnitId ? await tx.driverManagementUnit.findUnique({ where: { id: asset.managementUnitId } }) : null;
        if (complex !== from.complexCode || !(source?.id === from.id || source?.parentId === from.id || !source && [from.code, from.name].includes(asset.assignedUnitCode || ''))) throw new BadRequestException('Tài sản không thuộc đơn vị cho mượn.');
        const assetWhere = borrowingAssetWhere(item.assetType, asset.id);
        if (await tx.fleetTransfer.findFirst({ where: { ...assetWhere, stage: { notIn: ['COMPLETED', 'RETURNED'] } }, select: { id: true } }))
          throw new ConflictException('Xe/MMTB đang có phiếu điều chuyển chưa hoàn tất.');
        if (dto.requestId) {
          await assertVehicleRequestLink(tx, dto.requestId, 'BORROWING', to.id, asset.vehicleTypeId, 1);
          await assertVehicleRequestWorkWindow(tx, item.assetType, asset.id, { startAt, endAt });
        }
        const record = await tx.fleetBorrowing.create({ data: { ...assetWhere, workflow: { version: 1, reason: dto.reason.trim() }, requestId: dto.requestId, code: `PM-${randomUUID().slice(0, 12).toUpperCase()}`, assetCode: asset.code, assetName: asset.name, assetSnapshot: { type: item.assetType, plate: 'plate' in asset ? asset.plate : null, group: asset.assetGroup, managementUnitId: asset.managementUnitId, assignedUnitCode: asset.assignedUnitCode }, fromUnitId: from.id, toUnitId: to.id, fromUnitName: from.name, toUnitName: to.name, complexCode: from.complexCode, startAt, endAt, purpose: dto.purpose.trim(), createdById: actor.id, documents: { connect: documents } } });
        await this.event(tx, record, actor, 'create', null, dto.reason.trim(), 'BORROWER');
        records.push(record);
      }
      return records.map(row => this.decorate(row, actor, ids));
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 20000 });
  }
  private async assertNoWork(tx: Prisma.TransactionClient, row: FleetBorrowing, returning: boolean) {
    const from = returning ? new Date() : row.startAt;
    const assignments = await tx.dispatchOrder.findFirst({ where: { ...(row.vehicleId ? { vehicleId: row.vehicleId } : { implementId: row.implementId }), status: { in: ['APPROVED', 'ASSIGNED', 'DRIVER_ACCEPTED', 'DEPARTED', 'AT_WORKSITE', 'WORKING', 'RETURNING_TO_DEPOT'] }, ...(returning ? {} : { departureTime: { lt: row.endAt } }), OR: [{ plannedEndTime: { gt: from } }, { plannedEndTime: null }] }, select: { id: true } });
    const transport = await tx.transportOrder.findFirst({ where: { ...(row.vehicleId ? { vehicleId: row.vehicleId } : { trailerId: row.implementId }), status: { in: ['APPROVED', 'ASSIGNED', 'DRIVER_ACCEPTED', 'AT_PICKUP', 'LOADING', 'DEPARTED', 'IN_TRANSIT', 'AT_DELIVERY', 'UNLOADING', 'RETURNING_TO_DEPOT', 'AT_DEPOT'] }, ...(returning ? {} : { departureTime: { lt: row.endAt } }), OR: [{ plannedEndTime: { gt: from } }, { plannedEndTime: null }] }, select: { id: true } });
    const work = await tx.operationalWorkOrder.findFirst({ where: { status: { in: ['APPROVED', 'OPEN_FOR_CLAIM', 'ASSIGNED', 'DRIVER_ACCEPTED', 'IN_PROGRESS', 'REWORK_REQUIRED'] }, ...(returning ? {} : { plannedStartAt: { lt: row.endAt } }), OR: [{ plannedEndAt: { gt: from } }, { status: 'IN_PROGRESS' }], ...(row.vehicleId ? { vehicleAssignments: { some: { vehicleId: row.vehicleId, status: { in: ['ASSIGNED', 'ACCEPTED'] } } } } : { dispatchOrder: { implementId: row.implementId } }) }, select: { id: true } });
    const extraImplementOrders = row.implementId ? await tx.operationalWorkOrder.findMany({ where: { complexCode: row.complexCode, status: { in: ['APPROVED', 'OPEN_FOR_CLAIM', 'ASSIGNED', 'DRIVER_ACCEPTED', 'IN_PROGRESS', 'REWORK_REQUIRED'] }, ...(returning ? {} : { plannedStartAt: { lt: row.endAt } }), OR: [{ plannedEndAt: { gt: from } }, { status: 'IN_PROGRESS' }] }, select: { categoryDetails: true } }) : [];
    const extraImplementBusy = extraImplementOrders.some(order => { const ids = (order.categoryDetails as Prisma.JsonObject | null)?.implementIds; return Array.isArray(ids) && ids.some(id => Number(id) === row.implementId); });
    const execution = row.vehicleId ? await tx.workExecutionSegment.findFirst({ where: { vehicleId: row.vehicleId, endedAt: null }, select: { id: true } }) : null;
    const feed = row.vehicleId ? await tx.internalFeedTrip.findFirst({ where: { vehicleId: row.vehicleId, completedFeedTime: null, ...(returning ? {} : { slaWindowStart: { lt: row.endAt } }), slaWindowEnd: { gt: from } }, select: { id: true } }) : null;
    if (assignments || transport || work || extraImplementBusy || execution || feed) throw new ConflictException('Tài sản còn lệnh đang chạy hoặc đã phát hành trong thời gian cần bàn giao/trả. Hãy xử lý lệnh trước.');
  }
  private async adjustmentData(tx: Prisma.TransactionClient, row: FleetBorrowing, change: Pick<BorrowingAdjustment, 'assetId' | 'assetType' | 'startAt' | 'endAt'>) {
    const type = row.vehicleId ? 'VEHICLE' : 'IMPLEMENT';
    if (change.assetType !== type) throw new BadRequestException('Xe thay thế phải cùng loại tài sản.');
    const originalId = (row.vehicleId || row.implementId)!;
    const original = type === 'VEHICLE' ? await tx.vehicle.findUnique({ where: { id: originalId } }) : await tx.agriculturalImplement.findUnique({ where: { id: originalId } });
    const asset = change.assetId === originalId ? original : type === 'VEHICLE'
      ? await tx.vehicle.findUnique({ where: { id: change.assetId } })
      : await tx.agriculturalImplement.findUnique({ where: { id: change.assetId } });
    if (!original || !asset || isLiquidatedAssignedUnit(asset.assignedUnitCode) || !['CHO_PHAN_CONG', 'HOAT_DONG', 'IN_DEPOT', 'ATTACHED'].includes(asset.status) ||
      (change.assetId !== originalId && (!original.vehicleTypeId || asset.vehicleTypeId !== original.vehicleTypeId))) {
      throw new BadRequestException('Chọn xe cùng chủng loại, còn sử dụng và đủ điều kiện vận hành.');
    }
    const complex = 'complexCode' in asset ? asset.complexCode : asset.unit;
    const source = asset.managementUnitId ? await tx.driverManagementUnit.findUnique({ where: { id: asset.managementUnitId } }) : null;
    if (complex !== row.complexCode || !source || source.status !== 'ACTIVE' || source.id !== row.fromUnitId && source.parentId !== row.fromUnitId) {
      throw new BadRequestException('Xe phải thuộc bên cho mượn hiện tại.');
    }
    const startAt = new Date(change.startAt), endAt = new Date(change.endAt);
    if (endAt <= startAt || endAt <= new Date()) throw new BadRequestException('Khoảng mượn điều chỉnh không hợp lệ.');
    const where = borrowingAssetWhere(type, asset.id);
    if (await tx.fleetTransfer.findFirst({ where: { ...where, stage: { notIn: ['COMPLETED', 'RETURNED'] } } }) ||
      await tx.fleetBorrowing.findFirst({ where: { ...where, id: { not: row.id }, stage: { in: RESERVED_BORROWING_STAGES }, OR: [{ stage: { in: PHYSICAL_BORROWING_STAGES } }, { startAt: { lt: endAt }, endAt: { gt: startAt } }] } }) ||
      await tx.fleetWorkSchedule.findFirst({ where: { active: true, startAt: { lt: endAt }, endAt: { gt: startAt }, assignment: workAssetWhere(type, asset.id) } })) {
      throw new ConflictException('Xe có lịch công việc, giao nhận hoặc phiếu mượn xung đột.');
    }
    if (row.requestId) await assertVehicleRequestLink(tx, row.requestId, 'BORROWING', row.toUnitId, asset.vehicleTypeId, 1, row.id);
    const data = {
      vehicleId: type === 'VEHICLE' ? asset.id : null, implementId: type === 'IMPLEMENT' ? asset.id : null,
      assetCode: asset.code, assetName: asset.name, startAt, endAt,
      assetSnapshot: { type, plate: 'plate' in asset ? asset.plate : null, group: asset.assetGroup, managementUnitId: asset.managementUnitId, assignedUnitCode: asset.assignedUnitCode },
    };
    await this.assertNoWork(tx, { ...row, ...data }, false);
    return data;
  }

  async advance(id: number, dto: AdvanceFleetBorrowingDto, actor: OperationalActor) {
    const ids = await this.scope(actor);
    if (!dto.note.trim()) throw new BadRequestException('Nhập nội dung xác nhận hoặc lý do từ chối.');
    return this.prisma.$transaction(async tx => {
      const identity = await tx.fleetBorrowing.findUnique({ where: { id } });
      if (!identity) throw new NotFoundException('Không tìm thấy phiếu mượn.');
      const type = identity.vehicleId ? 'VEHICLE' : 'IMPLEMENT';
      const assetId = (identity.vehicleId || identity.implementId)!;
      const pending = borrowingWorkflow(identity).adjustments?.at(-1);
      const withAsset = dto.action === 'propose_adjustment' ? dto.replacement : dto.action === 'cg_approve' && pending && !pending.outcome ? pending : undefined;
      const locks = [{ assetType: type as 'VEHICLE' | 'IMPLEMENT', assetId }, ...(withAsset ? [withAsset] : [])];
      for (const lock of locks.sort((a, b) => a.assetType.localeCompare(b.assetType) || a.assetId - b.assetId)) {
        await lockBorrowingAsset(tx, lock.assetType, lock.assetId);
      }
      await tx.$queryRaw`SELECT id FROM fleet_borrowings WHERE id = ${id} FOR UPDATE`;
      const row = await tx.fleetBorrowing.findUnique({ where: { id } });
      if (!row) throw new NotFoundException('Không tìm thấy phiếu mượn.');
      if (row.version !== dto.expectedVersion) throw new ConflictException('Phiếu đã thay đổi. Vui lòng tải lại trước khi xác nhận.');
      if (!this.actions(row, actor, ids).includes(dto.action)) throw new ForbiddenException('Không có quyền xác nhận bước này hoặc phiếu không ở bước phù hợp.');
      const responseSide = dto.action.endsWith('_lender') ? 'LENDER' : 'BORROWER';
      const responding = dto.action.startsWith('confirm_adjustment_') || dto.action.startsWith('decline_adjustment_');
      if (row.stage === 'PENDING_CG' && !responding || ['approve_extension', 'reject_extension', 'resolve_discrepancy'].includes(dto.action)) await assertAllocationComplex(tx, actor, row.complexCode);
      const workflow = borrowingWorkflow(row);
      const step = responding ? { to: row.stage, side: responseSide as 'LENDER' | 'BORROWER' } : dto.action === 'reject' ? { to: 'REJECTED', side: row.stage === 'PENDING_CG' ? 'CG' : 'LENDER' } : transitions[dto.action] || { to: row.stage, side: ['approve_extension', 'reject_extension', 'resolve_discrepancy', 'propose_adjustment'].includes(dto.action) ? 'CG' : dto.action === 'report_discrepancy' ? 'LENDER' : 'BORROWER' };
      const proposal = workflow.adjustments?.at(-1);
      let approved: Awaited<ReturnType<FleetBorrowingsService['adjustmentData']>> | undefined;
      const closeProposal = (outcome: NonNullable<BorrowingAdjustment['outcome']>) => {
        if (proposal && !proposal.outcome) Object.assign(proposal, { outcome, decidedAt: new Date().toISOString(), decisionNote: dto.note.trim() });
      };
      if (dto.action === 'propose_adjustment') {
        const change = {
          assetType: dto.replacement?.assetType ?? type, assetId: dto.replacement?.assetId ?? assetId,
          startAt: dto.adjustedStartAt ?? row.startAt.toISOString(), endAt: dto.adjustedEndAt ?? row.endAt.toISOString(),
        };
        if (change.assetId === assetId && +new Date(change.startAt) === +row.startAt && +new Date(change.endAt) === +row.endAt) throw new BadRequestException('Chọn xe hoặc thời gian khác để đề nghị điều chỉnh.');
        const data = await this.adjustmentData(tx, row, change);
        workflow.original ??= { assetCode: row.assetCode, startAt: row.startAt.toISOString(), endAt: row.endAt.toISOString() };
        closeProposal('REPLACED');
        (workflow.adjustments ??= []).push({ ...change, assetCode: data.assetCode, version: row.version + 1, reason: dto.note.trim(), proposedBy: actor.id });
      }
      if (responding && proposal && !proposal.outcome) {
        if (dto.action.startsWith('decline_')) closeProposal('DECLINED');
        else if (responseSide === 'LENDER') proposal.lender = actor.id;
        else proposal.borrower = actor.id;
      }
      if (dto.action === 'cg_approve' && proposal && !proposal.outcome) {
        approved = await this.adjustmentData(tx, row, proposal);
        closeProposal('APPROVED');
      }
      if (dto.action === 'reject') closeProposal('REJECTED');
      let endAt = approved?.endAt ?? row.endAt;
      if (dto.action === 'handover') {
        workflow.handover = assertBorrowingCondition(dto.condition);
        workflow.handedOverAt = new Date().toISOString();
      }
      if (dto.action === 'request_return') {
        workflow.returned = assertBorrowingCondition(dto.condition);
        if (typeof dto.hasDiscrepancy !== 'boolean') throw new BadRequestException('Ghi rõ có hoặc không có sai khác khi trả xe.');
        if (workflow.handover && (workflow.returned.meterType !== workflow.handover.meterType || workflow.returned.meter < workflow.handover.meter) && !dto.hasDiscrepancy) throw new BadRequestException('Đồng hồ trả khác loại hoặc giảm so với khi giao; cần ghi sai khác để xử lý.');
        if (dto.hasDiscrepancy) workflow.discrepancy = { description: dto.note.trim(), reportedAt: new Date().toISOString(), reportedBy: actor.id };
        if (workflow.extension && !workflow.extension.decidedAt) workflow.extension.cancelledAt = new Date().toISOString();
      }
      if (dto.action === 'report_discrepancy') workflow.discrepancy = { description: dto.note.trim(), reportedAt: new Date().toISOString(), reportedBy: actor.id };
      if (dto.action === 'explain_discrepancy') Object.assign(workflow.discrepancy!, { explanation: dto.note.trim(), explainedAt: new Date().toISOString(), explainedBy: actor.id });
      if (dto.action === 'resolve_discrepancy') {
        if (!dto.responsibility?.trim() || !dto.resolution?.trim()) throw new BadRequestException('Nhập xác định trách nhiệm và hướng xử lý trước khi đóng sai khác.');
        Object.assign(workflow.discrepancy!, { responsibility: dto.responsibility.trim(), resolution: dto.resolution.trim(), resolvedAt: new Date().toISOString(), resolvedBy: actor.id });
      }
      if (dto.action === 'receive_return' && dto.hasDiscrepancy !== false) throw new BadRequestException('Xác nhận đã đối chiếu hiện trạng hoặc ghi sai khác trước khi nhận lại xe.');
      if (dto.action === 'request_extension') {
        const requested = new Date(dto.extensionEndAt || '');
        if (!Number.isFinite(requested.getTime()) || requested <= row.endAt) throw new BadRequestException('Hạn gia hạn phải sau hạn trả hiện tại.');
        workflow.extension = { previousEndAt: row.endAt.toISOString(), requestedEndAt: requested.toISOString(), requestedAt: new Date().toISOString(), requestedBy: actor.id, note: dto.note.trim() };
      }
      if (['approve_extension', 'reject_extension'].includes(dto.action)) {
        const extension = workflow.extension!;
        if (dto.action === 'approve_extension') {
          if (row.endAt <= new Date()) throw new ConflictException('Phải duyệt gia hạn trước hạn trả hiện tại.');
          endAt = new Date(extension.requestedEndAt);
          if (endAt <= new Date() || endAt <= row.endAt) throw new ConflictException('Hạn đề nghị gia hạn không còn hợp lệ.');
          if (await tx.fleetBorrowing.findFirst({ where: { id: { not: id }, ...borrowingAssetWhere(type, assetId), stage: { in: RESERVED_BORROWING_STAGES }, startAt: { lt: endAt }, OR: [{ endAt: { gt: row.endAt } }, { stage: { in: PHYSICAL_BORROWING_STAGES } }] } })) throw new ConflictException('Khoảng gia hạn trùng phiếu mượn khác.');
          await this.assertNoWork(tx, { ...row, startAt: row.endAt, endAt }, false);
        }
        Object.assign(extension, { decidedAt: new Date().toISOString(), approved: dto.action === 'approve_extension', decidedBy: actor.id, decisionNote: dto.note.trim() });
      }
      if (!approved && ['cg_approve', 'handover', 'receive'].includes(dto.action)) {
        const asset = type === 'VEHICLE' ? await tx.vehicle.findUniqueOrThrow({ where: { id: assetId } }) : await tx.agriculturalImplement.findUniqueOrThrow({ where: { id: assetId } });
        const frozen = row.assetSnapshot as Prisma.JsonObject;
        if (asset.managementUnitId !== frozen.managementUnitId || asset.assignedUnitCode !== frozen.assignedUnitCode || isLiquidatedAssignedUnit(asset.assignedUnitCode)) throw new ConflictException('Đơn vị chủ quản hoặc tình trạng tài sản đã thay đổi. Cần lập lại phiếu.');
        if (row.endAt <= new Date()) throw new ConflictException('Phiếu đã hết thời hạn nhận bàn giao.');
        if (['handover', 'receive'].includes(dto.action) && row.startAt > new Date()) throw new ConflictException('Chưa đến thời gian bàn giao/nhận đã đăng ký.');
        const conflict = await tx.fleetBorrowing.findFirst({ where: { id: { not: id }, ...borrowingAssetWhere(type, assetId), stage: { in: RESERVED_BORROWING_STAGES }, OR: [{ startAt: { lt: row.endAt }, endAt: { gt: row.startAt } }, { stage: { in: PHYSICAL_BORROWING_STAGES } }] } });
        if (conflict) throw new ConflictException('Tài sản đã có phiếu mượn trùng thời gian hoặc chưa được nhận lại.');
        if (row.requestId) await assertVehicleRequestWorkWindow(tx, type, assetId, row);
        await this.assertNoWork(tx, row, false);
      }
      if (dto.action === 'receive_return') await this.assertNoWork(tx, row, true);
      const confirmedAt = new Date();
      const updated = await tx.fleetBorrowing.update({ where: { id }, data: { ...approved, workflow: workflow as unknown as Prisma.InputJsonObject, endAt, stage: step.to, version: { increment: 1 }, ...(dto.action === 'cg_approve' ? { approvedAt: confirmedAt } : {}), ...(dto.action === 'receive' ? { receivedAt: confirmedAt } : {}), ...(dto.action === 'receive_return' ? { returnedAt: confirmedAt, completedAt: confirmedAt } : {}), ...(dto.action === 'complete' ? { completedAt: confirmedAt } : {}) } });
      await this.event(tx, updated, actor, dto.action, row.stage, dto.note.trim(), step.side, row);
      if (dto.action === 'receive') await fulfillVehicleRequest(tx, row.requestId);
      return this.decorate({ ...updated, events: await tx.fleetBorrowingEvent.findMany({ where: { borrowingId: id }, orderBy: { id: 'asc' } }) }, actor, ids);
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }
}
