import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { OperationalActor } from '../common/utils/operational-access';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { delegatedAdministration, isFleetKmzAdmin, permitsGpsKmzUpload } from '../permissions/permission-catalog';
import { entryComplexes } from '../permissions/entry-scope';
import { PrismaService } from '../prisma/prisma.service';
import { OverlayGeometry, parseKmz } from './kmz-overlay';

type Overlay = {
  id: string; name: string; complexCode: string; createdAt: string; createdBy: string;
  active?: boolean; updatedAt?: string; updatedBy?: string;
  layers: { id: string; name: string; count: number }[]; skipped: number;
};

type OverlayActor = OperationalActor & { code?: string };
const canReadInactive = (actor: OverlayActor) => permitsGpsKmzUpload(actor, 'view') || delegatedAdministration(actor, 'kmzAdministration', 'view');
const legacy = resolve(__dirname, '../../var/koun-mom-planning.json');
const legacyId = 'legacy-koun-mom';
const validId = /^[a-f0-9]{64}$/;

async function readJson<T>(path: string): Promise<T | undefined> {
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}

@Injectable()
export class GpsOverlayService {
  private readonly storage = resolve(process.env.GPS_OVERLAY_STORAGE || resolve(__dirname, '../../var/gps-overlays'));

  constructor(private readonly prisma: PrismaService) {}

  private async complexes(actor: OperationalActor, mapView: boolean) {
    if (actor.role === Role.SUPER_ADMIN) return null;
    const scope = await scopedManagementUnitIds(this.prisma, actor);
    if (scope === null) return actor.unit === 'TOAN_KLH' ? null : [actor.unit];
    const assigned = await entryComplexes(this.prisma, actor);
    // Unit access shares the active map only. Original files and administration keep their existing scope.
    if (!mapView || !scope.length) return assigned;
    const units = await this.prisma.driverManagementUnit.findMany({
      where: { id: { in: scope }, status: 'ACTIVE' },
      select: { complexCode: true }, distinct: ['complexCode'],
    });
    return [...new Set([...assigned, ...units.map(unit => unit.complexCode)])];
  }

  private async legacyOverlay(): Promise<Overlay | undefined> {
    const data = await readJson<{ id: string; paths: unknown[] }[]>(legacy);
    if (!data) return undefined;
    const status = await readJson<Pick<Overlay, 'active' | 'updatedAt' | 'updatedBy'>>(resolve(this.storage, legacyId, 'metadata.json'));
    return {
      id: legacyId, complexCode: 'KOUN_MOM', name: '260505_KMZ_QH KM.kmz (2 lớp thử nghiệm)',
      createdAt: '', createdBy: '', skipped: 0, ...status,
      layers: data.map(layer => ({ id: layer.id, name: layer.id === 'BOUNDARY' ? 'Ranh giới quy hoạch' : 'Trục chính KLH', count: layer.paths.length })),
    };
  }

  async list(actor: OverlayActor, complexCode = 'ALL', regionCode = 'ALL', includeInactive = false) {
    if (regionCode !== 'ALL') return [];
    return this.files(actor, complexCode, includeInactive && canReadInactive(actor) ? 'administration' : 'map');
  }

  private async files(actor: OverlayActor, complexCode: string, mode: 'map' | 'administration') {
    const codes = await this.complexes(actor, mode === 'map');
    const showInactive = mode === 'administration' && canReadInactive(actor);
    const allowed = (row: Overlay) => (showInactive || row.active !== false) &&
      (complexCode === 'ALL' || row.complexCode === complexCode) && (!codes || codes.includes(row.complexCode));
    const folders = await readdir(this.storage).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    const rows = await Promise.all(folders.filter(id => validId.test(id)).map(id => readJson<Overlay>(resolve(this.storage, id, 'metadata.json'))));
    if ((complexCode === 'ALL' || complexCode === 'KOUN_MOM') && (!codes || codes.includes('KOUN_MOM'))) rows.push(await this.legacyOverlay());
    return rows.filter((row): row is Overlay => !!row && allowed(row))
      .map(row => ({ ...row, active: row.active !== false }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async layer(actor: OperationalActor, fileId: string, layerId: string, complexCode?: string, regionCode?: string): Promise<OverlayGeometry> {
    const file = (await this.list(actor, complexCode, regionCode)).find(item => item.id === fileId);
    if (!file?.layers.some(item => item.id === layerId)) throw new NotFoundException('Không tìm thấy lớp phủ trong phạm vi đang xem.');
    if (fileId === legacyId) {
      const data = await readJson<{ id: string; paths: {lat: number; lng: number}[][] }[]>(legacy);
      const layer = data?.find(item => item.id === layerId);
      if (layer) return { points: [], polygons: [], lines: layer.paths.map(line => line.map(point => [point.lng, point.lat])) };
    } else {
      const data = await readJson<OverlayGeometry>(resolve(this.storage, fileId, layerId + '.json'));
      if (data) return data;
    }
    throw new NotFoundException('Lớp phủ đã bị xóa.');
  }

  async original(actor: OverlayActor, id: string) {
    if (!validId.test(id) || !(await this.files(actor, 'ALL', 'administration')).some(item => item.id === id)) throw new NotFoundException('Không tìm thấy tệp KMZ gốc.');
    try { return await readFile(resolve(this.storage, id, 'original.kmz')); }
    catch (error) { if (error.code === 'ENOENT') throw new NotFoundException('Tệp KMZ đã bị xóa.'); throw error; }
  }

  async uploadScope(actor: OverlayActor) {
    if (!permitsGpsKmzUpload(actor)) throw new ForbiddenException('Chỉ Admin Fleet hoặc nhóm A02/A03 có quyền được thêm KMZ.');
    if (isFleetKmzAdmin(actor)) {
      const complexes = await this.prisma.catalogItem.findMany({
        where: { type: 'COMPLEX', status: 'HOAT_DONG' },
        select: { code: true },
        distinct: ['code'],
        orderBy: { code: 'asc' },
      });
      return complexes.map(row => row.code).filter(code => code !== 'ALL');
    }
    return entryComplexes(this.prisma, actor);
  }

  async add(file: Express.Multer.File | undefined, complexCode: string, actor: OperationalActor, displayName?: string): Promise<Overlay> {
    const allowedComplexes = await this.uploadScope(actor);
    if (!file?.buffer?.length || !/\.kmz$/i.test(file.originalname)) throw new BadRequestException('Chọn tệp .kmz hợp lệ.');
    if (typeof complexCode !== 'string' || !/^[A-Z0-9_-]{1,50}$/.test(complexCode) || complexCode === 'ALL' ||
      !await this.prisma.catalogItem.findFirst({ where: { type: 'COMPLEX', code: complexCode, status: 'HOAT_DONG' }, select: { id: true } })) {
      throw new BadRequestException('Chọn khu liên hợp đang hoạt động.');
    }
    if (!allowedComplexes.includes(complexCode)) throw new ForbiddenException('Tài khoản chỉ được thêm KMZ trong khu liên hợp được giao.');
    const id = createHash('sha256').update(complexCode).update('\0').update(file.buffer).digest('hex');
    const directory = resolve(this.storage, id);
    const duplicate = () => new ConflictException('Tệp này đã có trong Danh mục lớp phủ KMZ của khu liên hợp.');
    if (await readJson(resolve(directory, 'metadata.json'))) throw duplicate();
    const { layers, skipped } = await parseKmz(file.buffer).catch(error => {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('Không đọc được tệp KMZ hoặc KML bị lỗi.');
    });
    const entry: Overlay = {
      id, name: (typeof displayName === 'string' && displayName.trim() ? displayName.trim() : file.originalname).replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 200), complexCode,
      active: true, skipped, createdAt: new Date().toISOString(), createdBy: actor.fullName || 'User #' + actor.id,
      layers: layers.map(layer => ({ id: layer.id, name: layer.name, count: layer.points.length + layer.lines.length + layer.polygons.length })),
    };
    await mkdir(this.storage, { recursive: true });
    const temp = await mkdtemp(resolve(this.storage, '.upload-'));
    try {
      await writeFile(resolve(temp, 'original.kmz'), file.buffer);
      for (const { id: layerId, name, ...geometry } of layers) {
        await writeFile(resolve(temp, layerId + '.json'), JSON.stringify(geometry));
      }
      await writeFile(resolve(temp, 'metadata.json'), JSON.stringify(entry));
      try { await rename(temp, directory); }
      catch (error) {
        if (await readJson(resolve(directory, 'metadata.json'))) throw duplicate();
        throw error;
      }
    } finally { await rm(temp, { recursive: true, force: true }); }
    return entry;
  }

  async setActive(id: string, active: boolean, actor: OverlayActor) {
    if (!isFleetKmzAdmin(actor) && !delegatedAdministration(actor, 'kmzAdministration', active ? 'edit' : 'delete')) throw new ForbiddenException('Chỉ Admin Fleet được đổi trạng thái tệp KMZ.');
    if (id !== legacyId && !validId.test(id)) throw new NotFoundException('Không tìm thấy tệp lớp phủ.');
    const directory = resolve(this.storage, id);
    const path = resolve(directory, 'metadata.json');
    const existing = id === legacyId ? await this.legacyOverlay() : await readJson<Overlay>(path);
    if (!existing) throw new NotFoundException('Không tìm thấy tệp lớp phủ.');
    if (!isFleetKmzAdmin(actor) && !(await this.files(actor, 'ALL', 'administration')).some(row => row.id === id)) throw new ForbiddenException('Lớp phủ ngoài phạm vi KLH.');
    if ((existing.active !== false) === active) return { id, active };
    const status = { active, updatedAt: new Date().toISOString(), updatedBy: actor.fullName || 'User #' + actor.id };
    if (id === legacyId) await mkdir(directory, { recursive: true });
    const temp = path + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temp, JSON.stringify(id === legacyId ? status : { ...existing, ...status }), { flag: 'wx' });
      await rename(temp, path);
    } finally {
      await rm(temp, { force: true });
    }
    return { id, active };
  }
}

