import type { Workbook as ExcelWorkbook } from 'exceljs';

export interface ImportField { key: string; label: string; aliases?: string[] }
export interface ImportReviewRow {
  line: number; sheet?: string; source?: string; columns?: Record<string, number>; values: Record<string, unknown>; errors: string[]; warnings?: string[];
  fieldErrors?: Record<string, string[]>; result?: string;
}
const fold = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function importFieldErrors(row: ImportReviewRow, field: ImportField): string[] {
  if (row.fieldErrors) return row.fieldErrors[field.key] || [];
  const labels = [field.label, ...(field.aliases || [])].map(fold).filter(label => label.length >= 4);
  return row.errors.filter(message => labels.some(label => (' ' + fold(message.split(/gợi ý:/iu)[0].split(':')[0]) + ' ').includes(' ' + label + ' ')));
}
export function importSuggestion(message: string): string {
  const supplied = /gợi ý\s*:\s*(.+)/iu.exec(message);
  if (supplied) return supplied[1].trim();
  const text = fold(message);
  if (text.includes('bat buoc dd mm yyyy')) return 'Nhập đủ ngày/tháng/năm, ví dụ 12/02/2026. Chỉ dùng dấu /; ngày và tháng đủ 2 chữ số.';
  if (/trung|da ton tai/.test(text)) return 'Đối chiếu các dòng và hồ sơ đã có; giữ đúng mã định danh của hồ sơ.';
  if (/ngay|thoi gian|gio bat dau|gio ket thuc/.test(text)) return 'Kiểm tra ngày theo dd/mm/yyyy, giờ theo HH:mm và khoảng thời gian được phép.';
  if (/danh muc|khop|khong tim thay|khong ton tai|tham chieu/.test(text)) return 'Dùng mã/tên đang hoạt động trong danh mục đúng đơn vị. Nếu trùng tên, dùng mã.';
  if (/so khong am|khoi luong|dinh muc|nam san xuat|so nam/.test(text)) return 'Nhập số hợp lệ trong khoảng được yêu cầu; kiểm tra dấu thập phân và đơn vị tính.';
  if (/quyen|pham vi|menu/.test(text)) return 'Kiểm tra đơn vị và quyền nhập được cấp cho tài khoản.';
  if (/thieu|bat buoc|nhap|dien/.test(text)) return 'Điền đủ các ô được nêu, sửa trong tệp gốc rồi kiểm tra lại.';
  return 'Đối chiếu nội dung lỗi, sửa tệp gốc rồi tải lên kiểm tra lại.';
}
export function importReviewFields(rows: ImportReviewRow[]): ImportField[] {
  return [...new Set(rows.flatMap(row => Object.keys(row.values)))].map(key => ({ key, label: key }));
}
export interface ImportReviewSource { file: File; sheet?: string; completeWorkbook?: (book: ExcelWorkbook) => void | Promise<void> }
export async function copyImportReferenceSheets(book: ExcelWorkbook, source: ArrayBuffer | ExcelWorkbook, names: string[]) {
  const { Workbook } = await import('exceljs');
  const template = source instanceof ArrayBuffer ? new Workbook() : source;
  if (source instanceof ArrayBuffer) await template.xlsx.load(source);
  for (const name of names) {
    const original = template.getWorksheet(name);
    if (!original || book.getWorksheet(name)) continue;
    const sheet = book.addWorksheet(name, { state: original.state, views: [{ state: 'frozen', ySplit: 1 }] });
    for (let column = 1; column <= original.columnCount; column++) {
      sheet.getColumn(column).width = original.getColumn(column).width || 24;
    }
    original.eachRow((row, index) => {
      row.eachCell((cell, col) => {
        const target = sheet.getCell(index, col);
        target.value = cell.value;
        target.style = cell.style;
      });
    });
  }
}
const reviewMarker = '[Fleet: kiểm tra nhập]';
const styleSheetName = '_FleetImportCells';

export async function importReviewWorkbook(rows: ImportReviewRow[], fields: ImportField[], source?: ImportReviewSource) {
  const { Workbook } = await import('exceljs');
  const book = new Workbook();
  if (source) {
    let bytes = await source.file.arrayBuffer();
    if (/\.xls$/i.test(source.file.name)) {
      const XLSX = await import('xlsx');
      bytes = XLSX.write(XLSX.read(bytes, { type: 'array', cellStyles: true }), { type: 'array', bookType: 'xlsx', cellStyles: true });
    }
    await book.xlsx.load(bytes);
  } else {
    const sheet = book.addWorksheet('Kết quả kiểm tra', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = [{ header: 'STT', width: 8 }, ...fields.map(field => ({ header: field.label, width: 25 }))];
    for (const row of rows) { sheet.getCell(row.line, 1).value = row.line - 1; fields.forEach((field, index) => {
      const value = row.values[field.key];
      sheet.getCell(row.line, index + 2).value = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : value as string | number | boolean;
    }); }
    sheet.getRow(1).eachCell(cell => { cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF065F46' } }; });
  }
  // Restore only marks created by us; retain the source workbook's colors and notes.
  const previous = book.getWorksheet(styleSheetName);
  if (previous?.getCell('A1').value === reviewMarker) {
    previous.eachRow((row, index) => {
      if (index === 1) return;
      const sheet = book.getWorksheet(String(row.getCell(1).value));
      if (!sheet) return;
      const cell = sheet.getCell(String(row.getCell(2).value));
      const saved = JSON.parse(String(row.getCell(3).value));
      cell.style = saved.style; cell.note = saved.note;
    });
    book.removeWorksheet(previous.id);
  }
  let marks: ReturnType<typeof book.addWorksheet> | undefined;
  const marked = new Set<string>();
  const sheets = book.worksheets.filter(sheet => sheet.name !== styleSheetName);
  for (const row of rows) {
    const sheet = book.getWorksheet(row.sheet || source?.sheet || '') || sheets[0];
    if (!sheet) continue;
    const appliedErrors = new Set<string>();
    const markCell = (column: number, errors: string[]) => {
      errors.forEach(message => appliedErrors.add(message));
      const cell = sheet.getCell(row.line, column).master;
      const id = sheet.name + ':' + cell.address;
      if (!marks) {
        if (book.getWorksheet(styleSheetName)) throw new Error('Tệp có sheet trùng tên nội bộ kiểm tra. Đổi tên sheet ' + styleSheetName + ' trước khi tải lại.');
        marks = book.addWorksheet(styleSheetName, { state: 'veryHidden' }); marks.getCell('A1').value = reviewMarker;
      }
      if (!marked.has(id)) {
        marks.addRow([sheet.name, cell.address, JSON.stringify({ style: cell.style, note: cell.note })]); marked.add(id);
      }
      const prior = typeof cell.note === 'string' ? cell.note : cell.note?.texts?.map(text => text.text).join('') || '';
      const note = errors.map(message => message + '\nGợi ý: ' + importSuggestion(message)).join('\n\n');
      cell.note = prior.includes(reviewMarker) ? prior + '\n' + note : [prior, reviewMarker + '\n' + note].filter(Boolean).join('\n\n');
      cell.style = { ...cell.style, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFCA5A5' } } };
    };
    fields.forEach((field, fieldIndex) => {
      const errors = importFieldErrors(row, field);
      if (!errors.length) return;
      let columns = row.columns?.[field.key] ? [row.columns[field.key]] : [];
      if (!columns.length && source) {
        const names = [field.label, ...(field.aliases || [])].map(fold);
        for (let r = 1; r <= Math.min(20, row.line - 1, sheet.rowCount); r++) {
          sheet.getRow(r).eachCell((cell, column) => {
            if (names.includes(fold(cell.text.replace(/\s*\(\*\)\s*/g, '')))) columns.push(column);
          });
        }
      }
      if (!source) columns = [fieldIndex + 2];
      for (const column of [...new Set(columns)]) markCell(column, errors);
    });
    const unmarked = [...new Set([...row.errors, ...Object.values(row.fieldErrors || {}).flat()])].filter(message => !appliedErrors.has(message));
    if (unmarked.length) markCell(1, unmarked);
  }
  await source?.completeWorkbook?.(book);
  return book;
}
export async function downloadImportReview(rows: ImportReviewRow[], fields: ImportField[], filename: string, sources?: ImportReviewSource[]) {
  const save = (bytes: BlobPart, name: string, type: string) => {
    const url = URL.createObjectURL(new Blob([bytes], { type }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = name; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  if (sources && sources.length > 1) {
    const { default: JSZip } = await import('jszip'); const zip = new JSZip();
    for (const [index, source] of sources.entries()) {
      const subset = rows.filter(row => row.source === source.file.name);
      const book = await importReviewWorkbook(subset, fields, source);
      zip.file(String(index + 1) + '_' + source.file.name.replace(/\.(xlsm?|xlsx)$/i, '.xlsx'), await book.xlsx.writeBuffer());
    }
    save(await zip.generateAsync({ type: 'arraybuffer' }), filename.replace(/\.xlsx$/i, '.zip'), 'application/zip');
  } else {
    const book = await importReviewWorkbook(rows, fields, sources?.[0]);
    save(await book.xlsx.writeBuffer(), filename, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  }
}
