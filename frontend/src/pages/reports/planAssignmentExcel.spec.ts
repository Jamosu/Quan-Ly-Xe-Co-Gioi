import { expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { readPlanAssignments } from './planAssignmentExcel';
import { planAssignmentCodes as codes, planAssignmentColumns as c, planAssignmentSheet, planHeaders, legacyPlanPersonnelColumns } from '../../../../backend/src/common/utils/work-plan-excel-columns';

const blank = { [planHeaders[4]]: 30, [codes.batchCode]: '261210017', [codes.planCode]: '2612090012' };
const filled = { ...blank, [c.date]: '10/12/2026', [c.vehicleCode]: 'XE01', [c.driverName]: 'Tài xế', [c.leaderName]: 'Đội trưởng', [c.startTime]: '07:00', [c.endTime]: 10 / 24, [c.quantity]: 30 };
function file(rows: Record<string, unknown>[], legacy = false) {
  const assignmentHeaders = Object.values(c).map(h => legacy && h === c.driverName ? legacyPlanPersonnelColumns.driverName : legacy && h === c.leaderName ? legacyPlanPersonnelColumns.leaderName : h);
  const headers = [...planHeaders.slice(0, 5), 'Đơn vị thực hiện', ...assignmentHeaders, ...planHeaders.slice(5), ...Object.values(codes)];
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows, { header: headers }), planAssignmentSheet);
  const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx' });
  return { name: 'giao-viec.xlsx', size: bytes.byteLength, arrayBuffer: async () => bytes } as File;
}
it('rejects an untouched blank template and retains legacy default template skipping', async () => {
  await expect(readPlanAssignments(file([blank]))).rejects.toThrow('Chưa có dòng');
  await expect(readPlanAssignments(file([{ ...blank, [c.quantity]: 30, [c.startTime]: '07:00', [c.endTime]: '17:00' }]))).rejects.toThrow('Chưa có dòng');
});
it('reads different plans and a direct batch while ignoring rows with saved IDs', async () => {
  const result = await readPlanAssignments(file([filled, { ...filled, [codes.batchCode]: '261210018', [codes.planCode]: '2612100013' }, { ...filled, [codes.batchCode]: '261210019', [codes.planCode]: '' }, { ...filled, [codes.workCode]: '26121000123' }]));
  expect(result.issues).toEqual([]);
  expect(result.rows).toHaveLength(3);
  expect(result.rows[2].planCode).toBeUndefined();
  expect(result.rows[0]).toMatchObject({ quantity: 30, startTime: '07:00', endTime: '10:00', date: '2026-12-10' });
});
it('reports missing required fields and hours without silently using defaults', async () => {
  const result = await readPlanAssignments(file([{ ...filled, [c.startTime]: '' }, { ...filled, [c.vehicleCode]: '' }, { ...filled, [c.endTime]: '06:00' }]));
  expect(result.rows).toEqual([]);
  expect(result.issues.map(row => row.line)).toEqual([2, 3, 4]);
});
it('identifies every failed cell on a row and retains the raw values for correction', async () => {
  const result = await readPlanAssignments(file([{ ...filled, [c.date]: '31/02/2026', [c.startTime]: 'bad', [c.quantity]: -1, [c.vehicleCode]: '' }]));
  expect(Object.keys(result.issues[0].fieldErrors!).sort()).toEqual(['date', 'quantity', 'startTime', 'vehicleCode']);
  expect(result.sourceRows[2].date).toBe('31/02/2026');
  expect(result.sourceRows[2].startTime).toBe('bad');
  expect(result.sourceRows[2].quantity).toBe(-1);
});
it('keeps batch references for rows with invalid dates and untouched template rows', async () => {
  const invalid = { ...filled, [c.date]: '31/02/2026' };
  const parsed = await readPlanAssignments(file([invalid, { ...blank, [codes.batchCode]: '261210018' }]));
  expect(parsed.previewRows).toEqual([]);
  expect(parsed.batchCodes).toEqual({ 2: blank[codes.batchCode], 3: '261210018' });
});
it.each([
  ['17h', '17:00'], ['5h PM', '17:00'], ['05:00 PM', '17:00'], ['5:30 pm', '17:30'],
  ['17h30', '17:30'], ['12AM', '00:00'], ['12:00 PM', '12:00'], [17 / 24, '17:00'],
])('converts Excel time %s to %s', async (value, expected) => {
  const result = await readPlanAssignments(file([{ ...filled, [c.startTime]: value, [c.endTime]: '23:00' }]));
  expect(result.issues).toEqual([]);
  expect(result.rows[0].startTime).toBe(expected);
  expect(result.sourceRows[2].startTime).toBe(value);
});
it.each(['17:00 PM', '25h', '07:60', '17:01:30', 17])('keeps invalid time %s available for previewing the other cells', async value => {
  const result = await readPlanAssignments(file([{ ...filled, [c.startTime]: value, [c.vehicleCode]: 'XE-SAI' }]));
  expect(result.rows).toEqual([]);
  expect(result.issues[0].fieldErrors).toHaveProperty('startTime');
  expect(result.previewRows[0]).toMatchObject({ startTime: '', vehicleCode: 'XE-SAI' });
  expect(result.sourceRows[2].startTime).toBe(value);
});
it('still reads old personnel-code headers and blank optional quantity', async () => {
  const { [c.driverName]: driver, [c.leaderName]: leader, ...old } = filled;
  const result = await readPlanAssignments(file([{ ...old, [legacyPlanPersonnelColumns.driverName]: 'TX01', [legacyPlanPersonnelColumns.leaderName]: 'DT01', [c.quantity]: '' }], true));
  expect(result.issues).toEqual([]);
  expect(result.rows[0]).toMatchObject({ driverCode: 'TX01', leaderCode: 'DT01', quantity: null });
  expect(result.columns.driverName).toBeGreaterThan(0);
  expect(result.columns.leaderName).toBe(result.columns.driverName + 1);
});

it('keeps new code/name choices and ignores auto-filled display names during import', async () => {
  const result = await readPlanAssignments(file([{ ...filled, [c.vehicleCode]: 'XE01 · Máy kéo', [c.driverName]: 'NV01 · Nguyễn Văn An', [c.leaderName]: 'NV02 · Lê Văn Bình', 'Tên xe/MMTB': 'Tên chỉ để hiển thị', 'Tên thiết bị bổ sung': 'Thiết bị' }]));
  expect(result.issues).toEqual([]);
  expect(result.rows[0]).toMatchObject({ vehicleCode: 'XE01 · Máy kéo', driverName: 'NV01 · Nguyễn Văn An', leaderName: 'NV02 · Lê Văn Bình' });
});

it.each(['12/02/2026'])('normalizes work day %s before submitting', async date => {
  const result = await readPlanAssignments(file([{ ...filled, [c.date]: date }]));
  expect(result.issues).toEqual([]);
  expect(result.rows[0].date).toBe('2026-02-12');
});
it.each(['12.2.2026','12-02-2026','12/2/2026','2026-02-12','31.2.2026','29.2.2026','12.2/2026','abc','12/02',60])('marks the invalid work day %s at its date cell', async date => {
  const result = await readPlanAssignments(file([{ ...filled, [c.date]: date }]));
  expect(result.rows).toEqual([]);
  expect(Object.keys(result.issues[0].fieldErrors!)).toEqual(['date']);
  expect(result.sourceRows[2].date).toBe(date);
});
