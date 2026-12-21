import { excelChoiceCode, excelChoiceKey, excelChoiceLabel, excelAssetKind } from '../common/utils/work-plan-excel-columns';
import { BadRequestException, ConflictException, HttpException, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { withFleetCode, withPlanCode, withWorkCode } from '../common/utils/fleet-record-code';
import { assertManagementUnitAccess } from '../common/utils/unit-operations-scope';
import { fleetLocalDay, oldestFleetDay, workBackdateDays } from '../common/utils/fleet-record-code';
import { OperationalActor } from '../common/utils/operational-access';
import { requireOperation } from '../fleet-operations/technical-standards.service';
import { OutsideWorkExcelDto, planAssignmentClockPattern, PlanAssignmentPreviewDto, PlanAssignmentRowDto, SaveFleetWorkDto } from './fleet-work.dto';
import { assertWorkAssetUnit, attachedWorkGroup, workAssetGroup } from './fleet-work-assets';
import { reportLeaderMatches } from '../daily-reports/report-leaders';
import { FleetWorkService, workDriverMatches } from './fleet-work.service';
import { assignmentReferenceUnits } from '../fleet-operations/work-plan-references';

function importRequestId(actorId: number, data: Omit<SaveFleetWorkDto, 'clientRequestId'>) {
  const hash = createHash('sha256').update(JSON.stringify([actorId, data])).digest('hex');
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

function fieldError(field: string, message: string) { return new BadRequestException({ message, fieldErrors: { [field]: [message] } }); }

const primaryAssetKey = (work: SaveFleetWorkDto) => work.vehicleId ? `VEHICLE:${work.vehicleId}` : `IMPLEMENT:${work.implementId}`;

function overlappingWork(first: SaveFleetWorkDto, second: SaveFleetWorkDto) {
  if (first.startAt >= second.endAt || second.startAt >= first.endAt) return false;
  if (first.driverEmployeeId === second.driverEmployeeId) return true;
  const resources = [primaryAssetKey(second), second.supplementalAssetKey];
  return resources.includes(primaryAssetKey(first)) || !!first.supplementalAssetKey && resources.includes(first.supplementalAssetKey);
}

function findExcelChoice<T>(rows: T[], value: string, labels: (row: T) => string[]) {
  const key = excelChoiceKey(value);
  return key ? rows.filter(row => labels(row).some(label => excelChoiceKey(label) === key)) : [];
}

@Injectable()
export class FleetWorkImportService {
  constructor(private readonly work: FleetWorkService) {}

  outside(dto: OutsideWorkExcelDto, actor: OperationalActor, preview: boolean) {
    requireOperation(actor, 'workAssignments', 'create');
    if (new Set(dto.rows.map(row => row.line)).size !== dto.rows.length) throw new BadRequestException('Mỗi dòng Excel chỉ xuất hiện một lần.');
    return this.work.transaction(async tx => {
      const now = new Date(), startNow = now.toISOString(), endNow = new Date(+now + 1).toISOString();
      const { units, jobs } = await this.work.context({ startAt: startNow, endAt: endNow, page: 1, limit: 30 }, actor, false, tx);
      const fallback = dto.managementUnitId ? units.find(unit => unit.id === dto.managementUnitId) : units.length === 1 ? units[0] : undefined;
      const contextCache = new Map<string, ReturnType<FleetWorkService['context']>>();
      const checkedByDate = new Map<string, SaveFleetWorkDto[]>();
      const unitIds = new Set<number>();
      const results = [];
      const savedRows = [];
      for (const row of dto.rows) {
        const fieldErrors: Record<string, string[]> = {};
        const values: Record<string, string> = {};
        let rowError = '';
        let canProposeWorkLocation = false;
        const invalid = (field: string, message: string) => { (fieldErrors[field] ||= []).push(message); };
        const resolve = <T>(list: T[], raw: string, labels: (item: T) => string[], field: string, message: string) => {
          const found = findExcelChoice(list, raw, labels);
          if (found.length !== 1) invalid(field, found.length ? 'Có nhiều kết quả khớp. Điền mã đúng từ sheet tra cứu.' : message);
          return found.length === 1 ? found[0] : undefined;
        };
        const unit = row.unit.trim()
          ? resolve(units, row.unit, item => [item.code, item.name, excelChoiceLabel(item.code, item.name)], 'unit', 'Đơn vị thực hiện không hợp lệ hoặc ngoài phạm vi được phép.')
          : fallback;
        if (!row.unit.trim() && !unit) invalid('unit', 'Điền đơn vị thực hiện.');
        if (unit) values.unit = unit.name;
        const job = row.jobCode.trim()
          ? resolve(jobs, row.jobCode, item => [item.code, excelChoiceLabel(item.code, item.name)], 'jobCode', 'Không tìm thấy mã công việc đang hoạt động. Nếu chưa có mã, liên hệ A02/A03 để tạo mã.')
          : resolve(jobs, row.jobName, item => [item.name, excelChoiceLabel(item.code, item.name)], 'jobName', 'Chọn mã hoặc tên hạng mục trong danh mục. Nếu chưa có mã, liên hệ A02/A03 để tạo mã.');
        if (job && row.jobName.trim() && !findExcelChoice([job], row.jobName, item => [item.name, excelChoiceLabel(item.code, item.name)]).length) {
          invalid('jobName', `Tên hạng mục không khớp mã ${job.code}. Tên đúng: ${job.name}.`);
        }
        if (job) { values.jobCode = job.code; values.jobName = job.name; }
        const outputUnit = row.outputUnit.trim() || String((job?.metadataJson as { targetUnit?: string } | null)?.targetUnit || '').trim();
        if (!outputUnit || outputUnit.length > 50) invalid('outputUnit', 'Điền đơn vị tính tối đa 50 ký tự.');
        else values.outputUnit = outputUnit;
        if (!row.workLocation.trim()) invalid('workLocation', 'Điền vị trí làm việc.');
        const quantity = Number(row.quantity.trim().replace(',', '.'));
        if (!row.quantity.trim() || !Number.isFinite(quantity) || quantity < 0) invalid('quantity', 'Điền khối lượng giao là số không âm.');
        const startAt = `${row.date}T${row.startTime}:00+07:00`, endAt = `${row.date}T${row.endTime}:00+07:00`;
        const date = new Date(row.date + 'T12:00:00+07:00');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(+date) || fleetLocalDay(date) !== row.date) {
          invalid('date', 'Ngày làm việc không hợp lệ. Nhập theo dd/mm/yyyy.');
        } else if (row.date < oldestFleetDay(undefined, workBackdateDays)) {
          invalid('date', 'Ngày giao việc chỉ được lùi tối đa 7 ngày.');
        }
        if (!planAssignmentClockPattern.test(row.startTime)) invalid('startTime', 'Giờ bắt đầu không hợp lệ. Nhập theo HH:mm, ví dụ 07:30.');
        if (!planAssignmentClockPattern.test(row.endTime)) invalid('endTime', 'Giờ kết thúc không hợp lệ. Nhập theo HH:mm, ví dụ 17:00.');
        if (!fieldErrors.startTime && !fieldErrors.endTime && row.startTime >= row.endTime) {
          for (const field of ['startTime', 'endTime']) invalid(field, 'Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày.');
        }
        const periodValid = !fieldErrors.date && !fieldErrors.startTime && !fieldErrors.endTime;
        if (!row.vehicleCode.trim() && !row.supplementalCode.trim()) invalid('vehicleCode', 'Điền mã xe/MMTB hoặc thiết bị bổ sung.');
        if (!row.driverName.trim()) invalid('driverName', 'Điền tài xế.');
        if (!row.leaderName.trim()) invalid('leaderName', 'Điền đội trưởng quản lý.');
        try {
          if (unit) {
            const from = periodValid ? startAt : startNow, to = periodValid ? endAt : endNow;
            const key = `${unit.id}:${from}:${to}`;
            let reference = contextCache.get(key);
            if (!reference) {
              reference = this.work.context({ startAt: from, endAt: to, managementUnitId: unit.id, page: 1, limit: 30 }, actor, false, tx);
              contextCache.set(key, reference);
            }
            const { assets, otherAssets, drivers, teamLeaders } = await reference;
            unitIds.add(unit.id);
            const personLabels = (item: typeof drivers[number]) => [item.empCode, item.fullName, excelChoiceLabel(item.empCode, item.fullName)];
            const driver = fieldErrors.driverName ? undefined : resolve(drivers, row.driverName, personLabels, 'driverName', 'Không tìm thấy tài xế hợp lệ trong đơn vị. Nếu chưa có hồ sơ, thêm nhân viên trước khi nhập lại.');
            const leader = fieldErrors.leaderName ? undefined : resolve(teamLeaders ?? [], row.leaderName, personLabels, 'leaderName', 'Không tìm thấy đội trưởng quản lý hợp lệ trong đơn vị. Nếu chưa có hồ sơ, thêm nhân viên trước khi nhập lại.');
            const assetLabels = (item: typeof assets[number]) => [item.code, excelChoiceLabel(item.code, item.name), excelChoiceLabel(item.code, item.name, excelAssetKind(item.type))];
            const vehicle = periodValid && row.vehicleCode.trim() ? resolve(assets, row.vehicleCode, assetLabels, 'vehicleCode', 'Xe/MMTB không tìm thấy hoặc chưa thể giao. Kiểm tra mã, đơn vị, giờ làm và trạng thái bảo dưỡng, sửa chữa.') : undefined;
            const other = periodValid && row.supplementalCode.trim() ? resolve(otherAssets ?? [], row.supplementalCode, assetLabels, 'supplementalCode', 'Thiết bị bổ sung không tìm thấy hoặc chưa thể giao. Kiểm tra mã, đơn vị, giờ làm và trạng thái bảo dưỡng, sửa chữa.') : undefined;
            const equipment = vehicle ?? other;
            if (job && driver && leader && equipment && !Object.keys(fieldErrors).length) {
              const data = {
                managementUnitId: unit.id, jobId: job.id, title: job.name, workLocation: row.workLocation.trim(), proposeWorkLocation: row.proposeWorkLocation === true,
                vehicleId: equipment.type === 'VEHICLE' ? equipment.id : null, implementId: equipment.type === 'IMPLEMENT' ? equipment.id : null,
                supplementalAssetKey: other ? `${other.type}:${other.id}` : null, driverEmployeeId: driver.id, teamLeaderEmployeeId: leader.id,
                startAt, endAt, plannedQuantity: quantity, outputUnit, notes: row.notes.trim(),
              };
              const work = { ...data, clientRequestId: importRequestId(actor.id, { ...data, proposeWorkLocation: true }) };
              const checked = checkedByDate.get(row.date) ?? [];
              const conflicts = checked.filter(prior => overlappingWork(prior, work));
              if (conflicts.length) {
                const message = 'Xe/MMTB, thiết bị bổ sung hoặc tài xế trùng lịch với dòng khác trong tệp.';
                invalid('startTime', message); invalid('endTime', message);
                const booked = new Set(conflicts.flatMap(item => [primaryAssetKey(item), item.supplementalAssetKey]));
                if (conflicts.some(item => item.driverEmployeeId === work.driverEmployeeId)) invalid('driverName', message);
                if (vehicle && booked.has(primaryAssetKey(work))) invalid('vehicleCode', message);
                if (work.supplementalAssetKey && booked.has(work.supplementalAssetKey)) invalid('supplementalCode', message);
              } else {
                const saved = preview ? await this.work.saveRow(tx, work, actor, undefined, false, true) : await this.work.saveRow(tx, work, actor);
                if (saved) savedRows.push(withWorkCode(saved));
                checked.push(work);
                checkedByDate.set(row.date, checked);
              }
            }
          }
        } catch (error) {
          if (!(error instanceof HttpException)) throw error;
          const detail = error.getResponse();
          if (typeof detail === 'object' && 'fieldErrors' in detail) {
            Object.assign(fieldErrors, detail.fieldErrors);
            canProposeWorkLocation = 'canProposeWorkLocation' in detail && detail.canProposeWorkLocation === true;
          }
          else rowError = error.message;
        }
        const error = [rowError, ...new Set(Object.values(fieldErrors).flat())].filter(Boolean).join(' ');
        if (error && !preview) throw new BadRequestException({ message: `Dòng ${row.line}: ${error}`, line: row.line, fieldErrors });
        results.push({ line: row.line, managementUnitId: unitIds.has(unit?.id ?? 0) ? unit?.id : undefined, values, fieldErrors, error: error || null, canProposeWorkLocation });
      }
      return { rows: results, saved: savedRows, references: preview ? await assignmentReferenceUnits(tx, actor, [...unitIds], { includeOtherAssets: true }) : [] };
    }, 9 * 60_000);
  }

  process(dto: PlanAssignmentPreviewDto, actor: OperationalActor, preview: boolean) {
    requireOperation(actor, 'workAssignments', 'create');
    const referenceCodes = new Set(preview ? dto.referenceBatchCodes : undefined);
    if (!dto.rows.length && !referenceCodes.size) throw new BadRequestException('Chưa có dòng phân công để kiểm tra.');
    if (new Set(dto.rows.map(row => row.line)).size !== dto.rows.length)
      throw new BadRequestException('Mỗi dòng Excel chỉ xuất hiện một lần.');

    return this.work.transaction(async tx => {
      const batchId = (code: string) => Number(code.slice(6));
      const validId = (id: number) => Number.isSafeInteger(id) && id >= 1 && id <= 2147483647;
      const rowIds = new Set(dto.rows.map(row => batchId(row.batchCode)));
      if ([...rowIds].some(id => !validId(id))) throw new BadRequestException('Mã đợt không hợp lệ.');
      const ids = [...new Set([...rowIds, ...[...referenceCodes].map(batchId).filter(validId)])];
      const batches = await tx.fleetWorkBatch.findMany({ where: { id: { in: ids } }, include: {
        plan: { select: { id: true, createdAt: true, managementUnitId: true, extractionStatus: true } },
      } });
      const loadUnit = async (id: number) => {
        const unit = await assertManagementUnitAccess(tx, actor, id);
        return { unit, choices: await this.work.unitChoices(tx, unit.id) };
      };
      const unitContexts = new Map<number, ReturnType<typeof loadUnit>>();
      for (const batch of batches) {
        if (rowIds.has(batch.id) && !unitContexts.has(batch.managementUnitId)) unitContexts.set(batch.managementUnitId, loadUnit(batch.managementUnitId));
      }
      await Promise.all(unitContexts.values());
      const names = [...new Set(dto.rows.flatMap(row => [row.driverName, row.leaderName]).filter(Boolean))];
      const employeeCodes = [...new Set([...names, ...names.map(excelChoiceCode), ...dto.rows.flatMap(row => [row.driverCode, row.leaderCode]).filter(Boolean)])];
      const vehicleCodes = [...new Set(dto.rows.flatMap(row => row.supplementalCode ? [row.vehicleCode, excelChoiceCode(row.vehicleCode), row.supplementalCode, excelChoiceCode(row.supplementalCode)] : [row.vehicleCode, excelChoiceCode(row.vehicleCode)]))];
      const [employees, vehicles, implementsForCode] = await Promise.all([
        tx.employeeRecord.findMany({
          where: { OR: [{ empCode: { in: employeeCodes } }, { fullName: { in: names } }] },
          select: { id: true, fullName: true, empCode: true, status: true, position: true, isTeamLeader: true, isFleetDriver: true, complex: true, enterprise: true, team: true, farm: true },
        }),
        tx.vehicle.findMany({ where: { code: { in: vehicleCodes } }, select: { id: true, code: true, name: true, managementUnitId: true, assetGroup: true, vehicleType: { select: { assetGroup: true } } } }),
        tx.agriculturalImplement.findMany({ where: { code: { in: dto.rows.flatMap(row => row.supplementalCode ? [row.supplementalCode, excelChoiceCode(row.supplementalCode)] : []) } }, select: { id: true, code: true, name: true, managementUnitId: true, assetGroup: true, vehicleType: { select: { assetGroup: true } } } }),
      ]);
      const byBatch = new Map(batches.map(batch => [withFleetCode(batch).displayCode, batch]));
      const personKey = excelChoiceKey;
      const findPerson = (name: string | undefined, code: string | undefined, eligible: typeof employees, leader: boolean, invalid: (field: string, message: string) => void) => {
        const label = leader ? 'đội trưởng' : 'tài xế';
        const field = leader ? 'leaderName' : 'driverName';
        const value = personKey(code || name || '');
        const matches = code ? eligible.filter(employee => personKey(employee.empCode) === value)
          : eligible.filter(employee => [employee.fullName, excelChoiceLabel(employee.empCode, employee.fullName)].some(label => personKey(label) === value));
        if (matches.length > 1) {
          invalid(field, 'Trùng tên ' + label + ' trong đơn vị. Điền mã nhân viên vào ô này.');
          return;
        }
        const person = matches[0] ?? (!code && eligible.find(employee => personKey(employee.empCode) === value));
        if (!person) invalid(field, 'Không tìm thấy ' + label + ' hợp lệ trong đơn vị. Nếu chưa có hồ sơ, thêm nhân viên trước khi nhập lại.');
        else if (code && name && ![person.fullName, excelChoiceLabel(person.empCode, person.fullName)].some(label => personKey(label) === personKey(name))) {
          invalid(field, 'Tên ' + label + ' không khớp mã nhân viên. Tên đúng: ' + person.fullName + '.');
          return;
        }
        return person?.id;
      };
      const vehicleFor = (value: string) => vehicles.find(vehicle => [vehicle.code, excelChoiceLabel(vehicle.code, vehicle.name)].some(label => excelChoiceKey(label) === excelChoiceKey(value)));
      const supplements = ([['VEHICLE', vehicles], ['IMPLEMENT', implementsForCode]] as const).flatMap(([kind, assets]) =>
        assets.filter(asset => workAssetGroup(asset) === attachedWorkGroup).map(asset => ({
          kind, asset, labels: [asset.code, excelChoiceLabel(asset.code, asset.name, excelAssetKind(kind))],
        })),
      );
      const resolve = async (row: PlanAssignmentRowDto) => {
        const batch = byBatch.get(row.batchCode);
        if (!batch) throw fieldError('batchCode', 'Không tìm thấy mã đợt trong tệp.');
        const { unit, choices } = await unitContexts.get(batch.managementUnitId)!;
        if ((batch.plan ? withPlanCode(batch.plan).displayCode : '') !== (row.planCode || '')) throw fieldError('planCode', 'ID kế hoạch không khớp với đợt công việc.');
        if (batch.plan && batch.plan.extractionStatus !== 'READY') throw new ConflictException('Kế hoạch chưa được Trưởng cơ giới xác nhận.');
        const fieldErrors: Record<string, string[]> = {};
        const invalid = (field: string, message: string) => { (fieldErrors[field] ||= []).push(message); };
        const vehicle = vehicleFor(row.vehicleCode);
        if (!vehicle) invalid('vehicleCode', 'Không tìm thấy mã xe/MMTB chính.');
        const driverEmployeeId = findPerson(row.driverName, row.driverCode, employees.filter(employee => workDriverMatches(employee, choices)), false, invalid);
        const teamLeaderEmployeeId = findPerson(row.leaderName, row.leaderCode, employees.filter(employee => reportLeaderMatches(employee, unit)), true, invalid);
        const matches = row.supplementalCode ? supplements.filter(asset => asset.labels.some(label => excelChoiceKey(label) === excelChoiceKey(row.supplementalCode!))) : [];
        const supplemental = matches.length === 1 ? matches[0] : undefined;
        if (row.supplementalCode && !supplemental) invalid('supplementalCode', 'Mã thiết bị bổ sung không tồn tại hoặc khớp nhiều thiết bị.');
        if (!planAssignmentClockPattern.test(row.startTime)) invalid('startTime', 'Giờ bắt đầu không hợp lệ. Nhập theo HH:mm, ví dụ 17:00.');
        if (!planAssignmentClockPattern.test(row.endTime)) invalid('endTime', 'Giờ kết thúc không hợp lệ. Nhập theo HH:mm, ví dụ 17:00.');
        if (!fieldErrors.startTime && !fieldErrors.endTime && row.startTime >= row.endTime) {
          for (const field of ['startTime', 'endTime']) invalid(field, 'Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày.');
        }
        const startAt = `${row.date}T${row.startTime}:00+07:00`, endAt = `${row.date}T${row.endTime}:00+07:00`;
        if (!vehicle || !driverEmployeeId || !teamLeaderEmployeeId || Object.keys(fieldErrors).length) {
          // Check the unit even if another cell prevented the full scheduling validation.
          if (preview && !fieldErrors.startTime && !fieldErrors.endTime) {
            const assets = [
              ...(vehicle ? [{ field: 'vehicleCode', kind: 'VEHICLE', asset: vehicle } as const] : []),
              ...(supplemental ? [{ field: 'supplementalCode', ...supplemental } as const] : []),
            ];
            for (const { field, kind, asset } of assets) {
              try {
                await assertWorkAssetUnit(field, tx, kind, asset, choices.map(choice => choice.id), new Date(startAt), new Date(endAt));
              } catch (error) {
                if (!(error instanceof HttpException)) throw error;
                invalid(field, error.message);
              }
            }
          }
          throw new BadRequestException({ message: [...new Set(Object.values(fieldErrors).flat())].join(' '), fieldErrors });
        }
        const chosenLocation = row.workLocation?.trim();
        const keepBatchLocation = !chosenLocation || excelChoiceKey(chosenLocation) === excelChoiceKey(batch.workLocation);
        const data = {
          batchId: batch.id, managementUnitId: batch.managementUnitId, jobId: batch.jobId, title: batch.title,
          workLocation: keepBatchLocation ? batch.workLocation : chosenLocation,
          workLocationId: row.workLocationId || (keepBatchLocation ? batch.workLocationId || undefined : undefined),
          proposeWorkLocation: row.proposeWorkLocation, outputUnit: batch.outputUnit, vehicleId: vehicle.id, driverEmployeeId, teamLeaderEmployeeId,
          supplementalAssetKey: supplemental ? `${supplemental.kind}:${supplemental.asset.id}` : null, plannedQuantity: row.quantity ?? null, notes: row.notes?.trim() ?? '',
          startAt, endAt,
        };
        return { ...data, clientRequestId: importRequestId(actor.id, { ...data, proposeWorkLocation: undefined }) };
      };

      const checked: SaveFleetWorkDto[] = [];
      const results = [];
      for (const row of dto.rows) {
        try {
          const work = await resolve(row);
          const collisions = checked.filter(previous => overlappingWork(previous, work));
          if (collisions.length) {
            const message = 'Xe/MMTB hoặc tài xế trùng lịch với dòng khác trong tệp.';
            const fields = new Set(['startTime', 'endTime']);
            for (const previous of collisions) {
              if (previous.driverEmployeeId === work.driverEmployeeId) fields.add('driverName');
              if (previous.vehicleId === work.vehicleId || previous.supplementalAssetKey === `VEHICLE:${work.vehicleId}`) fields.add('vehicleCode');
              if (work.supplementalAssetKey && [previous.supplementalAssetKey, `VEHICLE:${previous.vehicleId}`].includes(work.supplementalAssetKey)) fields.add('supplementalCode');
            }
            throw new ConflictException({ message, fieldErrors: Object.fromEntries([...fields].map(field => [field, [message]])) });
          }
          const saved = await this.work.saveRow(tx, work, actor, undefined, false, preview, true);
          checked.push(work);
          results.push({ line: row.line, managementUnitId: work.managementUnitId, workLocation: work.workLocation, workLocationId: work.workLocationId, title: work.title, workCode: saved ? withWorkCode(saved).displayCode : null, error: null });
        } catch (error) {
          if (!(error instanceof HttpException)) throw error;
          const response = error.getResponse();
          const fieldErrors = typeof response === 'object' && 'fieldErrors' in response ? response.fieldErrors : undefined;
          const canProposeWorkLocation = typeof response === 'object' && 'canProposeWorkLocation' in response && response.canProposeWorkLocation === true;
          if (!preview) throw new HttpException({ message: `Dòng ${row.line}: ${error.message}`, line: row.line, fieldErrors }, error.getStatus());
          results.push({ line: row.line, managementUnitId: byBatch.get(row.batchCode)?.managementUnitId, workLocation: row.workLocation?.trim() || byBatch.get(row.batchCode)?.workLocation, workLocationId: row.workLocationId, title: byBatch.get(row.batchCode)?.title ?? '', workCode: null, error: error.message, canProposeWorkLocation, ...(fieldErrors ? { fieldErrors } : {}) });
        }
      }
      if (!referenceCodes.size) return { rows: results };
      const matched = [...byBatch].filter(([code]) => referenceCodes.has(code));
      const references = await assignmentReferenceUnits(tx, actor, matched.map(([, batch]) => batch.managementUnitId), { skipInaccessible: true });
      const accessible = new Set(references.map(unit => unit.id));
      const referenceBatchUnits = Object.fromEntries(matched.filter(([, batch]) => accessible.has(batch.managementUnitId))
        .map(([code, batch]) => [code, batch.managementUnitId]));
      return { rows: results, references, referenceBatchUnits };
    }, 60000);
  }
}
