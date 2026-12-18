import { checkExcelFile } from './excelImport';
import * as XLSX from 'xlsx';

export async function readExcelFile(file: File, options: { bookSheets?: boolean; sheets?: string } = {}): Promise<XLSX.WorkBook> {
  if (!/\.(xlsx|xls)$/i.test(file.name)) throw new Error('Chỉ hỗ trợ file Excel .xlsx hoặc .xls.');
  checkExcelFile(file);
  if (file.name.startsWith('~$')) throw new Error('Đây là file khóa Excel. Chọn workbook gốc không có tiền tố ~$ để nhập báo cáo.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((value, i) => bytes[i] === value);
  if (!zip && !ole) throw new Error('File rỗng, hỏng hoặc không phải workbook Excel.');
  try { return XLSX.read(bytes, { type: 'array', cellDates: false, cellNF: true, bookSheets: options.bookSheets, sheets: options.sheets }); }
  catch { throw new Error('Không đọc được workbook Excel.'); }
}

export const excelHeader = (value: unknown) => String(value ?? '').normalize('NFC').trim().replace(/\s*\(\*\)\s*/g, '').replace(/\s+/g, ' ').toLocaleLowerCase('vi-VN');
export const excelText = (value: unknown) => String(value ?? '').normalize('NFC').trim();
export function worksheetRows(sheet: XLSX.WorkSheet, options?: { populatedOnly: boolean }): { line: number; values: Record<string, unknown> }[] {
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1');
  if (!options?.populatedOnly && range.e.r - range.s.r > 10000) throw new Error('Tối đa 10.000 dòng dữ liệu trong mỗi sheet.');
  const headers = Array.from({ length: range.e.c - range.s.c + 1 }, (_, i) => excelText(sheet[XLSX.utils.encode_cell({ r: range.s.r, c: range.s.c + i })]?.v));
  if (headers.filter(Boolean).length !== new Set(headers.filter(Boolean).map(excelHeader)).size) throw new Error('File có tên cột trùng nhau.');
  const populated = new Set<number>();
  if (options?.populatedOnly) {
    for (const address of Object.keys(sheet)) {
      if (!/^[A-Z]+\d+$/.test(address) || sheet[address]?.v == null || sheet[address].v === '') continue;
      const { r, c } = XLSX.utils.decode_cell(address);
      if (r > range.s.r && r <= range.e.r && headers[c - range.s.c]) populated.add(r);
    }
  }
  const indices = options?.populatedOnly ? [...populated].sort((a, b) => a - b)
    : Array.from({ length: range.e.r - range.s.r }, (_, i) => range.s.r + i + 1);
  const rows: { line: number; values: Record<string, unknown> }[] = [];
  for (const r of indices) {
    const values: Record<string, unknown> = {};
    headers.forEach((header, i) => {
      if (!header) return;
      const cell = sheet[XLSX.utils.encode_cell({ r, c: range.s.c + i })];
      // Excel stores formatted identifiers as numbers; preserve leading zeroes.
      values[header] = cell?.t === 'n' && /^0{2,}$/.test(cell.z || '') ? XLSX.utils.format_cell(cell) : cell?.v ?? '';
    });
    if (Object.values(values).some(v => v !== '' && v != null)) rows.push({ line: r + 1, values });
  }
  return rows;
}

export function writeExcelRows(rows: Record<string, unknown>[], filename: string, sheetName = 'Kết quả') {
  const book = XLSX.utils.book_new();
  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet['!cols'] = Object.keys(rows[0] || {}).map(() => ({ wch: 28 }));
  XLSX.utils.book_append_sheet(book, sheet, sheetName);
  XLSX.writeFile(book, filename, { compression: true });
}

export function strictExcelDate(value: unknown, slashOnly = false): string | undefined {
  if (value === '' || value == null) return undefined;
  let parts: number[];
  if (typeof value === 'number') {
    const date = XLSX.SSF.parse_date_code(value);
    if (!date) throw new Error('Ngày Excel không hợp lệ.');
    parts = [date.y, date.m, date.d];
  } else {
    const text = excelText(value);
    if (slashOnly && !/^\d{2}\/\d{2}\/\d{4}$/.test(text)) throw new Error('Bắt buộc dd/mm/yyyy, ví dụ 12/02/2026. Chỉ dùng dấu / và đủ 2 chữ số ngày, tháng.');
    const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/);
    const dmy = text.match(/^(\d{1,2})([/.\-])(\d{1,2})\2(\d{4})$/);
    if (iso && text.includes('T') && !Number.isFinite(Date.parse(text))) throw new Error('Ngày không hợp lệ.');
    if (!iso && !dmy) throw new Error(`Ngày "${text}" cần dạng dd/mm/yyyy hoặc yyyy-mm-dd.`);
    parts = iso ? iso.slice(1).map(Number) : [Number(dmy![4]), Number(dmy![3]), Number(dmy![1])];
  }
  const [year, month, day] = parts;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) throw new Error('Ngày không tồn tại.');
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

