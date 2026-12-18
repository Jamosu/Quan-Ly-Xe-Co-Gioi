import { BadRequestException } from '@nestjs/common';
import { checkExcelSize } from '../common/utils/excel-import';
import * as XLSX from 'xlsx';

export const inspectionExcelLimit = 200;
export const excelKey = (value: unknown) => String(value ?? '').trim().toLowerCase().normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]/g, '');

const headers = {
  assetCode: ['mammtb', 'maxe', 'maxemmtb'],
  assetName: ['tenmmtb', 'tenxe', 'tenxemmtb'],
  unit: ['donvi', 'donvisudung'],
  inspectedAt: ['thoigian', 'thoigiankiemtra', 'ngaykiemtra'],
  classification: ['phanloai'],
  description: ['tomtatnoidung', 'noidungkiemtra', 'noidung'],
  directResponsible: ['tructiep', 'trachnhiemtructiep'],
  indirectResponsible1: ['giantiep1', 'trachnhiemgiantiep1'],
  indirectResponsible2: ['giantiep2', 'trachnhiemgiantiep2'],
  operationsManager: ['pqlvh', 'quanlyvanhanh', 'trachnhiempqlvh'],
  document: ['tepbienban', 'linkbienban', 'minhchung'],
  notes: ['ghichu'],
};
type InspectionColumn = keyof typeof headers;
const columns = Object.keys(headers) as InspectionColumn[];

function fieldColumns(sheet: XLSX.WorkSheet, range: XLSX.Range, row: number) {
  const result: Partial<Record<InspectionColumn, number>> = {};
  const get = (r: number, c: number) => sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
  const hasSubheader = ['tructiep', 'giantiep1', 'giantiep2', 'pqlvh'].some(label =>
    Array.from({ length: Math.min(range.e.c + 1, 80) }, (_, c) => excelKey(get(row + 1, c)?.v)).includes(label));
  for (let c = range.s.c; c <= Math.min(range.e.c, 79); c++) {
    const keys = [excelKey(get(row, c)?.v), ...(hasSubheader ? [excelKey(get(row + 1, c)?.v)] : [])];
    const match = columns.find(column => keys.some(key => headers[column].includes(key) || column === 'document' && key.startsWith('tepbienban')));
    if (match && result[match] === undefined) result[match] = c;
  }
  return { result, start: row + (hasSubheader ? 2 : 1) };
}

export function readInspectionWorkbook(file?: Pick<Express.Multer.File, 'buffer' | 'size' | 'originalname'>) {
  checkExcelSize(Math.max(file?.size || 0, file?.buffer?.length || 0));
  if (!file?.buffer?.length || !/\.(xlsx|xls)$/i.test(file.originalname)) {
    throw new BadRequestException('Chọn file Excel .xlsx hoặc .xls, tối đa 10 MB.');
  }
  const signature = file.buffer.subarray(0, 4).toString('hex');
  if (!['504b0304', 'd0cf11e0'].includes(signature)) throw new BadRequestException('Nội dung file Excel không hợp lệ.');
  let book: XLSX.WorkBook;
  try { book = XLSX.read(file.buffer, { type: 'buffer', sheetRows: 751, cellDates: false, cellFormula: false }); }
  catch { throw new BadRequestException('Không đọc được file Excel. Hãy lưu lại file và thử lại.'); }
  const preferred = book.SheetNames.find(name => excelKey(name) === 'lichsughinhansv');
  for (const name of preferred ? [preferred] : book.SheetNames) {
    const sheet = book.Sheets[name];
    if (!sheet['!ref']) continue;
    const range = XLSX.utils.decode_range(sheet['!ref']);
    for (let row = range.s.r; row <= Math.min(range.e.r, 25); row++) {
      const { result, start } = fieldColumns(sheet, range, row);
      if (['assetCode', 'inspectedAt', 'classification', 'description'].some(key => result[key as InspectionColumn] === undefined)) continue;
      if (sheet['!fullref'] && XLSX.utils.decode_range(sheet['!fullref']).e.r > range.e.r)
        throw new BadRequestException('Vùng sử dụng của sheet vượt giới hạn đọc. Hãy sao chép vùng có dữ liệu sang file mới.');
      const rows: Array<{ line: number; values: Partial<Record<InspectionColumn, string | number | boolean>> }> = [];
      for (let r = start; r <= range.e.r; r++) {
        const values: (typeof rows)[number]['values'] = {};
        for (const column of columns) {
          const c = result[column];
          if (c === undefined) continue;
          const cell = sheet[XLSX.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
          const value = (column === 'document' ? cell?.l?.Target : undefined) ?? cell?.v;
          if (value != null && String(value).trim()) values[column] = value instanceof Date ? value.toISOString().slice(0, 19) : typeof value === 'string' ? value.trim() : value;
        }
        if (Object.keys(values).length) rows.push({ line: r + 1, values });
      }
      if (!rows.length) throw new BadRequestException('Sheet chưa có dòng biên bản.');
      if (rows.length > inspectionExcelLimit) throw new BadRequestException(`Nhập tối đa ${inspectionExcelLimit} dòng mỗi lần. Hãy tách file theo từng nhóm.`);
      return { sheet: name, rows, columns: Object.fromEntries(Object.entries(result).map(([field, index]) => [field, index + 1])), date1904: !!book.Workbook?.WBProps?.date1904 };
    }
  }
  throw new BadRequestException('Không tìm thấy các cột Mã MMTB, Thời gian, Phân loại và Tóm tắt nội dung.');
}

export function inspectionExcelDate(value: unknown, date1904: boolean, endOfDay = false) {
  const pad = (n: number | string) => String(n).padStart(2, '0');
  if (typeof value === 'number') {
    const date = XLSX.SSF.parse_date_code(value, { date1904 });
    if (!date) return '';
    const time = date.H || date.M || date.S ? ` ${pad(date.H)}:${pad(date.M)}:${pad(Math.floor(date.S))}` : '';
    return inspectionExcelDate(`${date.y}-${pad(date.m)}-${pad(date.d)}${time}`, false, endOfDay);
  }
  const text = String(value ?? '').trim();
  const local = /^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text);
  if (!local && !iso) return '';
  const [y, m, d] = local ? [local[3], pad(local[2]), pad(local[1])] : iso!.slice(1, 4);
  const day = `${y}-${m}-${d}`;
  const utc = new Date(day + 'T00:00:00Z');
  if (!Number.isFinite(+utc) || utc.toISOString().slice(0, 10) !== day) return '';
  const [, , , , hour, minute, second] = (local || iso)!;
  if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59) return '';
  return day + (hour ? `T${pad(hour)}:${minute}:${second || '00'}` : endOfDay ? 'T23:59:59' : 'T00:00:00') + '+07:00';
}
