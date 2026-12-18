import { headerScopeWhere, headerViewScope } from '../common/utils/header-view-scope';
import { excludedCurrentExceptionKinds } from './work-exceptions.rules';
import { allocationPermission, assertAllocationComplex } from '../vehicles/allocation-access';
import { loanBlocksOwnerDiary, loanCoversDiary, PHYSICAL_BORROWING_STAGES, RESERVED_BORROWING_STAGES } from '../common/utils/fleet-borrowing';
import { ADMIN_ALLOCATION_BASELINE, allocationBasisDuring, requiresDiaryAllocation } from '../common/utils/allocation-effective';
import { borrowingWorkflow } from '../vehicles/borrowing-workflow';
import { workSupplementalKey } from '../fleet-work/fleet-work-assets';
import { vehicleRequestWorkWindow } from '../vehicles/vehicle-request-links';
import { mechanicalUnitOptions } from '../common/utils/mechanical-unit-options';
import { declaredWorkHours } from './extended-exceptions.rules';
import { responsibleContacts } from './data-contacts.rules';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/management-scope';
import { reportPeriod, reportDay, ReportValues } from '../daily-reports/daily-report-values';
import { operationalReportCodes } from './operational-report-codes';
import { OperationalReportFilterDto, VehicleMonthFilterDto, FleetSourceFilterDto, OperationFilterDto } from './fleet-operations.dto';
import { hoursOf } from './diary-controls.service';
import { isLiquidatedAssignedUnit } from '../common/utils/vehicle-lifecycle';
import { hasGlobalOperationalAccess } from '../common/utils/operational-access';
import { permits, workplaceSections } from '../permissions/permission-catalog';
import { entryComplexes } from '../permissions/entry-scope';
import { addCompliance, dayCompliance, emptyCompliance } from './report-compliance';
import { addDiaryNumber, diaryNumber, monthlyFuel, VehicleDiaryRow } from './vehicle-month-report';
import { Prisma } from '@prisma/client';

@Injectable()
export class OperationalInsightsService {
  constructor(private readonly db: PrismaService) {}
  async summary(query: OperationalReportFilterDto, actor: OperationalActor, includeMonthly = false, dashboard = false, vehicleMonth = false, viewUnits?: Record<string, unknown>) {
    const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10), fromText = query.from || query.date || today, toText = query.to || query.date || today;
    const from = reportDay(fromText), to = reportDay(toText);
    if (to < from || +to - +from > 366 * 86400000 || toText > today) throw new BadRequestException('Chọn khoảng báo cáo không tương lai và tối đa 367 ngày.');
    const scope = await scopedManagementUnitIds(this.db, actor);
    if (query.managementUnitId) await assertManagementUnitAccess(this.db, actor, query.managementUnitId);
    const historicalRegistry = query.reportCode === 'BC01' && toText < today;
    const unitRegion = (dashboard || historicalRegistry) && query.regionCode && query.regionCode !== 'ALL'
      ? await headerScopeWhere(this.db, 'DriverManagementUnit', { complexCode: query.complexCode === 'ALL' ? undefined : query.complexCode, regionCode: query.regionCode })
      : undefined;
    const availableUnits = await this.db.driverManagementUnit.findMany({ where: { ...(!historicalRegistry && { status: 'ACTIVE' }), ...(viewUnits || unitRegion ? { AND: [viewUnits || unitRegion] } : {}), ...(query.complexCode && query.complexCode !== 'ALL' ? { complexCode: query.complexCode } : {}), ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, name: true, code: true, level: true, parentId: true, complexCode: true } });
    const units = availableUnits.filter(row => !query.managementUnitId || row.id === query.managementUnitId);
    const unitIds = units.map(row => row.id), allowedUnits = new Set(unitIds), complexes = [...new Set(units.map(row => row.complexCode))];
    const strictComplexes = new Set(complexes.filter(requiresDiaryAllocation));
    const MOTORIZED_FLEET_GROUPS = ['MAY_NONG_NGHIEP', 'MAY_CONG_TRINH', 'XE_VAN_TAI_CONG_VU'] as const;
    const groupFilter = query.assetGroup ? { assetGroup: query.assetGroup } : query.includeAllAssets === '1' ? {} : { assetGroup: { in: [...MOTORIZED_FLEET_GROUPS] } };
    const typeFilter = { ...(query.vehicleTypeId ? { vehicleTypeId: query.vehicleTypeId } : {}), ...groupFilter };
    const region = !dashboard && !historicalRegistry && query.regionCode && query.regionCode !== 'ALL' ? query.regionCode : undefined;
    const includeEquipment = query.includeAllAssets === '1' || Boolean(query.assetKey?.startsWith('IMPLEMENT:') || query.assetGroup === 'THIET_BI_PHU_TRO');
    const assetMatch = query.assetKey ? (query.assetKey.startsWith('VEHICLE:') ? { vehicleId: Number(query.assetKey.split(':')[1]) } : { implementId: Number(query.assetKey.split(':')[1]) }) : {};
    const monthAssetMatch = vehicleMonth ? assetMatch : {};
    // BC01 checks the unit from the historical evidence before projecting the asset.
    const historicalEvidence = [
      { fleetTransfers: { some: { workflowVersion: 1, stage: 'COMPLETED', OR: [{ fromUnitId: { in: unitIds } }, { toUnitId: { in: unitIds } }] } } },
      { borrowings: { some: { toUnitId: { in: unitIds }, receivedAt: { not: null } } } },
      { fleetDailyReports: { some: { managementUnitId: { in: unitIds }, reportDate: to, status: 'ACCEPTED' as const } } },
      { dayReports: { some: { managementUnitId: { in: unitIds }, reportDate: to, status: 'ACCEPTED' as const } } },
    ];
    const readAssets = <T>(read: () => Promise<T>) => historicalRegistry ? headerViewScope.exit(async () => await read()) : read();
    const [vehicles, equipment, transfers, borrowings, reports, days, requests, workSlots] = await Promise.all([
      readAssets(() => this.db.vehicle.findMany({ where: { ...(historicalRegistry ? { OR: [{ complexCode: { in: complexes } }, ...historicalEvidence] } : { complexCode: { in: complexes } }), ...typeFilter, ...(monthAssetMatch.vehicleId ? { id: monthAssetMatch.vehicleId } : monthAssetMatch.implementId ? { id: -1 } : {}), ...(region ? { regionCode: region } : {}) }, select: { id: true, code: true, name: true, managementUnitId: true, assignedUnitCode: true, status: true, createdAt: true, assetGroup: true, vehicleTypeId: true, vehicleType: { select: { name: true } }, complexCode: true, allocationDate: true, gpsImei: true, lastGpsUpdate: true, frameNumber: true, powerHp: true } })),
      includeEquipment ? readAssets(() => this.db.agriculturalImplement.findMany({ where: { ...(historicalRegistry ? { OR: [{ unit: { in: complexes } }, ...historicalEvidence] } : { unit: { in: complexes } }), ...(monthAssetMatch.implementId ? { id: monthAssetMatch.implementId } : monthAssetMatch.vehicleId ? { id: -1 } : {}), ...(query.vehicleTypeId ? { vehicleTypeId: query.vehicleTypeId } : {}), ...(query.assetGroup ? { assetGroup: query.assetGroup } : {}), ...(region ? { currentVehicle: { is: { regionCode: region } } } : {}) }, select: { id: true, code: true, name: true, managementUnitId: true, assignedUnitCode: true, status: true, createdAt: true, assetGroup: true, vehicleTypeId: true, vehicleType: { select: { name: true } }, unit: true } })) : Promise.resolve([]),
      readAssets(() => this.db.fleetTransfer.findMany({ where: { ...monthAssetMatch, OR: [{ complexCode: { in: complexes } }, { fromUnitId: { in: unitIds } }, { toUnitId: { in: unitIds } }] }, orderBy: [{ requestedDate: 'asc' }, { id: 'asc' }] })),
      readAssets(() => this.db.fleetBorrowing.findMany({ where: { ...monthAssetMatch, OR: [{ fromUnitId: { in: unitIds } }, { toUnitId: { in: unitIds } }, ...(historicalRegistry ? [{ complexCode: { in: complexes } }] : [])] } })),
      this.db.fleetDailyReport.findMany({ where: { ...monthAssetMatch, managementUnitId: { in: unitIds }, reportDate: { gte: from, lte: to } }, include: { vehicle: { select: { vehicleTypeId: true } }, implement: { select: { vehicleTypeId: true } } } }),
      this.db.fleetVehicleDayReport.findMany({ where: { ...(vehicleMonth && query.assetKey ? { assetKey: query.assetKey } : {}), managementUnitId: { in: unitIds }, reportDate: { gte: from, lte: to } } }),
      dashboard || vehicleMonth || query.reportCode && query.reportCode !== 'BC08' ? Promise.resolve([]) : this.db.fleetVehicleRequest.findMany({ where: { ...(query.vehicleTypeId ? { vehicleTypeId: query.vehicleTypeId } : {}), ...(query.assetGroup ? { vehicleType: { assetGroup: query.assetGroup } } : {}), managementUnitId: { in: unitIds }, createdAt: { ...(query.reportCode === 'BC08' ? {} : { gte: new Date(`${fromText}T00:00:00+07:00`) }), lt: new Date(+new Date(`${toText}T00:00:00+07:00`) + 86400000) } }, include: { vehicleType: { select: { name: true } }, transfers: { select: { id: true, stage: true, vehicleId: true, implementId: true, receivedAt: true, createdAt: true } }, borrowings: { select: { id: true, code: true, stage: true, receivedAt: true, vehicleId: true, implementId: true, createdAt: true } } } }),
      vehicleMonth ? Promise.resolve([]) : this.db.fleetWorkSchedule.findMany({ where: { active: true, startAt: { lt: new Date(+new Date(`${toText}T00:00:00+07:00`) + 86400000) }, endAt: { gt: new Date(`${fromText}T00:00:00+07:00`) }, assignment: { managementUnitId: { in: unitIds } } }, select: { assignmentId: true, reportable: true, startAt: true, endAt: true, assignment: { select: { vehicleId: true, implementId: true, managementUnitId: true } } } }),
    ]);
    const jobAssets = query.jobId ? new Set(reports.filter(row => row.jobId === query.jobId && row.status === 'ACCEPTED' && row.confirmedById != null).map(row => `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`)) : null;
    const assets = [...vehicles.map(row => ({ ...row, kind: 'VEHICLE' as const, assetKey: `VEHICLE:${row.id}` })), ...equipment.map(row => ({ ...row, complexCode: row.unit, allocationDate: null, kind: 'IMPLEMENT' as const, assetKey: `IMPLEMENT:${row.id}` }))].filter(row => (vehicleMonth || historicalRegistry || !isLiquidatedAssignedUnit(row.assignedUnitCode)) && (!query.assetKey || row.assetKey === query.assetKey) && (!jobAssets || jobAssets.has(row.assetKey)));
    const reportAssetKey = (row: { vehicleId: number | null; implementId: number | null }) => `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`;
    const assetKeys = new Set(assets.map(row => row.assetKey));
    const completed = transfers.filter(row => row.workflowVersion === 1 && row.stage === 'COMPLETED');
    const visibleReports = reports.filter(row => assetKeys.has(reportAssetKey(row)) && (!query.jobId || row.jobId === query.jobId));
    const accepted = visibleReports.filter(row => row.status === 'ACCEPTED' && row.confirmedById != null);
    const visibleDays = days.filter(row => assetKeys.has(row.assetKey) && !query.jobId);
    const acceptedDays = visibleDays.filter(row => row.status === 'ACCEPTED' && row.confirmedById != null);
    const assetTransfers = new Map<string, typeof completed>();
    for (const row of completed) {
      const key = reportAssetKey(row);
      const bucket = assetTransfers.get(key);
      if (bucket) bucket.push(row);
      else assetTransfers.set(key, [row]);
    }
    const assetLoans = new Map<string, typeof borrowings>();
    for (const row of borrowings) {
      const key = reportAssetKey(row);
      const bucket = assetLoans.get(key);
      if (bucket) bucket.push(row);
      else assetLoans.set(key, [row]);
    }
    const noTransfers: typeof completed = [], noReports: typeof reports = [], noDayReports: typeof days = [];
    const allocatedOn = (asset: typeof assets[number], start: Date, end: Date) => {
      const owner = allocationBasisDuring(assetTransfers.get(asset.assetKey) ?? noTransfers, asset, start, end, strictComplexes.has(asset.complexCode))?.unitId;
      const loans = assetLoans.get(asset.assetKey), loan = loans?.find(row => loanCoversDiary(row, start, end));
      if (loan) return allowedUnits.has(loan.toUnitId) ? loan.toUnitId : null;
      if (loans?.some(row => loanBlocksOwnerDiary(row, start, end))) return null;
      return owner && allowedUnits.has(owner) ? owner : null;
    };
    const byAsset = new Map(assets.map(asset => [asset.assetKey, { ...asset, allocatedDays: 0, workingDays: 0, hours: 0, standardFuel: 0, receivedFuel: 0, pendingCount: 0, activity: 'UNREPORTED', reportUnitId: null as number | null, holds: [] as number[] }]));
    const states: Record<string, number> = { WORKING: 0, READY_IDLE: 0, BROKEN_WAITING: 0, IN_WORKSHOP: 0, UNREPORTED: 0 };
    const compliance = emptyCompliance();
    const unitSummary = units.map(unit => ({ ...unit, total: 0, working: 0, states: { ...states }, compliance: emptyCompliance() }));
    const unitById = new Map(unitSummary.map(unit => [unit.id, unit]));
    const contacts = dashboard || vehicleMonth ? [] : await this.db.fleetDataContact.findMany({ where: { sourceCode: 'XN', managementUnitId: { in: unitIds }, effectiveFrom: { lt: new Date(+new Date(`${toText}T00:00:00+07:00`) + 86400000) }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date(`${fromText}T00:00:00+07:00`) } }] }, include: { user: { select: { fullName: true } } } });
    const contactCompliance = contacts.map(row => ({ id: row.id, userId: row.userId, name: row.user.fullName, managementUnitId: row.managementUnitId, sourceCode: row.sourceCode, delegatesContactId: row.delegatesContactId, contactRole: row.contactRole, effectiveFrom: row.effectiveFrom, effectiveTo: row.effectiveTo, revokedAt: row.revokedAt, compliance: emptyCompliance() }));
    let unassignedDays = 0;
    let missingBasisDays = 0;
    const daily: Array<{ assetKey: string; code: string; name: string; date: string; managementUnitId: number; activity: string; compliance: string; deadline: string | null; hours: number; standardFuel: number; receivedFuel: number; reports: Array<{ id: number; hours: number; values: ReportValues }> }> = [];
    const monthRows: VehicleDiaryRow[] = [];
    const monthAssets = new Set<string>();
    const recordsByDay = new Map<string, typeof reports>();
    const statusesByDay = new Map<string, typeof days>();
    for (const row of visibleReports) { const key = `${row.managementUnitId}|${reportAssetKey(row)}|${row.reportDate.toISOString().slice(0, 10)}`; const bucket = recordsByDay.get(key) || []; bucket.push(row); recordsByDay.set(key, bucket); }
    for (const row of visibleDays) { const key = `${row.managementUnitId}|${row.assetKey}|${row.reportDate.toISOString().slice(0, 10)}`; const bucket = statusesByDay.get(key) || []; bucket.push(row); statusesByDay.set(key, bucket); }
    const confirmedUnitsByDay = new Map<string, number>();
    for (const row of [...acceptedDays, ...accepted]) {
      const key = `${reportAssetKey(row)}|${row.reportDate.toISOString().slice(0, 10)}`;
      if (!confirmedUnitsByDay.has(key)) confirmedUnitsByDay.set(key, row.managementUnitId);
    }
    const expectedByDay = new Map<string, Set<number>>();
    for (const slot of workSlots.filter(row => row.reportable)) {
      const startDay = reportDay(new Date(+slot.startAt + 7 * 3600000).toISOString().slice(0, 10));
      const endDay = reportDay(new Date(+slot.endAt - 1 + 7 * 3600000).toISOString().slice(0, 10));
      for (let time = Math.max(+from, +startDay); time <= Math.min(+to, +endDay); time += 86400000) {
        const key = `${slot.assignment.managementUnitId}|${reportAssetKey(slot.assignment)}|${new Date(time).toISOString().slice(0, 10)}`, bucket = expectedByDay.get(key) || new Set<number>();
        bucket.add(slot.assignmentId); expectedByDay.set(key, bucket);
      }
    }
    const now = new Date();
    for (let time = +from; time <= +to; time += 86400000) {
      const dayText = new Date(time).toISOString().slice(0, 10), start = new Date(`${dayText}T00:00:00+07:00`), end = new Date(+start + 86400000);
      const emptyDay = dayCompliance(dayText, [], now);
      const contactsOnDay = new Map<number, typeof contactCompliance>();
      for (const asset of assets) {
        const expectedOwner = allocatedOn(asset, start, end);
        const strict = strictComplexes.has(asset.complexCode);
        const transfersOnAsset = assetTransfers.get(asset.assetKey) ?? noTransfers, loans = assetLoans.get(asset.assetKey);
        const historicalUnit = expectedOwner == null && confirmedUnitsByDay.size ? confirmedUnitsByDay.get(`${asset.assetKey}|${dayText}`) : undefined;
        const requiresBasis = !expectedOwner && strict && asset.managementUnitId &&
          allowedUnits.has(asset.managementUnitId) && (!asset.createdAt || asset.createdAt < end) &&
          !loans?.some(row => loanBlocksOwnerDiary(row, start, end)) &&
          !allocationBasisDuring(transfersOnAsset, asset, start, end, true) &&
          (!vehicleMonth || !isLiquidatedAssignedUnit(asset.assignedUnitCode));
        const owner = expectedOwner ?? historicalUnit ?? (requiresBasis ? asset.managementUnitId : null);
        if (!owner) continue;
        const item = byAsset.get(asset.assetKey);
        const key = `${owner}|${asset.assetKey}|${dayText}`, workRows = recordsByDay.get(key) ?? noReports, stateRows = statusesByDay.get(key) ?? noDayReports;
        if (vehicleMonth) {
          if (expectedOwner && (!isLiquidatedAssignedUnit(asset.assignedUnitCode) || transfersOnAsset.length)) {
            monthAssets.add(asset.assetKey);
            if (query.assetKey) monthRows.push({ assetKey: asset.assetKey, date: dayText, unitId: owner, unit: unitById.get(owner)?.name || '', key: dayText, kind: 'EMPTY', status: 'NO_REPORT', official: false, activity: 'UNREPORTED', reason: '', meterType: null, jobId: null, values: {} });
          }
          continue;
        }
        if (query.jobId && !workRows.length) continue;
        const dayReports = workRows.length ? workRows.filter(row => row.status === 'ACCEPTED' && row.confirmedById != null) : noReports;
        const working = dayReports.some(row => hoursOf(row) > 0), status = stateRows.find(row => row.status === 'ACCEPTED' && row.confirmedById != null);
        const expected = expectedByDay.get(key);
        const notReported = !expected || status && !working ? 0 : [...expected].filter(id => !dayReports.some(row => row.assignmentId === id)).length;
        const activity = working ? 'WORKING' : status?.activity || 'UNREPORTED';
        const check = workRows.length || stateRows.length ? dayCompliance(dayText, [...workRows, ...stateRows], now, notReported) : emptyDay;
        const unit = unitById.get(owner);
        if (expectedOwner) {
          item.allocatedDays++;
          addCompliance(compliance, check);
          let responsible = contactsOnDay.get(owner);
          if (!responsible) {
            responsible = contactCompliance.length ? responsibleContacts(contactCompliance.filter(row => row.managementUnitId === owner), start, end) : [];
            contactsOnDay.set(owner, responsible);
          }
          if (!responsible.length) unassignedDays++;
          for (const contact of responsible) addCompliance(contact.compliance, check);
          addCompliance(unit.compliance, check);
        } else if (requiresBasis) missingBasisDays++;
        if (fromText === toText || dashboard && time === +to) daily.push({ assetKey: asset.assetKey, code: asset.code, name: asset.name, date: dayText, managementUnitId: owner, activity, compliance: expectedOwner ? check.status : requiresBasis ? 'MISSING_BASIS' : 'HISTORICAL_ONLY', deadline: expectedOwner ? check.deadline : null, hours: dayReports.reduce((sum, row) => sum + hoursOf(row), 0), standardFuel: dayReports.reduce((sum, row) => sum + Number((row.valuesJson as ReportValues).standardFuel || 0), 0), receivedFuel: dayReports.reduce((sum, row) => sum + Number((row.valuesJson as ReportValues).receivedFuel || 0), 0) + Number((status?.snapshotJson as ReportValues)?.receivedFuel || 0), reports: dayReports.map(row => ({ id: row.id, hours: hoursOf(row), values: row.valuesJson as ReportValues })) });
        if (working && expectedOwner) item.workingDays++;
        if (expectedOwner && time === +to) { item.activity = activity; item.reportUnitId = owner; states[item.activity]++; unit.total++; unit.states[item.activity]++; if (working) unit.working++; }
      }
    }
    if (vehicleMonth) {
      const recordedDays = new Set<string>();
      for (const row of [...visibleReports, ...visibleDays]) {
        const work = 'valuesJson' in row;
        const assetKey = work ? reportAssetKey(row) : row.assetKey;
        const date = row.reportDate.toISOString().slice(0, 10);
        monthAssets.add(assetKey);
        if (!query.assetKey) continue;
        recordedDays.add(date);
        monthRows.push({
          assetKey, date, unitId: row.managementUnitId, unit: unitById.get(row.managementUnitId)?.name || '',
          key: work ? `WORK:${row.id}` : `ACTIVITY:${row.id}`,
          kind: work ? 'WORK' : 'ACTIVITY',
          status: row.status, official: row.status === 'ACCEPTED' && row.confirmedById != null,
          activity: work ? (row.valuesJson as ReportValues).jobUsage === 'DOWNTIME' ? 'DOWNTIME' : 'WORKING' : row.activity,
          reason: work ? (row.valuesJson as ReportValues).jobUsage === 'DOWNTIME' ? String((row.valuesJson as ReportValues).jobName || '') : '' : row.reason,
          meterType: work && (row.meterType === 'HOURS' || row.meterType === 'KM') ? row.meterType : null,
          jobId: work ? row.jobId : null,
          values: (work ? row.valuesJson : row.snapshotJson) as ReportValues,
        });
      }
      for (let index = monthRows.length - 1; index >= 0; index--) {
        if (monthRows[index].kind === 'EMPTY' && recordedDays.has(monthRows[index].date)) monthRows.splice(index, 1);
      }
    }
    const fuelUsage = new Map<string, { assetKey: string; code: string; name: string; reportUnitId: number; standardFuel: number | null; receivedFuel: number | null }>();
    const addFuel = (assetKey: string, reportUnitId: number, values: ReportValues, activity = false) => {
      if (!includeMonthly) return;
      const item = byAsset.get(assetKey);
      if (!item) return;
      const key = `${assetKey}|${reportUnitId}`;
      const entry = fuelUsage.get(key) ?? { assetKey, reportUnitId, code: item.code, name: item.name, standardFuel: null, receivedFuel: null };
      if (!activity) entry.standardFuel = addDiaryNumber(entry.standardFuel, diaryNumber(values.standardFuel));
      entry.receivedFuel = addDiaryNumber(entry.receivedFuel, diaryNumber(values.receivedFuel));
      fuelUsage.set(key, entry);
    };
    const productivity = new Map<string, { vehicleTypeId: number | null; vehicleTypeName: string; jobId: string; jobName: string; outputUnit: string; quantity: number; hours: number; standardFuel: number; receivedFuel: number; norm: number | null; fuelTolerancePercent: number | null }>();
    const productivityByAsset = new Map<string, { assetKey: string; code: string; operator: string; jobName: string; outputUnit: string; quantity: number; hours: number; norm: number | null }>();
    for (const row of accepted) {
      const values = row.valuesJson as ReportValues, key = `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`, item = byAsset.get(key);
      addFuel(key, row.managementUnitId, values);
      const hours = hoursOf(row), quantity = Number(values.actualOutput || 0), standardFuel = Number(values.standardFuel || 0), receivedFuel = Number(values.receivedFuel || 0), typeId = row.vehicle?.vehicleTypeId || row.implement?.vehicleTypeId || null;
      if (item) { item.hours += hours; item.standardFuel += standardFuel; item.receivedFuel += receivedFuel; }
      if (values.jobUsage === 'DOWNTIME') continue;
      const groupKey = JSON.stringify([typeId, row.jobId, values.outputUnit, values.technicalStandardId ?? null, values.productivityNorm ?? null]);
      const group = productivity.get(groupKey) || { vehicleTypeId: typeId, vehicleTypeName: item?.vehicleType?.name || 'Chưa xác định loại xe', jobId: row.jobId, jobName: String(values.jobName || ''), outputUnit: String(values.outputUnit || ''), quantity: 0, hours: 0, standardFuel: 0, receivedFuel: 0, norm: values.productivityNorm == null ? null : Number(values.productivityNorm), fuelTolerancePercent: values.technicalStandardFuelTolerance == null ? null : Number(values.technicalStandardFuelTolerance) };
      const driverKey = JSON.stringify([key, values.operatorName, row.jobId, values.outputUnit, values.technicalStandardId, values.productivityNorm]);
      const detail = productivityByAsset.get(driverKey) || { assetKey: key, code: item?.code || '', operator: String(values.operatorName || 'Chưa xác định'), jobName: String(values.jobName || ''), outputUnit: String(values.outputUnit || ''), quantity: 0, hours: 0, norm: values.productivityNorm == null ? null : Number(values.productivityNorm) };
      detail.quantity += quantity; detail.hours += hours; productivityByAsset.set(driverKey, detail);
      group.quantity += quantity; group.hours += hours; group.standardFuel += standardFuel; group.receivedFuel += receivedFuel; productivity.set(groupKey, group);
    }
    for (const row of acceptedDays) {
      addFuel(row.assetKey, row.managementUnitId, row.snapshotJson as ReportValues, true);
      const item = byAsset.get(row.assetKey); if (item) item.receivedFuel += Number((row.snapshotJson as Record<string, unknown>).receivedFuel || 0);
    }
    for (const row of visibleReports.filter(row => row.status === 'SUBMITTED_ON_TIME')) { const item = byAsset.get(reportAssetKey(row)); if (item) item.pendingCount++; }
    for (const slot of workSlots) { const item = byAsset.get(`${slot.assignment.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${slot.assignment.vehicleId || slot.assignment.implementId}`); if (item) item.holds.push(slot.assignmentId); }
    const usage = [...byAsset.values()].filter(row => row.allocatedDays > 0 || row.hours > 0 || row.receivedFuel > 0 || row.pendingCount > 0).map(row => ({ ...row, utilization: row.allocatedDays ? row.workingDays / row.allocatedDays * 100 : null, fuelDifference: row.receivedFuel - row.standardFuel, fuelDifferencePercent: row.standardFuel ? (row.receivedFuel - row.standardFuel) / row.standardFuel * 100 : null }));
    const periodStart = new Date(`${fromText}T00:00:00+07:00`);
    const periodEnd = new Date(+new Date(`${toText}T00:00:00+07:00`) + 86400000);
    const decisions = transfers.filter(row => [row.fromUnitId, row.toUnitId].some(id => unitIds.includes(id)) && assetKeys.has(reportAssetKey(row))).flatMap(row => {
      const workflow = row.workflow as { proposedUnitId?: number | null; signedHandover?: { reference: string }; decision?: { result?: string; date?: string } } | null;
      const result = row.kind === ADMIN_ALLOCATION_BASELINE ? 'ADMIN_BASELINE' : workflow?.signedHandover ? 'SIGNED' : workflow?.decision?.result ?? 'UNRECORDED';
      const decisionDate = workflow?.decision?.date?.slice(0, 10);
      const periodDate = result === 'SIGNED' ? row.requestedDate : decisionDate ? new Date(`${decisionDate}T00:00:00+07:00`) : row.kind === ADMIN_ALLOCATION_BASELINE ? row.createdAt : row.requestedDate;
      if (periodDate < periodStart || periodDate >= periodEnd) return [];
      return [{ id: row.id, kind: row.kind, stage: row.stage, assetCode: row.assetCode,
        proposedUnitId: workflow?.proposedUnitId ?? (row.workflowVersion === 1 && workflow?.proposedUnitId === undefined ? row.toUnitId : null),
        decidedUnitId: result === 'UNRECORDED' || result === 'REJECTED' || result === 'ADMIN_BASELINE' ? null : row.toUnitId,
        decisionDate, result, requestId: row.requestId, effectiveAt: row.stage === 'COMPLETED' && result !== 'ADMIN_BASELINE' ? row.requestedDate : null,
      }];
    });
    const decisionCounts = { AGREED: 0, ADJUSTED: 0, DIRECT: 0, REJECTED: 0, UNRECORDED: 0, ADMIN_BASELINE: 0, SIGNED: 0 };
    for (const decision of decisions) {
      if (Object.prototype.hasOwnProperty.call(decisionCounts, decision.result)) decisionCounts[decision.result as keyof typeof decisionCounts]++;
    }
    const demand = requests.filter(row => !(query.jobId || query.assetKey || region) || [...row.transfers, ...row.borrowings].some(link => assetKeys.has(reportAssetKey(link)))).flatMap(row => {
      const events = Array.isArray(row.events) ? row.events as Array<{ at?: string; fromStage?: string; action?: string }> : [];
      const firstAfter = events.filter(event => event.at && +new Date(event.at) >= +periodEnd).sort((a, b) => a.at!.localeCompare(b.at!))[0];
      const stage = firstAfter?.fromStage ?? (firstAfter?.action === 'fulfilled' ? 'APPROVED' : firstAfter ? 'Chưa đủ lịch sử' : row.stage);
      const transfers = row.transfers.filter(item => item.createdAt < periodEnd);
      const loans = row.borrowings.filter(item => item.createdAt < periodEnd);
      const fulfilledAt = row.fulfilledAt && row.fulfilledAt < periodEnd ? row.fulfilledAt : null;
      const lastBefore = events.filter(event => event.at && +new Date(event.at) < +periodEnd).at(-1)?.at;
      if (query.reportCode === 'BC08' && row.createdAt < periodStart && (fulfilledAt && fulfilledAt < periodStart || stage === 'UNMET' && lastBefore && +new Date(lastBefore) < +periodStart)) return [];
      const fulfilled = transfers.filter(item => item.stage === 'COMPLETED' && item.receivedAt && item.receivedAt < periodEnd).length + loans.filter(item => item.receivedAt && item.receivedAt < periodEnd).length;
      return [{ id: row.id, unitId: row.managementUnitId, vehicleTypeId: row.vehicleTypeId, vehicleTypeName: row.vehicleType.name,
        quantity: row.quantity, stage, purpose: row.purpose, fulfilled, fulfilledAt,
        responseHours: fulfilledAt ? Math.max(0, (+fulfilledAt - +row.createdAt) / 3600000) : null,
        linkedTransfers: transfers.map(item => item.id), linkedBorrowings: loans.map(item => item.code) }];
    });
    const historicalAssetKeys = new Set([...accepted.map(reportAssetKey), ...acceptedDays.map(row => row.assetKey)]);
    const lastDayStart = new Date(+periodEnd - 86400000);
    const cutoff = new Date(+periodEnd - 1);
    const scopedHistory = scope !== null || !!query.managementUnitId || !!unitRegion || !!headerViewScope.getStore()?.unitId || !!headerViewScope.getStore()?.regionCode;
    const journalsAtCutoff = new Map<string, ReportValues>();
    if (historicalRegistry) {
      for (const report of acceptedDays) {
        if (+report.reportDate === +to) journalsAtCutoff.set(report.assetKey, report.snapshotJson as ReportValues);
      }
      for (const report of accepted) {
        if (+report.reportDate === +to) journalsAtCutoff.set(reportAssetKey(report), report.valuesJson as ReportValues);
      }
    }
    const archived = historicalRegistry ? assets.filter(row => isLiquidatedAssignedUnit(row.assignedUnitCode)) : [];
    const archiveHistory = archived.length ? await this.db.operationalAuditLog.findMany({
      where: { action: 'ARCHIVE_LIQUIDATED', OR: [
        { entityType: 'VEHICLE', entityId: { in: archived.filter(row => row.kind === 'VEHICLE').map(row => row.id) } },
        { entityType: 'IMPLEMENT', entityId: { in: archived.filter(row => row.kind === 'IMPLEMENT').map(row => row.id) } },
      ] },
      select: { entityType: true, entityId: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    }) : [];
    const archivedAt = new Map(archiveHistory.map(row => [`${row.entityType}:${row.entityId}`, row.createdAt]));
    const registry = historicalRegistry ? assets.flatMap(row => {
      const snapshot = journalsAtCutoff.get(row.assetKey);
      if (isLiquidatedAssignedUnit(row.assignedUnitCode)) {
        const date = archivedAt.get(row.assetKey);
        if (date ? date < periodEnd : !snapshot) return [];
      }
      const loans = assetLoans.get(row.assetKey) ?? [];
      const received = loans.find(loan => loanCoversDiary(loan, cutoff, periodEnd));
      const inTransit = !received && loans.some(loan => loanBlocksOwnerDiary(loan, cutoff, periodEnd));
      const history = assetTransfers.get(row.assetKey) ?? noTransfers;
      const basis = !received && !inTransit ? allocationBasisDuring(history, row, cutoff, periodEnd, true) : null;
      const allocation = basis && basis.kind !== ADMIN_ALLOCATION_BASELINE ? history.find(item => item.id === basis.recordId) : undefined;
      if (!received && !allocation && !snapshot) return [];
      const unitId = received?.toUnitId ?? allocation?.toUnitId ?? null;
      if (unitId != null && !allowedUnits.has(unitId) || allocation && unitId == null && scopedHistory && !snapshot) return [];
      return [{
        assetKey: row.assetKey, code: received?.assetCode || allocation?.assetCode || String(snapshot?.assignmentEquipmentCode || snapshot?.equipmentCode || row.code),
        name: received?.assetName || allocation?.assetName || String(snapshot?.assignmentEquipmentName || snapshot?.equipmentName || row.name),
        vehicleTypeId: row.vehicleTypeId, vehicleType: row.vehicleType?.name || '', assetGroup: row.assetGroup, gpsImei: null,
        unitId, allocationId: allocation?.id ?? null,
        allocationBasis: received ? `Phiếu mượn ${received.code}` : allocation ? unitId == null ? 'Phiếu thu hồi hiệu lực' : 'BBBG hiệu lực' : 'Nhật ký đã duyệt · Chưa đủ căn cứ phân bổ',
      }];
    }) : assets.filter(row => (!scope && !query.managementUnitId || allowedUnits.has(row.managementUnitId) || byAsset.get(row.assetKey).allocatedDays > 0 || historicalAssetKeys.has(row.assetKey)) && (!query.jobId || visibleReports.some(item => reportAssetKey(item) === row.assetKey))).map(row => {
      const allocation = assetTransfers.get(row.assetKey)?.find(item => item.requestedDate < periodEnd && (!item.effectiveTo || item.effectiveTo >= lastDayStart));
      return { assetKey: row.assetKey, code: row.code, name: row.name, vehicleTypeId: row.vehicleTypeId, status: row.status, gpsImei: 'gpsImei' in row ? row.gpsImei : null, vehicleType: row.vehicleType?.name || '', assetGroup: row.assetGroup, ...('frameNumber' in row ? { frameNumber: row.frameNumber, powerHp: row.powerHp } : {}), unitId: byAsset.get(row.assetKey).reportUnitId, allocationId: allocation?.kind === ADMIN_ALLOCATION_BASELINE ? null : allocation?.id ?? null, allocationBasis: allocation?.kind === ADMIN_ALLOCATION_BASELINE ? 'Nháp ban đầu · Biên bản mặc định' : allocation ? 'BBBG hiệu lực' : row.managementUnitId ? 'Hồ sơ hiện tại; chưa đủ lịch sử BBBG' : 'Chưa phân bổ' };
    });
    const monthlyActivity = includeMonthly && fromText.slice(0, 7) === toText.slice(0, 7) ? [
      ...accepted.map(row => { const v = row.valuesJson as ReportValues; return { assetKey: reportAssetKey(row), unitId: row.managementUnitId, date: row.reportDate.toISOString().slice(0, 10), meterType: row.meterType, quantity: row.meterType === 'HOURS' ? declaredWorkHours(row) : typeof v.operatingTotal === 'number' ? v.operatingTotal : null, meterStart: v.meterStart, receivedFuel: typeof v.receivedFuel === 'number' ? v.receivedFuel : null, standardFuel: typeof v.standardFuel === 'number' ? v.standardFuel : null, fuelRate: v.fuelRate, operator: v.operatorName, teamLeader: v.teamLeaderName, jobName: v.jobName }; }),
      ...acceptedDays.map(row => { const v = row.snapshotJson as ReportValues; return { assetKey: row.assetKey, unitId: row.managementUnitId, date: row.reportDate.toISOString().slice(0, 10), meterType: String(v.meterType || 'HOURS'), quantity: 0, meterStart: null, receivedFuel: typeof v.receivedFuel === 'number' ? v.receivedFuel : null, standardFuel: 0, fuelRate: null, operator: '', teamLeader: '', jobName: row.activity }; }),
    ] : undefined;
    return { from: fromText, to: toText, registryAsOf: historicalRegistry ? toText : undefined, monthlyActivity, fuelUsage: [...fuelUsage.values()], ...(vehicleMonth ? { vehicleMonth: { assets: assets.filter(asset => monthAssets.has(asset.assetKey)).map(({ assetKey, code, name }) => ({ assetKey, code, name })), rows: monthRows.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key, 'en', { numeric: true })) } } : {}), units: availableUnits, unitOptions: mechanicalUnitOptions(availableUnits), states, compliance, unitSummary, daily, registry, contactCompliance, unassignedDays, missingBasisDays, productivityByAsset: [...productivityByAsset.values()].map(row => ({ ...row, actualProductivity: row.hours ? row.quantity / row.hours : null, attainment: row.hours && row.norm ? row.quantity / row.hours / row.norm * 100 : null })), officialCount: accepted.length, officialActivityCount: acceptedDays.length, pendingCount: visibleReports.filter(row => row.status === 'SUBMITTED_ON_TIME').length + visibleDays.filter(row => row.status === 'SUBMITTED_ON_TIME').length, hours: accepted.reduce((sum, row) => sum + hoursOf(row), 0), standardFuel: accepted.reduce((sum, row) => sum + Number((row.valuesJson as ReportValues).standardFuel || 0), 0), receivedFuel: accepted.reduce((sum, row) => sum + Number((row.valuesJson as ReportValues).receivedFuel || 0), 0) + acceptedDays.reduce((sum, row) => sum + Number((row.snapshotJson as Record<string, unknown>).receivedFuel || 0), 0), usage, productivity: [...productivity.values()].map(row => ({ ...row, fuelDifferencePercent: row.standardFuel ? (row.receivedFuel - row.standardFuel) / row.standardFuel * 100 : null, fuelOverTolerance: row.fuelTolerancePercent == null ? null : row.receivedFuel > row.standardFuel * (1 + row.fuelTolerancePercent / 100), actualProductivity: row.hours ? row.quantity / row.hours : null, attainment: row.hours && row.norm ? row.quantity / row.hours / row.norm * 100 : null })), demand, decisions, decisionCounts, note: historicalRegistry ? 'Chỉ thống kê hồ sơ có căn cứ tại ngày xem. Mã và tên lấy theo chứng từ khi có. Loại, nhóm và thông tin định danh còn thiếu lấy từ hồ sơ hiện tại.' : 'Số chính thức chỉ từ nhật ký/tình trạng đã duyệt. Sẵn sàng không hoạt động cần khai lý do; chưa báo cáo được tách riêng. Ngày sử dụng tính theo phân bổ hiệu lực + mượn − cho mượn trọn ngày; ngày giao/trả giữa ngày cần đối chiếu riêng. Không cộng khối lượng khác ĐVT và không tự đặt ngưỡng vượt định mức.' };
  }
  async sources(query: FleetSourceFilterDto, actor: OperationalActor) {
    if (!hasGlobalOperationalAccess(actor) && !(await entryComplexes(this.db, actor)).length) throw new ForbiddenException('Gợi ý nguồn cần quyền và phạm vi toàn KLH của Ban Cơ giới.');
    const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    const request = query.requestId ? await this.db.fleetVehicleRequest.findUnique({
      where: { id: query.requestId }, include: { managementUnit: { select: { complexCode: true } } },
    }) : null;
    if (query.requestId) {
      if (!allocationPermission(actor, 'vehicleRequests', 'view')) throw new ForbiddenException('Chưa có quyền xem nhu cầu bổ sung xe.');
      if (!request) throw new NotFoundException('Không tìm thấy nhu cầu bổ sung xe.');
      await assertAllocationComplex(this.db, actor, request.managementUnit.complexCode);
      query = { complexCode: request.managementUnit.complexCode, vehicleTypeId: request.vehicleTypeId, includeAllAssets: '1', from: `${today.slice(0, 7)}-01`, to: today };
    }
    const summary = await this.summary(query, actor);
    const complexes = summary.units.map(row => row.complexCode);
    const reports = await this.db.fleetDailyReport.findMany({ where: { managementUnitId: { in: summary.units.map(row => row.id) }, reportDate: { gte: reportDay(summary.from), lte: reportDay(summary.to) }, status: 'ACCEPTED', confirmedById: { not: null } }, select: { vehicleId: true, implementId: true, jobId: true, meterType: true, valuesJson: true } });
    const productivity = (assetKey: string) => {
      const groups = new Map<string, { jobName: string; outputUnit: string; quantity: number; hours: number; norm: number | null }>();
      for (const report of reports.filter(row => `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}` === assetKey)) {
        const values = report.valuesJson as ReportValues, key = JSON.stringify([report.jobId, values.outputUnit, values.technicalStandardId]);
        const row = groups.get(key) || { jobName: String(values.jobName || ''), outputUnit: String(values.outputUnit || ''), quantity: 0, hours: 0, norm: values.productivityNorm == null ? null : Number(values.productivityNorm) };
        row.quantity += Number(values.actualOutput || 0); row.hours += hoursOf(report); groups.set(key, row);
      }
      return [...groups.values()].map(row => ({ ...row, actual: row.hours ? row.quantity / row.hours : null }));
    };
    const [vehicles, equipment] = await Promise.all([this.db.vehicle.findMany({ where: { complexCode: { in: complexes }, managementUnitId: null, OR: [{ assignedUnitCode: null }, { assignedUnitCode: '' }, { assignedUnitCode: 'Chưa phân bổ' }], status: 'CHO_PHAN_CONG', ...(query.vehicleTypeId ? { vehicleTypeId: query.vehicleTypeId } : {}) }, select: { id: true, code: true, name: true, vehicleTypeId: true } }), this.db.agriculturalImplement.findMany({ where: { unit: { in: complexes as any }, managementUnitId: null, OR: [{ assignedUnitCode: null }, { assignedUnitCode: '' }, { assignedUnitCode: 'Chưa phân bổ' }], status: 'CHO_PHAN_CONG', ...(query.vehicleTypeId ? { vehicleTypeId: query.vehicleTypeId } : {}) }, select: { id: true, code: true, name: true, vehicleTypeId: true } })]);
    const stock = [...vehicles.map(row => ({ ...row, assetKey: `VEHICLE:${row.id}`, reason: 'Chưa phân bổ', priority: 0, utilization: null, holds: [] })), ...equipment.map(row => ({ ...row, assetKey: `IMPLEMENT:${row.id}`, reason: 'Chưa phân bổ', priority: 0, utilization: null, holds: [] }))];
    const blocked = new Set<string>();
    if (request) {
      const { startAt: from, endAt: end } = vehicleRequestWorkWindow(request);
      const complexCode = request.managementUnit.complexCode;
      const [schedules, loans, movements] = await Promise.all([
        this.db.fleetWorkSchedule.findMany({ where: { active: true, startAt: { lt: end }, endAt: { gt: from }, assignment: { managementUnit: { complexCode } } }, select: { assignment: { select: { vehicleId: true, implementId: true, snapshotJson: true } } } }),
        this.db.fleetBorrowing.findMany({ where: { complexCode, stage: { in: RESERVED_BORROWING_STAGES }, OR: [{ stage: { in: PHYSICAL_BORROWING_STAGES } }, { startAt: { lt: end }, endAt: { gt: from } }] }, select: { vehicleId: true, implementId: true } }),
        this.db.fleetTransfer.findMany({ where: { complexCode, stage: { notIn: ['COMPLETED', 'RETURNED'] }, requestedDate: { lt: end } }, select: { vehicleId: true, implementId: true } }),
      ]);
      for (const row of [...schedules.map(row => row.assignment), ...loans, ...movements]) {
        if (row.vehicleId) blocked.add(`VEHICLE:${row.vehicleId}`);
        if (row.implementId) blocked.add(`IMPLEMENT:${row.implementId}`);
      }
      for (const { assignment } of schedules) {
        const key = workSupplementalKey(assignment.snapshotJson);
        if (key) blocked.add(key);
      }
    }
    return [...stock, ...summary.usage.filter(row =>
      (row.activity === 'READY_IDLE' || row.workingDays > 0) &&
      (!request || row.managementUnitId !== request.managementUnitId && ['CHO_PHAN_CONG', 'HOAT_DONG'].includes(row.status)),
    ).map(row => ({ ...row, priority: row.activity === 'READY_IDLE' ? 1 : 2, reason: row.activity === 'READY_IDLE' ? 'Đã xác nhận sẵn sàng nhưng không hoạt động' : `Đã hoạt động ${row.workingDays}/${row.allocatedDays} ngày được sử dụng` }))].filter(row => !blocked.has(row.assetKey)).map(row => ({ ...row, productivity: productivity(row.assetKey) })).sort((a, b) => a.priority - b.priority || Number(a.utilization) - Number(b.utilization));
  }

  async reportByCode(query: OperationalReportFilterDto, actor: OperationalActor, action: 'view' | 'export' = 'view') {
    const group = actor.permissionGroup;
    const admin = actor.role === 'SUPER_ADMIN' && !actor.permissionGroupId;
    const permission = (screen: string) => admin || !!group?.isActive && permits(group.permissions, screen, action);
    const code = query.reportCode;
    const workplace = query.reportContext === 'WORKPLACE';
    const allowedCodes = operationalReportCodes(group?.code);
    const canViewReports = !!permission('operationalReports') && allowedCodes.length > 0;
    const permitted = workplace ? actor.role !== 'DRIVER' && permission('workplace')
      : (code === 'BC07' && permission('diaryCompliance')) || (code && canViewReports && allowedCodes.includes(code));
    if (action === 'export' && (workplace || code === 'BC10')) throw new BadRequestException('Chọn loại báo cáo Excel hợp lệ.');
    if (!permitted) throw new ForbiddenException(action === 'export' ? 'Tài khoản chưa được cấp quyền xuất báo cáo này.' : 'Tài khoản chưa được cấp quyền xem báo cáo này.');
    const scopeActor = actor.role === 'DISPATCHER' && group?.isActive ? { ...actor, role: 'FARM_MANAGER' as const } : actor;
    if (workplace) {
      const { date, complexCode, regionCode, managementUnitId } = query;
      const sections = workplaceSections(permission, group?.code);
      const { officialCount, hours, standardFuel, receivedFuel, pendingCount, states, compliance, unitSummary, daily, productivity, batches, exceptions, inspections } =
        await this.report({ date, complexCode, regionCode, managementUnitId, reportContext: 'WORKPLACE' }, scopeActor);
      return {
        officialCount: sections.activity ? officialCount : 0,
        hours: sections.activity ? hours : 0,
        pendingCount: sections.journal ? pendingCount : 0,
        states: sections.activity ? states : {},
        standardFuel: sections.fuel ? standardFuel : 0,
        receivedFuel: sections.fuel ? receivedFuel : 0,
        compliance: sections.compliance ? compliance : undefined,
        unitSummary: sections.activity || sections.compliance ? unitSummary.map(unit => ({
          ...unit,
          ...(!sections.activity && { total: 0, working: 0, states: {} }),
          compliance: sections.compliance ? unit.compliance : undefined,
        })) : [],
        batches: sections.batches ? batches : [],
        daily: sections.journal ? daily.map(({ assetKey, code, name, managementUnitId, activity }) => ({ assetKey, code, name, managementUnitId, activity })) : [],
        productivity: sections.productivity ? productivity.map(({ attainment }) => ({ attainment })) : [],
        exceptions: exceptions.filter(row => sections.exceptions || sections.explanations && row.explanation).map(({ id, title, status, evidence, explanation }) => ({
          id, title, status, evidence: { state: evidence?.state }, explanation: sections.explanations ? explanation : undefined,
        })),
        inspections: sections.explanations ? inspections.filter(row => row.explanation).map(({ assetCode, conclusion, explanation }) => ({ assetCode, conclusion, explanation })) : [],
      };
    }
    const data = await this.report(query, scopeActor);
    const leadership = code === 'BC09';
    const { from, to, units, unitOptions, filterOptions, unitSummary, integrations, sanctions, note, registryAsOf } = data;
    return {
      from, to, units, unitOptions, filterOptions, unitSummary, integrations, sanctions, note, registryAsOf,
      uniqueAssets: data.registry.length,
      registry: code === 'BC01' || leadership ? data.registry : [],
      gpsAssetKeys: code === 'BC10' ? data.registry.map(row => row.assetKey) : undefined,
      usage: code === 'BC02' || leadership ? data.usage : [],
      fuelUsage: code === 'BC04' ? data.fuelUsage : [],
      productivity: code === 'BC03' || leadership ? data.productivity : [],
      productivityByAsset: code === 'BC03' ? data.productivityByAsset : [],
      batches: code === 'BC05' || leadership ? data.batches : [],
      exceptions: code === 'BC06' || leadership ? data.exceptions : [],
      inspections: code === 'BC06' || leadership ? data.inspections : [],
      contactCompliance: code === 'BC07' ? data.contactCompliance : [],
      daily: code === 'BC07' ? data.daily.map(row => ({ ...row, reports: [] })) : [],
      compliance: data.compliance, unassignedDays: data.unassignedDays, missingBasisDays: data.missingBasisDays,
      officialCount: data.officialCount, hours: data.hours, receivedFuel: data.receivedFuel, standardFuel: data.standardFuel,
      demand: code === 'BC08' ? data.demand : [], decisions: code === 'BC08' ? data.decisions : [],
      loans: code === 'BC08' ? data.loans : [], decisionCounts: code === 'BC08' ? data.decisionCounts : undefined,
      monthlyActivity: leadership ? data.monthlyActivity : undefined,
    };
  }

  async report(query: OperationalReportFilterDto, actor: OperationalActor, dashboard = false, fullBatches = false, viewUnits?: Record<string, unknown>) {
    const summary = await this.summary(query, actor, !dashboard, dashboard, false, viewUnits), ids = summary.unitSummary.map(row => row.id);
    const keys = fullBatches ? summary.daily.map(row => row.assetKey) : summary.registry.map(row => row.assetKey);
    const vehicleIds = keys.filter(key => key.startsWith('VEHICLE:')).map(key => Number(key.split(':')[1]));
    const implementIds = keys.filter(key => key.startsWith('IMPLEMENT:')).map(key => Number(key.split(':')[1]));
    const assetFilter = { OR: [{ vehicleId: { in: vehicleIds } }, { implementId: { in: implementIds } }] };
    const assetKeys = new Set(keys);
    const from = new Date(`${summary.from}T00:00:00+07:00`), end = new Date(+new Date(`${summary.to}T00:00:00+07:00`) + 86400000);
    const code = query.reportCode, workplace = query.reportContext === 'WORKPLACE';
    const includeBatches = dashboard || !code || code === 'BC05' || code === 'BC09';
    const includeExceptions = !dashboard && (!code || code === 'BC06' || code === 'BC09');
    const includeLoans = dashboard || !workplace && (!code || code === 'BC08');
    const overdueDiaryFilter = { alertType: 'MISSING', metadataJson: { path: '$.evidence.details.reportOverdue', equals: true } };
    const includeDriverDiaries = !query.assetKey && !query.vehicleTypeId && !query.assetGroup && !query.jobId;
    const exceptionWhere: Prisma.AlertEventWhereInput = {
      sourceType: 'FLEET_UC19', alertType: { notIn: excludedCurrentExceptionKinds }, managementUnitId: { in: ids },
      AND: [
        includeDriverDiaries ? { OR: [...assetFilter.OR, { ...overdueDiaryFilter, sourceId: { startsWith: 'DRIVER:' } }] } : assetFilter,
        { OR: [{ alertType: { not: 'MISSING' } }, overdueDiaryFilter, { status: 'RESOLVED', explanationClosedAt: { not: null } }] },
      ],
      exceptionPeriodStart: { lte: summary.to }, exceptionPeriodEnd: { gte: summary.from },
    };
    const loanSelect = { id: true, code: true, assetCode: true, fromUnitId: true, toUnitId: true, fromUnitName: true, toUnitName: true, startAt: true, endAt: true, receivedAt: true, returnedAt: true, stage: true, workflow: true } satisfies Prisma.FleetBorrowingSelect;
    const explanationSummary = { select: { id: true, status: true, updatedAt: true } } as const;
    const alertSelect = { id: true, managementUnitId: true, vehicleId: true, implementId: true, alertType: true, title: true, status: true,
      metadataJson: true, occurredAt: true, explanation: explanationSummary, sharedExplanation: explanationSummary,
    } satisfies Prisma.AlertEventSelect;
    const noAlerts: Prisma.AlertEventGetPayload<{ select: typeof alertSelect }>[] = [];
    const inspectionSelect = { id: true, managementUnitId: true, assetCode: true, inspectedAt: true, classification: true,
      conclusion: true, status: true, dueAt: true, explanation: explanationSummary, sharedExplanation: explanationSummary,
    } satisfies Prisma.FleetFieldInspectionSelect;
    const noInspections: Prisma.FleetFieldInspectionGetPayload<{ select: typeof inspectionSelect }>[] = [];
    const noLoans: Prisma.FleetBorrowingGetPayload<{ select: typeof loanSelect }>[] = [];
    const [batches, alerts, inspections, loans, exceptionCounts] = await Promise.all([
      includeBatches ? this.db.fleetWorkBatch.findMany({ where: { managementUnitId: { in: ids }, startDate: { lte: reportDay(summary.to) }, ...(query.jobId ? { jobId: query.jobId } : {}), OR: [{ closedAt: null }, { closedAt: { gte: from } }], ...(query.assetKey || query.vehicleTypeId || query.assetGroup || query.jobId || !dashboard && query.regionCode && query.regionCode !== 'ALL' ? { assignments: { some: assetFilter } } : {}) }, include: { plan: { select: { id: true, title: true, requestingEnterprise: { select: { id: true, name: true } }, requestingUnit: { select: { id: true, name: true } } } }, managementUnit: { select: { name: true } }, assignments: { select: { id: true, vehicleId: true, implementId: true, dailyReports: { where: { status: 'ACCEPTED', confirmedById: { not: null }, managementUnitId: { in: ids }, reportDate: { lte: reportDay(summary.to) } }, select: { reportDate: true, meterType: true, valuesJson: true } } } } } }) : [],
      includeExceptions ? this.db.alertEvent.findMany({ where: exceptionWhere, orderBy: { id: 'asc' }, select: alertSelect }) : noAlerts,
      includeExceptions ? this.db.fleetFieldInspection.findMany({ where: { managementUnitId: { in: ids }, ...assetFilter, inspectedAt: { gte: from, lt: end } }, select: inspectionSelect }) : noInspections,
      includeLoans ? this.db.fleetBorrowing.findMany({ where: { ...(dashboard ? {} : assetFilter), AND: [{ OR: [{ fromUnitId: { in: ids } }, { toUnitId: { in: ids } }] }], startAt: { lt: end }, OR: [{ returnedAt: null }, { returnedAt: { gte: from } }] }, select: loanSelect }) : noLoans,
      dashboard && ids.length && (vehicleIds.length || implementIds.length) ? this.db.$queryRaw<Array<{ alertType: string; count: bigint }>>`
        SELECT alertType, COUNT(*) AS count
        FROM alert_events FORCE INDEX (alert_events_dashboard_counts_idx)
        WHERE sourceType = 'FLEET_UC19'
          AND managementUnitId IN (${Prisma.join(ids)})
          AND (${vehicleIds.length ? Prisma.sql`vehicleId IN (${Prisma.join(vehicleIds)})` : Prisma.sql`FALSE`}
            OR ${implementIds.length ? Prisma.sql`implementId IN (${Prisma.join(implementIds)})` : Prisma.sql`FALSE`})
          AND alertType NOT IN (${Prisma.join(excludedCurrentExceptionKinds)})
          AND (alertType <> 'MISSING' OR JSON_UNQUOTE(JSON_EXTRACT(metadataJson, '$.evidence.details.reportOverdue')) = 'true')
          AND exceptionPeriodStart <= ${summary.to} AND exceptionPeriodEnd >= ${summary.from}
          AND status IN ('OPEN', 'IN_PROGRESS') AND exceptionState IN ('VIOLATION', 'REVIEW')
        GROUP BY alertType
      ` : [],
    ]);
    const batchRows = batches.map(batch => {
      const filteredAssignments = fullBatches ? batch.assignments : batch.assignments.filter(row => assetKeys.has(`${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`));
      const reports = filteredAssignments.flatMap(row => row.dailyReports).filter(row => row.reportDate >= batch.startDate && (row.valuesJson as ReportValues).outputUnit === batch.outputUnit), days = new Set(reports.map(row => row.reportDate.toISOString().slice(0, 10)));
      const quantity = reports.reduce((sum, row) => sum + Number((row.valuesJson as ReportValues).actualOutput || 0), 0);
      const periodQuantity = reports.filter(row => row.reportDate >= reportDay(summary.from)).reduce((sum, row) => sum + Number((row.valuesJson as ReportValues).actualOutput || 0), 0);
      const daysToDeadline = batch.expectedEndDate ? Math.round((+batch.expectedEndDate - +reportDay(summary.to)) / 86400000) : null;
      return { plan: batch.plan, managementUnit: batch.managementUnit, periodQuantity, daysToDeadline, id: batch.id, managementUnitId: batch.managementUnitId, title: batch.title, workLocation: batch.workLocation, jobId: batch.jobId, startDate: batch.startDate, expectedEndDate: batch.expectedEndDate, closedAt: batch.closedAt && batch.closedAt < end ? batch.closedAt : null, outputUnit: batch.outputUnit, targetQuantity: batch.targetQuantity, quantity, progress: batch.targetQuantity > 0 ? quantity / batch.targetQuantity * 100 : null, days: days.size, hours: reports.reduce((sum, row) => sum + hoursOf(row), 0), receivedFuel: reports.reduce((sum, row) => sum + Number((row.valuesJson as ReportValues).receivedFuel || 0), 0), assets: new Set(filteredAssignments.filter(row => !fullBatches || row.dailyReports.some(log => reports.includes(log))).map(row => `${row.vehicleId ? 'VEHICLE' : 'IMPLEMENT'}:${row.vehicleId || row.implementId}`)).size };
    });
    return { ...summary, ...(query.includeAllAssets === '1' && !fullBatches ? { filterOptions: await this.reportFilterOptions(actor) } : {}), batches: batchRows, exceptionCounts, exceptions: alerts.map(({ sharedExplanation, ...row }) => ({ ...row, explanation: sharedExplanation || row.explanation, metadataJson: undefined, evidence: (row.metadataJson as { evidence?: { state?: string; reason?: string } })?.evidence })), inspections: inspections.map(({ sharedExplanation, ...row }) => ({ ...row, explanation: row.explanation || sharedExplanation })), loans: loans.map(({ workflow, ...row }) => {
      const record = borrowingWorkflow({ workflow });
      const discrepancy = record.discrepancy;
      return { ...row, overdue: !!row.receivedAt && row.receivedAt < end && row.endAt < end && (!row.returnedAt || row.returnedAt >= end), discrepancy: discrepancy ? { description: discrepancy.description, responsibility: discrepancy.responsibility, resolution: discrepancy.resolution } : null };
    }), integrations: { GNVC: 'Chưa kết nối nguồn đồng bộ', COMPANY_CAR: 'Chưa kết nối nguồn đồng bộ' }, sanctions: 'Chưa có quy định chế tài được ban hành trong hệ thống.' };
  }

  dashboard({ from, to, date, complexCode, regionCode, managementUnitId }: OperationFilterDto, actor: OperationalActor) {
    const header = headerViewScope.getStore();
    if (header?.unitId && managementUnitId && header.unitId !== managementUnitId) {
      throw new BadRequestException('Đơn vị báo cáo phải khớp phạm vi đang chọn.');
    }
    const scope = { from, to, date, complexCode: header?.complexCode ?? complexCode, regionCode: header?.regionCode ?? regionCode, managementUnitId: managementUnitId ?? header?.unitId };
    // At a past date the vehicle can belong to the selected unit even when its current owner differs.
    return headerViewScope.exit(() => this.dashboardReport(scope, actor));
  }

  private async dashboardReport(query: OperationFilterDto, actor: OperationalActor) {
    const data = await this.report(query, actor, true);
    const ids = new Set(data.unitSummary.map(unit => unit.id));
    const now = Date.now();
    const asOf = Math.min(now, +new Date(`${data.to}T00:00:00+07:00`) + 86400000 - 1);
    const [requests, gpsVehicles] = await Promise.all([
      this.db.fleetVehicleRequest.findMany({
        where: { managementUnitId: { in: [...ids] }, stage: { in: ['SUBMITTED', 'SEEN', 'CONSIDERING', 'PROPOSED', 'APPROVED'] } },
        select: { id: true, managementUnitId: true, vehicleType: { select: { name: true } }, quantity: true, stage: true, startAt: true, endAt: true },
        orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      }),
      this.db.vehicle.findMany({
        where: { gpsImei: { not: null }, status: { not: 'TAM_DUNG' }, OR: [
          { managementUnitId: { in: [...ids] } },
          { borrowings: { some: { toUnitId: { in: [...ids] }, receivedAt: { lte: new Date(now) }, returnedAt: null, stage: { in: ['BORROWED', 'RETURN_REQUESTED'] } } } },
        ], NOT: { borrowings: { some: { toUnitId: { notIn: [...ids] }, receivedAt: { lte: new Date(now) }, returnedAt: null, stage: { in: ['BORROWED', 'RETURN_REQUESTED'] } } } } },
        select: { id: true, assignedUnitCode: true },
      }),
    ]);
    const exceptions = Object.fromEntries(data.exceptionCounts.map(row => [row.alertType, Number(row.count)]));
    const loans = data.loans.filter(row => row.receivedAt && +row.receivedAt <= asOf && (!row.returnedAt || +row.returnedAt > asOf))
      .map(({ id, code, assetCode, fromUnitName, toUnitName, fromUnitId, toUnitId, endAt }) => ({
        id, code, assetCode, fromUnitName, toUnitName, fromUnitId, toUnitId, endAt,
        incoming: ids.has(toUnitId), outgoing: ids.has(fromUnitId),
        deadline: +endAt <= asOf ? 'OVERDUE' as const : +endAt - asOf <= 86400000 ? 'DUE' as const : 'ACTIVE' as const,
      }));
    const batches = data.batches.filter(row => !row.closedAt || +row.closedAt > asOf);
    const rows = data.daily.map(({ assetKey, code, name, managementUnitId, activity, compliance }) => ({ assetKey, code, name, managementUnitId, activity, compliance }));
    return {
      from: data.from, to: data.to, unitOptions: data.unitOptions, unitSummary: data.unitSummary, states: data.states,
      compliance: data.compliance, hours: data.hours, standardFuel: data.standardFuel, receivedFuel: data.receivedFuel,
      pendingCount: data.pendingCount, officialCount: data.officialCount, officialActivityCount: data.officialActivityCount,
      workingDays: data.usage.reduce((total, row) => total + row.workingDays, 0),
      allocatedDays: data.usage.reduce((total, row) => total + row.allocatedDays, 0),
      missingBasisDays: data.missingBasisDays, productivity: data.productivity, exceptions, rows, loans, requests, batches,
      gpsAssetKeys: gpsVehicles.filter(row => !isLiquidatedAssignedUnit(row.assignedUnitCode)).map(row => `VEHICLE:${row.id}`),
    };
  }

  private async reportFilterOptions(actor: OperationalActor) {
    const scope = await scopedManagementUnitIds(this.db, actor);
    const units = await this.db.driverManagementUnit.findMany({ where: { status: 'ACTIVE', ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, name: true, code: true, level: true, parentId: true, complexCode: true }, orderBy: { name: 'asc' } });
    const allowed = hasGlobalOperationalAccess(actor) ? null : [...new Set([...units.map(row => row.complexCode), ...await entryComplexes(this.db, actor)])];
    const [complexes, types, groups, jobs] = await Promise.all([
      this.db.catalogItem.findMany({ where: { type: 'COMPLEX', status: 'HOAT_DONG', deletedUser: null, ...(allowed ? { code: { in: allowed } } : {}) }, select: { code: true, name: true }, orderBy: { name: 'asc' } }),
      this.db.vehicleType.findMany({ where: { active: true }, select: { id: true, name: true, assetGroup: true }, orderBy: { name: 'asc' } }),
      this.db.catalogItem.findMany({ where: { type: 'VEHICLE_GROUP', status: 'HOAT_DONG', deletedUser: null }, select: { code: true, name: true }, orderBy: { code: 'asc' } }),
      this.db.catalogItem.findMany({ where: { type: 'DISPATCH_JOB_ITEM', status: 'HOAT_DONG', deletedUser: null, metadataJson: { path: '$.usage', equals: 'WORK' } }, select: { id: true, code: true, name: true }, orderBy: { code: 'asc' } }),
    ]);
    return { units: mechanicalUnitOptions(units), complexes, types, groups, jobs };
  }
  async vehicleMonth(query: VehicleMonthFilterDto, actor: OperationalActor, fuel: boolean, exporting = false) {
    const action = exporting ? 'export' : 'view';
    const group = actor.permissionGroup;
    if (actor.role !== 'SUPER_ADMIN' && (!group?.isActive || !permits(group.permissions, fuel ? 'vehicleFuelReport' : 'vehicleActivityReport', action))) {
      throw new ForbiddenException('Tài khoản chưa được cấp quyền báo cáo theo xe.');
    }
    const scopeActor = actor.role === 'DISPATCHER' && group?.isActive ? { ...actor, role: 'FARM_MANAGER' as const } : actor;
    const period = reportPeriod({ month: query.month }) as { gte: Date; lte: Date };
    const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    const from = period.gte.toISOString().slice(0, 10);
    if (from > today) throw new BadRequestException('Chọn tháng báo cáo không tương lai.');
    if (exporting && !query.assetKey) throw new BadRequestException('Chọn xe/MMTB để xuất báo cáo.');
    const last = period.lte.toISOString().slice(0, 10), to = last > today ? today : last;
    const { filters, viewUnits } = await this.historicalVehicleScope(query);
    const { vehicleMonth } = await headerViewScope.exit(() => this.summary({ ...query, ...filters, from, to, includeAllAssets: '1' }, scopeActor, false, false, true, viewUnits));
    const { assets, rows } = vehicleMonth!;
    if (query.assetKey && !assets.some(asset => asset.assetKey === query.assetKey)) throw new NotFoundException('Xe/MMTB không có dữ liệu trong phạm vi tháng đã chọn.');
    const confirmed = rows.filter(row => row.official);
    const base = { from, to, assets };
    if (fuel) return { ...base, ...monthlyFuel(confirmed) };
    return { ...base, rows: exporting ? confirmed : rows };
  }

  private async historicalVehicleScope(query: OperationFilterDto) {
    const header = headerViewScope.getStore();
    const complexCode = header?.complexCode || (query.complexCode === 'ALL' ? undefined : query.complexCode);
    const regionCode = header?.regionCode || (query.regionCode === 'ALL' ? undefined : query.regionCode);
    const viewUnits = await headerScopeWhere(this.db, 'DriverManagementUnit', { complexCode, regionCode, unitId: header?.unitId });
    return { filters: { complexCode, regionCode: undefined }, viewUnits };
  }

  async vehicleDay(query: OperationFilterDto, actor: OperationalActor) {
    if (!query.assetKey || !query.date) throw new BadRequestException('Chọn xe/MMTB và ngày xem chi tiết.');
    const group = actor.permissionGroup;
    if (actor.role !== 'SUPER_ADMIN' && (!group?.isActive || !['vehicleActivityReport', 'operationalReports'].some(screen => permits(group.permissions, screen, 'view')))) {
      throw new ForbiddenException('Tài khoản chưa được cấp quyền xem hoạt động xe.');
    }
    const scopeActor = actor.role === 'DISPATCHER' && group?.isActive ? { ...actor, role: 'FARM_MANAGER' as const } : actor;
    const { filters, viewUnits } = await this.historicalVehicleScope(query);
    const result = await headerViewScope.exit(() => this.report({ ...query, ...filters, from: query.date, to: query.date, includeAllAssets: '1' }, scopeActor, false, true, viewUnits));
    if (!result.daily.length) throw new NotFoundException('Xe/ngày không thuộc phạm vi báo cáo hoặc chưa có căn cứ phân bổ trọn ngày.');
    const { units, registry, daily, batches, exceptions, inspections } = result;
    return { units, registry, daily, batches, exceptions, inspections };
  }
}
