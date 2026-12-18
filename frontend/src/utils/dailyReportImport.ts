import * as XLSX from 'xlsx';
import { DailyContext } from '../api/dailyReportsApi';
import { DISPATCH_REPORT_FIELDS } from './dispatchOrderReport';
import { DAILY_REPORT_FIELDS } from './dailyReportFields';
import { DailyForm, dailyFormComplete, newDailyForm, numericKeys, reportToday } from './dailyReportForm';
import { strictExcelDate } from './excelFile';

const identifier = (value: unknown) => String(value ?? '').normalize('NFC').trim().toUpperCase();
const key = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
export interface DailyImportSource { line: number; date: string; values: Record<string, unknown>; issues: string[] }
export function parseDailyReportSheet(sheet: XLSX.WorkSheet, month: string, date1904 = false) {
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
  if (range.e.r > 100000 || range.e.c > 200) throw new Error('Sheet vượt quá 100.000 dòng hoặc 200 cột.');
  const cell = (r: number, c: number): unknown => sheet[XLSX.utils.encode_cell({ r, c })]?.v ?? '';
  let header = -1;
  for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 15); r++) if (key(cell(r, 0)) === 'stt' && key(cell(r, 1)) === 'ngaylamviec' && key(cell(r, 3)) === 'mammtb' && key(cell(r, 7)) === 'macongviec') { header = r; break; }
  if (header < 0) throw new Error('Không thấy tiêu đề mẫu báo cáo ngày: STT, Ngày làm việc, Mã MMTB, Mã công việc.');
  const flat = key(cell(header, 9)).includes('batdau');
  const oldHoursColumn = key(cell(header, 14)) === 'sogiothucte';
  const fields = flat && !oldHoursColumn ? DAILY_REPORT_FIELDS : DISPATCH_REPORT_FIELDS;
  const indices = new Map<string, number>(fields.map((field, index) => [field.key, index + 1] as const));
  const first = flat ? header + 1 : header + 4;
  const rows: DailyImportSource[] = []; let outsideMonth = 0;
  const dateMerges = (sheet['!merges'] || []).filter(merge => merge.s.c === 1 && merge.e.c === 1);
  for (let r = first; r <= range.e.r; r++) {
    const values = Object.fromEntries(DAILY_REPORT_FIELDS.map(field => [field.key, cell(r, indices.get(field.key)!)]));
    const detail = [values.equipmentCode, values.operatorName, values.jobCode, values.jobName, values.workLocation, values.notes].some(value => String(value ?? '').trim());
    const numberedName = Number(cell(r, 0)) > 0 && typeof values.equipmentName === 'string' && values.equipmentName.trim();
    if (!detail && !numberedName) continue;
    let rawDate = values.workDate;
    if (rawDate === '') { const merge = dateMerges.find(merge => merge.s.r <= r && merge.e.r >= r); if (merge) rawDate = cell(merge.s.r, 1); }
    const issues: string[] = []; let date = '';
    try { date = strictExcelDate(typeof rawDate === 'number' && date1904 ? rawDate + 1462 : rawDate) || ''; if (!date) issues.push('Thiếu ngày làm việc.'); } catch (e) { issues.push((e as Error).message); }
    if (date && date.slice(0, 7) !== month) { outsideMonth++; continue; }
    rows.push({ line: r + 1, date, values, issues });
  }
  return { rows, outsideMonth };
}
export function mapDailyImportRow(source: DailyImportSource, refs: DailyContext, month: string, unitId: string) {
  const row: DailyForm = { ...newDailyForm(month, unitId), reportDate: source.date };
  const issues = [...source.issues], text = (name: string) => String(source.values[name] ?? '').normalize('NFC').trim();
  const assets = refs.assets.filter(asset => identifier(asset.code) === identifier(text('equipmentCode')));
  if (!text('equipmentCode') || assets.length !== 1) issues.push(`Mã MMTB chưa khớp duy nhất trong đơn vị: ${text('equipmentCode') || '(trống)'}.`);
  else row.assetKey = `${assets[0].type}:${assets[0].id}`;
  const jobs = refs.jobs.filter(job => text('jobCode') ? identifier(job.code) === identifier(text('jobCode')) : key(job.name) === key(text('jobName')));
  if (jobs.length !== 1) issues.push(`Công việc chưa khớp duy nhất trong danh mục: ${text('jobCode') || text('jobName') || '(trống)'}.`);
  else row.jobId = jobs[0].id;
  const leaders = (refs.teamLeaders || []).filter(leader => key(leader.fullName) === key(text('teamLeaderName')));
  if (leaders.length === 1) row.teamLeaderEmployeeId = String(leaders[0].id);
  else if (!text('teamLeaderName') && refs.teamLeaders?.length === 1) row.teamLeaderEmployeeId = String(refs.teamLeaders[0].id);
  else issues.push(`Đội trưởng phải là tài xế có dấu tích trong đơn vị: ${text('teamLeaderName') || '(chưa chọn)'}.`);
  for (const name of ['operatorName', 'workLocation', 'outputUnit', 'notes'] as const) row[name] = text(name);
  for (const name of numericKeys) {
    const value = source.values[name];
    if (value === '' || value == null) continue;
    const number = typeof value === 'number' ? value : /^\d+(?:[.,]\d+)?$/.test(String(value).trim()) ? Number(String(value).trim().replace(',', '.')) : NaN;
    if (!Number.isFinite(number) || number < 0) issues.push(`${DAILY_REPORT_FIELDS.find(field => field.key === name)?.label}: số không âm không hợp lệ.`);
    else row[name as keyof typeof row] = String(number) as never;
  }
  if (assets.length === 1 && assets[0].fuelQuotaUnit === 'L_PER_KM') row.meterType = 'KM';
  const earliest = new Date(`${reportToday()}T00:00:00Z`); earliest.setUTCDate(earliest.getUTCDate() - 3);
  if (row.reportDate && (row.reportDate > reportToday() || row.reportDate < earliest.toISOString().slice(0, 10))) issues.push('Ngày ngoài thời hạn nhập D+3 hoặc nằm trong tương lai.');
  if (!dailyFormComplete(row, month)) issues.push('Cần kiểm tra ngày, mã, người vận hành, vị trí, ĐVT và các số liệu trước khi lưu.');
  return { row, issues };
}
