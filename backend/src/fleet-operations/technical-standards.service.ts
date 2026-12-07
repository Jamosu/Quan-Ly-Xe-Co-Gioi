import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { permits } from '../permissions/permission-catalog';
import { reportDay, ReportValues } from '../daily-reports/daily-report-values';
import { OperationTransitionDto, StandardDto } from './fleet-operations.dto';
import { privateDocumentPath, storePlanDocument } from './plan-extraction';

export const operationJson = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonObject;
export function requireOperation(actor: OperationalActor, screen: string, action: 'view' | 'create' | 'edit' | 'approve' | 'confirm' | 'cancel') {
  if (actor.role !== Role.SUPER_ADMIN && (!actor.permissionGroup?.isActive || !permits(actor.permissionGroup.permissions, screen, action))) throw new ForbiddenException('Chưa được cấp quyền thực hiện thao tác này.');
}
@Injectable()
export class TechnicalStandardsService {
  constructor(private readonly db: PrismaService) {}
  async complexes(actor: OperationalActor) {
    const scope = await scopedManagementUnitIds(this.db, actor);
    const units = await this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { id: { in: scope } } : {}) }, select: { complexCode: true } });
    return [...new Set(units.map(row => row.complexCode))];
  }
  private async access(actor: OperationalActor, complex: string) {
    if (!(await this.complexes(actor)).includes(complex)) throw new ForbiddenException('Định mức nằm ngoài phạm vi KLH được cấp.');
  }
  async list(actor: OperationalActor) {
    const complexes = await this.complexes(actor);
    return this.db.fleetTechnicalStandard.findMany({ where: { complexCode: { in: complexes } }, include: { vehicleType: { select: { name: true } }, job: { select: { name: true } }, createdBy: { select: { fullName: true } }, approvedBy: { select: { fullName: true } } }, orderBy: [{ effectiveFrom: 'desc' }, { id: 'desc' }] });
  }
  async context(actor: OperationalActor) {
    const [complexes, vehicleTypes, jobs] = await Promise.all([this.complexes(actor), this.db.vehicleType.findMany({ select: { id: true, name: true, allowedWorkItems: { select: { id: true } } }, orderBy: { name: 'asc' } }), this.db.catalogItem.findMany({ where: { type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', metadataJson: { path: '$.usage', equals: 'WORK' } }, select: { id: true, name: true, code: true } })]);
    return { complexes, vehicleTypes, jobs };
  }
  async save(dto: StandardDto, actor: OperationalActor, id?: number) { throw new BadRequestException('UC04 đã chuyển sang định mức theo mã xe, lưu minh chứng và áp dụng ngay.'); }
  async transition(id: number, dto: OperationTransitionDto, actor: OperationalActor) { throw new BadRequestException('Định mức theo mã xe không cần cấp duyệt.'); }
  async attach(id: number, expectedVersion: number, file: Express.Multer.File, actor: OperationalActor) { throw new BadRequestException('Đính kèm minh chứng ngay trong popup Cập nhật Xe/MMTB.'); }
  async document(id: number, actor: OperationalActor) {
    const row = await this.db.fleetTechnicalStandard.findUnique({ where: { id } });
    if (!row?.documentPath) throw new NotFoundException('Chưa có văn bản đính kèm.');
    await this.access(actor, row.complexCode);
    return { path: privateDocumentPath(row.documentPath), name: row.documentName };
  }
  async apply(tx: Prisma.TransactionClient, context: { complexCode: string; vehicleTypeId?: number | null; jobId: string; reportDate: Date; outputUnit: string }, values: ReportValues, prior?: ReportValues) {
    if (prior && prior.technicalStandardId == null) return { ...values, technicalStandardId: null };
    let standard: ReportValues;
    if (prior?.technicalStandardId != null) standard = Object.fromEntries(Object.entries(prior).filter(([key]) => key.startsWith('technicalStandard') || key === 'productivityNorm'));
    else {
      return { ...values, technicalStandardId: null };
    }
    const basis = standard.technicalStandardFuelBasis;
    if (basis !== 'OUTPUT' && basis !== values.meterType) throw new BadRequestException(`Định mức được duyệt tính theo ${basis === 'HOURS' ? 'giờ máy' : 'km'}; chọn đúng loại đồng hồ.`);
    const amount = basis === 'OUTPUT' ? values.actualOutput : values.operatingTotal;
    const standardFuel = amount == null ? null : Math.round(Number(amount) * Number(standard.technicalStandardFuelRate) * 1e6) / 1e6;
    if (standardFuel != null && !Number.isFinite(standardFuel)) throw new BadRequestException('Số liệu vượt giới hạn tính nhiên liệu.');
    return { ...values, ...standard, fuelRate: standard.technicalStandardFuelRate, standardFuel };
  }
}
