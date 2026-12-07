import * as XLSX from 'xlsx';
import { FleetReport, FleetReportRow, ReportCategory } from '../api/fleetReportApi';
import { ReportExcelScope, ReportExportContext, REPORT_LABELS, reportExcelData } from './fleetReportExcel';
import { excelText, readExcelFile, strictExcelDate, worksheetRows } from './excelFile';

type Values = Record<string, unknown>;
export const COMPARISON_STATES = { same: 'Trùng khớp', changed: 'Khác thông tin', fileOnly: 'Chỉ trong file', dbOnly: 'Chỉ trong DB đang chọn', invalid: 'Không thể đối chiếu' };
export interface ReportComparisonRow { id: number; key: string; state: keyof typeof COMPARISON_STATES; message: string; file?: Values; db?: Values; changes: Array<{ field: string; file: unknown; db: unknown }> }
export interface ReportComparison { filename: string; metadata: Values; dbMetadata: Values; warnings: string[]; rows: ReportComparisonRow[]; fileRows: Values[]; dbRows: Values[] }
const keyText = (value: unknown) => excelText(value).toLocaleUpperCase('vi-VN');
const valueText = (value: unknown, header: string) => {
  if (value == null || value === '' || value === '—') return '';
  if (/ngày|hạn kiểm định/i.test(header)) { try { return strictExcelDate(value) || ''; } catch { return excelText(value); } }
  return excelText(value);
};

export function compareReportRows(fileRows: Values[], dbRows: Values[], category: ReportCategory, scope: ReportExcelScope, headers: string[]): ReportComparisonRow[] {
  const tickets = category === 'transfers' || (category === 'repairs' || category === 'maintenance') && scope !== 'current';
  const keyOf = (row: Values) => {
    const fields = tickets ? category === 'transfers' ? ['Mã xe', 'Mã phiếu'] : ['Mã xe', 'Nguồn hồ sơ', 'Mã phiếu'] : ['Mã xe'];
    return fields.some(field => !excelText(row[field])) ? '' : JSON.stringify(fields.map(field => keyText(row[field])));
  };
  const group = (rows: Values[]) => {
    const groups = new Map<string, Values[]>();
    rows.forEach(row => { const key = keyOf(row); if (!groups.has(key)) groups.set(key, []); groups.get(key)!.push(row); });
    return groups;
  };
  const files = group(fileRows), database = group(dbRows);
  const result: ReportComparisonRow[] = [];
  const add = (row: Omit<ReportComparisonRow, 'id'>) => result.push({ ...row, id: result.length + 1 });
  for (const key of new Set([...files.keys(), ...database.keys()])) {
    const file = files.get(key) || [], db = database.get(key) || [];
    if (!key || file.length > 1 || db.length > 1) {
      for (const row of file) add({ key: excelText(row['Mã xe']), state: 'invalid', message: key ? 'Khóa bị trùng; không ghép tự động.' : 'Thiếu mã xe hoặc nguồn/mã phiếu.', file: row, changes: [] });
      for (const row of db) add({ key: excelText(row['Mã xe']), state: 'invalid', message: key ? 'Khóa bị trùng; không ghép tự động.' : 'DB thiếu khóa đối chiếu.', db: row, changes: [] });
      continue;
    }
    const code = excelText(file[0]?.['Mã xe'] || db[0]?.['Mã xe']);
    if (!db.length) { add({ key: code, state: 'fileOnly', message: 'Không có trong phạm vi DB đang đối chiếu.', file: file[0], changes: [] }); continue; }
    if (!file.length) { add({ key: code, state: 'dbOnly', message: 'Không có trong file tải lên.', db: db[0], changes: [] }); continue; }
    const changes = headers.filter(field => valueText(file[0][field], field) !== valueText(db[0][field], field)).map(field => ({ field, file: file[0][field] ?? '', db: db[0][field] ?? '' }));
    add({ key: code, state: changes.length ? 'changed' : 'same', message: changes.length ? `${changes.length} trường khác nhau` : 'Các trường đối chiếu trùng khớp.', file: file[0], db: db[0], changes });
  }
  return result;
}

export async function readReportComparison(file: File, report: FleetReport, category: ReportCategory, scope: ReportExcelScope, dbRecords: FleetReportRow[], context: ReportExportContext): Promise<ReportComparison> {
  const book = await readExcelFile(file);
  const info = book.Sheets['Thông tin báo cáo'];
  if (!info || !book.Sheets['Chi tiết']) throw new Error('Cần file báo cáo Excel được tải từ ứng dụng.');
  const metadata = Object.fromEntries(XLSX.utils.sheet_to_json<unknown[]>(info, { header: 1, defval: '' }).filter(row => row.length >= 2).map(row => [excelText(row[0]), row[1]]));
  if (metadata['Báo cáo'] !== REPORT_LABELS[category] || metadata['Mã loại báo cáo'] && metadata['Mã loại báo cáo'] !== category) throw new Error('Loại báo cáo trong file khác tab đang chọn.');
  const currentSheet = scope === 'current' && (category === 'repairs' || category === 'maintenance') && book.Sheets['Xe hiện tại'];
  const sheet = currentSheet || book.Sheets['Chi tiết'];
  const { data: dbRows, headers } = reportExcelData(category, dbRecords, scope);
  const fileHeaders = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 })[0] || [];
  if (!fileHeaders.includes('Mã xe') || !fileHeaders.includes('Tên xe / MMTB') || !fileHeaders.includes('Trạng thái hiện tại')) throw new Error('Sheet dữ liệu thiếu cột báo cáo bắt buộc.');
  const fileRows = worksheetRows(sheet).map(row => row.values);
  const warnings: string[] = [];
  if (metadata['Kỳ'] !== `${report.startDate} → ${report.endDate}`) warnings.push('Kỳ trong file khác kỳ DB đang chọn.');
  if (!metadata['Mã KLH']) warnings.push('File cũ chưa ghi mã phạm vi KLH; cần kiểm tra phạm vi trước khi kết luận.');
  else if (metadata['Mã KLH'] !== context.complexCode) warnings.push('Phạm vi KLH trong file khác phạm vi DB đang chọn.');
  if (currentSheet) warnings.push('Đang đối chiếu sheet Xe hiện tại của file gồm hai phần.');
  const fileScope = metadata['Chế độ'] === 'all' ? currentSheet || category === 'vehicles' || category === 'inspections' ? 'current' : 'period' : metadata['Chế độ'];
  if (fileScope !== scope) warnings.push('Chế độ dữ liệu trong file khác hoặc chưa xác định so với DB đang chọn.');
  if (String(metadata['Bộ lọc'] || '') !== (context.filters || '')) warnings.push('Bộ lọc trong file khác bộ lọc DB đang chọn.');
  if (category === 'inspections' && String(metadata['Phạm vi kiểm định'] || '') !== (context.inspectionScope || '')) warnings.push('Phạm vi kiểm định trong file khác DB đang chọn.');
  if (fileHeaders.some(field => !headers.includes(String(field)))) warnings.push('Cột bổ sung được giữ để xem; chỉ đối chiếu các trường thuộc loại báo cáo này.');
  const dbMetadata = { 'Báo cáo': REPORT_LABELS[category], 'Kỳ': `${report.startDate} → ${report.endDate}`, 'Mã KLH': context.complexCode, 'Chế độ': scope, 'Ngày lấy dữ liệu': report.generatedAt, 'Bộ lọc': context.filters || '', 'Phạm vi kiểm định': context.inspectionScope || '' };
  return { filename: file.name, metadata, dbMetadata, warnings, fileRows, dbRows, rows: compareReportRows(fileRows, dbRows, category, scope, headers) };
}

export function comparisonWorkbook(comparison: ReportComparison, rows = comparison.rows) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(rows.map(row => ({ 'Mã xe': row.key, 'Kết quả': COMPARISON_STATES[row.state], 'Chi tiết': row.message, 'Trường khác': row.changes.map(change => change.field).join('; '), 'Giá trị trong file': row.changes.map(change => `${change.field}: ${change.file}`).join('\n'), 'Giá trị trong DB': row.changes.map(change => `${change.field}: ${change.db}`).join('\n') })), { header: ['Mã xe', 'Kết quả', 'Chi tiết', 'Trường khác', 'Giá trị trong file', 'Giá trị trong DB'] }), 'Kết quả');
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(comparison.fileRows), 'File tải lên');
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(comparison.dbRows), 'DB đối chiếu');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['File', comparison.filename], ...Object.entries(comparison.metadata), ...Object.entries(comparison.dbMetadata).map(([key, value]) => [`DB: ${key}`, value]), ...comparison.warnings.map(w => ['Lưu ý', w]), ['Ghi DB', 'Không ghi dữ liệu từ file vào DB.']]), 'Thông tin');
  return book;
}
