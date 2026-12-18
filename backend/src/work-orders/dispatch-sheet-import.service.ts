import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { Prisma, Role, Unit } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/management-scope';
import { DispatchSheetImportDto } from './dto/dispatch-sheet-import.dto';
import { DispatchExportDto } from '../dashboard/dto/dispatch-export.dto';
import { fleetReportRange } from '../dashboard/fleet-report.service';
import { dailyReportSnapshot } from './daily-report-snapshot';
import { isLiquidatedAssignedUnit } from '../common/utils/vehicle-lifecycle';
import { withDiaryCode } from '../common/utils/fleet-record-code';
import { withDiaryUserNotes } from '../daily-reports/daily-report-values';

export const SHEET_FIELDS = ['workDate', 'equipmentName', 'equipmentCode', 'operatorName', 'teamLeaderName', 'workLocation', 'jobCode', 'jobName', 'meterStart', 'meterEnd', 'operatingTotal', 'outputUnit', 'actualOutput', 'actualHours', 'idleHours', 'fuelRate', 'standardFuel', 'receivedFuel', 'notes'] as const;
export type SheetValues = Record<typeof SHEET_FIELDS[number], string | number | null>;
export const BCN_SOURCE_FIELDS = [
  { index: 0, label: 'Bộ phận' }, { index: 4, label: 'Công suất' },
  { index: 6, label: 'Tên thiết bị' }, { index: 7, label: 'Mã thiết bị' },
  { index: 17, label: 'Khối lượng định mức KL/ca' }, { index: 20, label: 'Định mức nhiên liệu NL/ca' },
] as const;
export interface ComparisonEntry { values: SheetValues; enteredBy: string; enteredAt: string | null; status: string; fuelLiters?: number | null; reason?: string | null }
export interface SheetReportRow {
  id: string; values: SheetValues; enteredBy: string; source: string; unitName: string; managementUnitId: number;
  firstEnteredAt?: string | null; sequence?: number;
  fleetDiary?: { reportId: number; displayCode?: string; approvedBy: string; approvedAt: string; onBehalf: boolean; implementName: string | null; assignmentTitle: string | null; lastEditorName?: string | null; lastEditedAt?: string | null; reportedOutput?: number | null };
  orderCode?: string; status?: string; workOrderStatus?: string; reportStatus?: string;
  importSource?: { format: string; fileName: string; sheetName: string; rowNumber: number | null; values: Array<string | number | null> };
  comparison?: { planned: ComparisonEntry; driver: ComparisonEntry | null; manager: ComparisonEntry | null; driverHistoryMissing: boolean; startAt: string; endAt: string; implementName: string | null; reviewedBy: string | null; reviewedAt: string | null; assignmentReleased?: boolean };
}
const blankSheetValues = (): SheetValues => Object.fromEntries(SHEET_FIELDS.map(key => [key, null])) as SheetValues;
const jsonObject = (value: Prisma.JsonValue | undefined): Prisma.JsonObject => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const numeric = (value: Prisma.JsonValue | undefined) => typeof value === 'number' ? value : null;
const stringValue = (value: Prisma.JsonValue | undefined) => typeof value === 'string' ? value : null;
const diaryPeople = {
  createdBy: { select: { fullName: true } },
  confirmedBy: { select: { fullName: true } },
  managementUnit: { select: { name: true } },
} as const;
function diaryReportRow(report: Prisma.FleetDailyReportGetPayload<{ include: typeof diaryPeople }>): SheetReportRow {
  const stored = jsonObject(withDiaryUserNotes(report).valuesJson);
  const values = { ...Object.fromEntries(SHEET_FIELDS.map(key => [key, stored[key] ?? null])), workDate: report.reportDate.toISOString().slice(0, 10), actualHours: numeric(stored.actualHours) ?? (report.meterType === 'HOURS' ? numeric(stored.operatingTotal) : null) } as SheetValues;
  const onBehalf = stored.entryMode === 'ON_BEHALF';
  return { id: `FLEET-DIARY-${report.id}`, firstEnteredAt: report.createdAt.toISOString(), values, enteredBy: report.createdBy.fullName,
    source: !report.assignmentId && report.operatorEmployeeId ? 'Nhật ký nhập trực tiếp đã duyệt' : onBehalf ? 'Nhật ký nhập hộ đã duyệt' : 'Nhật ký tài xế đã duyệt', unitName: report.managementUnit.name, managementUnitId: report.managementUnitId,
    status: report.status, reportStatus: report.status,
    fleetDiary: { reportId: report.id, displayCode: withDiaryCode(report).displayCode, approvedBy: report.confirmedBy!.fullName, approvedAt: report.confirmedAt!.toISOString(), onBehalf,
      implementName: stored.supplementalAssetName ? [stored.supplementalAssetCode, stored.supplementalAssetName].filter(Boolean).join(' · ') : null, assignmentTitle: stringValue(stored.assignmentTitle),
      lastEditorName: stringValue(stored.lastEditorName), lastEditedAt: stringValue(stored.lastEditedAt), reportedOutput: numeric(stored.reportedOutput) },
  };
}
function snapshotValues(snapshot: Prisma.JsonObject): Partial<SheetValues> {
  const start = numeric(snapshot[snapshot.meterType === 'KM' ? 'startOdoKm' : 'startMachineHours']);
  const end = numeric(snapshot[snapshot.meterType === 'KM' ? 'endOdoKm' : 'endMachineHours']);
  const total = start != null && end != null ? end - start : null;
  const rate = numeric(snapshot.fuelRate);
  return { meterStart: start, meterEnd: end, operatingTotal: total,
    actualOutput: numeric(snapshot.quantityToday), outputUnit: stringValue(snapshot.unit),
    actualHours: numeric(snapshot.actualHours), idleHours: numeric(snapshot.idleHours), fuelRate: rate,
    standardFuel: total != null && rate != null ? Number((total * rate).toFixed(6)) : null,
    receivedFuel: numeric(snapshot.receivedFuelLiters), notes: stringValue(snapshot.note) };
}
export function parseSheetRow(values: Array<string | number | null>, format = 'STANDARD20'): SheetValues {
  if (values.length < 20 || values.some(value => value !== null && (typeof value !== 'string' && typeof value !== 'number' || typeof value === 'number' && !Number.isFinite(value)))) throw new BadRequestException('Ô Excel phải là chữ, số hoặc trống.');
  const row = Object.fromEntries(SHEET_FIELDS.map((field, index) => [field, values[index + 1] === '' ? null : values[index + 1]])) as SheetValues;
  for (const field of SHEET_FIELDS) if (typeof row[field] === 'string') row[field] = String(row[field]).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(row.workDate)) || !Number.isFinite(Date.parse(`${row.workDate}T00:00:00Z`)) || new Date(`${row.workDate}T00:00:00Z`).toISOString().slice(0, 10) !== row.workDate) throw new BadRequestException('Ngày làm việc không hợp lệ; dùng ô ngày Excel hoặc dd/mm/yyyy.');
  if (format === 'BCN23') {
    if (!row.equipmentCode) throw new BadRequestException('Thiếu mã MMTB.');
    for (const field of SHEET_FIELDS) {
      if (typeof row[field] === 'string' && String(row[field]).length > (field === 'notes' ? 4000 : 191)) throw new BadRequestException(`Nội dung ${field} quá dài.`);
    }
    // BCN is a historical source: preserve blanks, Excel errors and reported totals without inventing consumption.
    return row;
  }
  if (!row.equipmentCode || !row.jobName || !row.workLocation) throw new BadRequestException('Thiếu mã MMTB, hạng mục công việc hoặc vị trí làm việc.');
  for (const field of ['meterStart', 'meterEnd', 'operatingTotal', 'actualOutput', 'actualHours', 'idleHours', 'fuelRate', 'standardFuel', 'receivedFuel'] as const) {
    const raw = row[field];
    if (raw == null || raw === '') { row[field] = null; continue; }
    const text = String(raw).replace(/\s/g, '');
    const number = typeof raw === 'number' ? raw : Number(text.includes(',') && !text.includes('.') ? text.replace(',', '.') : text);
    if (!Number.isFinite(number) || number < 0) throw new BadRequestException(`Giá trị ${field} phải là số không âm.`);
    row[field] = number;
  }
  if ((row.meterStart == null) !== (row.meterEnd == null)) throw new BadRequestException('Nhập đủ đồng hồ đầu và cuối hoặc để trống cả hai.');
  if (row.meterStart != null && row.meterEnd != null) {
    const total = Number((Number(row.meterEnd) - Number(row.meterStart)).toFixed(6));
    if (total < 0) throw new BadRequestException('Đồng hồ cuối nhỏ hơn đồng hồ đầu.');
    if (row.operatingTotal != null && Math.abs(Number(row.operatingTotal) - total) > 0.001) throw new BadRequestException('Tổng giờ/km không bằng đồng hồ cuối trừ đầu.');
    row.operatingTotal = total;
  }
  if (row.actualOutput != null && !row.outputUnit) throw new BadRequestException('Khối lượng thực tế cần ĐVT.');
  if (row.operatingTotal != null && row.fuelRate != null) {
    const fuel = Number((Number(row.operatingTotal) * Number(row.fuelRate)).toFixed(6));
    if (row.standardFuel != null && Math.abs(Number(row.standardFuel) - fuel) > 0.01) throw new BadRequestException('Nhiên liệu định mức không khớp tổng giờ/km × định mức.');
    row.standardFuel = fuel;
  }
  for (const field of SHEET_FIELDS) if (typeof row[field] === 'string' && String(row[field]).length > (field === 'notes' ? 4000 : 191)) throw new BadRequestException(`Nội dung ${field} quá dài.`);
  return row;
}

@Injectable()
export class DispatchSheetImportService {
  constructor(private readonly prisma: PrismaService) {}
  async preview(dto: DispatchSheetImportDto, actor: OperationalActor, db: Prisma.TransactionClient = this.prisma) {
    if (actor.application !== 'UNIT_DISPATCH' || (actor.role !== Role.SUPER_ADMIN && actor.role !== Role.FARM_MANAGER)) throw new ForbiddenException('Nhân sự đơn vị Điều phối mới được import kết quả.');
    const unit = await assertManagementUnitAccess(db, actor, dto.managementUnitId);
    if (!Object.values(Unit).includes(unit.complexCode as Unit)) throw new BadRequestException('KLH chưa được ánh xạ.');
    const norm = (code: string) => code.normalize('NFC').toUpperCase().replace(/\s+/g, '');
    const [vehicles, equipment] = await Promise.all([
      db.vehicle.findMany({ where: { complexCode: unit.complexCode }, select: { id: true, code: true, managementUnitId: true } }),
      db.agriculturalImplement.findMany({ where: { unit: unit.complexCode as Unit }, select: { id: true, code: true, managementUnitId: true } }),
    ]);
    const assets = [...vehicles.map(asset => ({ ...asset, kind: 'VEHICLE' })), ...equipment.map(asset => ({ ...asset, kind: 'IMPLEMENT' }))];
    const index = new Map<string, typeof assets>();
    for (const asset of assets) index.set(norm(asset.code), [...(index.get(norm(asset.code)) || []), asset]);
    const rowNumbers = new Set<number>();
    const rows = dto.rows.map(input => {
      let values: SheetValues | null = null;
      try {
        if (rowNumbers.has(input.rowNumber)) throw new BadRequestException('Số dòng Excel bị lặp trong yêu cầu.');
        rowNumbers.add(input.rowNumber);
        values = parseSheetRow(input.values, dto.sourceFormat);
        if (input.sourceValues?.some(value => value !== null && !['string', 'number'].includes(typeof value) || typeof value === 'number' && !Number.isFinite(value) || typeof value === 'string' && value.length > 4000)) throw new BadRequestException('Dữ liệu nguồn Excel không hợp lệ.');
        const matches = index.get(norm(String(values.equipmentCode))) || [];
        // A code duplicated in the vehicle/implement tables refers to the same physical item only when unambiguous.
        const candidates = matches.filter(asset => asset.kind === 'VEHICLE');
        const asset = candidates.length === 1 ? candidates[0] : matches.length === 1 ? matches[0] : null;
        if (!asset) throw new BadRequestException(matches.length ? 'Mã MMTB không xác định duy nhất trong database.' : 'Mã MMTB không tồn tại trong database xe/MMTB của KLH.');
        const key = 'EXCEL:' + createHash('sha256').update(JSON.stringify([unit.id, asset.kind, asset.id, values.workDate, dto.meterType, String(values.jobCode || values.jobName || '').normalize('NFC').toLocaleLowerCase('vi'), String(values.workLocation || '').normalize('NFC').toLocaleLowerCase('vi'), values.meterStart, values.meterEnd, dto.sourceFormat === 'BCN23' ? norm(String(input.sourceValues?.[7] || '')) : ''])).digest('hex');
        return { rowNumber: input.rowNumber, values, key, vehicleId: asset.kind === 'VEHICLE' ? asset.id : null, implementId: asset.kind === 'IMPLEMENT' ? asset.id : null, matchedCode: asset.code, dayKey: `${asset.kind}:${asset.id}:${values.workDate}`, sourceValues: input.sourceValues, error: null as string | null, warning: '', alreadyImported: false };
      } catch (error) { return { rowNumber: input.rowNumber, values, key: '', vehicleId: null, implementId: null, matchedCode: '', dayKey: '', sourceValues: input.sourceValues, error: error instanceof Error ? error.message : 'Dòng không hợp lệ', warning: '', alreadyImported: false }; }
    });
    const valid = rows.filter(row => !row.error);
    if (!valid.length) return { unit, rows, canImport: false, valid: 0, duplicateGroups: 0 };
    const dates = valid.map(row => String(row.values!.workDate)).sort();
    const start = new Date(`${dates[0]}T00:00:00+07:00`), end = new Date(new Date(`${dates.at(-1)}T00:00:00+07:00`).getTime() + 86400000);
    const [existing, native] = await Promise.all([
      db.operationalWorkOrder.findMany({ where: { complexCode: unit.complexCode, sourceType: 'IMPORT', category: 'UNIT_DISPATCH', status: 'CLOSED', plannedStartAt: { gte: start, lt: end } }, select: { clientRequestId: true, categoryDetails: true }, take: 100001 }),
      db.dailyReport.findMany({ where: { workOrder: { complexCode: unit.complexCode, category: 'UNIT_DISPATCH' }, status: { notIn: ['NOT_OPEN', 'MISSING'] }, reportDate: { gte: new Date(`${dates[0]}T00:00:00Z`), lte: new Date(`${dates.at(-1)}T00:00:00Z`) } }, select: { reportDate: true, dispatchOrder: { select: { vehicleId: true } } }, take: 100001 }),
    ]);
    if (existing.length > 100000 || native.length > 100000) throw new BadRequestException('Khoảng dữ liệu quá lớn; tách file theo tháng.');
    const keys = new Set(existing.map(row => row.clientRequestId));
    const existingDays = new Set(native.filter(row => row.dispatchOrder.vehicleId).map(row => `VEHICLE:${row.dispatchOrder.vehicleId}:${row.reportDate.toISOString().slice(0, 10)}`));
    for (const row of existing) {
      const meta = (row.categoryDetails as Prisma.JsonObject)?.importedSheet as Prisma.JsonObject | undefined;
      const values = meta?.values as Prisma.JsonObject | undefined;
      if (values?.workDate) existingDays.add(`${meta?.vehicleId ? 'VEHICLE:' + meta.vehicleId : 'IMPLEMENT:' + meta?.implementId}:${values.workDate}`);
    }
    const counts = new Map<string, number>();
    for (const row of valid) counts.set(row.dayKey, (counts.get(row.dayKey) || 0) + 1);
    for (const row of valid) {
      row.alreadyImported = keys.has(row.key);
      if (row.alreadyImported) row.warning = 'Dòng kết quả này đã được import. Giữ dữ liệu hiện có, không nhập lại.';
      else if ((counts.get(row.dayKey) || 0) > 1 || existingDays.has(row.dayKey)) row.warning = `Xe/MMTB ${row.matchedCode} đã có nhiều dòng ngày ${row.values!.workDate}. Chọn dòng giữ lại; khác ngày vẫn hợp lệ.`;
    }
    return { unit, rows, canImport: valid.some(row => !row.alreadyImported), valid: valid.length, duplicateGroups: new Set(valid.filter(row => row.warning).map(row => row.dayKey)).size };
  }
  async commit(dto: DispatchSheetImportDto, actor: OperationalActor) {
    const preview = await this.preview(dto, actor);
    const assertSelection = (rows: typeof preview.rows) => {
      if (!rows.length || rows.some(row => row.error || row.alreadyImported)) throw new BadRequestException('Chỉ gửi các dòng hợp lệ đã chọn, không gửi lại dòng đã import.');
      if (new Set(rows.map(row => row.key)).size !== rows.length) throw new BadRequestException('Hai dòng trùng khít; chỉ chọn một dòng giữ lại.');
      if (rows.some(row => row.warning && !dto.confirmedDuplicateRows?.includes(row.rowNumber))) throw new BadRequestException('Cần xác nhận dòng giữ lại của xe/MMTB trùng ngày.');
    };
    assertSelection(preview.rows);
    const person = await this.prisma.user.findUniqueOrThrow({ where: { id: actor.id }, select: { fullName: true, username: true, code: true } });
    try {
      return await this.prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM driver_management_units WHERE id = ${preview.unit.id} FOR UPDATE`;
        await assertManagementUnitAccess(tx, actor, preview.unit.id);
        const validated = await this.preview(dto, actor, tx);
        assertSelection(validated.rows);
        const metadata = validated.rows.map(item => ({ values: item.values!, vehicleId: item.vehicleId, implementId: item.implementId, matchedCode: item.matchedCode, sourceFormat: dto.sourceFormat || 'STANDARD20', sourceValues: item.sourceValues || null, meterType: dto.meterType, fileName: dto.fileName, sheetName: dto.sheetName, rowNumber: item.rowNumber, duplicateConfirmed: dto.confirmedDuplicateRows?.includes(item.rowNumber) || false, importedBy: person.fullName, importedUsername: person.username, importedCode: person.code, unitName: validated.unit.name }));
        const data: Prisma.OperationalWorkOrderCreateManyInput[] = validated.rows.map((item, index) => {
          const values = item.values!;
          return { clientRequestId: item.key, type: 'DISPATCH', category: 'UNIT_DISPATCH', sourceType: 'IMPORT', status: 'CLOSED', unit: validated.unit.complexCode as Unit, complexCode: validated.unit.complexCode, managementUnitId: validated.unit.id, enterpriseCode: validated.unit.code, enterpriseName: validated.unit.name, plannedStartAt: new Date(`${values.workDate}T00:00:00+07:00`), plannedEndAt: new Date(new Date(`${values.workDate}T00:00:00+07:00`).getTime() + 86400000), jobName: String(values.jobName || ''), jobCode: values.jobCode ? String(values.jobCode) : null, workLocationText: values.workLocation == null ? null : String(values.workLocation), targetUnit: values.outputUnit ? String(values.outputUnit) : null, completedQuantity: typeof values.actualOutput === 'number' ? values.actualOutput : 0, createdById: actor.id, closedAt: new Date(), notes: values.notes ? String(values.notes) : null, categoryDetails: { importedSheet: metadata[index], dispatchSheet: { meterType: dto.meterType, meterStart: values.meterStart, fuelRate: values.fuelRate, teamLeaderName: values.teamLeaderName } } as Prisma.InputJsonObject };
        });
        for (let offset = 0; offset < data.length; offset += 200) await tx.operationalWorkOrder.createMany({ data: data.slice(offset, offset + 200) });
        const saved: Array<{ id: number; clientRequestId: string | null }> = [];
        const keys = validated.rows.map(row => row.key);
        for (let offset = 0; offset < keys.length; offset += 500) saved.push(...await tx.operationalWorkOrder.findMany({ where: { clientRequestId: { in: keys.slice(offset, offset + 500) } }, select: { id: true, clientRequestId: true } }));
        if (saved.length !== validated.rows.length) throw new ConflictException('Không đối soát đủ các dòng vừa nhập; toàn bộ lượt nhập đã được hoàn tác.');
        const byKey = new Map(saved.map(row => [row.clientRequestId, row.id]));
        const events = validated.rows.map((row, index) => ({ workOrderId: byKey.get(row.key)!, actorId: actor.id, action: 'IMPORT_COMPLETED_EXCEL_RESULT', newStatus: 'CLOSED' as const, reason: 'Đơn vị nhập kết quả từ báo cáo Excel; ghi nhận trực tiếp vào báo cáo.', payload: metadata[index] as Prisma.InputJsonObject }));
        for (let offset = 0; offset < events.length; offset += 200) await tx.workOrderEvent.createMany({ data: events.slice(offset, offset + 200) });
        const ids = saved.map(row => row.id);
        await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', actorId: actor.id, action: 'IMPORT_DISPATCH_EXCEL_RESULTS', newValue: { workOrderIds: ids, fileName: dto.fileName, sheetName: dto.sheetName, managementUnitId: validated.unit.id, actorName: person.fullName, sourceFormat: dto.sourceFormat || 'STANDARD20', confirmedDuplicateRows: dto.confirmedDuplicateRows || [] } } });
        return { imported: ids.length, workOrderIds: ids, unitName: validated.unit.name };
      }, { timeout: 120000, isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) throw new ConflictException('Dữ liệu trùng hoặc vừa thay đổi; xem trước file lại.');
      throw error;
    }
  }
  async confirmedDiaries(actor: OperationalActor) {
    if (actor.role === Role.DRIVER) throw new ForbiddenException('Tài xế không được xem báo cáo tổng hợp.');
    const ids = await scopedManagementUnitIds(this.prisma, actor);
    const rows: SheetReportRow[] = [];
    let cursor: number | undefined;
    for (;;) {
      const batch = await this.prisma.fleetDailyReport.findMany({ where: {
        ...(ids !== null ? { managementUnitId: { in: ids } } : {}), status: 'ACCEPTED', confirmedById: { not: null }, confirmedAt: { not: null },
      }, include: diaryPeople, orderBy: { id: 'asc' }, take: 1000, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
      rows.push(...batch.map(diaryReportRow));
      if (batch.length < 1000) break;
      cursor = batch[batch.length - 1].id;
    }
    return { rows, total: rows.length, sourceConnected: true };
  }
  async report(filter: DispatchExportDto, actor: OperationalActor, allRows = false) {
    if (actor.role === Role.DRIVER) throw new ForbiddenException('Tài xế không được xem báo cáo tổng hợp.');
    if (filter.source !== 'production') return { rows: [], total: 0, sourceConnected: false };
    const range = filter.scope === 'all' && filter.fromDate === undefined && filter.toDate === undefined ? fleetReportRange('year', `${filter.year}-01-01`) : fleetReportRange('custom', '', filter.fromDate, filter.toDate);
    const ids = await scopedManagementUnitIds(this.prisma, actor);
    const unitFilter = { ...(ids ? { managementUnitId: { in: ids } } : {}), ...(filter.unit && filter.unit !== 'ALL' ? { managementUnit: { OR: [{ name: { contains: filter.unit } }, { code: { endsWith: filter.unit.replace(/\s+/g, '-') } }] } } : {}) };
    const owner: Prisma.OperationalWorkOrderWhereInput = { category: 'UNIT_DISPATCH', ...unitFilter };
    const imported = await this.prisma.operationalWorkOrder.findMany({ where: { ...owner, sourceType: 'IMPORT', status: 'CLOSED', plannedStartAt: { gte: range.start, lt: range.end }, categoryDetails: { path: '$.importedSheet', not: Prisma.DbNull } }, include: { createdBy: { select: { fullName: true } }, managementUnit: { select: { name: true } } }, take: 10001, orderBy: { id: 'asc' } });
    const dispatchWindow: Prisma.DispatchOrderWhereInput = { OR: [
      { scheduledStartAt: { lt: range.end }, scheduledEndAt: { gt: range.start } },
      { scheduledStartAt: null, departureTime: { lt: range.end }, plannedEndTime: { gt: range.start } },
    ] };
    const dispatchInclude = { vehicle: { select: { name: true, code: true } }, driver: { select: { id: true, fullName: true } }, implement: { select: { name: true, code: true } }, dailyReport: { include: { submittedBy: { select: { id: true, fullName: true } } } }, acceptedBy: { select: { fullName: true } } } satisfies Prisma.DispatchOrderInclude;
    const native = await this.prisma.operationalWorkOrder.findMany({ where: { ...owner, sourceType: { not: 'IMPORT' }, OR: [{ plannedStartAt: { lt: range.end }, plannedEndAt: { gt: range.start } }, { dailyDispatchOrders: { some: dispatchWindow } }] },
      include: { createdBy: { select: { id: true, fullName: true } }, managementUnit: { select: { name: true } },
        dispatchOrder: { include: dispatchInclude }, dailyDispatchOrders: { where: dispatchWindow, include: dispatchInclude, orderBy: { scheduledStartAt: 'asc' } },
        vehicleAssignments: { select: { startAt: true, vehicle: { select: { name: true, code: true } } }, orderBy: { createdAt: 'desc' } },
        driverAssignments: { select: { startAt: true, driver: { select: { user: { select: { id: true, fullName: true } } } } }, orderBy: { createdAt: 'desc' } },
        events: { where: { action: { in: ['DAILY_REPORT_DRAFT', 'DAILY_REPORT_SUBMIT', 'DAILY_REPORT_SUBMIT_BY_MANAGER'] } }, select: { action: true, payload: true, actorId: true, actor: { select: { fullName: true } } }, orderBy: { id: 'asc' } },
      }, take: 10001, orderBy: { id: 'asc' } });
    // Report dates are stored as calendar dates, while the legacy range uses local midnight.
    const reportStart = new Date(new Date(range.start.getTime() + 7 * 3600000).toISOString().slice(0, 10));
    const reportEnd = new Date(new Date(range.end.getTime() + 7 * 3600000).toISOString().slice(0, 10));
    const diaries = await this.prisma.fleetDailyReport.findMany({ where: {
      ...unitFilter, operatorEmployeeId: { not: null }, status: 'ACCEPTED',
      confirmedById: { not: null }, confirmedAt: { not: null }, reportDate: { gte: reportStart, lt: reportEnd },
    }, include: diaryPeople, take: 10001, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    // shortcut: cap each source at 10,000 records; narrow the date range for larger exports.
    if (imported.length > 10000 || native.length > 10000 || diaries.length > 10000) throw new BadRequestException('Khoảng báo cáo quá lớn; chọn khoảng ngày ngắn hơn (tối đa 10.000 dòng mỗi nguồn).');
    const rows: SheetReportRow[] = imported.flatMap(order => {
      const data = (order.categoryDetails as Prisma.JsonObject)?.importedSheet as Prisma.JsonObject;
      return data?.values ? [{ id: `EXCEL-${order.id}`, firstEnteredAt: order.createdAt?.toISOString() ?? null, values: data.values as unknown as SheetValues, enteredBy: String(data.importedBy || order.createdBy.fullName), source: 'Import Excel', unitName: String(data.unitName || order.managementUnit?.name || ''), managementUnitId: order.managementUnitId!, orderCode: `EXCEL-${order.id}`, status: order.status,
        importSource: { format: stringValue(data.sourceFormat) ?? 'STANDARD20', fileName: stringValue(data.fileName) ?? '', sheetName: stringValue(data.sheetName) ?? '', rowNumber: numeric(data.rowNumber), values: Array.isArray(data.sourceValues) ? data.sourceValues as Array<string | number | null> : [] } }] : [];
    });
    for (const order of native) {
      const details = jsonObject(order.categoryDetails), initial = jsonObject(details.dispatchSheet), forecast = jsonObject(details.dispatchForecast);
      const inRange = (start: Date | null, end: Date | null) => start && end && start < range.end && end > range.start;
      const dispatches = order.dailyDispatchOrders.length ? order.dailyDispatchOrders : order.dispatchOrder && inRange(order.dispatchOrder.scheduledStartAt ?? order.dispatchOrder.departureTime, order.dispatchOrder.scheduledEndAt ?? order.dispatchOrder.plannedEndTime) ? [order.dispatchOrder] : [];
      // Unissued drafts can exist without a dispatch projection yet.
      if (!dispatches.length && !inRange(order.plannedStartAt, order.plannedEndAt)) continue;
      if (!dispatches.length && order.dispatchOrder) continue;
      for (const dispatch of dispatches.length ? dispatches : [null]) {
        const report = dispatch?.dailyReport;
        const hasReport = report && !['NOT_OPEN', 'MISSING'].includes(report.status) && !!report.submittedByUserId;
        const scheduled = dispatch?.scheduledStartAt ?? dispatch?.departureTime ?? order.plannedStartAt;
        const vehicle = dispatch?.vehicle ?? order.vehicleAssignments.find(assignment => assignment.startAt <= scheduled)?.vehicle;
        const assignedDriver = dispatch?.driver ?? order.driverAssignments.find(assignment => assignment.startAt <= scheduled)?.driver.user;
        const base: SheetValues = { ...blankSheetValues(), workDate: new Date(scheduled.getTime() + 7 * 3600000).toISOString().slice(0, 10), equipmentName: vehicle?.name ?? null, equipmentCode: vehicle?.code ?? null, operatorName: assignedDriver?.fullName ?? null, teamLeaderName: stringValue(initial.teamLeaderName), workLocation: order.workLocationText, jobCode: order.jobCode, jobName: order.jobName, outputUnit: order.targetUnit, notes: order.notes };
        const people = new Map(order.events.map(event => [event.actorId, event.actor.fullName]));
        if (assignedDriver) people.set(assignedDriver.id, assignedDriver.fullName);
        if (report?.submittedBy) people.set(report.submittedBy.id, report.submittedBy.fullName);
        let driver: ComparisonEntry | null = null, manager: ComparisonEntry | null = null;
        const applySnapshot = (snapshot: Prisma.JsonObject) => {
          const type = stringValue(snapshot.submittedByType);
          if (!type || !snapshot.actorId) return;
          const entry: ComparisonEntry = { values: { ...base, ...snapshotValues(snapshot) }, enteredBy: people.get(Number(snapshot.actorId)) ?? 'Không còn thông tin người nhập', enteredAt: stringValue(snapshot.enteredAt), status: stringValue(snapshot.status) ?? '', fuelLiters: numeric(snapshot.fuelLiters), reason: stringValue(snapshot.managerReason) };
          if (type === 'DRIVER') driver = entry;
          if (type === 'MANAGER') manager = entry;
        };
        const events = order.events.filter(event => jsonObject(event.payload).dispatchOrderId === dispatch?.id);
        for (const event of events) {
          const payload = jsonObject(event.payload);
          applySnapshot(jsonObject(payload.previousReportSnapshot));
          applySnapshot(jsonObject(payload.reportSnapshot));
        }
        if (hasReport) {
          const snapshot = dailyReportSnapshot(report) as Prisma.JsonObject;
          const savedEntry = report.submittedByType === 'DRIVER' ? driver : manager;
          // Acceptance changes updatedAt; retain the actual entry time captured when the report was written.
          if (savedEntry) snapshot.enteredAt = savedEntry.enteredAt;
          applySnapshot(snapshot);
        }
        const values = { ...base, ...(hasReport ? snapshotValues(dailyReportSnapshot(report) as Prisma.JsonObject) : {}) };
        const planned: ComparisonEntry = { values: { ...base, actualOutput: order.targetQuantity, actualHours: numeric(forecast.workingHours), idleHours: numeric(forecast.idleHours), fuelRate: numeric(forecast.fuelRate), standardFuel: numeric(forecast.fuelLiters) }, enteredBy: order.createdBy.fullName, enteredAt: order.createdAt.toISOString(), status: 'PLANNED' };
        rows.push({ id: dispatch ? `DISPATCH-${dispatch.id}` : `WORK-${order.id}`, source: 'Lệnh trên phần mềm', enteredBy: hasReport ? report.submittedBy?.fullName ?? '' : '', unitName: order.managementUnit?.name ?? '', managementUnitId: order.managementUnitId!, orderCode: dispatch?.code ?? `CV-${order.id}`, status: dispatch?.status ?? order.status, workOrderStatus: order.status, reportStatus: report?.status,
          firstEnteredAt: ((hasReport ? report.reportStartedAt ?? report.createdAt : null) ?? dispatch?.createdAt ?? order.createdAt).toISOString(),
          values, comparison: { planned, driver, manager, driverHistoryMissing: !driver && events.some(event => event.action === 'DAILY_REPORT_SUBMIT'), startAt: (dispatch?.scheduledStartAt ?? order.plannedStartAt).toISOString(), endAt: (dispatch?.scheduledEndAt ?? order.plannedEndAt).toISOString(), implementName: dispatch?.implement ? `${dispatch.implement.code} · ${dispatch.implement.name}` : null, reviewedBy: dispatch?.acceptedBy?.fullName ?? null, reviewedAt: dispatch?.acceptedAt?.toISOString() ?? null, assignmentReleased: !!dispatch && !dispatch.vehicle && !!vehicle } });
      }
    }
    rows.push(...diaries.map(diaryReportRow));
    const diaryCode = filter.diaryCode?.trim();
    const filtered = rows.filter(row => !diaryCode || row.fleetDiary?.displayCode === diaryCode)
      .filter(row => ['equipmentCode', 'equipmentName', 'operatorName', 'teamLeaderName', 'workLocation', 'jobCode', 'jobName'].every(field => !(filter as unknown as Record<string, string>)[field] || String(row.values[field as keyof SheetValues] ?? '').toLocaleLowerCase('vi').includes((filter as unknown as Record<string, string>)[field].trim().toLocaleLowerCase('vi'))))
      .sort((a, b) => String(a.values.workDate ?? '\uffff').localeCompare(String(b.values.workDate ?? '\uffff')) ||
        (a.firstEnteredAt ?? '\uffff').localeCompare(b.firstEnteredAt ?? '\uffff') || a.id.localeCompare(b.id, 'en', { numeric: true }))
      .map((row, index) => ({ ...row, sequence: index + 1 }));
    if (filter.sortDirection === 'desc') filtered.reverse();
    const availableUnits = await this.prisma.driverManagementUnit.findMany({ where: { ...(ids !== null ? { id: { in: ids } } : {}), status: 'ACTIVE' }, select: { name: true }, orderBy: { name: 'asc' } });
    return { rows: allRows || filter.scope === 'all' ? filtered : filtered.slice((filter.page - 1) * filter.pageSize, filter.page * filter.pageSize), total: filtered.length, sourceConnected: true, isUnitScoped: ids !== null, availableUnits: availableUnits.filter(row => !isLiquidatedAssignedUnit(row.name)).map(row => row.name) };
  }
}
