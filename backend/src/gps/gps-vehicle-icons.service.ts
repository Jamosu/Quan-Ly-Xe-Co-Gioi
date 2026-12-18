import { delegatedAdministration } from '../permissions/permission-catalog';
import { randomUUID } from 'crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CatalogType, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { GpsVehicleIconDto } from './dto/gps-vehicle-icon.dto';

export function validateGpsIconImage(value: string | null | undefined) {
  if (value == null) return;
  const match = /^data:image\/(png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new BadRequestException('Chọn ảnh PNG hoặc WebP hợp lệ.');
  const bytes = Buffer.from(match[2], 'base64');
  const valid = match[1] === 'png'
    ? bytes.length >= 33 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && bytes.toString('ascii', 12, 16) === 'IHDR'
    : bytes.length >= 20 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (!valid || bytes.length > 65536 || bytes.toString('base64') !== match[2]) throw new BadRequestException('Ảnh PNG/WebP phải hợp lệ và không vượt 64 KB.');
}

export function gpsIconData(row: { code: string; name: string; status: string; metadataJson: Prisma.JsonValue | null; deletedUser?: string | null }) {
  const image = (row.metadataJson as Prisma.JsonObject | null)?.imageDataUrl;
  return { code: row.code, name: row.name, enabled: row.status === 'HOAT_DONG' && !row.deletedUser, imageDataUrl: typeof image === 'string' ? image : null };
}

@Injectable()
export class GpsVehicleIconsService {
  constructor(private readonly prisma: PrismaService) {}
  async read() {
    const rows = await this.prisma.catalogItem.findMany({ where: { type: CatalogType.GPS_VEHICLE_ICON, deletedUser: null }, orderBy: { code: 'asc' } });
    return rows.map(row => ({ ...gpsIconData(row), createdUser: row.createdUser, createdAt: row.createdAt, updatedUser: row.updatedUser, updatedAt: row.updatedAt }));
  }
  async create(dto: GpsVehicleIconDto, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN && !delegatedAdministration(actor, 'gpsIconAdministration', 'create')) throw new ForbiddenException('Chỉ Admin được thêm biểu tượng GPS.');
    if (!dto.name.trim() || !dto.imageDataUrl) throw new BadRequestException('Nhập tên và tải ảnh cho biểu tượng mới.');
    validateGpsIconImage(dto.imageDataUrl);
    const code = `icon-${randomUUID().replace(/-/g, '').slice(0, 26)}`;
    await this.prisma.$transaction(async tx => {
      await tx.catalogItem.create({ data: { id: `gps-icon-${code}`, type: CatalogType.GPS_VEHICLE_ICON, code, normalizedKey: code, name: dto.name.trim(), status: dto.enabled ? 'HOAT_DONG' : 'TAM_DUNG', metadataJson: { imageDataUrl: dto.imageDataUrl }, createdUser: `User #${actor.id}`, updatedUser: `User #${actor.id}` } });
      await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', entityId: null, actorId: actor.id, action: 'GPS_VEHICLE_ICON_CREATED', newValue: { code, name: dto.name.trim(), enabled: dto.enabled, hasCustomImage: true }, reason: 'Thêm biểu tượng xe GPS' } });
    });
    return this.read();
  }

  async remove(code: string, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN && !delegatedAdministration(actor, 'gpsIconAdministration', 'delete')) throw new ForbiddenException('Chỉ Admin được xóa biểu tượng GPS.');
    try {
      await this.prisma.$transaction(async tx => {
        const row = await tx.catalogItem.findFirst({ where: { type: CatalogType.GPS_VEHICLE_ICON, code, deletedUser: null } });
        if (!row) throw new NotFoundException('Không tìm thấy biểu tượng GPS.');
        if (await tx.vehicle.count({ where: { gpsIcon: code } })) throw new ConflictException('Biểu tượng đang được xe sử dụng. Chọn biểu tượng khác cho các xe đó trước khi xóa.');
        await tx.catalogItem.update({ where: { id: row.id, updatedAt: row.updatedAt }, data: { status: 'TAM_DUNG', deletedUser: `User #${actor.id}`, deletedDate: new Date().toISOString(), updatedUser: `User #${actor.id}` } });
        await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', entityId: null, actorId: actor.id, action: 'GPS_VEHICLE_ICON_DELETED', oldValue: { code, name: row.name }, reason: 'Xóa biểu tượng khỏi danh mục, giữ bản ghi và lịch sử' } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (['P2025', 'P2034'].includes(error?.code)) throw new ConflictException('Biểu tượng vừa được cập nhật hoặc gán cho xe. Tải lại trước khi xóa.');
      throw error;
    }
    return this.read();
  }

  async save(code: string, dto: GpsVehicleIconDto, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN && !delegatedAdministration(actor, 'gpsIconAdministration', 'edit')) throw new ForbiddenException('Chỉ Admin được sửa danh mục biểu tượng GPS.');
    if (!dto.name.trim()) throw new BadRequestException('Nhập tên biểu tượng.');
    validateGpsIconImage(dto.imageDataUrl);
    try {
      await this.prisma.$transaction(async tx => {
        const row = await tx.catalogItem.findFirst({ where: { type: CatalogType.GPS_VEHICLE_ICON, code, deletedUser: null } });
        if (!row) throw new NotFoundException('Không tìm thấy biểu tượng GPS.');
        const metadata = (row.metadataJson || {}) as Prisma.JsonObject;
        const imageDataUrl = dto.imageDataUrl === undefined ? metadata.imageDataUrl ?? null : dto.imageDataUrl;
        if (code.startsWith('icon-') && !imageDataUrl) throw new BadRequestException('Biểu tượng tự thêm phải có ảnh.');
        await tx.catalogItem.update({ where: { id: row.id, updatedAt: row.updatedAt }, data: { name: dto.name.trim(), status: dto.enabled ? 'HOAT_DONG' : 'TAM_DUNG', metadataJson: { ...metadata, imageDataUrl }, updatedUser: `User #${actor.id}` } });
        await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', entityId: null, actorId: actor.id, action: 'GPS_VEHICLE_ICON_UPDATED', oldValue: { code, name: row.name, enabled: row.status === 'HOAT_DONG' && !row.deletedUser, hasCustomImage: !!metadata.imageDataUrl }, newValue: { code, name: dto.name.trim(), enabled: dto.enabled, hasCustomImage: !!imageDataUrl }, reason: 'Cập nhật danh mục biểu tượng xe GPS' } });
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (['P2025', 'P2034'].includes(error?.code)) throw new ConflictException('Biểu tượng vừa được cập nhật. Tải lại trước khi lưu.');
      throw error;
    }
    return this.read();
  }
}
