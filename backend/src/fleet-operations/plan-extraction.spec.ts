import { readFile } from 'fs/promises';
import { resolve } from 'path';
import { inspectPlanWorkbook, privateDocumentPath } from './plan-extraction';
import { workPlanTemplate } from './work-plan-template';
import * as XLSX from 'xlsx';

it('round trips the downloadable template with exactly 8 columns and three sample rows', async () => {
  const buffer = await workPlanTemplate();
  const workbook = XLSX.read(buffer);
  expect(workbook.SheetNames).toEqual(['Kế hoạch']);
  expect(workbook.Sheets['Kế hoạch']['!ref']).toBe('A1:H4');
  const { items } = inspectPlanWorkbook({ originalname: 'mau.xlsx', buffer, size: buffer.length });
  expect(items).toHaveLength(3);
  expect(items[0]).toMatchObject({ title: 'Ủi đường canh tác', workLocation: '17.5', targetQuantity: 13.75, outputUnit: 'Km', startDate: '2026-11-01', expectedEndDate: '2026-12-01', notes: 'Dòng minh họa' });
});

it('reads all 43 work lines from the real BM 01, preserving instead of guessing an invalid date', async () => {
  const name = 'ỦI ĐƯỜNG THÁNG 10.xlsx';
  const buffer = await readFile(resolve(__dirname, '../../../docs', name));
  const { items } = inspectPlanWorkbook({ originalname: name, buffer, size: buffer.length });
  expect(items).toHaveLength(43);
  expect(items.reduce((total, row) => total + Number(row.targetQuantity), 0)).toBeCloseTo(667.075);
  expect(items.find(row => row.workLocation === '7.2')).toMatchObject({ expectedEndDate: '31/11/2026' });
});

it('rejects disguised CSV and paths outside private storage', () => {
  const buffer = Buffer.from('a,b,c');
  expect(() => inspectPlanWorkbook({ originalname: 'mau.xlsx', buffer, size: buffer.length })).toThrow('không phải bảng tính .xlsx');
  expect(() => privateDocumentPath('../secret.xlsx')).toThrow();
  expect(() => privateDocumentPath('C:/secret.xlsx')).toThrow();
});

it.each([
  ['ke-hoach.xlsx', 'ke-hoach.xlsx'],
  ['ỦI ĐƯỜNG THÁNG 10.xlsx', 'ỦI ĐƯỜNG THÁNG 10.xlsx'],
  [Buffer.from('ỦI ĐƯỜNG THÁNG 10.xlsx', 'utf8').toString('latin1'), 'ỦI ĐƯỜNG THÁNG 10.xlsx'],
  ['café.xlsx', 'café.xlsx'],
])('preserves the uploaded plan filename %s', async (originalname, expected) => {
  const filesystem = require('fs/promises');
  const mkdir = jest.spyOn(filesystem, 'mkdir').mockResolvedValue(undefined);
  const write = jest.spyOn(filesystem, 'writeFile').mockResolvedValue(undefined);
  try {
    const { storePlanDocument } = require('./plan-extraction');
    const result = await storePlanDocument({ originalname, buffer: Buffer.from('x'), size: 1 });
    expect(result.name).toBe(expected);
    expect(write).toHaveBeenCalledWith(expect.any(String), Buffer.from('x'), { flag: 'wx' });
  } finally { mkdir.mockRestore(); write.mockRestore(); }
});
