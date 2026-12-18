import * as XLSX from 'xlsx';
import { outsideWorkColumns, outsideWorkSheet } from '../../../../backend/src/common/utils/work-plan-excel-columns';
import { readOutsideWork } from './OutsideWorkImport';

it.each([false, true])('reads only work rows with original Excel line numbers, search panel %s', async panel => {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ...(panel ? [['Nhóm công việc', '', 'Tất cả nhóm', '', 'Tìm công việc', 'chon'], ['HTD03 · Chôn trụ điện']] : []),
    ['STT', ...Object.values(outsideWorkColumns)],
    [1, '07/11/2026', '07:00', '17:00', 'Chôn trụ điện', 'HTD03'],
  ]);
  XLSX.utils.book_append_sheet(book, sheet, outsideWorkSheet);
  const data = XLSX.write(book, { type: 'array', bookType: 'xlsx' });
  const file = new File([data], 'giao-viec.xlsx');
  Object.defineProperty(file, 'arrayBuffer', { value: async () => data });
  const result = await readOutsideWork(file);
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0]).toMatchObject({ line: panel ? 4 : 2, jobCode: 'HTD03', date: '2026-11-07' });
});
