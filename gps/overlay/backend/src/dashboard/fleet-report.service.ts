import { PendingReads } from '../common/utils/pending-reads';
import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { scopedManagementUnitIds } from '../common/utils/management-scope';
import { isLiquidatedAssignedUnit } from '../common/utils/vehicle-lifecycle';
import { FleetReportDto } from './dto/fleet-report.dto';
import { resolveTransferRegion, storedTransferRegion } from '../vehicles/fleet-transfer-route';
import { receivedLoanProfileScope } from '../vehicles/fleet-profile-history-access';

const DAY = 86400000;
const OFFSET = 7 * 3600000;
export function fleetReportRange(period: FleetReportDto['period'], anchor: string, startDate?: string, endDate?: string): { start: Date; end: Date; startDate: string; endDate: string } {
  if (period === 'custom') {
    const from = fleetReportRange('day', startDate || '');
    const to = fleetReportRange('day', endDate || '');
    if (from.start > to.start) throw new BadRequestException('Đến ngày phải bằng hoặc sau Từ ngày.');
    return { start: from.start, end: to.end, startDate: from.startDate, endDate: to.endDate };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(anchor)) throw new BadRequestException('Ngày báo cáo phải có dạng YYYY-MM-DD.');
  const date = new Date(`${anchor}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== anchor) throw new BadRequestException('Ngày báo cáo không hợp lệ.');
  const start = new Date(date);
  if (period === 'week') start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
  if (period === 'month') start.setUTCDate(1);
  if (period === 'year') start.setUTCMonth(0, 1);
  const end = new Date(start);
  if (period === 'day') end.setUTCDate(end.getUTCDate() + 1);
  if (period === 'week') end.setUTCDate(end.getUTCDate() + 7);
  if (period === 'month') end.setUTCMonth(end.getUTCMonth() + 1);
  if (period === 'year') end.setUTCFullYear(end.getUTCFullYear() + 1);
  return { start: new Date(start.getTime() - OFFSET), end: new Date(end.getTime() - OFFSET), startDate: start.toISOString().slice(0, 10), endDate: new Date(end.getTime() - DAY).toISOString().slice(0, 10) };
}

@Injectable()
export class FleetReportService {
  constructor(private readonly prisma: PrismaService) {}

  private readonly pending = new PendingReads<Awaited<ReturnType<FleetReportService['buildReport']>>>();

  async getReport(filter: FleetReportDto, actor: OperationalActor) {
    if (actor.role === Role.DRIVER) throw new ForbiddenException('Tài xế không có quyền xem báo cáo tổng hợp đội xe.');
    const range = fleetReportRange(filter.period, filter.anchorDate || '', filter.startDate, filter.endDate);
    const ids = await scopedManagementUnitIds(this.prisma, actor);
    const received = ids ? receivedLoanProfileScope(actor, ids) : [];
    const complexCode = filter.complexCode && filter.complexCode !== 'ALL' ? filter.complexCode : undefined;
    const regionCode = filter.regionCode && filter.regionCode !== 'ALL' ? filter.regionCode : undefined;
    const where: Prisma.VehicleWhereInput = {
      ...(complexCode ? { complexCode } : {}),
      ...(regionCode ? { regionCode } : {}),
      ...(ids ? received.length ? { OR: [{ managementUnitId: { in: ids } }, ...received] } : { managementUnitId: { in: ids } } : {}),
    };
    // The unit list also controls transfers, independently of current vehicle ownership.
    return this.pending.run([where, ids, complexCode, regionCode, range, filter.period, filter.bucket],
      () => this.buildReport(filter, range, where, ids, complexCode, regionCode));
  }

  private async buildReport(filter: FleetReportDto, range: ReturnType<typeof fleetReportRange>,
    where: Prisma.VehicleWhereInput, ids: number[] | null, complexCode?: string, regionCode?: string) {
    const dates = { gte: range.start, lt: range.end };
    const unit = { select: { code: true, name: true, complexCode: true, parent: { select: { code: true, name: true } } } } as const;
    const [vehicles, workshop, repairs, maintenance, transfers, catalogs] = await this.prisma.$transaction([
      this.prisma.vehicle.findMany({ where, select: {
        id: true, code: true, name: true, plate: true, complexCode: true, assignedUnitCode: true, regionCode: true, managementUnitId: true,
        status: true, conditionStatus: true, category: true, assetGroup: true, inspectionDate: true, inspectionExpiryDate: true,
        nextInspectionDate: true, managementUnit: { select: { name: true } }, vehicleType: { select: { name: true, assetGroup: true } },
      }, orderBy: { code: 'asc' } }),
      this.prisma.workshopRequest.findMany({ where: { vehicle: where, createdAt: dates, type: { not: 'INSPECTION' } }, select: { id: true, code: true, vehicleId: true, type: true, status: true, createdAt: true, completedAt: true, issueDescription: true, rootCause: true, resolution: true, actualCostVnd: true } }),
      this.prisma.repairTicket.findMany({ where: { vehicle: where, receivedDate: dates }, select: { id: true, code: true, vehicleId: true, status: true, receivedDate: true, completedDate: true, issueDescription: true, actualCostVnd: true } }),
      this.prisma.maintenanceRecord.findMany({ where: { vehicle: where, createdAt: dates }, select: { id: true, vehicleId: true, status: true, createdAt: true, completedAt: true, conclusion: true, level: true, currentHours: true, currentKm: true } }),
      this.prisma.fleetTransfer.findMany({ where: {
        kind: { in: ['INITIAL_ALLOCATION', 'TRANSFER', 'RECALL'] }, stage: 'COMPLETED', receivedAt: dates, vehicleId: { not: null },
        AND: [
          ...(ids ? [{ OR: [{ fromUnitId: { in: ids } }, { toUnitId: { in: ids } }] }] : []),
          ...(complexCode ? [{ OR: [{ fromUnit: { complexCode } }, { toUnit: { complexCode } }] }] : []),
          ...(regionCode ? [{ vehicle: { is: { regionCode } } }] : []),
        ],
      }, select: {
        id: true, vehicleId: true, assetCode: true, assetName: true, vehicle: { select: { plate: true } },
        fromUnit: unit, toUnit: unit, fromUnitName: true, fromUnitCode: true, toUnitName: true,
        complexCode: true, fromUnitId: true, toUnitId: true,
        sourceSnapshot: true, stage: true, receivedAt: true, requestedDate: true, reason: true,
        handoverPerson: true, receiverPerson: true, documentRef: true,
      }, orderBy: { receivedAt: 'desc' } }),
      this.prisma.catalogItem.findMany({ where: { type: { in: ['COMPLEX', 'REGION', 'VEHICLE_GROUP'] } }, select: { type: true, code: true, name: true, parentCode: true, metadataJson: true } }),
    ]);
    const complexes = new Map<string, string>();
    const groups = new Map<string, string>();
    const regions = new Map<string, Map<string | null, string>>();
    // Match the first catalog entry for either the official code or its vehicle alias.
    for (const row of catalogs) {
      if (row.type === 'COMPLEX' && !complexes.has(row.code)) complexes.set(row.code, row.name);
      if (row.type === 'VEHICLE_GROUP' && !groups.has(row.code)) groups.set(row.code, row.name);
      if (row.type !== 'REGION' || row.parentCode == null) continue;
      const names = regions.get(row.parentCode) ?? new Map<string | null, string>();
      const alias = (row.metadataJson as { vehicleRegionCode?: string | null } | null)?.vehicleRegionCode;
      if (!names.has(row.code)) names.set(row.code, row.name);
      if (alias !== undefined && !names.has(alias)) names.set(alias, row.name);
      regions.set(row.parentCode, names);
    }
    const complexName = (code: string) => complexes.get(code) || code;
    const regionName = (code: string | null, complex: string) => regions.get(complex)?.get(code) || code || 'Chưa xác định';
    const vehicleRows = vehicles.map(v => ({
      id: v.id, vehicleId: v.id, code: v.code, name: v.name, plate: v.plate || '', complexCode: v.complexCode, complexName: complexName(v.complexCode),
      managementUnitId: v.managementUnitId, unitName: v.managementUnit?.name || v.assignedUnitCode || 'Chưa phân bổ', regionName: regionName(v.regionCode, v.complexCode),
      typeName: v.vehicleType?.name || v.category, groupName: v.assetGroup == null ? undefined : groups.get(v.assetGroup), group: v.assetGroup || '', status: v.status, condition: v.conditionStatus || '',
      liquidated: isLiquidatedAssignedUnit(v.assignedUnitCode), inspectionDate: v.inspectionDate, inspectionExpiryDate: v.inspectionExpiryDate, nextInspectionDate: v.nextInspectionDate,
    }));
    const vehicleMap = new Map(vehicleRows.map(v => [v.id, v]));
    const base = (id: number) => vehicleMap.get(id)!;
    // Separate source IDs keep legacy tickets visible without treating them as the same workshop request.
    const serviceRows = [
      ...workshop.filter(r => r.type !== 'INSPECTION').map(r => ({ ...base(r.vehicleId!), id: `WS-${r.id}`, category: r.type === 'REPAIR' ? 'repair' : 'maintenance', recordCode: r.code, source: 'Công việc xưởng BTSC', status: r.status, date: r.createdAt, completedAt: r.completedAt, description: r.issueDescription, rootCause: r.rootCause, resolution: r.resolution, cost: r.actualCostVnd })),
      ...repairs.map(r => ({ ...base(r.vehicleId!), id: `SC-${r.id}`, category: 'repair', recordCode: r.code, source: 'Phiếu sửa chữa', status: r.status, date: r.receivedDate, completedAt: r.completedDate, description: r.issueDescription, rootCause: null, resolution: null, cost: r.actualCostVnd })),
      ...maintenance.map(r => ({ ...base(r.vehicleId), id: `BD-${r.id}`, category: 'maintenance', recordCode: `BD-${r.id}`, source: 'Hồ sơ bảo dưỡng', status: r.status, date: r.createdAt, completedAt: r.completedAt, description: `${r.level} · ${r.currentHours} giờ${r.currentKm != null ? ` · ${r.currentKm} km` : ''}`, rootCause: null, resolution: r.conclusion, cost: null })),
    ].sort((a, b) => b.date.getTime() - a.date.getTime());
    const today = new Date(Math.floor((Date.now() + OFFSET) / DAY) * DAY - OFFSET);
    const inspectionRows = vehicleRows.filter(v => v.inspectionDate || v.inspectionExpiryDate || v.nextInspectionDate).map(v => ({
      ...v, id: `KD-${v.id}`, category: 'inspection', recordCode: v.code, date: v.inspectionDate,
      status: !v.inspectionExpiryDate ? 'UNKNOWN' : v.inspectionExpiryDate.getTime() < today.getTime() + DAY ? 'EXPIRED' : v.inspectionExpiryDate.getTime() < today.getTime() + 31 * DAY ? 'DUE_SOON' : 'VALID',
      inPeriod: !!v.inspectionDate && v.inspectionDate >= range.start && v.inspectionDate < range.end,
      description: 'Thông tin đăng kiểm / kiểm định mới nhất trên hồ sơ xe',
    }));
    const unitRegion = (unit: (typeof transfers)[number]['fromUnit']) => {
      if (!unit) return 'Chưa xác định';
      // shortcut: old transfer records did not freeze region names; use explicit catalog links until historical snapshots are available.
      return resolveTransferRegion(catalogs, unit)?.name || 'Chưa xác định';
    };
    const transferRows = transfers.map(r => ({
      id: `DC-${r.id}`, category: 'transfer', vehicleId: r.vehicleId!, code: r.assetCode, name: r.assetName, plate: r.vehicle?.plate || '', recordCode: `GN-${r.id}`,
      complexCode: (r.toUnit?.complexCode || r.complexCode || r.fromUnit?.complexCode || ''), complexName: complexName((r.toUnit?.complexCode || r.complexCode || r.fromUnit?.complexCode || '')), unitName: r.toUnitName,
      fromUnitId: r.fromUnitId, toUnitId: r.toUnitId,
      fromComplexName: r.fromUnit ? complexName(r.fromUnit.complexCode) : 'Chưa xác định', toComplexName: complexName((r.toUnit?.complexCode || r.complexCode || r.fromUnit?.complexCode || '')),
        fromRegion: storedTransferRegion(r.sourceSnapshot, 'fromRegion')?.name || (r.sourceSnapshot && Object.prototype.hasOwnProperty.call(r.sourceSnapshot, 'toRegion') ? 'Chưa xác định' : unitRegion(r.fromUnit)), toRegion: storedTransferRegion(r.sourceSnapshot, 'toRegion')?.name || (r.sourceSnapshot && Object.prototype.hasOwnProperty.call(r.sourceSnapshot, 'toRegion') ? 'Chưa xác định' : unitRegion(r.toUnit)), fromUnit: r.fromUnitName || r.fromUnitCode || 'Chưa xác định', toUnit: r.toUnitName,
      status: r.stage, date: r.receivedAt!, requestedDate: r.requestedDate, description: r.reason, handoverPerson: r.handoverPerson, receiverPerson: r.receiverPerson, documentRef: r.documentRef,
    }));
    const blank = (code: string) => ({ id: code, complexName: complexName(code), total: 0, active: 0,
      repair: 0, maintenance: 0, workshop: 0, stopped: 0, liquidated: 0, inspectionExpired: 0, transfers: 0 });
    const totals = new Map<string, ReturnType<typeof blank>>();
    const totalsFor = (code: string) => {
      if (!totals.has(code)) totals.set(code, blank(code));
      return totals.get(code)!;
    };
    for (const vehicle of vehicleRows) {
      const row = totalsFor(vehicle.complexCode);
      row.total++;
      if (vehicle.liquidated) { row.liquidated++; continue; }
      switch (vehicle.status) {
        case 'HOAT_DONG': case 'CHO_PHAN_CONG': row.active++; break;
        case 'SUA_CHUA': row.repair++; break;
        case 'BAO_DUONG': row.maintenance++; break;
        case 'DANG_XU_LY_XUONG': row.workshop++; break;
        case 'TAM_DUNG': row.stopped++; break;
      }
    }
    for (const row of inspectionRows) if (row.status === 'EXPIRED' && !row.liquidated) totalsFor(row.complexCode).inspectionExpired++;
    for (const row of transferRows) totalsFor(row.complexCode).transfers++;
    const summary = [...totals.values()];
    const span = (range.end.getTime() - range.start.getTime()) / DAY;
    const customBucket = filter.period === 'custom' ? filter.bucket : undefined;
    const bucket = customBucket ?? (filter.period === 'year' ? 'month' : filter.period === 'custom' && span > 3 * 366 ? 'year' : filter.period === 'custom' && span > 93 ? 'month' : 'day');
    const keyLength = bucket === 'year' ? 4 : bucket === 'month' ? 7 : 10;
    const trend: Array<{ label: string; repair: number; maintenance: number; inspection: number; transfer: number }> = [];
    let d = new Date(range.start.getTime() + OFFSET);
    if (bucket === 'month') d.setUTCDate(1);
    if (bucket === 'year') d.setUTCMonth(0, 1);
    for (; d.getTime() < range.end.getTime() + OFFSET;) {
      trend.push({ label: d.toISOString().slice(0, keyLength), repair: 0, maintenance: 0, inspection: 0, transfer: 0 });
      if (bucket === 'year') d.setUTCFullYear(d.getUTCFullYear() + 1);
      else if (bucket === 'month') d.setUTCMonth(d.getUTCMonth() + 1);
      else d = new Date(d.getTime() + DAY);
    }
    const byLabel = new Map(trend.map(point => [point.label, point]));
    for (const row of [...serviceRows, ...inspectionRows.filter(r => r.inPeriod), ...transferRows]) {
      const key = new Date(row.date!.getTime() + OFFSET).toISOString().slice(0, keyLength);
      const point = byLabel.get(key);
      if (point) point[row.category as 'repair' | 'maintenance' | 'inspection' | 'transfer']++;
    }
    return { period: filter.period, bucket, startDate: range.startDate, endDate: range.endDate, generatedAt: new Date(), timezone: 'Asia/Ho_Chi_Minh', vehicles: vehicleRows, repairs: serviceRows.filter(r => r.category === 'repair'), maintenance: serviceRows.filter(r => r.category === 'maintenance'), inspections: inspectionRows, transfers: transferRows, summary, trend };
  }
}
