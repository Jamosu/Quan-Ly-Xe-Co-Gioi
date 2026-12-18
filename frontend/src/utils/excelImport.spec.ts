import { excelFileIssue, excelMaxBytes } from './excelImport';
import { readExcelFile } from './excelFile';
import { readTransportWorkbook } from './transportWorkbook';
import { parseOperationalImport } from './operationalExcelTemplates';

it('accepts the exact Excel limit and explains a one-byte excess or empty file', () => {
  expect(excelMaxBytes).toBe(10485760);
  const file = (size: number) => ({ name: 'Kế hoạch.xlsx', size } as File);
  expect(excelFileIssue(file(excelMaxBytes))).toBe('');
  expect(excelFileIssue(file(excelMaxBytes + 1))).toMatch(/Kế hoạch.xlsx.*10\.485\.761 byte.*10 MB/);
  expect(excelFileIssue(file(0))).toContain('0 byte');
});

it('blocks oversized workbooks before reading or hashing data', async () => {
  const file = { name: 'test.xlsx', size: excelMaxBytes + 1, arrayBuffer: vi.fn() } as unknown as File;
  await expect(readExcelFile(file)).rejects.toThrow('10 MB');
  await expect(readTransportWorkbook(file)).rejects.toThrow('10 MB');
  await expect(parseOperationalImport(file, 'DRIVER')).rejects.toThrow('10 MB');
  expect(file.arrayBuffer).not.toHaveBeenCalled();
});
