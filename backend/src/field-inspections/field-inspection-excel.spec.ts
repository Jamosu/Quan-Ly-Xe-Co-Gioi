import * as XLSX from 'xlsx';
import { inspectionExcelDate, readInspectionWorkbook } from './field-inspection-excel';

function file(matrix: unknown[][]) {
  const sheet = XLSX.utils.aoa_to_sheet(matrix);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'LỊCH SỬ GHI NHẬN SV');
  return { originalname: 'bien-ban.xlsx', buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) } as Express.Multer.File;
}
it('reads the two-row reference header and the URL behind a hyperlink', () => {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ['STT', 'Mã MMTB', 'Tên MMTB', 'Đơn vị', 'Thời gian', 'Phân loại', 'Tóm tắt nội dung', 'Trách nhiệm', null, null, null, 'Tệp biên bản\n(BB ghi nhận + hình ảnh)'],
    [null, null, null, null, null, null, null, 'Trực tiếp', 'Gián tiếp 1', 'Gián tiếp 2', 'P.QLVH'],
    [1, 'XE-01', 'Máy ủi', 'XN1', '14/11/2026', 'BDC1', 'Vệ sinh cụm lọc', 'Người 1', 'Người 2', 'Người 3', 'Người 4', 'Mở file'],
  ]);
  sheet.L3.l = { Target: 'https://example.com/report.pdf' };
  XLSX.utils.book_append_sheet(book, sheet, 'LỊCH SỬ GHI NHẬN SV');
  const result = readInspectionWorkbook({ originalname: 'bien-ban.xlsx', buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) } as Express.Multer.File);
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0]).toMatchObject({ line: 3, values: { assetCode: 'XE-01', directResponsible: 'Người 1', indirectResponsible2: 'Người 3', operationsManager: 'Người 4', document: 'https://example.com/report.pdf' } });
});
it('rejects blank, renamed text files and incomplete header layouts', () => {
  expect(() => readInspectionWorkbook()).toThrow('Chọn file');
  expect(() => readInspectionWorkbook({ originalname: 'file.xlsx', buffer: Buffer.from('text') } as Express.Multer.File)).toThrow('không hợp lệ');
  expect(() => readInspectionWorkbook(file([['STT', 'Mã MMTB'], [1, 'XE-01']]))).toThrow('Không tìm thấy');
});
it('rejects more than 200 data rows and oversized files', () => {
  expect(() => readInspectionWorkbook(file([
    ['Mã MMTB', 'Thời gian', 'Phân loại', 'Tóm tắt nội dung'],
    ...Array.from({ length: 201 }, () => ['XE-01', '14/11/2026', 'Khác', 'Kiểm tra hồ sơ']),
  ]))).toThrow('tối đa 200');
  expect(() => readInspectionWorkbook({ originalname: 'large.xlsx', buffer: Buffer.alloc(10 * 1024 * 1024 + 1) } as Express.Multer.File)).toThrow('tối đa 10 MB');
});
it.each([
  ['29/02/2026', ''], ['31/11/2026', ''], ['15/11/2026', '2026-11-15T00:00:00+07:00'],
  ['2026-11-15 07:30', '2026-11-15T07:30:00+07:00'], ['15/11/2026 25:00', ''],
])('parses local date %s without rolling over invalid dates', (value, expected) => {
  expect(inspectionExcelDate(value, false)).toBe(expected);
});
it('handles the Excel 1900/1904 epochs and an end-of-day due date', () => {
  expect(inspectionExcelDate(46340, false)).toBe('2026-11-14T00:00:00+07:00');
  expect(inspectionExcelDate(44878, true)).toBe('2026-11-14T00:00:00+07:00');
  expect(inspectionExcelDate('15/11/2026', false, true)).toBe('2026-11-15T23:59:59+07:00');
});
