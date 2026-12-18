import { utils } from 'xlsx';
import type { Workbook } from 'exceljs';
import { assignmentReferenceSheets, defaultPlanAssignmentHours, legacyPlanPersonnelColumns, planAssignmentNameColumns, planAssignmentCodes, planAssignmentColumns, planAssignmentRowLimit, planAssignmentSheet, planHeaders, type AssignmentReferenceUnit } from '../../../../backend/src/common/utils/work-plan-excel-columns';
import { addAssignmentReferenceSheet } from '../../../../backend/src/common/utils/work-plan-excel-sheets';
import type { PlanAssignmentInput, PlanAssignmentResult } from '../../api/fleetWorkApi';
import { excelHeader, excelText, readExcelFile, strictExcelDate, worksheetRows } from '../../utils/excelFile';
export const planAssignmentReviewFields = [
  ...Object.entries(planAssignmentNameColumns).map(([key, label]) => ({ key, label })),
  { key: 'workLocation', label: 'Vị trí' },
  { key: 'planCode', label: planAssignmentCodes.planCode }, { key: 'batchCode', label: planAssignmentCodes.batchCode, aliases: ['mã đợt'] },
  ...Object.entries(planAssignmentColumns).map(([key, label]) => ({ key, label, aliases: key === 'driverName' ? [legacyPlanPersonnelColumns.driverName, 'tài xế'] : key === 'leaderName' ? [legacyPlanPersonnelColumns.leaderName, 'đội trưởng'] : key === 'vehicleCode' ? ['xe/MMTB'] : [] })),
];

function formatClock(hours: number, minutes: number) {
  return [hours, minutes].map(part => String(part).padStart(2, '0')).join(':');
}

export function excelClock(value: unknown, label: string) {
  if (typeof value === 'number' && value >= 0 && value < 1) {
    const minutes = Math.round(value * 1440);
    if (minutes < 1440 && Math.abs(minutes - value * 1440) < 1e-6)
      return formatClock(Math.floor(minutes / 60), minutes % 60);
  }
  const parts = /^(\d{1,2})(?::([0-5]\d)(?::00)?|(h)([0-5]\d)?)?\s*(am|pm)?$/i.exec(excelText(value));
  if (parts && (parts[2] || parts[3] || parts[5])) {
    const hour = Number(parts[1]), minute = Number(parts[2] ?? parts[4] ?? 0), period = parts[5]?.toLowerCase();
    if (!period && hour < 24) return formatClock(hour, minute);
    if (period && hour >= 1 && hour <= 12) return formatClock(hour % 12 + (period === 'pm' ? 12 : 0), minute);
  }
  throw new Error(label + ' không hợp lệ. Nhập theo HH:mm, ví dụ 17:00.');
}

export async function readPlanAssignments(file: File) {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Chọn tệp Excel giao việc .xlsx tải từ kế hoạch hoặc đợt.');
  const book = await readExcelFile(file, { sheets: planAssignmentSheet });
  const sheet = book.Sheets[planAssignmentSheet];
  if (!sheet) throw new Error('Không tìm thấy sheet Giao công việc của mẫu kế hoạch.');
  const rows: PlanAssignmentInput[] = [];
  const previewRows: PlanAssignmentInput[] = [];
  const issues: PlanAssignmentResult[] = [];
  const sourceRows: Record<number, Record<string, unknown>> = {};
  const batchCodes: Record<number, string> = {};
  const populated = worksheetRows(sheet);
  const range = utils.decode_range(sheet['!ref'] || 'A1');
  const headers = new Map<string, number>();
  for (let col = range.s.c; col <= range.e.c; col++) {
    const header = excelHeader(sheet[utils.encode_cell({ r: range.s.r, c: col })]?.v);
    if (header) headers.set(header, col + 1);
  }
  const c = planAssignmentColumns, codes = planAssignmentCodes;
  const legacy = !headers.has(excelHeader(c.driverName)) && !headers.has(excelHeader(c.leaderName));
  const driverColumn = legacy ? legacyPlanPersonnelColumns.driverName : c.driverName;
  const leaderColumn = legacy ? legacyPlanPersonnelColumns.leaderName : c.leaderName;
  const required = [c.date, c.vehicleCode, driverColumn, leaderColumn, c.quantity, c.startTime, c.endTime,
    c.supplementalCode, c.notes, ...Object.values(codes)];
  if (required.some(header => !headers.has(excelHeader(header))))
    throw new Error('Tệp thiếu cột của mẫu kế hoạch. Tải lại mẫu trước khi điền.');
  const columns: Record<string, number> = {};
  for (const field of planAssignmentReviewFields) {
    const label = field.key === 'driverName' ? driverColumn : field.key === 'leaderName' ? leaderColumn : field.label;
    const column = headers.get(excelHeader(label));
    if (column) columns[field.key] = column;
  }
  for (const { line, values } of populated) {
    const cells = new Map(Object.entries(values).map(([key, value]) => [excelHeader(key), value]));
    const read = (key: string) => cells.get(excelHeader(key));
    const text = (key: string) => excelText(read(key));
    const batchCode = text(codes.batchCode);
    batchCodes[line] = /^\d{9,16}$/.test(batchCode) ? batchCode : '';
    if (text(codes.workCode)) continue;
    if (![c.date, c.vehicleCode, driverColumn, leaderColumn, c.supplementalCode, c.notes].some(header => text(header))) {
      const begin = read(c.startTime), end = read(c.endTime);
      const defaultClock = (value: unknown, formatted: string, serial: number) =>
        !excelText(value) || excelText(value) === formatted || typeof value === 'number' && Math.abs(value - serial) < 1e-8;
      if (defaultClock(begin, defaultPlanAssignmentHours.start, 7 / 24)
        && defaultClock(end, defaultPlanAssignmentHours.end, 17 / 24)
        && (!text(c.quantity) || text(c.quantity) === text(planHeaders[4]))) continue;
    }
    const original = { workLocation: text(planHeaders[2]), planCode: text(codes.planCode), batchCode: text(codes.batchCode), ...Object.fromEntries(Object.entries(c).map(([key, header]) => [key, read(header)])),
      driverName: text(driverColumn), leaderName: text(leaderColumn) };
    sourceRows[line] = original;
    const fieldErrors: Record<string, string[]> = {};
    const invalid = (field: string, message: string) => { (fieldErrors[field] ||= []).push(message); };
    const clock = (field: 'startTime' | 'endTime') => { try { return excelClock(read(c[field]), c[field]); } catch (e) { invalid(field, (e as Error).message); return ''; } };
    const planCode = text(codes.planCode);
    const vehicleCode = text(c.vehicleCode), driver = text(driverColumn), leader = text(leaderColumn);
    let date: string | undefined;
    try {
      const value = read(c.date);
      date = strictExcelDate(typeof value === 'number' && book.Workbook?.WBProps?.date1904 ? value + 1462 : value, true);
      if (!date) invalid('date', 'Điền ngày làm việc.');
    } catch (e) { invalid('date', (e as Error).message); }
    if (planCode && !/^\d{9,17}$/.test(planCode)) invalid('planCode', 'Thiếu hoặc sai ID kế hoạch.');
    if (!/^\d{9,16}$/.test(batchCode)) invalid('batchCode', 'Thiếu hoặc sai mã đợt.');
    const personnelLimit = legacy ? 191 : 600;
    for (const [field, value, label, limit] of [
      ['vehicleCode', vehicleCode, 'mã xe/MMTB', 600],
      ['driverName', driver, 'tài xế', personnelLimit],
      ['leaderName', leader, 'đội trưởng', personnelLimit],
    ] as const) {
      if (!value) invalid(field, 'Điền ' + label + '.');
      else if (value.length > limit) invalid(field, label + ' tối đa ' + limit + ' ký tự.');
    }
    const startTime = clock('startTime'), endTime = clock('endTime');
    if (startTime && endTime && startTime >= endTime) for (const field of ['startTime', 'endTime']) invalid(field, 'Giờ kết thúc phải sau giờ bắt đầu trong cùng ngày.');
    const quantity = text(c.quantity) ? Number(text(c.quantity).replace(',', '.')) : null;
    if (quantity !== null && (!Number.isFinite(quantity) || quantity < 0)) invalid('quantity', 'Khối lượng giao phải là số không âm.');
    const supplementalCode = text(c.supplementalCode), notes = text(c.notes);
    if (original.workLocation.length > 1000) invalid('workLocation', 'Vị trí tối đa 1.000 ký tự.');
    if (supplementalCode.length > 600) invalid('supplementalCode', 'Mã thiết bị bổ sung tối đa 600 ký tự.');
    if (notes.length > 2000) invalid('notes', 'Ghi chú phân công tối đa 2.000 ký tự.');
    const invalidFields = Object.keys(fieldErrors);
    if (invalidFields.length) {
      issues.push({ line, title: '', workCode: null, error: [...new Set(Object.values(fieldErrors).flat())].join(' '), fieldErrors });
    }
    if (invalidFields.some(field => !['startTime', 'endTime', 'vehicleCode', 'driverName', 'leaderName', 'supplementalCode'].includes(field))) continue;
    const driverValue = fieldErrors.driverName ? undefined : driver;
    const leaderValue = fieldErrors.leaderName ? undefined : leader;
    const row = { line, planCode: planCode || undefined, batchCode, date: date!, startTime, endTime,
      vehicleCode: fieldErrors.vehicleCode ? '' : vehicleCode, supplementalCode: fieldErrors.supplementalCode ? undefined : supplementalCode, quantity, notes,
      ...(original.workLocation ? { workLocation: original.workLocation } : {}),
      ...(legacy ? { driverCode: driverValue, leaderCode: leaderValue } : { driverName: driverValue, leaderName: leaderValue }) };
    previewRows.push(row);
    if (!invalidFields.length) rows.push(row);

  }
  if (!rows.length && !issues.length) throw new Error('Chưa có dòng phân công mới được điền trong tệp.');
  if (rows.length + issues.length > planAssignmentRowLimit) throw new Error('Tối đa ' + planAssignmentRowLimit + ' dòng phân công mới mỗi lượt.');
  return { rows, previewRows, issues, sourceRows, columns, batchCodes, legacy };
}

export function completeAssignmentReferences(
  book: Workbook,
  sheetName: string,
  references: AssignmentReferenceUnit[],
  rowUnits: Record<number, number | undefined>,
  columns: Record<string, number>,
  legacy: boolean,
) {
  const sheet = book.getWorksheet(sheetName)!;
  book.definedNames.model = book.definedNames.model.filter(({ name }) => !/^Work_(drivers|leaders)_\d+$/i.test(name));
  for (const definition of assignmentReferenceSheets) {
    const old = book.worksheets.find(sheet => excelHeader(sheet.name) === excelHeader(definition.sheet));
    if (definition.kind !== 'drivers' && definition.kind !== 'leaders') {
      if (!old) addAssignmentReferenceSheet(book, definition, references);
      continue;
    }
    if (old) book.removeWorksheet(old.id);
    const { ranges } = addAssignmentReferenceSheet(book, definition, references, legacy ? 'B' : 'A');
    const column = columns[definition.kind === 'drivers' ? 'driverName' : 'leaderName'];
    for (const [line, unit] of Object.entries(rowUnits)) {
      const cell = sheet.getCell(Number(line), column);
      const range = unit === undefined ? undefined : ranges.get(unit);
      cell.dataValidation = { type: 'list', allowBlank: true, formulae: [range ?? '""'] };
    }
  }
}
