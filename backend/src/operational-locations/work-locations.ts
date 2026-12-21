import { workLocationLabel } from '../common/utils/work-location-label';
import { excelChoiceLabel } from '../common/utils/work-plan-excel-columns';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/unit-operations-scope';
import { headerViewScope } from '../common/utils/header-view-scope';
import { organizationCatalogSelect, organizationCatalogTree, organizationCatalogTypes } from '../common/utils/organization-catalog-tree';
import { isWorkLocationLead, PermissionAction, permits, withWorkLocationPermissions, WORKSITES } from '../permissions/permission-catalog';
import { ProposeWorkLocationDto } from './work-location.dto';

export type LocationDb = PrismaService | Prisma.TransactionClient;
export function hasGlobalWorkLocationScope(actor: OperationalActor) {
  return actor.role === 'SUPER_ADMIN' || actor.application === 'FLEET' && !!actor.permissionGroup?.isActive && isWorkLocationLead(actor.permissionGroup.code);
}
export function canUseWorkLocation(actor: OperationalActor, screen: typeof WORKSITES | 'workLocationProposals', action: PermissionAction) {
  if (actor.role === 'SUPER_ADMIN') return true;
  const group = actor.permissionGroup;
  return actor.application === 'FLEET' && !!group?.isActive && permits(withWorkLocationPermissions(group.code, group.permissions), screen, action);
}
export function requireWorkLocationPermission(actor: OperationalActor, screen: typeof WORKSITES | 'workLocationProposals', action: PermissionAction) {
  if (!canUseWorkLocation(actor, screen, action))
    throw new ForbiddenException('Chưa được cấp quyền thực hiện thao tác vị trí này.');
}
export function workLocationScope(db: LocationDb, actor: OperationalActor) {
  return headerViewScope.exit(() => hasGlobalWorkLocationScope(actor) ? Promise.resolve(null) : scopedManagementUnitIds(db, { ...actor, role: 'FARM_MANAGER' }));
}
export async function assertWorkLocationUnit(db: LocationDb, actor: OperationalActor, id: number) {
  const scope = await workLocationScope(db, actor);
  if (scope && !scope.includes(id)) throw new ForbiddenException('Vị trí nằm ngoài khu vực hoặc xí nghiệp được cấp.');
  const unit = await headerViewScope.exit(() => db.driverManagementUnit.findUnique({ where: { id } }));
  if (!unit || unit.status !== 'ACTIVE') throw new NotFoundException('Không tìm thấy đơn vị đang hoạt động.');
  return unit;
}
export function workLocationConflict(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2025', 'P2034'].includes(error.code)) throw new ConflictException('Vị trí hoặc dữ liệu liên quan vừa thay đổi. Tải lại và kiểm tra trước khi gửi lại.');
  throw error;
}
export const locationKey = (value: string) => value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('vi-VN');
const proposalKey = (unitId: number, name: string) => createHash('sha256').update(`${unitId}:${locationKey(name)}`).digest('hex');
export interface WorkLocationChoice { id: string; code: string; name: string; label: string; farmName: string; status?: string }

export async function unitLocationChoices(db: LocationDb, unitId: number): Promise<WorkLocationChoice[]> {
  const unit = await db.driverManagementUnit.findUniqueOrThrow({ where: { id: unitId } });
  const [rows, sites, pending] = await headerViewScope.exit(() => Promise.all([
    db.catalogItem.findMany({ where: { type: { in: [...organizationCatalogTypes] }, deletedUser: null }, select: organizationCatalogSelect }),
    db.operationalLocation.findMany({ where: { type: 'WORKSITE', active: true, complexCode: unit.complexCode, enterpriseCode: unit.code } }),
    db.workLocationProposal.findMany({ where: { managementUnitId: unit.id, status: 'PENDING' } }),
  ]));
  const tree = organizationCatalogTree(rows), enterprise = tree.enterpriseForUnit(unit);
  const result: WorkLocationChoice[] = sites.map(row => ({ id: `SITE:${row.id}`, code: row.code, name: row.name, label: row.name, farmName: 'Vị trí làm việc' }));
  for (const row of rows) {
    if (!['PLOT', 'LAND_PARCEL'].includes(row.type) || row.status !== 'HOAT_DONG') continue;
    const plot = row.type === 'PLOT' ? row : tree.parent(row), farm = plot && tree.parent(plot);
    if (!enterprise || enterprise.status !== 'HOAT_DONG' || !plot || plot.status !== 'HOAT_DONG' || farm?.status !== 'HOAT_DONG' || tree.parent(farm)?.id !== enterprise.id) continue;
    const short = (name: string, prefix: string) => {
      const number = name.match(new RegExp(`^${prefix}\\s+(\\d+)(?=\\s|[,.]|$)`, 'iu'))?.[1];
      return number ? `${prefix} ${number.padStart(2, '0')}` : name;
    };
    result.push({ id: row.id, code: row.code, name: row.name, label: row.type === 'PLOT' ? short(row.name, 'Lô') : `${short(plot.name, 'Lô')} ${short(row.name, 'Thửa')}`, farmName: farm.name });
  }
  result.push(...pending.map(row => ({ id: `PROPOSAL:${row.id}`, code: '', name: row.name, label: row.name, farmName: 'Đề xuất chờ duyệt', status: row.status })));
  return result.sort((a, b) => a.label.localeCompare(b.label, 'vi') || a.farmName.localeCompare(b.farmName, 'vi'));
}

export async function notifyLocationProposal(db: LocationDb, id: number) {
  const row = await db.workLocationProposal.findUniqueOrThrow({ where: { id }, include: { managementUnit: true } });
  const users = await db.user.findMany({ where: { application: 'FLEET', isActive: true, OR: [{ role: 'SUPER_ADMIN' }, { permissionGroup: { code: 'A03', isActive: true } }] }, include: { permissionGroup: true } });
  for (const user of users) {
    if (user.role !== 'SUPER_ADMIN') {
      const permissions = withWorkLocationPermissions(user.permissionGroup?.code, user.permissionGroup?.permissions);
      if (!permits(permissions, 'workLocationProposals', 'approve')) continue;
      const scope = await workLocationScope(db, user);
      if (scope && !scope.includes(row.managementUnitId)) continue;
    }
    await db.alertEvent.upsert({ where: { dedupeKey: `WORK_LOCATION_PROPOSED:${id}:${row.version}:${user.id}` }, update: {}, create: {
      dedupeKey: `WORK_LOCATION_PROPOSED:${id}:${row.version}:${user.id}`, sourceType: 'WORK_LOCATION_PROPOSAL', sourceId: String(id), category: 'SYSTEM', severity: 'INFO', alertType: 'WORK_LOCATION_PROPOSED',
      managementUnitId: row.managementUnitId, complexCode: row.managementUnit.complexCode,
      title: 'Vị trí làm việc chờ duyệt', message: `${row.name} · ${row.managementUnit.name}`, targetUrl: `/danh-muc/de-xuat-vi-tri?proposalId=${id}`,
      metadataJson: { recipientId: user.id, proposalId: id },
    } });
  }
}

export async function proposeWorkLocation(db: LocationDb, dto: ProposeWorkLocationDto, actor: OperationalActor, source: string) {
  await assertWorkLocationUnit(db, actor, dto.managementUnitId);
  const name = dto.name.normalize('NFC').trim().replace(/\s+/gu, ' ');
  if (!name || name.length > 191) throw new BadRequestException('Tên vị trí đề xuất phải từ 1 đến 191 ký tự.');
  const key = proposalKey(dto.managementUnitId, name);
  const existing = await db.workLocationProposal.findUnique({ where: { normalizedKey: key } });
  if (existing) {
    if (existing.status === 'REJECTED') throw new ConflictException('Vị trí đã bị từ chối. Mở Đề xuất vị trí để chỉnh sửa và gửi lại.');
    if (existing.status === 'APPROVED' && !await db.operationalLocation.findFirst({ where: { id: existing.approvedLocationId || -1, active: true } })) throw new ConflictException('Vị trí đã duyệt đang ngưng hoạt động. Kiểm tra danh mục trước khi dùng lại.');
    return existing;
  }
  const event = { action: 'SUBMIT', actorId: actor.id, at: new Date().toISOString(), source };
  const row = await db.workLocationProposal.create({ data: { managementUnitId: dto.managementUnitId, name, normalizedKey: key,
    detailsJson: { code: dto.code?.trim() || '', regionName: dto.regionName?.trim() || '', address: dto.address?.trim() || '', source,
      ...(dto.lat == null ? {} : { lat: dto.lat }), ...(dto.lng == null ? {} : { lng: dto.lng }), ...(dto.geofenceRadiusM == null ? {} : { geofenceRadiusM: dto.geofenceRadiusM }) }, historyJson: [event], createdById: actor.id } });
  await notifyLocationProposal(db, row.id);
  await db.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', entityId: row.id, actorId: actor.id, action: 'WORK_LOCATION_PROPOSE', newValue: { name, managementUnitId: dto.managementUnitId, source } } });
  return row;
}

export function matchingLocationChoices(choices: WorkLocationChoice[], name: string) {
  return choices.filter(row => [row.name, row.label, row.code, row.code ? `${row.code} · ${row.name}` : '', excelChoiceLabel(row.code, row.label, row.farmName), excelChoiceLabel('', row.label, row.farmName), workLocationLabel(row)].some(value => value && locationKey(value) === name));
}

export async function resolveWorkLocation(db: LocationDb, actor: OperationalActor, input: { managementUnitId: number; workLocation: string; workLocationId?: string | null; proposeWorkLocation?: boolean }, source: string, preview = false, inherited?: { workLocation: string; workLocationId?: string | null }) {
  await assertManagementUnitAccess(db, actor, input.managementUnitId);
  if (inherited?.workLocationId && input.workLocation === inherited.workLocation && (!input.workLocationId || input.workLocationId === inherited.workLocationId)) return inherited.workLocationId;
  const choices = await unitLocationChoices(db, input.managementUnitId);
  const name = locationKey(input.workLocation);
  const matching = matchingLocationChoices(choices, name);
  const selected = input.workLocationId ? matching.find(row => row.id === input.workLocationId) : matching.length === 1 ? matching[0] : undefined;
  if (selected) return selected.id;
  const error = (message: string, canProposeWorkLocation = false) => new BadRequestException({ message, fieldErrors: { workLocation: [message] }, canProposeWorkLocation, locationSuggestions: matching.map(row => ({ id: row.id, label: row.label, farmName: row.farmName })) });
  if (input.workLocationId) throw error('Vị trí không khớp tên hoặc không thuộc đơn vị đã chọn. Chọn lại vị trí.');
  if (matching.length > 1) throw error('Chọn Lô/Thửa thuộc trang trại tương ứng trong danh sách gợi ý.');
  if (!name) throw error('Nhập vị trí làm việc.');
  if (input.workLocation.trim().length > 191) throw error('Tên vị trí đề xuất không quá 191 ký tự.');
  if (!input.proposeWorkLocation) throw error('Vị trí chưa có trong đơn vị. Chọn vị trí hiện có hoặc xác nhận Đề xuất thêm mới.', true);
  if (preview) {
    const prior = await db.workLocationProposal.findUnique({ where: { normalizedKey: proposalKey(input.managementUnitId, input.workLocation) } });
    if (prior?.status === 'REJECTED') throw error('Vị trí đã bị từ chối. Mở Đề xuất vị trí để sửa và gửi lại.');
    return null;
  }
  const proposal = await proposeWorkLocation(db, { managementUnitId: input.managementUnitId, name: input.workLocation }, actor, source);
  return proposal.approvedLocationId ? `SITE:${proposal.approvedLocationId}` : `PROPOSAL:${proposal.id}`;
}

export async function assertOwnLandWrite(db: LocationDb, actor: OperationalActor, before: Partial<Prisma.CatalogItemUncheckedCreateInput> | null, input: Partial<Prisma.CatalogItemUncheckedCreateInput>, extraRows: Prisma.CatalogItemGetPayload<{ select: typeof organizationCatalogSelect }>[] = []) {
  if (actor.role === 'SUPER_ADMIN') return;
  if (!actor.permissionGroup?.isActive || !permits(actor.permissionGroup.permissions, 'ownLandCatalogs', before ? 'edit' : 'create')) throw new ForbiddenException('Chưa được cấp quyền quản lý Trang trại/Lô/Thửa.');
  const rows = await headerViewScope.exit(() => db.catalogItem.findMany({ where: { type: { in: [...organizationCatalogTypes] }, deletedUser: null }, select: organizationCatalogSelect }));
  const combined = [...rows.filter(row => !extraRows.some(extra => extra.id === row.id)), ...extraRows];
  const tree = organizationCatalogTree(combined), scope = await scopedManagementUnitIds(db, actor);
  const units = await db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { id: { in: scope } } : {}) } });
  const enterpriseIds = new Set(units.map(unit => tree.enterpriseForUnit(unit)?.id).filter(Boolean));
  const check = (item: Partial<Prisma.CatalogItemUncheckedCreateInput>) => {
    if (!['FARM', 'PLOT', 'LAND_PARCEL'].includes(String(item.type))) throw new ForbiddenException('Quyền này chỉ dành cho Trang trại, Lô và Thửa.');
    const node = { ...item, id: item.id || '__candidate__' } as typeof combined[number];
    let current: typeof node | undefined = node;
    const seen = new Set<string>();
    while (current && current.type !== 'ENTERPRISE' && !seen.has(current.id)) { seen.add(current.id); current = tree.parent(current); }
    if (!current || current.type !== 'ENTERPRISE' || !enterpriseIds.has(current.id)) throw new ForbiddenException('Trang trại/Lô/Thửa nằm ngoài đơn vị được giao hoặc chưa liên kết cơ cấu công ty.');
  };
  if (before) check(before);
  check({ ...before, ...input, metadataJson: { ...(before?.metadataJson as Prisma.JsonObject), ...(input.metadataJson as Prisma.JsonObject) } });
}
