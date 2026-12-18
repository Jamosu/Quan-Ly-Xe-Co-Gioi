import { delegatedAdministration } from '../permissions/permission-catalog';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { CatalogType, Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { GPS_MAP_LAYERS, GpsMapSettingsDto } from './dto/gps-map-settings.dto';

@Injectable()
export class GpsMapSettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async read() {
    const rows = await this.prisma.catalogItem.findMany({ where: { type: CatalogType.GPS_MAP_LAYER } });
    const google = rows.find(row => row.code === 'GOOGLE_STREET');
    const googleApiKey = String((google?.metadataJson as Prisma.JsonObject)?.googleApiKey || '');
    const layers = GPS_MAP_LAYERS.map(layer => {
      const row = rows.find(item => item.code === layer.id);
      return { ...layer, enabled: row ? row.status === 'HOAT_DONG' : true, ready: layer.provider !== 'GOOGLE' || !!googleApiKey, createdUser: row?.createdUser ?? null, createdAt: row?.createdAt ?? null, updatedUser: row?.updatedUser ?? null, updatedAt: row?.updatedAt ?? null };
    });
    const savedDefault = rows.find(row => (row.metadataJson as Prisma.JsonObject)?.default === true)?.code;
    const defaultLayer = layers.find(layer => layer.id === savedDefault && layer.enabled && layer.ready)?.id || layers.find(layer => layer.id === 'ARCGIS_SATELLITE' && layer.enabled)?.id || layers.find(layer => layer.enabled && layer.ready)?.id;
    return { layers, defaultLayer: defaultLayer || 'OSM', googleApiKey };
  }

  async save(dto: GpsMapSettingsDto, actor: OperationalActor) {
    if (actor.role !== Role.SUPER_ADMIN && !delegatedAdministration(actor, 'gpsMapAdministration', 'edit')) throw new ForbiddenException('Chỉ Admin được sửa danh mục bản đồ GPS.');
    try { await this.prisma.$transaction(async tx => {
      const keyRow = await tx.catalogItem.findUnique({ where: { id: 'gps-map-GOOGLE_STREET' } });
      const oldKey = String((keyRow?.metadataJson as Prisma.JsonObject)?.googleApiKey || '');
      const key = dto.googleApiKey === undefined ? oldKey : dto.googleApiKey || '';
      if (!dto.layers.find(layer => layer.id === dto.defaultLayer)?.enabled || (dto.defaultLayer.startsWith('GOOGLE_') && !key)) throw new BadRequestException('Lớp mặc định phải được bật và có API key nếu dùng Google.');
      for (const layer of GPS_MAP_LAYERS) {
        const enabled = dto.layers.find(item => item.id === layer.id)?.enabled;
        const metadataJson = { default: dto.defaultLayer === layer.id, ...(layer.id === 'GOOGLE_STREET' ? { googleApiKey: key } : {}) };
        const data = { status: enabled ? 'HOAT_DONG' : 'NGUNG_HOAT_DONG', metadataJson, updatedUser: `User #${actor.id}` };
        await tx.catalogItem.upsert({ where: { id: `gps-map-${layer.id}` }, create: { id: `gps-map-${layer.id}`, code: layer.id, name: layer.name, type: CatalogType.GPS_MAP_LAYER, normalizedKey: layer.id, createdUser: `User #${actor.id}`, ...data }, update: data });
      }
      await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', entityId: null, actorId: actor.id, action: 'GPS_MAP_SETTINGS_UPDATED', reason: 'Cập nhật danh mục bản đồ GPS', newValue: { layers: dto.layers.map(layer => ({ id: layer.id, enabled: layer.enabled })), defaultLayer: dto.defaultLayer, hasGoogleKey: !!key, keyChanged: oldKey !== key } } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }); }
    catch (error) {
      if (error instanceof BadRequestException) throw error;
      if (error?.code === 'P2034') throw new ConflictException('Cấu hình vừa được cập nhật. Tải lại danh mục trước khi lưu.');
      throw new ServiceUnavailableException('Không lưu được cấu hình bản đồ. Kiểm tra kết nối và tải lại danh mục.');
    }
    return this.read();
  }
}
