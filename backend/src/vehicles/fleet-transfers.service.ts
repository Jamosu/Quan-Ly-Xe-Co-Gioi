import { effectiveAllocation } from '../common/utils/allocation-effective';
import { AllocationWorkflowService } from './allocation-workflow.service';
import { borrowingAssetWhere, RESERVED_BORROWING_STAGES } from '../common/utils/fleet-borrowing';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { OperationalEntityType, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { isLiquidatedAssignedUnit } from '../common/utils/vehicle-lifecycle';
import { AdvanceFleetTransferDto, CorrectFleetHandoverDateDto, CreateFleetTransferBatchDto, CreateFleetTransferDto, FleetTransferFilterDto } from './dto/fleet-transfer.dto';
import { assembleFleetDocument, fleetDocumentContent, fleetDocumentMetadata, requireFleetFiles, saveFleetDocuments } from './fleet-documents';
import { resolveTransferRegion, storedTransferRegion } from './fleet-transfer-route';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/management-scope';
import { entryComplexes, entryPermission } from '../permissions/entry-scope';
import { permits } from '../permissions/permission-catalog';
import { canReadLinkedFleetProfile } from './fleet-profile-history-access';

const isUnassigned = (code?: string | null) => !code?.trim() || code.trim().toLocaleLowerCase('vi') === 'chưa phân bổ';
const transferActions = {
  PENDING_CHECK: ['validate', 'return'], VALIDATED: ['handover'], HANDED_OVER: ['receive'],
} as const;

@Injectable()
export class FleetTransfersService {
  constructor(private readonly prisma: PrismaService, private readonly workflow: AllocationWorkflowService = new AllocationWorkflowService(prisma)) {}

  async readScope(actor: OperationalActor): Promise<Prisma.FleetTransferWhereInput> {
    if (actor.role === Role.SUPER_ADMIN && !actor.permissionGroupId) return {};
    const ids = await scopedManagementUnitIds(this.prisma, actor) ?? [];
    return { OR: [{ fromUnitId: { in: ids } }, { toUnitId: { in: ids } }] };
  }

  private allowedActions(record: { stage: string; fromUnitId: number | null; toUnitId: number | null; workflowVersion?: number }, actor?: OperationalActor, ids: number[] = []) {
    if (record.workflowVersion === 1) return [];
    const actions = transferActions[record.stage as keyof typeof transferActions] ?? [];
    if (actor?.role === Role.SUPER_ADMIN && !actor.permissionGroupId) return [...actions];
    if (actor?.role !== Role.FARM_MANAGER || !actor.permissionGroup?.isActive) return [];
    const permissions = actor.permissionGroup.permissions;
    return [...actions].filter(action => {
      const from = record.fromUnitId !== null && ids.includes(record.fromUnitId);
      const to = record.toUnitId !== null && ids.includes(record.toUnitId);
      if (action === 'handover' || action === 'receive')
        return permits(permissions, 'allocation', 'confirm') && (action === 'handover' ? from : to);
      return from && to && permits(permissions, 'allocation', 'edit');
    });
  }

  async document(id: number, documentId: number, actor: OperationalActor) {
    const scope = await this.readScope(actor);
    const permissions = actor.permissionGroup?.permissions;
    const canReadOperational = !actor.permissionGroupId ||
      (permits(permissions, 'allocation', 'view') || permits(permissions, 'reports', 'view')) &&
      (permits(permissions, 'menuAllocationHistory', 'view') || permits(permissions, 'menuReportFleet', 'view'));
    let document = canReadOperational ? await this.prisma.fleetDocument.findFirst({
      where: { id: documentId, transfers: { some: { id, ...scope } } },
      select: fleetDocumentContent,
    }) : null;
    if (!document) {
      const transfer = await this.prisma.fleetTransfer.findUnique({ where: { id }, select: { vehicleId: true, implementId: true } });
      const units = await scopedManagementUnitIds(this.prisma, actor) ?? [];
      if (transfer && await canReadLinkedFleetProfile(this.prisma, actor, transfer, units)) {
        const asset = { vehicleId: transfer.vehicleId, implementId: transfer.implementId };
        document = await this.prisma.fleetDocument.findFirst({
          where: { id: documentId, transfers: { some: { id }, every: asset }, borrowings: { none: {} }, requests: { none: {} } },
          select: fleetDocumentContent,
        });
      }
    }
    if (!document) throw new NotFoundException('Không tìm thấy tệp trong hồ sơ điều chuyển.');
    return assembleFleetDocument(document);
  }

  async list(filter: FleetTransferFilterDto, actor?:OperationalActor) {
    const { page = 1, limit = 200, complexCode, vehicleId, implementId, search } = filter;
    const where: Prisma.FleetTransferWhereInput = {
      ...(vehicleId ? { vehicleId } : {}), ...(implementId ? { implementId } : {}),
      ...(complexCode && complexCode !== 'ALL' ? { OR: [{ toUnit: { complexCode } }, { fromUnit: { complexCode } }, { vehicle: { complexCode } }, { implement: { unit: complexCode } }] } : {}),
      ...(search ? { AND: [{ OR: [{ assetCode: { contains: search } }, { assetName: { contains: search } }, { toUnitName: { contains: search } }, { fromUnitName: { contains: search } }] }] } : {}),
    };
    let profileDocuments: Prisma.FleetDocumentWhereInput | undefined;
    const permissions = actor?.permissionGroup?.permissions;
    if (actor) {
      const previous=where.AND ? (Array.isArray(where.AND)?where.AND:[where.AND]) : [];
      const units = actor.permissionGroupId ? await scopedManagementUnitIds(this.prisma, actor) ?? [] : [];
      if (await canReadLinkedFleetProfile(this.prisma, actor, filter, units)) {
        const inScope = { OR: [{ fromUnitId: { in: units } }, { toUnitId: { in: units } }] };
        const allowedDocument = { transfers: { every: { vehicleId: vehicleId ?? null, implementId: implementId ?? null } }, borrowings: { none: {} }, requests: { none: {} } };
        profileDocuments = (permits(permissions, 'allocation', 'view') || permits(permissions, 'reports', 'view')) &&
          (permits(permissions, 'menuAllocationHistory', 'view') || permits(permissions, 'menuReportFleet', 'view'))
          ? { OR: [allowedDocument, { transfers: { some: { vehicleId: vehicleId ?? null, implementId: implementId ?? null, ...inScope } } }] }
          : allowedDocument;
      } else where.AND=[...previous, await this.readScope(actor)];
    }
    const [total, items, catalogs] = await Promise.all([
      this.prisma.fleetTransfer.count({ where }),
      this.prisma.fleetTransfer.findMany({ where, skip: (page - 1) * limit, take: limit, orderBy: { id: 'desc' }, include: { documents: { ...fleetDocumentMetadata, where: profileDocuments }, createdBy: { select: { id: true, fullName: true } }, fromUnit: { include: { parent: true } }, toUnit: { include: { parent: true } } } }),
      this.prisma.catalogItem.findMany({ where: { type: 'REGION' }, select: { code: true, name: true, parentCode: true, metadataJson: true } }),
    ]);
    const allowedUnits = actor?.permissionGroupId ? await scopedManagementUnitIds(this.prisma, actor) ?? [] : [];
    return { items: items.map(record => {
      const frozen = !!record.sourceSnapshot && Object.prototype.hasOwnProperty.call(record.sourceSnapshot, 'toRegion');
      return { ...record, allowedActions: this.allowedActions(record, actor, allowedUnits), fromRegion: frozen ? storedTransferRegion(record.sourceSnapshot, 'fromRegion') : resolveTransferRegion(catalogs, record.fromUnit), toRegion: frozen ? storedTransferRegion(record.sourceSnapshot, 'toRegion') : resolveTransferRegion(catalogs, record.toUnit), regionSource: frozen ? 'SNAPSHOT' : 'CURRENT_CATALOG' };
    }), pagination: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  private async lockAsset(tx: Prisma.TransactionClient, type: 'VEHICLE' | 'IMPLEMENT', id: number, ignoreLifecycle = false) {
    if (type === 'VEHICLE') await tx.$queryRaw`SELECT id FROM vehicles WHERE id = ${id} FOR UPDATE`;
    else await tx.$queryRaw`SELECT id FROM agricultural_implements WHERE id = ${id} FOR UPDATE`;
    const asset = type === 'VEHICLE'
      ? await tx.vehicle.findUnique({ where: { id } })
      : await tx.agriculturalImplement.findUnique({ where: { id } });
    if (!asset) throw new NotFoundException('Không tìm thấy hồ sơ Xe/MMTB.');
    if (!ignoreLifecycle && await tx.fleetBorrowing.findFirst({ where: { ...borrowingAssetWhere(type, id), stage: { in: RESERVED_BORROWING_STAGES } } })) throw new ConflictException('Tài sản đang có phiếu mượn đã duyệt hoặc chưa nhận lại; không được thay đổi phân bổ.');
    if (!ignoreLifecycle && isLiquidatedAssignedUnit(asset.assignedUnitCode)) throw new BadRequestException('Xe/MMTB đã loại biên không được phân bổ hoặc điều chuyển.');
    return asset;
  }

  private async event(tx: Prisma.TransactionClient, actor: OperationalActor, action: string, note: string, documentRef?: string) {
    const person = await tx.user.findUnique({ where: { id: actor.id }, select: { fullName: true } });
    return { action, actorId: actor.id, actorName: person?.fullName || '', at: new Date().toISOString(), note, documentRef: documentRef || null };
  }

  private async audit(tx: Prisma.TransactionClient, id: number, actor: OperationalActor, action: string, oldValue: Prisma.InputJsonValue, newValue: Prisma.InputJsonValue, reason: string) {
    await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.FLEET_TRANSFER, entityId: id, actorId: actor.id, action, oldValue, newValue, reason } });
  }

  private async applyUnit(tx: Prisma.TransactionClient, record: any, asset: any) {
    const target = await tx.driverManagementUnit.findUnique({ where: { id: record.toUnitId }, include: { mainDepot: true } });
    if (!target || target.status !== 'ACTIVE') throw new BadRequestException('Đơn vị nhận đã ngưng hoạt động.');
    const managerName = record.managerName ?? target.managerName ?? null;
    const managerPhone = record.managerPhone ?? target.managerPhone ?? null;
    const unit = target.complexCode;
    const common = { assignedUnitCode: target.code, managementUnitId: target.id, unit, managerName, managerPhone };
    if (record.vehicleId) {
      if (await tx.agriculturalImplement.count({ where: { currentVehicleId: asset.id, OR: [{ managementUnitId: { not: target.id } }, { managementUnitId: null }] } })) {
        throw new ConflictException('Xe đang gắn nông cụ thuộc đơn vị khác. Hãy tháo nông cụ hoặc tiếp nhận nông cụ về cùng đơn vị trước.');
      }
      await tx.vehicle.update({ where: { id: asset.id }, data: {
        ...common, complexCode: target.complexCode,
        ...(storedTransferRegion(record.sourceSnapshot, 'toRegion') ? { regionCode: storedTransferRegion(record.sourceSnapshot, 'toRegion')!.vehicleRegionCode } : asset.complexCode !== target.complexCode ? { regionCode: null } : {}),
        allocationDate: record.requestedDate, homeDepotId: target.mainDepotId,
        currentLocationName: record.destination || target.mainDepot?.name || null,
      } });
    } else {
      if (asset.currentVehicleId) {
        const towing = await tx.vehicle.findUnique({ where: { id: asset.currentVehicleId }, select: { managementUnitId: true } });
        if (towing?.managementUnitId !== target.id) throw new ConflictException('Nông cụ đang gắn trên xe thuộc đơn vị khác. Hãy tháo nông cụ trước khi điều chuyển.');
      }
      await tx.agriculturalImplement.update({ where: { id: asset.id }, data: { ...common, gatheringLocation: record.destination || target.mainDepot?.name || null } });
    }
    // Phân bổ không đổi trạng thái kỹ thuật, GPS hay quan hệ gắn/tháo thiết bị.
  }

  async create(dto: CreateFleetTransferDto, actor: OperationalActor) {
    const asset = dto.assetType === 'VEHICLE' ? await this.prisma.vehicle.findUnique({ where: { id: dto.assetId } }) : await this.prisma.agriculturalImplement.findUnique({ where: { id: dto.assetId } });
    if (!asset) throw new NotFoundException('Không tìm thấy xe.');
    if (asset.managementUnitId) throw new BadRequestException('Điều chuyển cần hồ sơ kèm biên bản.');
    return (await this.workflow.propose({ ...dto, kind: 'INITIAL_ALLOCATION', assets: [{ assetType: dto.assetType, assetId: dto.assetId }], purpose: dto.reason }, actor))[0];
  }
  async createBatch(dto: CreateFleetTransferBatchDto, actor: OperationalActor, files?: Express.Multer.File[]) {
    requireFleetFiles(files, dto.documentUrls);
    return this.workflow.propose({ ...dto, kind: 'TRANSFER', purpose: dto.reason }, actor, files);
  }

  private async assertNoOpenBorrowing(tx: Prisma.TransactionClient, asset: Prisma.FleetBorrowingWhereInput) {
    if (await tx.fleetBorrowing.findFirst({ where: { ...asset, stage: { notIn: ['COMPLETED', 'REJECTED'] } }, select: { id: true } }))
      throw new ConflictException('Xe/MMTB còn phiếu mượn mở. Cần hoàn trả hoặc xử lý phiếu trước khi điều chuyển.');
  }

  async addDocument(id: number, files: Express.Multer.File[] | undefined, note: string, actor: OperationalActor, documentUrls: string[] = []) {
    requireFleetFiles(files, documentUrls);
    if (!note.trim()) throw new BadRequestException('Nhập lý do bổ sung chứng từ.');
    return this.prisma.$transaction(async tx => {
      if (!await tx.fleetTransfer.findFirst({ where: { id, ...await this.readScope(actor) }, select: { id: true } }))
        throw new NotFoundException('Không tìm thấy hồ sơ điều chuyển.');
      const documents = await saveFleetDocuments(tx, files, actor.id, note.trim(), documentUrls);
      await tx.fleetTransfer.update({ where: { id }, data: { documents: { connect: documents } } });
      await this.audit(tx, id, actor, 'ADD_DOCUMENT', {}, { documentIds: documents.map(document => document.id) }, note.trim());
    }, { timeout: 20000 });
  }

  async advance(id: number, dto: AdvanceFleetTransferDto, actor: OperationalActor) {
    if (!dto.note.trim()) throw new BadRequestException('Vui lòng nhập nội dung xác nhận hoặc lý do trả lại.');
    return this.prisma.$transaction(async (tx) => {
      const identity = await tx.fleetTransfer.findUnique({ where: { id }, select: { vehicleId: true, implementId: true } });
      if (!identity) throw new NotFoundException('Không tìm thấy hồ sơ điều chuyển.');
      const type = identity.vehicleId ? 'VEHICLE' : 'IMPLEMENT';
      const assetId = identity.vehicleId || identity.implementId!;
      const asset = await this.lockAsset(tx, type, assetId, dto.action === 'return');
      await tx.$queryRaw`SELECT id FROM fleet_transfers WHERE id = ${id} FOR UPDATE`;
      const record = await tx.fleetTransfer.findUnique({ where: { id } });
      if (!record) throw new NotFoundException('Không tìm thấy hồ sơ điều chuyển.');
      if (record.workflowVersion === 1) throw new BadRequestException('Xử lý hồ sơ trong quy trình phân bổ xe, không sửa đè hiệu lực.');
      const transitions = { validate: ['PENDING_CHECK', 'VALIDATED'], return: ['PENDING_CHECK', 'RETURNED'], handover: ['VALIDATED', 'HANDED_OVER'], receive: ['HANDED_OVER', 'COMPLETED'] };
      const [expected, stage] = transitions[dto.action];
      if (record.stage !== expected) throw new ConflictException('Hồ sơ không ở bước phù hợp. Vui lòng tải lại danh sách.');
      const ids = actor.permissionGroupId ? await scopedManagementUnitIds(tx, actor) ?? [] : [];
      if (!this.allowedActions(record, actor, ids).includes(dto.action))
        throw new ForbiddenException('Không có quyền xác nhận bước này cho đơn vị của phiếu.');
      if (dto.action !== 'return' && (await effectiveAllocation(tx, type, assetId, new Date()))) throw new ConflictException('Xe đã có biên bản hiệu lực. Xử lý thay đổi đơn vị qua luồng giao nhận hiện tại.');
      if (dto.action !== 'return' && record.kind === 'TRANSFER') await this.assertNoOpenBorrowing(tx, borrowingAssetWhere(type, assetId));
      const source = record.sourceSnapshot as { assignedUnitCode: string | null; managementUnitId: number | null };
      if (dto.action !== 'return' && (asset.assignedUnitCode !== source.assignedUnitCode || asset.managementUnitId !== source.managementUnitId)) throw new ConflictException('Đơn vị hiện tại đã thay đổi từ lúc lập đề nghị. Cần kiểm tra lại hồ sơ.');
      if (dto.action === 'receive') await this.applyUnit(tx, record, asset);
      const event = await this.event(tx, actor, dto.action, dto.note.trim(), dto.documentRef);
      const updated = await tx.fleetTransfer.update({ where: { id }, data: {
        stage, events: [...record.events as Prisma.JsonArray, event] as Prisma.InputJsonArray,
        ...(dto.action === 'validate' ? { checkResult: dto.note.trim() } : {}),
        ...(dto.action === 'return' ? { returnReason: dto.note.trim() } : {}),
        ...(dto.action === 'receive' ? { receivedAt: new Date() } : {}),
        ...(dto.documentRef?.trim() ? { documentRef: dto.documentRef.trim() } : {}),
      } });
      await this.audit(tx, id, actor, dto.action.toUpperCase(), { stage: record.stage, sourceSnapshot: record.sourceSnapshot }, { stage, toUnitId: record.toUnitId, toUnitCode: record.toUnitCode }, dto.note);
      return { ...updated, allowedActions: this.allowedActions(updated, actor, ids) };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
  }

  private correctedDate(dto: CorrectFleetHandoverDateDto, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN) throw new ForbiddenException('Chỉ Admin / người quản lý phần mềm được sửa ngày bàn giao.');
    if (!dto.note?.trim()) throw new BadRequestException('Cần nhập lý do chỉnh sửa ngày bàn giao.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dto.handoverDate) || !Number.isFinite(Date.parse(dto.handoverDate)) || new Date(dto.handoverDate).toISOString().slice(0, 10) !== dto.handoverDate) throw new BadRequestException('Ngày bàn giao không hợp lệ.');
    return new Date(`${dto.handoverDate}T00:00:00+07:00`);
  }

  async correctHandoverDate(id: number, dto: CorrectFleetHandoverDateDto, actor: OperationalActor) {
    const date = this.correctedDate(dto, actor);
    return this.prisma.$transaction(async tx => {
      const identity = await tx.fleetTransfer.findUnique({ where: { id }, select: { vehicleId: true, implementId: true } });
      if (!identity) throw new NotFoundException('Không tìm thấy hồ sơ điều chuyển.');
      const type = identity.vehicleId ? 'VEHICLE' : 'IMPLEMENT';
      const assetId = identity.vehicleId || identity.implementId!;
      await this.lockAsset(tx, type, assetId, true);
      await tx.$queryRaw`SELECT id FROM fleet_transfers WHERE id = ${id} FOR UPDATE`;
      const record = await tx.fleetTransfer.findUnique({ where: { id } });
      if (!record) throw new NotFoundException('Không tìm thấy lần bàn giao.');
      if (record.workflowVersion === 1) throw new BadRequestException('Không sửa đè ngày của hồ sơ phân bổ xe đã lập, xử lý lại biên bản trước xác nhận.');
      if (record.stage === 'RETURNED') throw new BadRequestException('Hồ sơ đã trả lại không có lần bàn giao để chỉnh sửa.');
      const event = await this.event(tx, actor, 'correct_handover_date', dto.note.trim());
      if (await effectiveAllocation(tx, type, assetId, new Date())) throw new ConflictException('Xe đã có biên bản hiệu lực mới. Không sửa ngày trên phiếu cũ.');
      if (record.vehicleId && record.stage === 'COMPLETED') {
        const latest = await tx.fleetTransfer.findFirst({ where: { vehicleId: record.vehicleId, stage: 'COMPLETED' }, orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }] });
        const asset = await tx.vehicle.findUnique({ where: { id: record.vehicleId } });
        if (latest?.id === id && asset?.managementUnitId === record.toUnitId) await tx.vehicle.update({ where: { id: record.vehicleId }, data: { allocationDate: date } });
      }
      const updated = await tx.fleetTransfer.update({ where: { id }, data: { requestedDate: date, events: [...record.events as Prisma.JsonArray, { ...event, oldDate: record.requestedDate.toISOString(), newDate: date.toISOString() }] } });
      await this.audit(tx, id, actor, 'CORRECT_HANDOVER_DATE', { requestedDate: record.requestedDate.toISOString() }, { requestedDate: date.toISOString() }, dto.note.trim());
      return updated;
    });
  }

  async correctAllocationDate(vehicleId: number, dto: CorrectFleetHandoverDateDto, actor: OperationalActor) {
    const date = this.correctedDate(dto, actor);
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM vehicles WHERE id = ${vehicleId} FOR UPDATE`;
      const asset = await tx.vehicle.findUnique({ where: { id: vehicleId } });
      if (!asset) throw new NotFoundException('Không tìm thấy xe.');
      if (await tx.fleetTransfer.findFirst({ where: { vehicleId, stage: { notIn: ['RETURNED'] } } })) throw new ConflictException('Xe đã có hồ sơ giao nhận. Hãy sửa ngày tại lần bàn giao tương ứng.');
      const updated = await tx.vehicle.update({ where: { id: vehicleId }, data: { allocationDate: date } });
      await tx.operationalAuditLog.create({ data: { entityType: OperationalEntityType.VEHICLE, entityId: vehicleId, actorId: actor.id, action: 'CORRECT_ALLOCATION_DATE', oldValue: { allocationDate: asset.allocationDate?.toISOString() || null }, newValue: { allocationDate: date.toISOString() }, reason: dto.note.trim() } });
      return updated;
    });
  }
}
