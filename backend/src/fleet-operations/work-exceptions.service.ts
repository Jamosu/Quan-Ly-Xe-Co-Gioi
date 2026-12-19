import { exceptionStart } from './exception-start';
import { diaryOwner } from './diary-owner';
import { mechanicalUnitOptions } from '../common/utils/mechanical-unit-options';
import { Optional } from '@nestjs/common';
import { GpsService } from '../gps/gps.service';
import { declaredWorkHours, compareGpsDiary, compareGpsLocation, compareJob, snapshotIds } from './extended-exceptions.rules';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomUUID } from 'crypto';
import { employeeIsDriver } from '../common/utils/unit-personnel';
import { workDriverMatches } from '../fleet-work/fleet-work.service';
import { workSupplementalKey } from '../fleet-work/fleet-work-assets';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { hasGlobalOperationalAccess, OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/management-scope';
import { entryComplexes } from '../permissions/entry-scope';
import { backendApplication } from '../common/utils/backend-application';
import { reportDay, ReportValues } from '../daily-reports/daily-report-values';
import { isLiquidatedAssignedUnit } from '../common/utils/vehicle-lifecycle';
import { operationJson, requireOperation } from './technical-standards.service';
import { ExceptionFilterDto, SaveExceptionConfigDto } from './work-exceptions.dto';
import { automaticExplanationsEnabled, createAutomaticExplanation, isVehicleFollowUpViolation, lockExceptionSource, qualifiesForExplanation, reconcileVehicleFollowUpExplanations } from '../exception-explanations/explanation-automation';
import { dayCompliance } from './report-compliance';
import { compareFuel, ConfigRevision, dateText, emptyExceptionConfig, ExceptionConfig, ExceptionEvidence, ExceptionKind, EXCEPTION_NAMES, excludedCurrentExceptionKinds, fuelTotals, inactiveExceptionKinds, localToday, missingReport, periodFor, reportFollowUp, revisionOn } from './work-exceptions.rules';

type ReconcileLease = { unitId: number; token: string };

const sourceType = 'FLEET_UC19', settingsPrefix = 'UC19_SETTINGS_';
const diaryMonitoringRuleCode = 'UC19_DIARY_MONITORING';
const activeScheduleGap: Prisma.AlertEventWhereInput = {
  alertType: 'MISSING', status: { not: 'RESOLVED' }, exceptionScheduleActive: true,
};
const settingsCode = (complex: string) => settingsPrefix + complex;
const revisions = (value: unknown) => (value as { revisions?: ConfigRevision[] } | null)?.revisions || [];
const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

@Injectable()
export class WorkExceptionsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WorkExceptionsService.name);
  private timer?: ReturnType<typeof setInterval>;
  private diaryTimer?: ReturnType<typeof setInterval>;
  private draining = false;
  private runningPeriodic = false;
  constructor(private readonly db: PrismaService, @Optional() private readonly gps?: GpsService) {}
  onModuleInit() {
    if (backendApplication() === 'UNIT_DISPATCH') return;
    this.timer = setInterval(() => { void this.periodic().catch(() => this.logger.warn('Chưa hoàn tất đối chiếu UC19; hệ thống sẽ thử lại ở lượt kế tiếp.')); }, 5 * 60000);
    this.timer.unref();
    this.diaryTimer = setInterval(() => {
      void this.drainDiaryJobs().catch(() => this.logger.warn('Chưa đọc được yêu cầu đối chiếu nhật ký.'));
    }, 2000);
    this.diaryTimer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.diaryTimer) clearInterval(this.diaryTimer);
  }
  private async units(actor: OperationalActor, id?: number) {
    requireOperation(actor, 'workExceptions', 'view');
    if (id) await assertManagementUnitAccess(this.db, actor, id);
    const scope = await scopedManagementUnitIds(this.db, actor);
    return this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(id ? { id } : scope ? { id: { in: scope } } : {}) }, select: { id: true, name: true, code: true, level: true, complexCode: true }, orderBy: { name: 'asc' } });
  }
  private async complexes(actor: OperationalActor, units: { complexCode: string }[]) {
    const allowed = hasGlobalOperationalAccess(actor) ? null : [...new Set([...units.map(row => row.complexCode), ...await entryComplexes(this.db, actor)])];
    return this.db.catalogItem.findMany({ where: { type: 'COMPLEX', status: 'HOAT_DONG', deletedUser: null, ...(allowed ? { code: { in: allowed } } : {}) }, select: { code: true, name: true }, orderBy: { name: 'asc' } });
  }
  private async diaryRoster(complexCodes: string[]) {
    const [employees, units] = await Promise.all([
      this.db.employeeRecord.findMany({
        where: { complex: { in: complexCodes }, status: { in: ['Hoạt động', 'Đang làm việc'] } },
        select: { id: true, empCode: true, fullName: true, position: true, isFleetDriver: true, status: true,
          complex: true, enterprise: true, team: true, farm: true, createdAt: true, joinedDate: true },
      }),
      this.db.driverManagementUnit.findMany({
        where: { complexCode: { in: complexCodes }, status: 'ACTIVE' },
        select: { id: true, parentId: true, complexCode: true, name: true, code: true },
      }),
    ]);
    return employees.filter(employee => employee.isFleetDriver || employeeIsDriver(employee.position)).map(employee => {
      const matches = units.filter(unit => workDriverMatches(employee, [unit]));
      const specific = matches.filter(unit => !matches.some(other => other.parentId === unit.id));
      return { employee, unit: specific.length === 1 ? specific[0] : null };
    });
  }

  async context(actor: OperationalActor) {
    const units = await this.units(actor), complexes = await this.complexes(actor, units);
    const rows = await this.db.alertRule.findMany({ where: { code: { in: complexes.map(row => settingsCode(row.code)) } }, include: { updatedBy: { select: { fullName: true } } } });
    const editable = hasGlobalOperationalAccess(actor) ? complexes.map(row => row.code) : await entryComplexes(this.db, actor);
    const driversNeedingReview = editable.length ? (await this.diaryRoster(editable)).filter(item => !item.unit)
      .map(({ employee }) => ({ id: employee.id, code: employee.empCode, name: employee.fullName, complexCode: employee.complex })) : [];
    return { units: mechanicalUnitOptions(units), driversNeedingReview, settings: complexes.map(complex => {
      const complexCode = complex.code;
      const row = rows.find(row => row.code === settingsCode(complexCode)), history = revisions(row?.configJson), latest = history[history.length - 1];
      return { complexCode, complexName: complex.name, version: latest?.version || 0, effectiveFrom: latest?.effectiveFrom || null, config: {
        ...emptyExceptionConfig(),
        fuelTolerancePercent: latest?.config.fuelTolerancePercent ?? null,
        gpsHoursTolerance: latest?.config.gpsHoursTolerance,
        gpsMaxGapMinutes: latest?.config.gpsMaxGapMinutes,
      }, history, updatedBy: row?.updatedBy?.fullName || null, canConfigureScope: editable.includes(complexCode) };
    }) };
  }
  async saveConfig(dto: SaveExceptionConfigDto, actor: OperationalActor) {
    requireOperation(actor, 'workExceptions', 'edit');
    if (actor.permissionGroup?.code === 'A04' || !hasGlobalOperationalAccess(actor) && !(await entryComplexes(this.db, actor)).includes(dto.complexCode)) throw new ForbiddenException('Cấu hình ngoại lệ vận hành cần phạm vi toàn Khu liên hợp được cấp cho Ban Cơ giới.');
    if (!dto.reason.trim()) throw new BadRequestException('Nhập lý do thay đổi cấu hình.');
    reportDay(dto.effectiveFrom);
    const context = await this.context(actor);
    const setting = context.settings.find(row => row.complexCode === dto.complexCode);
    if (!setting) throw new ForbiddenException('Khu liên hợp ngoài phạm vi được cấp.');
    const config: ExceptionConfig = {
      fuelPeriod: 'MONTH',
      fuelTolerancePercent: dto.config.fuelTolerancePercent ?? null,
      gpsHoursTolerance: dto.config.gpsHoursTolerance === undefined ? setting.config.gpsHoursTolerance ?? null : dto.config.gpsHoursTolerance,
      gpsMaxGapMinutes: dto.config.gpsMaxGapMinutes === undefined ? setting.config.gpsMaxGapMinutes ?? null : dto.config.gpsMaxGapMinutes,
    };
    if (Object.values(config).some(value => typeof value === 'number' && (!Number.isFinite(value) || value < 0)) || (config.gpsHoursTolerance ?? 0) > 24 || config.gpsMaxGapMinutes != null && (config.gpsMaxGapMinutes <= 0 || config.gpsMaxGapMinutes > 1440)) throw new BadRequestException('Ngưỡng đối chiếu không hợp lệ.');
    if (dto.config.fuelPeriod && dto.config.fuelPeriod !== 'MONTH' || config.fuelTolerancePercent != null && (!Number.isFinite(config.fuelTolerancePercent) || config.fuelTolerancePercent < 0)) throw new BadRequestException('Nhiên liệu chỉ đối chiếu theo tháng; ngưỡng chênh lệch phải là số không âm.');
    try {
      return await this.db.$transaction(async tx => {
        const old = await tx.alertRule.findUnique({ where: { code: settingsCode(dto.complexCode) } }), history = revisions(old?.configJson), latest = history[history.length - 1];
        if ((latest?.version || 0) !== dto.expectedVersion) throw new ConflictException('Cấu hình vừa thay đổi. Tải lại trước khi lưu.');
        if (latest && (dto.effectiveFrom < localToday() || dto.effectiveFrom < latest.effectiveFrom)) throw new BadRequestException('Thay đổi áp dụng từ hôm nay hoặc sau mốc cấu hình gần nhất; giữ nguyên kỳ quá khứ.');
        const revision: ConfigRevision = { version: dto.expectedVersion + 1, effectiveFrom: dto.effectiveFrom, config, actorId: actor.id, actorName: actor.fullName || `#${actor.id}`, reason: dto.reason.trim(), savedAt: new Date().toISOString() };
        const row = await tx.alertRule.upsert({ where: { code: settingsCode(dto.complexCode) }, create: { code: settingsCode(dto.complexCode), name: `Cấu hình ngoại lệ vận hành ${dto.complexCode}`, category: 'SYSTEM', severity: 'INFO', status: 'ACTIVE', updatedById: actor.id, configJson: operationJson({ revisions: [...history, revision] }) }, update: { updatedById: actor.id, configJson: operationJson({ revisions: [...history, revision] }) } });
        await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', entityId: row.id, actorId: actor.id, action: 'UC19_CONFIG_SAVE', oldValue: old?.configJson || Prisma.DbNull, newValue: row.configJson!, reason: dto.reason.trim() } });
        return revision;
      }, { isolationLevel: 'Serializable' });
    } catch (error) { if (['P2034', 'P2002'].includes(error?.code)) throw new ConflictException('Cấu hình vừa thay đổi. Tải lại trước khi lưu.'); throw error; }
  }
  private range(query: ExceptionFilterDto) {
    const today = localToday();
    if (query.month && (query.from || query.to)) throw new BadRequestException('Chọn tháng hoặc khoảng ngày báo cáo.');
    const month = query.month ? periodFor(query.month + '-01', 'MONTH') : null;
    const from = month?.from || query.from || today.slice(0, 7) + '-01', to = month ? month.to > today ? today : month.to : query.to || today;
    if (+reportDay(to) < +reportDay(from) || +reportDay(to) - +reportDay(from) > 366 * 86400000 || to > today) throw new BadRequestException('Chọn khoảng ngày không tương lai và tối đa 367 ngày.');
    return { from, to };
  }
  async list(query: ExceptionFilterDto, actor: OperationalActor) {
    const { from, to } = this.range(query), units = await this.units(actor, query.managementUnitId);
    const scope: Prisma.AlertEventWhereInput = {
      AND: [{ OR: [{ alertType: { not: 'MISSING' } }, { explanationClosedAt: null }, { sourceId: { startsWith: 'DRIVER:' } }] }],
      sourceType, ...(query.assetKey ? { sourceId: query.assetKey } : {}), managementUnitId: { in: units.map(row => row.id) },
      ...(query.q?.trim() ? { OR: [
        { metadataJson: { path: '$.evidence.assetCode', string_contains: query.q.trim() } },
        { metadataJson: { path: '$.evidence.assetName', string_contains: query.q.trim() } },
        { managementUnit: { name: { contains: query.q.trim() } } },
      ] } : {}),
    };
    const inPeriod: Prisma.AlertEventWhereInput = { exceptionPeriodStart: { lte: to }, exceptionPeriodEnd: { gte: from } };
    const today = localToday();
    const includeOpenGap = query.kind === 'MISSING' && from <= today && today <= to;
    const legacy = query.kind === 'IDLE';
    const legacyDate = { occurredAt: { gte: reportDay(from), lte: reportDay(to) } };
    const state = (value: string): Prisma.AlertEventWhereInput => {
      if (value === 'RESOLVED') return { status: 'RESOLVED' };
      if (value === 'ACTIVE') return { status: { notIn: ['RESOLVED', 'DISMISSED'] } };
      return { status: { not: 'RESOLVED' }, exceptionState: value };
    };
    const followUpFilters: Prisma.AlertEventWhereInput[] = [];
    const listScope: Prisma.AlertEventWhereInput[] = [scope, includeOpenGap ? { OR: [inPeriod, activeScheduleGap] } : inPeriod];
    if (query.kind === 'MISSING') {
      const driver = { sourceId: { startsWith: 'DRIVER:' } };
      if (query.subject) listScope.push(query.subject === 'DRIVER' ? driver : { NOT: driver });
      if (!query.followUp && query.state !== 'RESOLVED') listScope.push({
        OR: [{ metadataJson: { path: '$.evidence.details.reportOverdue', equals: true } }, { status: 'RESOLVED' }],
      });
      if (query.followUp) followUpFilters.push(activeScheduleGap);
      if (query.followUp === 'BOTH') followUpFilters.push({ metadataJson: { path: '$.evidence.details.reportOverdue', equals: true } });
      if (query.followUp === 'REMINDER' || query.followUp === 'ALERT') {
        followUpFilters.push({ metadataJson: { path: '$.evidence.details.scheduleGap.level', equals: query.followUp } });
      }
    }
    const where: Prisma.AlertEventWhereInput = { AND: [
      ...listScope, { alertType: query.kind || { notIn: excludedCurrentExceptionKinds } },
      ...(legacy ? [legacyDate] : []), ...(query.state ? [state(query.state)] : []), ...followUpFilters,
    ] };
    const [rows, total, fuel, missing, idle, insufficient, schedule, unitCounts] = await Promise.all([
      this.db.alertEvent.findMany({ where, skip: ((query.page || 1) - 1) * (query.limit || 30), take: query.limit || 30, select: { id: true, alertType: true, title: true, status: true, occurredAt: true, updatedAt: true, resolvedAt: true, metadataJson: true, explanationClosedAt: true, sharedExplanationId: true, explanation: { select: { id: true } }, managementUnit: { select: { name: true } } }, orderBy: [{ occurredAt: query.sortDirection ?? 'asc' }, { id: query.sortDirection ?? 'asc' }] }),
      this.db.alertEvent.count({ where }),
      this.db.alertEvent.count({ where: { AND: [scope, inPeriod, { alertType: 'FUEL' }, state('VIOLATION')] } }),
      this.db.alertEvent.count({ where: { AND: [...(query.kind === 'MISSING' ? listScope : [scope, inPeriod]), { alertType: 'MISSING' }, state('VIOLATION')] } }),
      legacy ? this.db.alertEvent.count({ where: { AND: [scope, inPeriod, { alertType: 'IDLE' }, legacyDate, state('VIOLATION')] } }) : Promise.resolve(0),
      this.db.alertEvent.count({ where: { AND: [scope, inPeriod, { alertType: { notIn: excludedCurrentExceptionKinds } }, state('INSUFFICIENT')] } }),
      query.kind === 'MISSING'
        ? this.db.alertEvent.count({ where: { AND: [...listScope, activeScheduleGap, state('ACTIVE')] } })
        : Promise.resolve(undefined),
      query.byUnit === '1' ? this.db.alertEvent.groupBy({ by: ['managementUnitId'], where, _count: { _all: true } }) : undefined,
    ]);
    return { total, counts: { fuel, missing, idle, insufficient, schedule },
      ...(unitCounts ? { byUnit: unitCounts.map(row => ({ unitId: row.managementUnitId, total: row._count._all })) } : {}), items: rows.map(row => {
      const meta = row.metadataJson as unknown as { evidence: ExceptionEvidence; history: unknown[] };
      return { id: row.id, kind: row.alertType, title: row.title, state: row.status === 'RESOLVED' ? 'RESOLVED' : meta.evidence.state, occurredAt: row.occurredAt, updatedAt: row.updatedAt, resolvedAt: row.resolvedAt, unitName: row.managementUnit?.name || '', evidence: meta.evidence, history: meta.history, explanationClosedAt: row.explanationClosedAt, explanationId: row.sharedExplanationId ?? row.explanation?.id };
    }) };
  }
  async fuelMonth(query: ExceptionFilterDto, actor: OperationalActor) {
    if (query.from || query.to) throw new BadRequestException('Đối chiếu nhiên liệu chỉ lập theo tháng.');
    const month = query.month || localToday().slice(0, 7), range = this.range({ month });
    const units = await this.units(actor, query.managementUnitId), ids = units.map(row => row.id);
    const resource = query.assetKey?.split(':'), assetId = resource ? Number(resource[1]) : null;
    if (resource && (!['VEHICLE', 'IMPLEMENT'].includes(resource[0]) || !Number.isInteger(assetId) || assetId! < 1 || assetId! > 2147483647)) throw new BadRequestException('Mã xe/MMTB không hợp lệ.');
    const linkage = resource ? resource[0] === 'VEHICLE' ? { vehicleId: assetId } : { implementId: assetId } : {};
    const complexes = await this.complexes(actor, units), catalogCodes = complexes.map(row => row.code);
    const broad = hasGlobalOperationalAccess(actor) ? catalogCodes : (await entryComplexes(this.db, actor)).filter(code => catalogCodes.includes(code));
    const firstDay = exceptionStart(range.from);
    const start = new Date(`${firstDay}T00:00:00+07:00`), end = new Date(+new Date(`${range.to}T00:00:00+07:00`) + 86400000);
    const [reports, days, loans, rules, closedFuel] = await Promise.all([
      this.db.fleetDailyReport.findMany({ where: { ...linkage, managementUnitId: { in: ids }, reportDate: { gte: reportDay(firstDay), lte: reportDay(range.to) }, status: 'ACCEPTED', confirmedById: { not: null } }, orderBy: { id: 'asc' } }),
      this.db.fleetVehicleDayReport.findMany({ where: { ...linkage, managementUnitId: { in: ids }, reportDate: { gte: reportDay(firstDay), lte: reportDay(range.to) }, status: 'ACCEPTED', confirmedById: { not: null } }, orderBy: { id: 'asc' } }),
      this.db.fleetBorrowing.findMany({ where: { ...linkage, toUnitId: { in: ids }, receivedAt: { lte: end }, startAt: { lt: end }, AND: [{ OR: [{ stage: { in: ['BORROWED', 'RETURN_REQUESTED'] } }, { stage: 'COMPLETED', returnedAt: { not: null } }] }, { OR: [{ returnedAt: null }, { returnedAt: { gt: start } }] }] } }),
      this.db.alertRule.findMany({ where: { code: { in: catalogCodes.map(settingsCode) } } }),
      this.db.alertEvent.findMany({
        where: { sourceType, alertType: 'FUEL', managementUnitId: { in: ids }, exceptionPeriodStart: firstDay,
          explanationClosedAt: { not: null }, NOT: { dedupeKey: { startsWith: 'UC19_HISTORY:' } }, ...linkage },
        select: { sourceId: true, managementUnitId: true, explanation: { select: { id: true } } },
      }),
    ]);
    const vehicleIds = [...reports, ...days, ...loans].flatMap(row => row.vehicleId ? [row.vehicleId] : []), implementIds = [...reports, ...days, ...loans].flatMap(row => row.implementId ? [row.implementId] : []);
    const [vehicles, equipment] = await Promise.all([
      this.db.vehicle.findMany({ where: { ...(resource ? { id: resource[0] === 'VEHICLE' ? assetId! : -1 } : {}), OR: [{ managementUnitId: { in: ids } }, ...(!query.managementUnitId ? [{ complexCode: { in: broad } }] : []), { id: { in: vehicleIds } }] }, select: { id: true, code: true, name: true, managementUnitId: true, complexCode: true } }),
      this.db.agriculturalImplement.findMany({ where: { ...(resource ? { id: resource[0] === 'IMPLEMENT' ? assetId! : -1 } : {}), OR: [{ managementUnitId: { in: ids } }, ...(!query.managementUnitId ? [{ unit: { in: broad } }] : []), { id: { in: implementIds } }] }, select: { id: true, code: true, name: true, managementUnitId: true, unit: true } }),
    ]);
    const assets = [...vehicles.map(row => ({ ...row, key: `VEHICLE:${row.id}` })), ...equipment.map(row => ({ ...row, complexCode: row.unit, key: `IMPLEMENT:${row.id}` }))];
    const byUnit = new Map(units.map(unit => [unit.id, unit]));
    const thresholdByComplex = new Map(complexes.map(complex => [
      complex.code, revisionOn(revisions(rules.find(row => row.code === settingsCode(complex.code))?.configJson), range.to)?.config.fuelTolerancePercent ?? null,
    ]));
    const groups = new Map<string, Map<number, { work: typeof reports; idle: typeof days }>>();
    const groupFor = (assetKey: string, unitId: number) => {
      const entries = groups.get(assetKey) ?? new Map<number, { work: typeof reports; idle: typeof days }>();
      const group = entries.get(unitId) ?? { work: [], idle: [] };
      entries.set(unitId, group);
      groups.set(assetKey, entries);
      return group;
    };
    const linkedAssetKey = (row: { vehicleId: number | null; implementId: number | null }) =>
      row.vehicleId ? `VEHICLE:${row.vehicleId}` : `IMPLEMENT:${row.implementId}`;
    for (const row of reports) groupFor(linkedAssetKey(row), row.managementUnitId).work.push(row);
    for (const row of days) groupFor(row.assetKey, row.managementUnitId).idle.push(row);
    for (const loan of loans) groupFor(linkedAssetKey(loan), loan.toUnitId);
    const amount = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
    const handled = new Map(closedFuel.map(row => [`${row.sourceId}:${row.managementUnitId}`, row.explanation?.id]));
    const rows = (firstDay > range.to ? [] : assets).flatMap(asset => {
      const entries = groups.get(asset.key);
      const currentUnit = asset.managementUnitId && byUnit.has(asset.managementUnitId) ? asset.managementUnitId : null;
      const unitGroups = entries?.size ? [...entries] : [[currentUnit, { work: [], idle: [] }]] as const;
      return unitGroups.map(([unitId, { work, idle }]) => {
        const unit = unitId == null ? undefined : byUnit.get(unitId);
        const tolerance = unit ? thresholdByComplex.get(unit.complexCode) ?? null : null;
        const totals = fuelTotals(work.map(row => row.valuesJson as Record<string, unknown>), idle.map(row => row.snapshotJson as Record<string, unknown>));
        const comparison = compareFuel(totals.actual, totals.standard, tolerance);
        const explanationId = handled.get(`${asset.key}:${unitId}`);
        const sources = [
          ...work.map(row => {
            const values = row.valuesJson as ReportValues;
            return { id: row.id, kind: 'WORK' as const, day: dateText(row.reportDate), jobName: values.jobName || '', standard: amount(values.standardFuel), received: amount(values.receivedFuel) };
          }),
          ...idle.map(row => ({ id: row.id, kind: 'STATUS' as const, day: dateText(row.reportDate), jobName: '', standard: 0, received: amount((row.snapshotJson as Record<string, unknown>).receivedFuel) })),
        ].sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id);
        return {
          id: `${asset.key}:${unitId ?? 'UNALLOCATED'}`, assetKey: asset.key, assetCode: asset.code, assetName: asset.name,
          managementUnitId: unitId, unitName: unit?.name || 'Chưa phân bổ', month, asOf: range.to, ...totals,
          limit: comparison.limit, ratioPercent: comparison.ratioPercent, excessPercent: comparison.excessPercent,
          state: explanationId && ['VIOLATION', 'REVIEW'].includes(comparison.state) ? 'RESOLVED' as const : comparison.state,
          explanationId,
          reason: comparison.reason, tolerancePercent: tolerance,
          differencePercent: totals.difference != null && totals.standard! > 0 ? totals.difference / totals.standard! * 100 : null,
          reportIds: work.map(row => row.id), dayReportIds: idle.map(row => row.id), reportCount: work.length, dayReportCount: idle.length, sources,
        };
      });
    });
    const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLocaleLowerCase('vi');
    const filtered = rows.filter(row => !query.q?.trim() || normalize([row.assetCode, row.assetName, row.unitName].join(' ')).includes(normalize(query.q.trim()))).sort((a, b) => a.assetCode.localeCompare(b.assetCode, 'vi') || a.id.localeCompare(b.id));
    const summary = { overCount: 0, underCount: 0, balancedCount: 0, unknownCount: 0, negative: 0, positive: 0, exceptionCount: 0, reviewCount: 0, normalCount: 0, insufficientCount: 0 };
    for (const row of filtered) {
      if (row.difference == null) summary.unknownCount++;
      else if (row.difference < 0) { summary.overCount++; summary.negative += row.difference; }
      else if (row.difference > 0) { summary.underCount++; summary.positive += row.difference; }
      else summary.balancedCount++;
      if (row.state === 'VIOLATION' || row.state === 'REVIEW') summary.exceptionCount++;
      if (row.state === 'REVIEW') summary.reviewCount++;
      if (row.state === 'NORMAL') summary.normalCount++;
      if (row.state === 'INSUFFICIENT') summary.insufficientCount++;
    }
    const thresholds = complexes.filter(complex => !query.managementUnitId || units.some(unit => unit.complexCode === complex.code)).map(complex => ({ complexCode: complex.code, complexName: complex.name, percent: thresholdByComplex.get(complex.code) ?? null }));
    const visible = filtered.filter(row => !query.state || row.state === query.state);
    const unitCounts = new Map<number | null, { total: number; violations: number }>();
    if (query.byUnit === '1') for (const row of visible) {
      if (row.state !== 'VIOLATION' && row.state !== 'REVIEW') continue;
      const counts = unitCounts.get(row.managementUnitId) ?? { total: 0, violations: 0 };
      counts.total++;
      if (row.state === 'VIOLATION') counts.violations++;
      unitCounts.set(row.managementUnitId, counts);
    }
    if (query.sortDirection === 'desc') visible.reverse();
    return { month, asOf: range.to, total: visible.length, summary, thresholds,
      ...(query.byUnit === '1' ? { byUnit: [...unitCounts].map(([unitId, counts]) => ({ unitId, ...counts })) } : {}),
      items: visible.slice(((query.page || 1) - 1) * (query.limit || 30), (query.page || 1) * (query.limit || 30)) };
  }
  async fuelHistory(assetKey: string, query: ExceptionFilterDto, actor: OperationalActor) {
    if (!/^(VEHICLE|IMPLEMENT):[1-9]\d{0,9}$/.test(assetKey)) throw new BadRequestException('Mã xe/MMTB không hợp lệ.');
    const year = query.year || Number(localToday().slice(0, 4)), lastMonth = year === Number(localToday().slice(0, 4)) ? Number(localToday().slice(5, 7)) : 12;
    if (year > Number(localToday().slice(0, 4))) throw new BadRequestException('Không xem lịch sử tương lai.');
    const items: Awaited<ReturnType<WorkExceptionsService['fuelMonth']>>['items'] = [];
    for (let index = lastMonth; index >= 1; index--) {
      const result = await this.fuelMonth({ month: `${String(year).padStart(4, '0')}-${String(index).padStart(2, '0')}`, assetKey, managementUnitId: query.managementUnitId, page: 1, limit: 100 }, actor);
      items.push(...result.items.map(item => ({ ...item, sources: [] })));
    }
    if (!items.length) throw new NotFoundException('Không tìm thấy xe hoặc lịch sử trong phạm vi được cấp.');
    return { assetKey, assetCode: items[0].assetCode, assetName: items[0].assetName, year, items };
  }
  async detail(id: number, actor: OperationalActor) {
    const row = await this.db.alertEvent.findFirst({ where: { id, sourceType }, include: { explanation: { select: { id: true } }, managementUnit: { select: { name: true } } } });
    if (!row?.managementUnitId) throw new NotFoundException('Không tìm thấy ngoại lệ vận hành.');
    await this.units(actor, row.managementUnitId);
    const meta = row.metadataJson as unknown as { evidence: ExceptionEvidence; history: unknown[] };
    return { id: row.id, kind: row.alertType, title: row.title, state: row.status === 'RESOLVED' ? 'RESOLVED' : meta.evidence.state, occurredAt: row.occurredAt, updatedAt: row.updatedAt, resolvedAt: row.resolvedAt, unitName: row.managementUnit?.name || '', evidence: meta.evidence, history: meta.history, explanationClosedAt: row.explanationClosedAt, explanationId: row.sharedExplanationId ?? row.explanation?.id };
  }
  async reconcile(query: ExceptionFilterDto, actor: OperationalActor) {
    if (query.kind && inactiveExceptionKinds.includes(query.kind)) return this.list(query, actor);
    const range = this.range(query), units = await this.units(actor, query.managementUnitId);
    if (query.kind === 'GPS') {
      if (+reportDay(range.to) - +reportDay(range.from) > 6 * 86400000 || range.to >= localToday()) throw new BadRequestException('Đối chiếu GPS tối đa 7 ngày đã kết thúc.');
      await this.enqueueGps(units, range, query.assetKey, true);
    } else await this.enqueue(units, range);
    return this.list(query, actor);
  }
  async queueDiaryChange(tx: Prisma.TransactionClient, managementUnitId: number, reportDate: Date) {
    if (backendApplication() === 'UNIT_DISPATCH') return;
    const now = new Date();
    await tx.$executeRaw`
      INSERT INTO fleet_diary_reconcile_jobs (managementUnitId, reportDate, runAfter)
      VALUES (${managementUnitId}, ${dateText(reportDate)}, ${now})
      ON DUPLICATE KEY UPDATE revision = revision + 1, attempts = 0, runAfter = VALUES(runAfter)
    `;
  }

  private async drainDiaryJobs() {
    if (this.draining) return;
    this.draining = true;
    try {
      const jobs = await this.db.fleetDiaryReconcileJob.findMany({
        where: { runAfter: { lte: new Date() } }, orderBy: { runAfter: 'asc' }, take: 10,
      });
      for (const job of jobs) {
        const key = { managementUnitId: job.managementUnitId, reportDate: job.reportDate };
        try {
          await this.withUnitLock(job.managementUnitId, async lease => {
            const current = await this.db.fleetDiaryReconcileJob.findUnique({ where: { managementUnitId_reportDate: key } });
            if (!current || current.revision !== job.revision) return;
            const unit = await this.db.driverManagementUnit.findUnique({ where: { id: job.managementUnitId }, select: { id: true, complexCode: true } });
            const day = dateText(job.reportDate), range = { from: day, to: day };
            if (unit) await this.evaluate([unit], range, undefined, lease);
            await this.db.$transaction(async tx => {
              await this.renewLease(tx, lease);
              await tx.fleetDiaryReconcileJob.deleteMany({ where: { ...key, revision: job.revision } });
            });
          });
        } catch (error) {
          const retryAfter = Math.min(300000, 2000 * 2 ** Math.min(job.attempts, 8));
          await this.db.fleetDiaryReconcileJob.updateMany({
            where: { ...key, revision: job.revision }, data: { attempts: { increment: 1 }, runAfter: new Date(Date.now() + retryAfter) },
          });
          this.logger.warn(`Chưa đối chiếu xong XN #${job.managementUnitId} ngày ${dateText(job.reportDate)}: ${error instanceof Error ? error.message : 'lỗi dữ liệu'}`);
        }
      }
    } finally {
      this.draining = false;
    }
  }

  private async periodic() {
    if (this.runningPeriodic) return;
    this.runningPeriodic = true;
    try {
      const today = localToday(), from = new Date(`${today}T00:00:00Z`);
      from.setUTCMonth(from.getUTCMonth() - 1, 1);
      const units = await this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE' }, select: { id: true, complexCode: true } });
      for (const unit of units) {
        try {
          await this.withUnitLock(unit.id, lease => this.evaluate([unit], { from: dateText(from), to: today }, undefined, lease));
        } catch {
          this.logger.warn(`Chưa hoàn tất đối chiếu định kỳ XN #${unit.id}.`);
        }
      }
    } finally {
      this.runningPeriodic = false;
    }
  }

  private async withUnitLock(unitId: number, work: (lease: ReconcileLease) => Promise<void>) {
    const lease = { unitId, token: randomUUID() };
    const now = new Date(), expiresAt = new Date(+now + 120000);
    await this.db.$executeRaw`
      INSERT INTO fleet_exception_reconcile_leases (managementUnitId, token, expiresAt)
      VALUES (${unitId}, ${lease.token}, ${expiresAt})
      ON DUPLICATE KEY UPDATE
        token = IF(expiresAt <= ${now}, VALUES(token), token),
        expiresAt = IF(token = VALUES(token), VALUES(expiresAt), expiresAt)
    `;
    const owned = await this.db.fleetExceptionReconcileLease.findUnique({ where: { managementUnitId: unitId } });
    if (owned?.token !== lease.token) throw new ServiceUnavailableException('XN đang đối chiếu ngoại lệ. Vui lòng thử lại.');
    try { await work(lease); }
    finally { await this.db.fleetExceptionReconcileLease.deleteMany({ where: { managementUnitId: unitId, token: lease.token } }); }
  }

  private async renewLease(tx: Prisma.TransactionClient, lease: ReconcileLease) {
    const now = new Date();
    const renewed = await tx.fleetExceptionReconcileLease.updateMany({
      where: { managementUnitId: lease.unitId, token: lease.token, expiresAt: { gt: now } },
      data: { expiresAt: new Date(+now + 120000) },
    });
    if (!renewed.count) throw new ServiceUnavailableException('Lượt đối chiếu đã hết hạn. Vui lòng thử lại.');
  }

  private async enqueue(units: { id: number; complexCode: string }[], range: { from: string; to: string }) {
    for (const unit of units) await this.withUnitLock(unit.id, lease => this.evaluate([unit], range, undefined, lease));
  }

  private async enqueueGps(units: { id: number; complexCode: string }[], range: { from: string; to: string }, assetKey?: string, force = false) {
    if (!this.gps) return;
    for (const unit of units) await this.withUnitLock(unit.id, lease => this.evaluate([unit], range, { assetKey, force }, lease));
  }
  private async evaluate(units: { id: number; complexCode: string }[], range: { from: string; to: string }, gpsCheck?: { assetKey?: string; force: boolean }, lease?: ReconcileLease) {
    if (!units.length) return;
    const firstDay = exceptionStart(range.from);
    if (firstDay > range.to || firstDay > localToday()) return;
    range = { ...range, from: firstDay };
    const ids = units.map(row => row.id), complexes = [...new Set(units.map(row => row.complexCode))];
    const [rules, transfers, loans] = await Promise.all([
      this.db.alertRule.findMany({ where: { code: { in: [...complexes.map(settingsCode), diaryMonitoringRuleCode] } } }),
      this.db.fleetTransfer.findMany({ where: { workflowVersion: 1, stage: 'COMPLETED', OR: [{ complexCode: { in: complexes } }, { toUnitId: { in: ids } }, { fromUnitId: { in: ids } }] }, orderBy: [{ requestedDate: 'asc' }, { id: 'asc' }] }),
      this.db.fleetBorrowing.findMany({ where: { OR: [{ toUnitId: { in: ids } }, { fromUnitId: { in: ids } }], stage: { in: ['HANDED_OVER', 'BORROWED', 'RETURN_REQUESTED', 'COMPLETED'] } } }),
    ]);
    const histories = new Map(complexes.map(complex => [complex, revisions(rules.find(row => row.code === settingsCode(complex))?.configJson)]));
    const monitoringConfig = rules.find(row => row.code === diaryMonitoringRuleCode)?.configJson as { startOn?: string; firstOverdueOn?: string } | undefined;
    const firstMonitoredDay = monitoringConfig?.startOn, firstOverdueOn = monitoringConfig?.firstOverdueOn;
    if (firstMonitoredDay) reportDay(firstMonitoredDay);
    if (firstOverdueOn) reportDay(firstOverdueOn);
    const firstOverdueAt = firstMonitoredDay && firstOverdueOn && firstOverdueOn > firstMonitoredDay
      ? new Date(`${firstOverdueOn}T00:00:00+07:00`) : undefined;
    const missingFrom = firstMonitoredDay && firstMonitoredDay > range.from ? firstMonitoredDay : range.from;
    const vehicleIds = [...transfers, ...loans].flatMap(row => row.vehicleId ? [row.vehicleId] : []), implementIds = [...transfers, ...loans].flatMap(row => row.implementId ? [row.implementId] : []);
    const [vehicles, equipment] = await Promise.all([
      this.db.vehicle.findMany({ where: { OR: [{ complexCode: { in: complexes } }, { managementUnitId: { in: ids } }, { id: { in: vehicleIds } }] }, select: { id: true, code: true, name: true, complexCode: true, managementUnitId: true, createdAt: true, allocationDate: true, assignedUnitCode: true, gpsImei: true, lastGpsUpdate: true } }),
      this.db.agriculturalImplement.findMany({ where: { OR: [{ unit: { in: complexes } }, { managementUnitId: { in: ids } }, { id: { in: implementIds } }] }, select: { id: true, code: true, name: true, unit: true, managementUnitId: true, createdAt: true, assignedUnitCode: true } }),
    ]);
    const assets = [...vehicles.map(row => ({ ...row, key: `VEHICLE:${row.id}`, vehicleId: row.id, implementId: null as number | null })), ...equipment.map(row => ({ ...row, complexCode: row.unit, allocationDate: null as Date | null, key: `IMPLEMENT:${row.id}`, vehicleId: null as number | null, implementId: row.id }))].filter(row => !isLiquidatedAssignedUnit(row.assignedUnitCode));
    const byKey = new Map(assets.map(row => [row.key, row]));
    const same = (row: { vehicleId: number | null; implementId: number | null }, asset: typeof assets[number]) => asset.vehicleId ? row.vehicleId === asset.vehicleId : row.implementId === asset.implementId;
    const transfersByAsset = new Map(assets.map(asset => [asset.key, transfers.filter(row => same(row, asset))]));
    const loansByAsset = new Map(assets.map(asset => [asset.key, loans.filter(row => same(row, asset))]));
    const ownerOn = (asset: typeof assets[number], date: string) =>
      diaryOwner(asset, date, transfersByAsset.get(asset.key)!, loansByAsset.get(asset.key)!);
    const now = new Date(), today = localToday(now);
    const from = exceptionStart(periodFor(range.from, 'MONTH').from), monthEnd = periodFor(range.to, 'MONTH').to, to = monthEnd > today ? today : monthEnd;
    const reportDate = { gte: reportDay(from), lte: reportDay(to) };
    const reportDates = { reportDate };
    const driverRoster = gpsCheck ? [] : (await this.diaryRoster(complexes)).flatMap(({ employee, unit }) => {
      if (!unit || !ids.includes(unit.id)) return [];
      const joined = employee.joinedDate?.slice(0, 10);
      return [{ employee, unitId: unit.id, start: joined && /^\d{4}-\d{2}-\d{2}$/.test(joined) ? joined : localToday(employee.createdAt) }];
    });
    const startsAt = new Date(range.from + 'T00:00:00+07:00');
    const endsAt = new Date(+new Date(range.to + 'T00:00:00+07:00') + 86400000);
    const validSchedule = { reportable: true, startAt: { lt: endsAt }, endAt: { gt: startsAt } };
    const [reports, days, assignments] = await Promise.all([
      this.db.fleetDailyReport.findMany({ where: { managementUnitId: { in: ids }, ...reportDates }, include: { assignment: { select: { batchId: true } } }, orderBy: { id: 'asc' } }),
      this.db.fleetVehicleDayReport.findMany({ where: { managementUnitId: { in: ids }, ...reportDates }, orderBy: { id: 'asc' } }),
      gpsCheck ? [] : this.db.fleetWorkAssignment.findMany({
        where: { managementUnitId: { in: ids }, schedules: { some: validSchedule } },
        select: { managementUnitId: true, vehicleId: true, implementId: true, driverEmployeeId: true, snapshotJson: true,
          schedules: { where: validSchedule, select: { startAt: true, endAt: true } } },
      }),
    ]);
    const assignedDays = new Set<string>();
    for (const assignment of assignments) {
      const keys = [
        assignment.vehicleId ? `VEHICLE:${assignment.vehicleId}` : assignment.implementId ? `IMPLEMENT:${assignment.implementId}` : null,
        workSupplementalKey(assignment.snapshotJson),
        assignment.driverEmployeeId ? `DRIVER:${assignment.driverEmployeeId}` : null,
      ].filter(Boolean);
      for (const slot of assignment.schedules) {
        const first = localToday(new Date(Math.max(+slot.startAt, +startsAt)));
        const last = localToday(new Date(Math.min(+slot.endAt, +endsAt) - 1));
        for (let time = +reportDay(first); time <= +reportDay(last); time += 86400000) {
          const date = dateText(new Date(time));
          for (const key of keys) assignedDays.add(`${assignment.managementUnitId}:${key}:${date}`);
        }
      }
    }
    const official = reports.filter(row => row.status === 'ACCEPTED' && row.confirmedById != null), officialDays = days.filter(row => row.status === 'ACCEPTED' && row.confirmedById != null);
    const confirmedKeys = new Set<string>(), timelyKeys = new Set<string>();
    const diarySources = new Map<string, { reportIds: number[]; dayReportIds: number[] }>();
    const addConfirmation = (row: typeof official[number] | typeof officialDays[number], keys: (string | null | undefined)[]) => {
      const day = dateText(row.reportDate);
      // Legacy confirmations without timestamps cannot establish a new late-report violation.
      const late = dayCompliance(day, [row], now, 0, day === firstMonitoredDay ? firstOverdueAt : undefined).status === 'LATE';
      for (const assetKey of keys) {
        if (!assetKey) continue;
        const key = `${row.managementUnitId}:${assetKey}:${day}`;
        confirmedKeys.add(key);
        if (!late) timelyKeys.add(key);
        const sources = diarySources.get(key) ?? { reportIds: [], dayReportIds: [] };
        ('assetKey' in row ? sources.dayReportIds : sources.reportIds).push(row.id);
        diarySources.set(key, sources);
      }
    };
    official.forEach(row => addConfirmation(row, [row.vehicleId ? `VEHICLE:${row.vehicleId}` : `IMPLEMENT:${row.implementId}`, workSupplementalKey(row.valuesJson), row.operatorEmployeeId ? `DRIVER:${row.operatorEmployeeId}` : null]));
    officialDays.forEach(row => addConfirmation(row, [row.assetKey]));
    const evidence: ExceptionEvidence[] = [];
    const base = (asset: Pick<typeof assets[number], 'key' | 'code' | 'name'>, unitId: number, kind: ExceptionKind, start: string, finish: string, suffix = ''): ExceptionEvidence => ({ kind, key: `${sourceType}:${kind}:${asset.key}:${unitId}:${start}:${finish}${suffix}`, assetKey: asset.key, assetCode: asset.code, assetName: asset.name, managementUnitId: unitId, from: start, to: finish, state: 'NORMAL', reason: '', actual: null, standard: null, limit: null, reportIds: [], dayReportIds: [], configVersion: null, details: {} });
    if (gpsCheck) {
      const linked = vehicles.filter(asset => asset.gpsImei && byKey.has(`VEHICLE:${asset.id}`) && (!gpsCheck.assetKey || gpsCheck.assetKey === `VEHICLE:${asset.id}`));
      for (let time = +reportDay(range.from); time <= +reportDay(range.to); time += 86400000) {
        const day = dateText(new Date(time)), start = new Date(`${day}T00:00:00+07:00`), end = new Date(+start + 86400000);
        for (const vehicle of linked) {
          const asset = byKey.get(`VEHICLE:${vehicle.id}`), owner = ownerOn(asset, day);
          const unitId = owner?.unitId ?? vehicle.managementUnitId;
          if (!unitId || !ids.includes(unitId)) continue;
          const item = base(asset, unitId, 'GPS', day, day), revision = revisionOn(histories.get(units.find(unit => unit.id === unitId)!.complexCode) || [], day);
          const work = official.filter(row => row.vehicleId === vehicle.id && row.managementUnitId === unitId && dateText(row.reportDate) === day);
          const idle = officialDays.filter(row => row.vehicleId === vehicle.id && row.managementUnitId === unitId && dateText(row.reportDate) === day);
          item.reportIds = work.map(row => row.id); item.dayReportIds = idle.map(row => row.id); item.configVersion = revision?.version ?? null;
          const inputHash = fingerprint({ reports: work.map(row => [row.id, row.version]), days: idle.map(row => [row.id, row.version]), imei: vehicle.gpsImei, config: revision });
          const previous = await this.db.alertEvent.findUnique({ where: { dedupeKey: item.key } });
          const previousDetails = (previous?.metadataJson as unknown as { evidence?: ExceptionEvidence })?.evidence?.details;
          if (!gpsCheck.force && previousDetails?.inputHash === inputHash && +previous.updatedAt > Date.now() - 3600000) continue;
          let reason = '', points: Awaited<ReturnType<GpsService['history']>>['points'] = [];
          const connections = await this.db.operationalAuditLog.findMany({ where: { entityType: 'VEHICLE', entityId: vehicle.id, action: { in: ['GPS_CONNECTED', 'GPS_DISCONNECTED'] }, createdAt: { lt: end } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1 });
          const connection = connections[0];
          if (!owner) reason = 'Chưa đủ lịch sử phân bổ trọn ngày để xác định đơn vị chịu trách nhiệm; cần đối chiếu hồ sơ trước.';
          else if (!connection || connection.createdAt > start || (connection.newValue as { gpsImei?: string })?.gpsImei !== vehicle.gpsImei) reason = 'Chưa có lịch sử xác nhận IMEI bao phủ toàn ngày; không dùng thiết bị hiện tại để kết luận cho quá khứ.';
          else if (!revision?.config.gpsMaxGapMinutes || revision.config.gpsHoursTolerance == null) reason = 'Chưa cấu hình ngưỡng GPS–nhật ký và khoảng cách mẫu hợp lệ.';
          else {
            try {
              const history = await this.gps!.history(vehicle.id, { begin: start.toISOString(), end: new Date(+end - 1).toISOString() }, { id: 0, role: 'SUPER_ADMIN', unit: vehicle.complexCode });
              if (history.partial) reason = 'Chưa lấy được đầy đủ hành trình từ GPS; sẽ thử lại, không kết luận vi phạm.';
              else if (history.reduced) reason = 'Hành trình đã giảm điểm để lưu trữ; cần dữ liệu gốc để đối chiếu nhật ký.';
              else points = history.points;
            }
            catch { reason = 'Chưa lấy được hành trình từ GPS; sẽ thử lại, không kết luận vi phạm.'; }
          }
          const hours = work.map(declaredWorkHours), declared = hours.length ? hours.every(value => value != null) ? hours.reduce((sum, value) => sum + value, 0) : null : idle.length || missingReport(day, false) ? 0 : null;
          const compared = compareGpsDiary(points, start, end, declared, revision?.config.gpsHoursTolerance ?? null, revision?.config.gpsMaxGapMinutes ?? null);
          const zones = work.map(row => { try { return JSON.parse(String((row.valuesJson as ReportValues).workFenceSnapshot || 'null')); } catch { return null; } });
          const location = work.length && zones.every(Boolean) ? compareGpsLocation(points, zones, revision?.config.gpsMaxGapMinutes ?? null, revision?.config.gpsHoursTolerance ?? null) : null;
          Object.assign(item, compared, location?.state === 'REVIEW' && compared.state !== 'VIOLATION' ? { state: 'REVIEW', reason: location.reason } : {}, reason ? { state: 'INSUFFICIENT', reason } : {});
          item.details = { inputHash, imei: vehicle.gpsImei, allocationBasis: owner?.basis || 'Chưa đủ lịch sử phân bổ', connectionAuditId: connection?.id ?? null, lastSignal: compared.lastSignal || vehicle.lastGpsUpdate?.toISOString() || null, location: location || { state: 'INSUFFICIENT', reason: 'Chưa khai ranh giới cho đầy đủ công việc trong ngày; không đối chiếu vị trí từ tên lô.' }, coveredHours: compared.coveredHours, observedHours: compared.observedHours, pointCount: points.length, toleranceHours: revision?.config.gpsHoursTolerance ?? null, maxGapMinutes: revision?.config.gpsMaxGapMinutes ?? null, source: 'Tracksolid: khoảng giữa hai mẫu ACC hợp lệ; không bù khoảng mất tín hiệu', journeyUrl: `/bao-cao/xe-ngay?assetKey=${item.assetKey}&date=${day}&unit=${unitId}` };
          evidence.push(item);
          // Dừng lô khi nhà cung cấp lỗi để không tiếp tục dồn yêu cầu vào API đang giới hạn.
          if (reason.startsWith('Chưa lấy được')) { await this.persist(evidence, ids, range, rules.map(row => ({ id: row.id, updatedAt: row.updatedAt })), true, undefined, lease); return; }
        }
      }
      await this.persist(evidence, ids, range, rules.map(row => ({ id: row.id, updatedAt: row.updatedAt })), true, undefined, lease); return;
    }
    for (const report of official) {
      const day = dateText(report.reportDate);
      if (day < range.from || day > range.to) continue;
      const asset = byKey.get(report.vehicleId ? `VEHICLE:${report.vehicleId}` : `IMPLEMENT:${report.implementId}`); if (!asset) continue;
      const values = report.valuesJson as ReportValues, revision = revisionOn(histories.get(units.find(unit => unit.id === report.managementUnitId)!.complexCode) || [], day);
      const allocation = ownerOn(asset, day);
      const allocationEvidenceId = allocation?.unitId === report.managementUnitId && allocation.allocationId === values.allocationEvidenceId
        ? allocation.allocationId ?? null : null;
      const purposeJobIds = allocationEvidenceId ? snapshotIds(values.purposeJobIds) : null;
      const result = compareJob(report.jobId, purposeJobIds, 'mục đích bàn giao');
      evidence.push({
        ...base(asset, report.managementUnitId, 'PURPOSE', day, day, `:REPORT:${report.id}`), ...result,
        reportIds: [report.id], configVersion: revision?.version ?? null,
        details: { jobId: report.jobId, jobCode: values.jobCode, jobName: values.jobName, allocationEvidenceId, purposeJobIds },
      });
    }
    for (let time = +reportDay(missingFrom); time <= +reportDay(range.to); time += 86400000) {
      const day = dateText(new Date(time));
      const overdueAt = day === firstMonitoredDay ? firstOverdueAt : undefined;
      if (!missingReport(day, false, now, overdueAt)) continue;
      const add = (resource: Pick<typeof assets[number], 'key' | 'code' | 'name'>, unitId: number, basis?: string) => {
        const key = `${unitId}:${resource.key}:${day}`;
        const reported = confirmedKeys.has(key);
        const assigned = assignedDays.has(key);
        const followUp = assigned
          ? { state: 'NORMAL' as const, reason: 'Xe hoặc tài xế đã có ít nhất một công việc trong ngày.', reportOverdue: false }
          : reportFollowUp(day, reported, undefined, now, timelyKeys.has(key), overdueAt);
        const deadlineName = overdueAt ? `hạn ngày ${firstOverdueOn}` : 'D+3';
        evidence.push({
          ...base(resource, unitId, 'MISSING', day, day), ...followUp,
          reason: resource.key.startsWith('DRIVER:') && followUp.reportOverdue
            ? reported ? `Đơn vị đã nhập bổ sung nhật ký tài xế sau ${deadlineName}.` : `Đơn vị chưa lưu hoàn thành nhật ký tài xế sau ${deadlineName}.`
            : followUp.reason,
          actual: reported ? 1 : 0, standard: 1, limit: 1,
          ...diarySources.get(key),
          details: { allocationBasis: basis, assigned, reportOverdue: followUp.reportOverdue, reportedLate: reported && followUp.reportOverdue,
            ...(overdueAt ? { reportOverdueOn: firstOverdueOn } : {}) },
        });
      };
      for (const asset of assets) {
        const owner = ownerOn(asset, day);
        if (owner && ids.includes(owner.unitId)) add(asset, owner.unitId, owner.basis);
      }
      for (const { employee, unitId, start } of driverRoster) {
        if (day >= start) add({ key: `DRIVER:${employee.id}`, code: employee.empCode, name: employee.fullName }, unitId);
      }
    }
    const fuelGroups = new Map<string, { item: ExceptionEvidence; work: typeof official; idle: typeof officialDays; revision?: ConfigRevision }>();
    const add = (row: typeof official[number] | typeof officialDays[number], idle: boolean) => {
      const key = row.vehicleId ? `VEHICLE:${row.vehicleId}` : `IMPLEMENT:${row.implementId}`, asset = byKey.get(key);
      if (!asset) return;
      const period = periodFor(dateText(row.reportDate), 'MONTH');
      if (period.to < range.from || period.from > range.to) return;
      const item = base(asset, row.managementUnitId, 'FUEL', exceptionStart(period.from), period.to, ':MONTH'), unit = units.find(unit => unit.id === row.managementUnitId)!;
      let group = fuelGroups.get(item.key);
      if (!group) {
        group = { item, work: [], idle: [], revision: revisionOn(histories.get(unit.complexCode) || [], period.to > localToday() ? localToday() : period.to) };
        fuelGroups.set(item.key, group);
      }
      if (idle) group.idle.push(row as typeof officialDays[number]); else group.work.push(row as typeof official[number]);
    };
    official.forEach(row => add(row, false)); officialDays.forEach(row => add(row, true));
    for (const group of fuelGroups.values()) {
      const values = group.work.map(row => row.valuesJson as ReportValues), idle = group.idle.map(row => row.snapshotJson as Record<string, unknown>);
      const totals = fuelTotals(values, idle);
      Object.assign(group.item, compareFuel(totals.actual, totals.standard, group.revision?.config.fuelTolerancePercent ?? null));
      group.item.configVersion = group.revision?.version ?? null;
      group.item.reportIds = group.work.map(row => row.id); group.item.dayReportIds = group.idle.map(row => row.id);
      group.item.details = { tolerancePercent: group.item.thresholdPercent, ratioPercent: group.item.ratioPercent, excessPercent: group.item.excessPercent, period: 'MONTH', asOf: group.item.to > localToday() ? localToday() : group.item.to, source: 'Tổng nhiên liệu thực nhận của tháng trong nhật ký đã xác nhận', standardSource: 'Tổng định mức công việc lưu cùng từng nhật ký; không tính lại bằng định mức hiện tại' };
      evidence.push(group.item);
    }

    await this.persist(evidence, ids, range, rules.map(row => ({ id: row.id, updatedAt: row.updatedAt })), false, undefined, lease);
  }
  private async persist(evidence: ExceptionEvidence[], ids: number[], range: { from: string; to: string }, rules: { id: number; updatedAt: Date }[], gpsOnly = false, checkedScheduleKeys = new Set<string>(), lease?: ReconcileLease) {
    const now = new Date();
    const seen = new Set(evidence.map(item => item.key));
    const existing = await this.db.alertEvent.findMany({
      where: {
        sourceType, managementUnitId: { in: ids }, NOT: { dedupeKey: { startsWith: 'UC19_HISTORY:' } },
        alertType: gpsOnly ? 'GPS' : { in: ['FUEL', 'MISSING', 'PURPOSE'] },
        OR: [
          { occurredAt: { gte: reportDay(range.from), lte: reportDay(range.to) } },
          ...(!gpsOnly ? [{ alertType: 'FUEL', occurredAt: { gte: reportDay(periodFor(range.from, 'MONTH').to), lte: reportDay(periodFor(range.to, 'MONTH').to) } }] : []),
          { dedupeKey: { in: [...new Set([...checkedScheduleKeys, ...evidence.filter(item => item.from < range.from || item.to > range.to).map(item => item.key)])] } },
          { ...activeScheduleGap, NOT: { metadataJson: { path: '$.evidence.details.reportOverdue', equals: true } } },
        ],
      },
      select: { id: true, dedupeKey: true, status: true, title: true, metadataJson: true, explanationClosedAt: true, explanationRearmedAt: true },
    });
    const byKey = new Map(existing.map(row => [row.dedupeKey, row]));
    const changes: { id?: number; data: Prisma.AlertEventCreateManyInput; eligible: boolean; newlyEligible: boolean; normalObserved: boolean; addedViolation: boolean }[] = [];
    const collect = (item: ExceptionEvidence, resolved: boolean, normalObserved = resolved) => {
      const old = byKey.get(item.key);
      const prior = old?.metadataJson as unknown as { fingerprint?: string; history?: unknown[]; evidence?: ExceptionEvidence } | undefined;
      const previousGap = prior?.evidence?.details.scheduleGap as { active: boolean; level: string; endedOn?: string } | undefined;
      if (!item.details.scheduleGap && previousGap) item = { ...item, details: { ...item.details, scheduleGap: { ...previousGap, active: false, endedOn: previousGap.endedOn || localToday(now) } } };
      const signature = fingerprint({ item, resolved });
      if ((!old && resolved && item.kind !== 'GPS') || prior?.fingerprint === signature && !old?.explanationClosedAt) return;
      const history = [...(prior?.history || []), { at: now.toISOString(), actor: 'Hệ thống', state: resolved ? 'RESOLVED' : item.state, evidence: item }];
      const currentGap = item.details.scheduleGap as { active: boolean; level: string } | undefined;
      const scheduleOnly = item.kind === 'MISSING' && (item.state === 'REVIEW' || (resolved && old?.title.startsWith('Chưa giao việc từ ngày thứ')));
      const scheduleThreshold = currentGap?.level === 'ALERT' ? 4 : 2;
      const [type, idText] = item.assetKey.split(':');
      const eligible = !resolved && (type !== 'DRIVER' || item.kind === 'MISSING') && qualifiesForExplanation(item.kind, item.state, item.details);
      const previouslyEligible = !!prior?.evidence && old?.status !== 'RESOLVED' &&
        qualifiesForExplanation(prior.evidence.kind, prior.evidence.state, prior.evidence.details);
      const addedViolation = eligible && item.kind === 'MISSING' &&
        (item.details.reportOverdue === true && prior?.evidence?.details.reportOverdue !== true ||
          currentGap?.active && currentGap.level === 'ALERT' && (!previousGap?.active || previousGap.level !== 'ALERT'));
      changes.push({ id: old?.id, eligible, newlyEligible: eligible && !previouslyEligible, normalObserved, addedViolation: !!addedViolation, data: {
        dedupeKey: item.key, sourceType, sourceId: item.assetKey, category: 'SYSTEM', alertType: item.kind,
        severity: item.state === 'VIOLATION' || item.state === 'REVIEW' && (!scheduleOnly || scheduleThreshold === 4) ? 'WARNING' : 'INFO',
        status: resolved ? 'RESOLVED' : 'OPEN',
        title: item.kind === 'FUEL' && item.state === 'REVIEW' ? 'Cảnh báo hiệu quả – cần xem xét định mức' : scheduleOnly ? `Chưa giao việc từ ngày thứ ${scheduleThreshold}` : EXCEPTION_NAMES[item.kind],
        message: item.reason, managementUnitId: item.managementUnitId,
        vehicleId: type === 'VEHICLE' ? Number(idText) : null, implementId: type === 'IMPLEMENT' ? Number(idText) : null,
        occurredAt: reportDay(item.to), resolvedAt: resolved ? now : null, targetUrl: '/ngoai-le-van-hanh',
        metricValue: item.kind === 'FUEL' ? item.excessPercent : scheduleOnly ? scheduleThreshold : item.actual,
        thresholdValue: item.kind === 'FUEL' ? item.state === 'REVIEW' ? -(item.thresholdPercent ?? 0) : item.thresholdPercent : scheduleOnly ? scheduleThreshold : item.limit,
        metricUnit: item.kind === 'FUEL' ? '% vượt định mức' : item.kind === 'GPS' ? 'giờ' : scheduleOnly ? 'ngày' : 'bản đã xác nhận',
        metadataJson: operationJson({ fingerprint: signature, evidence: item, history }),
      } });
    };
    for (const item of evidence) collect(item, item.state === 'NORMAL');
    for (const old of gpsOnly ? [] : existing) {
      const item = (old.metadataJson as unknown as { evidence?: ExceptionEvidence } | null)?.evidence;
      if (!item || old.status === 'RESOLVED' && (!old.explanationClosedAt || old.explanationRearmedAt) || seen.has(old.dedupeKey!) ||
          (!checkedScheduleKeys.has(old.dedupeKey!) && !item.details.scheduleGap && (item.to < range.from || item.from > range.to))) continue;
      const previousGap = item.details.scheduleGap as { active: boolean; level: string; endedOn?: string } | undefined;
      const details = item.kind === 'MISSING' ? { ...item.details, reportOverdue: false, ...(previousGap ? { scheduleGap: { ...previousGap, active: false, endedOn: previousGap.endedOn || localToday(now) } } : {}) } : item.details;
      collect({ ...item, state: 'NORMAL', reason: 'Đã đối chiếu lại sau cập nhật dữ liệu; căn cứ ngoại lệ trước không còn hiệu lực.', details }, true, false);
    }
    const auto = automaticExplanationsEnabled(now);
    for (let offset = 0; offset < changes.length; offset += 50) {
      const batch = changes.slice(offset, offset + 50);
      await this.db.$transaction(async tx => {
        if (lease) await this.renewLease(tx, lease);
        for (const rule of rules) if (!await tx.alertRule.findFirst({ where: rule, select: { id: true } })) throw new ConflictException('Cấu hình ngoại lệ vận hành vừa thay đổi; đối chiếu lại.');
        const inserts = batch.filter(change => !change.id);
        for (const change of batch) {
          if (!change.id) continue;
          await lockExceptionSource(tx, change.id);
          const current = await tx.alertEvent.findUnique({ where: { id: change.id }, select: {
            dedupeKey: true, explanationClosedAt: true, explanationRearmedAt: true,
          } });
          if (!current || current.dedupeKey !== change.data.dedupeKey) continue;
          if (current.explanationClosedAt) {
            // Each diary day has its own key. A new day starts a new cycle.
            if (change.data.alertType === 'MISSING' && (change.data.vehicleId || change.data.implementId)) continue;
            if (change.normalObserved && !current.explanationRearmedAt) {
              await tx.alertEvent.update({ where: { id: change.id }, data: { explanationRearmedAt: now } });
            } else if (change.eligible && current.explanationRearmedAt && now >= current.explanationRearmedAt) {
              await tx.alertEvent.update({ where: { id: change.id }, data: { dedupeKey: `UC19_HISTORY:${change.id}` } });
              const meta = change.data.metadataJson as Prisma.JsonObject;
              const history = Array.isArray(meta.history) ? meta.history.slice(-1) : [];
              inserts.push({ ...change, newlyEligible: true, data: { ...change.data, metadataJson: operationJson({ ...meta, history }) } });
            }
            continue;
          }
          const updated = await tx.alertEvent.update({ where: { id: change.id }, data: change.data });
          if (change.addedViolation) await tx.fleetExceptionExplanation.updateMany({
            where: {
              automatic: true, status: { in: ['WAITING', 'SUPPLEMENT'] },
              ...(updated.sharedExplanationId ? { id: updated.sharedExplanationId } : { alertEventId: updated.id }),
            },
            data: { assignmentCheckedAt: null },
          });
          if (auto && change.newlyEligible && !isVehicleFollowUpViolation(updated)) await createAutomaticExplanation(tx, updated);
        }
        if (inserts.length) await tx.alertEvent.createMany({ data: inserts.map(change => change.data) });
        if (auto) for (const change of inserts.filter(change => change.newlyEligible && !isVehicleFollowUpViolation(change.data))) {
          const source = await tx.alertEvent.findUniqueOrThrow({ where: { dedupeKey: change.data.dedupeKey! } });
          await createAutomaticExplanation(tx, source);
        }
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    }
    if (!gpsOnly) for (const unitId of ids) {
      await this.db.$transaction(async tx => {
        if (lease) await this.renewLease(tx, lease);
        await reconcileVehicleFollowUpExplanations(tx, unitId, auto);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    }
  }
}
