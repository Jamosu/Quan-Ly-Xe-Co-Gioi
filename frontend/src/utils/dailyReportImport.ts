import { addJobSearch, jobHeaderRow } from '../../../backend/src/common/utils/work-job-excel-search';
import { vehicleFuelMeter } from '../../../backend/src/common/utils/fuel-quota-meter';
import * as XLSX from 'xlsx';
import type { Workbook as ExcelWorkbook } from 'exceljs';
import { DailyContext } from '../api/dailyReportsApi';
import { DISPATCH_REPORT_FIELDS } from './dispatchOrderReport';
import { DAILY_REPORT_FIELDS, VEHICLE_METER_FIELDS, dailyWorkTimeError } from './dailyReportFields';
import { DailyForm, dailyFormComplete, newDailyForm, numericKeys, reportToday } from './dailyReportForm';
import { strictExcelDate } from './excelFile';
import { applySlashDateColumn } from '../../../backend/src/common/utils/excel-date-validation';
import { addWorkPlanExcelSheet } from '../../../backend/src/common/utils/work-plan-excel-sheets';
import { excelChoiceKey, excelChoiceLabel } from '../../../backend/src/common/utils/work-plan-excel-columns';
import { downloadDailyWorkWorkbook } from './dailyWorkReportWorkbook';
import { workLocationLabel } from '../../../backend/src/common/utils/work-location-label';

const identifier = (value: unknown) => String(value ?? '').normalize('NFC').trim().toUpperCase();
const key = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
export interface DailyImportSource { line: number; date: string; values: Record<string, unknown>; issues: string[]; columns?: Record<string, number> }
const periodField = { key: 'workPeriod', label: 'Giờ làm việc' } as const;
export const dailyImportFields = [...DAILY_REPORT_FIELDS, periodField];

const diaryReferenceSheets = [
  ['Xe MMTB', 'equipmentCode', ['Mã MMTB', 'Tên MMTB']],
  ['Công việc', 'jobCode', ['Mã công việc', 'Hạng mục công việc', 'ĐVT']],
  ['Tài xế', 'operatorName', ['Giá trị chọn', 'Mã nhân viên', 'Tên tài xế']],
  ['Đội trưởng', 'teamLeaderName', ['Giá trị chọn', 'Mã nhân viên', 'Tên đội trưởng']],
  ['Vị trí', 'workLocation', ['Tên vị trí']],
] as const;
export const diaryReferenceSheetNames = new Set<string>(diaryReferenceSheets.map(([name]) => name));

export function completeDailyReportReferences(book: ExcelWorkbook, contexts: DailyContext[], sheetName: string, columns: Record<string, number>, lines: number[], createTemplate = false) {
  const unique = (rows: string[][]) => [...new Map(rows.map(row => [row[0], row])).values()];
  const employees = (rows: NonNullable<DailyContext['operatorEmployees']>) =>
    rows.map(person => [excelChoiceLabel(person.empCode, person.fullName), person.empCode, person.fullName]);
  const jobs = [...new Map(contexts.flatMap(refs => refs.jobs.map(job => [job.code, job] as const))).values()];
  const data = [
    unique(contexts.flatMap(refs => refs.assets.map(asset => [asset.code, asset.name]))),
    jobs.map(job => [job.code, job.name, job.metadataJson?.targetUnit || '']),
    unique(contexts.flatMap(refs => employees(refs.operatorEmployees || []))),
    unique(contexts.flatMap(refs => employees(refs.teamLeaders || []))),
    unique(contexts.flatMap(refs => (refs.workLocationChoices || refs.workLocations || []).map(place => [
      'label' in place ? workLocationLabel(place) : place.name,
    ]))),
  ];
  const main = book.getWorksheet(sheetName);
  const hasJobSearch = createTemplate || (main?.getCell('A1').value === 'Nhóm công việc' && main.getCell('H3').value === 'Mã công việc');
  for (const [index, [name, field, headers]] of diaryReferenceSheets.entries()) {
    if (name === sheetName) continue;
    const existing = book.getWorksheet(name);
    if (existing) book.removeWorksheet(existing.id);
    const reference = addWorkPlanExcelSheet(book, name, [...headers], [60, 25, 42].slice(0, headers.length), data[index]);
    if (index < 2) reference.getColumn(1).numFmt = '@';
    if (field === 'jobCode' && main && hasJobSearch && columns[field] === 8) {
      reference.getColumn(1).width = 22;
      reference.getColumn(2).width = 48;
      reference.getColumn(3).width = 12;
      addJobSearch(main, reference, jobs, 'H', 'A', main.rowCount);
      continue;
    }
    if (main && columns[field] && data[index].length) for (const line of lines) {
      main.getCell(line, columns[field]).dataValidation = { type: 'list', allowBlank: true, formulae: [`INDIRECT("'${name}'!$A$2:$A$${data[index].length + 1}")`] };
    }
  }
}

// Keep the grouped codes separate so sorting the visible catalog cannot break the lists.
function addEquipmentChoices(book: ExcelWorkbook, header: number, rows: number) {
  const main = book.getWorksheet('Nhật ký')!;
  const catalog = book.getWorksheet('Xe MMTB')!;
  const groups = new Map<string, string[]>();
  for (let row = 2; row <= catalog.rowCount; row++) {
    const name = catalog.getCell(row, 2).text.trim();
    if (!name) continue;
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(catalog.getCell(row, 1).text);
  }
  if (!groups.size) return;
  let index = 2, next = 2;
  for (const [name, codes] of [...groups].sort(([a], [b]) => a.localeCompare(b, 'vi'))) {
    catalog.getCell(index, 4).value = name;
    catalog.getCell(index, 5).value = `'Xe MMTB'!$F$${next}:$F$${next + codes.length - 1}`;
    for (const code of codes) catalog.getCell(next++, 6).value = code;
    index++;
  }
  for (const col of [4, 5, 6]) catalog.getColumn(col).hidden = true;
  main.getCell(header, 3).note = 'Chọn tên MMTB rồi chọn mã ở cột D. Khi đổi tên, chọn lại mã.';
  main.getCell(header, 5).note = 'Chọn tài xế theo mã nhân viên và họ tên trong danh sách của đơn vị.';
  for (let row = header + 1; row <= header + rows; row++) {
    main.getCell(row, 3).dataValidation = {
      type: 'list', allowBlank: true, formulae: [`INDIRECT("'Xe MMTB'!$D$2:$D$${index - 1}")`],
    };
    const name = `SUBSTITUTE(SUBSTITUTE(SUBSTITUTE($C${row},"~","~~"),"*","~*"),"?","~?")`;
    const lookup = `VLOOKUP(${name},INDIRECT("'Xe MMTB'!$D$2:$E$${index - 1}"),2,FALSE)`;
    main.getCell(row, 4).dataValidation = {
      type: 'list', allowBlank: true,
      formulae: [`INDIRECT(IFERROR(${lookup},"'Xe MMTB'!$A$2:$A$${catalog.rowCount}"))`],
    };
  }
}

export async function buildDailyReportTemplate(refs: DailyContext) {
  const { Workbook } = await import('exceljs');
  const book = new Workbook();
  book.creator = 'THACO AGRI'; book.calcProperties.fullCalcOnLoad = true;
  const templateRows = 50;
  const header = refs.jobs.length ? jobHeaderRow : 1;
  const columns = ['STT', ...dailyImportFields.map(field => field.label)];
  const main = addWorkPlanExcelSheet(book, 'Nhật ký', columns, [7, 18, 29, 18, 35, 35, 35, 18, 38, 21, 21, 19, 12, 16, 16, 18, 21, 19, 19, 36, 24], [], templateRows, header);
  applySlashDateColumn(main, 2, header + 1, templateRows + header, header);
  const jobCount = new Set(refs.jobs.map(job => job.code)).size;
  completeDailyReportReferences(book, [refs], main.name, Object.fromEntries(dailyImportFields.map((field, index) => [field.key, index + 2])),
    Array.from({ length: templateRows }, (_, index) => index + header + 1), true);
  addEquipmentChoices(book, header, templateRows);
  for (const col of [4, 8, columns.length]) main.getColumn(col).numFmt = '@';
  main.getCell(header, columns.length).note = 'Nhập khoảng giờ theo HH:mm – HH:mm, ví dụ 07:00 – 17:00.';
  for (let line = header + 1; line <= templateRows + header; line++) {
    for (const [name, source, dest] of [['Xe MMTB', 'D', 'C'], ['Công việc', 'H', 'I']] as const) {
      const count = name === 'Công việc' ? jobCount : book.getWorksheet(name)!.rowCount - 1;
      if (!count) continue;
      const cell = source + line;
      const literal = `SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(${cell},"~","~~"),"*","~*"),"?","~?")`;
      if (name === 'Công việc') {
        const unit = `VLOOKUP(${literal},'Công việc'!$A$2:$C$${count + 1},3,FALSE)`;
        main.getCell('M' + line).value = { formula: `IF(${cell}="","",IFERROR(IF(${unit}=0,"",${unit}),""))`, result: '' };
      }
      main.getCell(dest + line).value = { formula: `IF(${cell}="","",IFERROR(VLOOKUP(${literal},'${name}'!$A$2:$B$${count + 1},2,FALSE),""))`, result: '' };
    }
  }
  return book;
}

export async function downloadDailyReportTemplate(refs: DailyContext) {
  if (!refs.assets.length || !refs.operatorEmployees?.length) {
    const missing = [!refs.assets.length && 'xe/MMTB', !refs.operatorEmployees?.length && 'tài xế'].filter(Boolean).join(' và ');
    throw new Error(`Đơn vị chưa có ${missing} phù hợp. Vui lòng kiểm tra danh mục trước khi tải mẫu.`);
  }
  await downloadDailyWorkWorkbook(await buildDailyReportTemplate(refs), 'Mau_nhap_nhat_ky.xlsx');
}
export function parseDailyReportSheet(sheet: XLSX.WorkSheet, month: string, date1904 = false, validateWholeFile = false) {
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
  if (range.e.r > 100000 || range.e.c > 200) throw new Error('Sheet vượt quá 100.000 dòng hoặc 200 cột.');
  const cell = (r: number, c: number): unknown => {
    const item = sheet[XLSX.utils.encode_cell({ r, c })];
    return item?.t === 'n' && /^0{2,}$/.test(item.z || '') ? XLSX.utils.format_cell(item) : item?.v ?? '';
  };
  let header = -1;
  for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 15); r++) if (key(cell(r, 0)) === 'stt' && key(cell(r, 1)) === 'ngaylamviec' && key(cell(r, 3)) === 'mammtb' && key(cell(r, 7)) === 'macongviec') { header = r; break; }
  if (header < 0) throw new Error('Không thấy tiêu đề mẫu báo cáo ngày: STT, Ngày làm việc, Mã MMTB, Mã công việc.');
  const flat = key(cell(header, 9)).includes('batdau');
  const indices = flat ? new Map(dailyImportFields.flatMap(field => {
    for (let c = 0; c <= range.e.c; c++) if (key(cell(header, c)) === key(field.label)) return [[field.key, c] as const];
    return [];
  })) : new Map<string, number>(DISPATCH_REPORT_FIELDS.map((field, index) => [field.key, index + 1] as const));
  const first = flat ? header + 1 : header + 4;
  const rows: DailyImportSource[] = []; let outsideMonth = 0;
  const dateMerges = (sheet['!merges'] || []).filter(merge => merge.s.c === 1 && merge.e.c === 1);
  for (let r = first; r <= range.e.r; r++) {
    const values = Object.fromEntries(DAILY_REPORT_FIELDS.map(field => [field.key, indices.has(field.key) ? cell(r, indices.get(field.key)!) : '']));
    for (const key of VEHICLE_METER_FIELDS) if (values[key] === '-') values[key] = '';
    // Legacy templates ignored this column; retain that behavior for files without the new period column.
    if (!flat) values.actualHours = '';
    if (indices.has('workPeriod')) values.workPeriod = cell(r, indices.get('workPeriod')!);
    const detail = [values.equipmentCode, values.operatorName, values.jobCode, values.jobName, values.workLocation, values.notes].some(value => String(value ?? '').trim());
    const numberedName = Number(cell(r, 0)) > 0 && typeof values.equipmentName === 'string' && values.equipmentName.trim();
    if (!detail && !numberedName) continue;
    let rawDate = values.workDate;
    if (rawDate === '') { const merge = dateMerges.find(merge => merge.s.r <= r && merge.e.r >= r); if (merge) rawDate = cell(merge.s.r, 1); }
    values.workDate = rawDate;
    const issues: string[] = []; let date = '';
    try { date = strictExcelDate(typeof rawDate === 'number' && date1904 ? rawDate + 1462 : rawDate, true) || ''; if (!date) issues.push('Thiếu ngày làm việc.'); } catch (e) { issues.push((e as Error).message); }
    if (date && date.slice(0, 7) !== month) {
      outsideMonth++;
      if (!validateWholeFile) continue;
      issues.push(`Ngày làm việc không thuộc tháng ${month} đang nhập.`);
    }
    rows.push({ line: r + 1, date, values, issues });
  }
  return { rows, outsideMonth, columns: Object.fromEntries([...indices].map(([field, index]) => [field, index + 1])) };
}
export function mapDailyImportRow(source: DailyImportSource, refs: DailyContext, month: string, unitId: string) {
  const row: DailyForm = { ...newDailyForm(month, unitId), reportDate: source.date };
  const fieldErrors: Record<string, string[]> = source.issues.length ? { workDate: [...source.issues] } : {};
  const issues = [...source.issues], text = (name: string) => String(source.values[name] ?? '').normalize('NFC').trim();
  const invalid = (fields: string[], message: string) => { issues.push(message); for (const field of fields) (fieldErrors[field] ||= []).push(message); };
  const assets = refs.assets.filter(asset => identifier(asset.code) === identifier(text('equipmentCode')));
  // No valid day means no day-scoped references yet; keep the date error without inventing catalog errors.
  if (source.date) {
    if (!text('equipmentCode') || assets.length !== 1) invalid(['equipmentCode'], `Mã MMTB chưa khớp duy nhất trong đơn vị: ${text('equipmentCode') || '(trống)'}.`);
    else {
      row.assetKey = `${assets[0].type}:${assets[0].id}`;
      if (text('equipmentName') && excelChoiceKey(text('equipmentName')) !== excelChoiceKey(assets[0].name)) {
        invalid(['equipmentName'], `Tên MMTB không khớp mã ${assets[0].code}. Tên đúng: ${assets[0].name}.`);
      }
    }
    const jobs = refs.jobs.filter(job => text('jobCode') ? identifier(job.code) === identifier(text('jobCode')) : key(job.name) === key(text('jobName')));
    if (jobs.length !== 1) invalid([text('jobCode') ? 'jobCode' : 'jobName'], `Công việc chưa khớp duy nhất trong danh mục: ${text('jobCode') || text('jobName') || '(trống)'}. Nếu chưa có mã, liên hệ A02/A03 để tạo mã.`);
    else {
      row.jobId = jobs[0].id;
      if (text('jobCode') && text('jobName') && excelChoiceKey(text('jobName')) !== excelChoiceKey(jobs[0].name)) {
        invalid(['jobName'], `Tên hạng mục không khớp mã ${jobs[0].code}. Tên đúng: ${jobs[0].name}.`);
      }
    }
    const matchesPerson = (person: { empCode: string; fullName: string }, value: string) =>
      [person.empCode, person.fullName, excelChoiceLabel(person.empCode, person.fullName)].some(label => excelChoiceKey(label) === excelChoiceKey(value));
    const leaders = (refs.teamLeaders || []).filter(leader => matchesPerson(leader, text('teamLeaderName')));
    if (leaders.length === 1) row.teamLeaderEmployeeId = String(leaders[0].id);
    else if (!text('teamLeaderName') && refs.teamLeaders?.length === 1) row.teamLeaderEmployeeId = String(refs.teamLeaders[0].id);
    else invalid(['teamLeaderName'], 'Chọn đúng đội trưởng quản lý của đơn vị. Nếu trùng tên, dùng mã nhân viên. Nếu nhân viên chưa có hồ sơ, thêm vào Danh mục nhân viên trước khi nhập lại.');
    if (text('operatorName') && refs.operatorEmployees) {
      const operators = refs.operatorEmployees.filter(person => matchesPerson(person, text('operatorName')));
      if (operators.length !== 1) invalid(['operatorName'], 'Người vận hành không khớp duy nhất trong đơn vị. Chọn tài xế hoặc dùng mã nhân viên. Nếu chưa có hồ sơ, thêm vào Danh mục nhân viên trước khi nhập lại.');
      else {
        row.operatorEmployeeId = String(operators[0].id);
        row.operatorName = operators[0].fullName;
      }
    }
  }
  row.operatorName ||= text('operatorName');
  for (const name of ['workLocation', 'outputUnit', 'notes'] as const) row[name] = text(name);
  if (text('workPeriod')) {
    const match = /^(\d{2}:\d{2})\s*(?:–|—|-|đến)\s*(\d{2}:\d{2})$/iu.exec(text('workPeriod'));
    if (!match) invalid(['workPeriod'], 'Giờ làm việc: nhập dạng 07:00 – 10:00.');
    else {
      row.workStartTime = match[1]; row.workEndTime = match[2];
      const error = dailyWorkTimeError(row.workStartTime, row.workEndTime);
      if (error) invalid(['workPeriod'], error);
    }
  }
  for (const name of numericKeys) {
    const value = source.values[name];
    if (value === '' || value == null) continue;
    const number = typeof value === 'number' ? value : /^\d+(?:[.,]\d+)?$/.test(String(value).trim()) ? Number(String(value).trim().replace(',', '.')) : NaN;
    if (!Number.isFinite(number) || number < 0) invalid([name], `${DAILY_REPORT_FIELDS.find(field => field.key === name)?.label}: số không âm không hợp lệ.`);
    else row[name as keyof typeof row] = String(number) as never;
  }
  if (assets.length === 1) row.meterType = vehicleFuelMeter(assets[0], row.meterType);
  if (row.reportDate > reportToday()) invalid(['workDate'], 'Không nhập nhật ký cho ngày trong tương lai.');
  if (!row.operatorName.trim()) invalid(['operatorName'], 'Điền tên người vận hành.');
  if (!row.workLocation.trim()) invalid(['workLocation'], 'Điền vị trí làm việc.');
  if (Number(row.actualOutput) > 0 && !row.outputUnit.trim()) invalid(['outputUnit'], 'Điền ĐVT cho khối lượng thực hiện.');
  if (row.meterEnd !== '' && row.meterStart === '') invalid(['meterStart'], 'Điền chỉ số đầu khi có chỉ số cuối.');
  if (row.meterStart !== '' && row.meterEnd !== '' && Number(row.meterEnd) <= Number(row.meterStart)) invalid(['meterStart', 'meterEnd'], 'Đồng hồ bắt đầu phải nhỏ hơn đồng hồ kết thúc.');
  if (row.meterType === 'HOURS' && row.meterStart !== '' && row.meterEnd !== '' && Number(row.meterEnd) - Number(row.meterStart) > 24) invalid(['meterStart', 'meterEnd'], 'Giờ máy trong một ngày không vượt 24 giờ.');
  if (Number(row.idleHours) > 24) invalid(['idleHours'], 'Giờ ngừng trong một ngày không vượt 24 giờ.');
  if (Number(row.actualHours) > 24 || Number(row.actualHours || 0) + Number(row.idleHours || 0) > 24) invalid(['actualHours'], 'Số giờ thực tế và giờ ngừng không quá 24 giờ/ngày.');
  if (!dailyFormComplete(row, month) && !issues.length) issues.push('Thông tin nhật ký chưa đủ điều kiện lưu. Kiểm tra dữ liệu trước khi nhập.');
  return { row, issues, fieldErrors };
}
