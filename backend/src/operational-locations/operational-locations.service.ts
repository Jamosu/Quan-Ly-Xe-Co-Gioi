import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { OperationalLocationType, Prisma, Role, Unit } from '@prisma/client';
import { OperationalActor, scopedUnit } from '../common/utils/operational-access';
import { PrismaService } from '../prisma/prisma.service';
import { CreateOperationalLocationDto, UpdateOperationalLocationDto } from './dto/operational-location.dto';

@Injectable()
export class OperationalLocationsService {
  constructor(private readonly prisma: PrismaService) {}

  private async assertWriteScope(actor: OperationalActor, complexCode?: string | null) {
    if (actor.role === Role.SUPER_ADMIN) return;
    if (!complexCode || !await this.prisma.driverManagementAccessScope.findFirst({ where: { userId: actor.id, complexCode, managementUnitId: null, isManagerProjection: false } })) throw new ForbiddenException('Bãi nằm ngoài KLH được cấp.');
  }

  private async assertCanDeactivate(tx: Prisma.TransactionClient, id: number) {
    const links = await tx.managementUnitDepot.findMany({ where: { depotId: id }, orderBy: { managementUnitId: 'asc' } });
    for (const link of links) await tx.$queryRaw`SELECT id FROM driver_management_units WHERE id = ${link.managementUnitId} FOR UPDATE`;
    const linkedUnits = await tx.driverManagementUnit.findMany({ where: { status: 'ACTIVE', depots: { some: { depotId: id } } }, include: { depots: { include: { depot: true } } } });
    if (linkedUnits.some(unit => !unit.depots.some(link => link.depotId !== id && link.depot.active))) throw new ConflictException('Đây là bãi hoạt động cuối cùng của một phạm vi. Gắn bãi khác trước khi ngưng.');
    if (linkedUnits.some(unit => unit.mainDepotId === id)) throw new ConflictException('Chọn bãi chính khác cho phạm vi trước khi ngưng bãi chính hiện tại.');
  }

  findAll(query: { type?: OperationalLocationType; unit?: Unit; complexCode?: string; enterpriseCode?: string; farmCode?: string; search?: string; active?: boolean }, actor: OperationalActor) {
    const unit = actor?.role === Role.SUPER_ADMIN ? query.unit : scopedUnit(actor, query.unit);
    const where: Prisma.OperationalLocationWhereInput = {
      ...(query.type ? { type: query.type } : {}),
      ...(query.active !== undefined ? { active: query.active } : {}),
      ...(query.complexCode ? { complexCode: query.complexCode } : {}),
      ...(query.enterpriseCode ? { enterpriseCode: query.enterpriseCode } : {}),
      ...(query.farmCode ? { farmCode: query.farmCode } : {}),
      ...((unit || query.search) ? { AND: [
        ...(unit ? [{ OR: [{ unit }, { unit: null }] }] : []),
        ...(query.search ? [{ OR: [{ code: { contains: query.search } }, { name: { contains: query.search } }, { address: { contains: query.search } }] }] : []),
      ] } : {}),
    };
    return this.prisma.operationalLocation.findMany({ where, orderBy: [{ type: 'asc' }, { name: 'asc' }] });
  }

  async create(dto: CreateOperationalLocationDto, actor: OperationalActor) {
    await this.assertWriteScope(actor, dto.complexCode || dto.unit);
    const unit = scopedUnit(actor, dto.unit) ?? dto.unit;
    const existing = await this.prisma.operationalLocation.findUnique({ where: { code: dto.code.trim() } });
    if (existing) throw new ConflictException(`Mã vị trí ${dto.code} đã tồn tại.`);
    return this.prisma.operationalLocation.create({ data: { ...dto, code: dto.code.trim(), name: dto.name.trim(), unit } });
  }

  async update(id: number, dto: UpdateOperationalLocationDto, actor: OperationalActor) {
    const current = await this.prisma.operationalLocation.findUnique({ where: { id } });
    if (!current) throw new NotFoundException(`Không tìm thấy vị trí #${id}.`);
    await this.assertWriteScope(actor, current.complexCode || current.unit);
    await this.assertWriteScope(actor, dto.complexCode || dto.unit || current.complexCode || current.unit);
    const unit = dto.unit !== undefined ? (scopedUnit(actor, dto.unit) ?? dto.unit) : current.unit;
    return this.prisma.$transaction(async tx => {
      if (dto.active === false) await this.assertCanDeactivate(tx, id);
      if ((dto.complexCode !== undefined && dto.complexCode !== current.complexCode || dto.type !== undefined && dto.type !== current.type)
        && await tx.managementUnitDepot.count({ where: { depotId: id } })) throw new ConflictException('Bãi đang gắn với phạm vi; không được đổi KLH hoặc loại vị trí.');
      return tx.operationalLocation.update({ where: { id }, data: { ...dto, unit } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }

  async remove(id: number) {
    const item = await this.prisma.operationalLocation.findUnique({ where: { id }, include: { _count: true } });
    if (!item) throw new NotFoundException('Không tìm thấy nơi tập kết.');
    if (Object.values(item._count).some((count) => count > 0)) throw new ConflictException('Nơi tập kết đang có dữ liệu tham chiếu. Hãy ngưng hoạt động.');
    try { return await this.prisma.operationalLocation.delete({ where: { id } }); }
    catch (error) { if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') throw new ConflictException('Nơi tập kết đang được sử dụng. Hãy ngưng hoạt động.'); throw error; }
  }

  async deactivate(id: number, actor?: OperationalActor) {
    const current = await this.prisma.operationalLocation.findUnique({ where: { id } });
    if (!current) throw new NotFoundException(`Không tìm thấy vị trí #${id}.`);
    if (actor) await this.assertWriteScope(actor, current.complexCode || current.unit);
    return this.prisma.$transaction(async tx => {
      await this.assertCanDeactivate(tx, id);
      return tx.operationalLocation.update({ where: { id }, data: { active: false } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  }
}
