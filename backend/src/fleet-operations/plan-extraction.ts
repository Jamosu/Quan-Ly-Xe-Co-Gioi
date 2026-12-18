import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { mkdir, writeFile } from 'fs/promises';
import { basename, extname, join, resolve } from 'path';
import * as XLSX from 'xlsx';

export const privateDocumentRoot = () => resolve(process.cwd(), 'var', 'fleet-documents');
export function privateDocumentPath(key: string) {
  if (!/^[0-9a-f-]{36}\.(xlsx|xls|csv|png|jpg|jpeg|pdf)$/i.test(key) || basename(key) !== key) throw new BadRequestException('Tệp không hợp lệ.');
  return join(privateDocumentRoot(), key);
}
export async function storePlanDocument(file: Pick<Express.Multer.File, 'buffer' | 'size' | 'originalname'>) {
  if (!file?.buffer?.length || file.size > 15 * 1024 * 1024 || !['.xlsx', '.xls', '.csv', '.png', '.jpg', '.jpeg', '.pdf'].includes(extname(file.originalname).toLowerCase())) throw new BadRequestException('Chọn Excel/CSV/PDF/ảnh không quá 15 MB.');
  const key = `${randomUUID()}${extname(file.originalname).toLowerCase()}`;
  await mkdir(privateDocumentRoot(), { recursive: true });
  await writeFile(privateDocumentPath(key), file.buffer, { flag: 'wx' });
  // Multer reads multipart filenames as Latin-1, while browsers send UTF-8.
  const name = file.originalname;
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  const filename = [...name].every(char => char.charCodeAt(0) <= 255) && !decoded.includes('\uFFFD') ? decoded : name;
  return { key, name: basename(filename).slice(0, 255) };
}
const normalized = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/[^a-z0-9]/gi, '').toLowerCase();
export function planDate(value: unknown, date1904 = false): string {
  if (typeof value === 'number') {
    const date = XLSX.SSF.parse_date_code(value, { date1904 });
    return date ? planDate(`${date.d}/${date.m}/${date.y}`) : '';
  }
  const text = String(value ?? '').trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  const local = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(text);
  if (!match && !local) return '';
  const [year, month, day] = match ? [+match[1], +match[2], +match[3]] : [+local![3], +local![2], +local![1]];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : '';
}
export function inspectPlanWorkbook(file?: Pick<Express.Multer.File, 'buffer' | 'size' | 'originalname'>) {
  if (!file?.buffer?.length || file.size > 15 * 1024 * 1024 || extname(file.originalname).toLowerCase() !== '.xlsx') {
    throw new BadRequestException('Chọn tệp Excel .xlsx không quá 15 MB.');
  }
  let workbook: XLSX.WorkBook & { files?: Record<string, unknown> };
  try {
    workbook = XLSX.read(file.buffer, { type: 'buffer', bookFiles: true, cellDates: false, sheetRows: 5001 });
    if (!workbook.files?.['xl/workbook.xml'] && !workbook.files?.['xl\\workbook.xml']) throw new Error();
  } catch {
    throw new BadRequestException('Tệp không phải bảng tính .xlsx hợp lệ.');
  }
  const items: Record<string, unknown>[] = [];
  let tableCount = 0;
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name];
    if (!sheet['!ref']) continue;
    const range = XLSX.utils.decode_range(sheet['!ref']);
    const full = XLSX.utils.decode_range(sheet['!fullref'] || sheet['!ref']);
    if (full.e.r - full.s.r > 5000 || full.e.c - full.s.c > 100) throw new BadRequestException('Bảng tính quá rộng hoặc dài. Hãy chép riêng bảng kế hoạch sang tệp mẫu.');
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true, range });
    const headerIndex = rows.findIndex(row => {
      const values = row.map(normalized);
      return ['stt', 'hangmuccongviec', 'vitri', 'dvt', 'khoiluong', 'thoigianbatdau', 'thoigianhoanthanh', 'ghichudiengiai'].every(field => values.includes(field));
    });
    if (headerIndex < 0) continue;
    tableCount++;
    const header = rows[headerIndex].map(normalized);
    const index = (field: string) => header.indexOf(field);
    for (const [offset, row] of rows.slice(headerIndex + 1).entries()) {
      const value = (field: string) => row[index(field)];
      const asText = (field: string) => String(value(field) ?? '').trim();
      const serial = asText('stt');
      const title = asText('hangmuccongviec');
      const taskFields = ['vitri', 'dvt', 'khoiluong', 'thoigianbatdau', 'thoigianhoanthanh', 'ghichudiengiai'];
      if (normalized(serial).startsWith('tong')) continue;
      if (!serial && !taskFields.some(asText)) {
        if (!title || header.includes('hinhanh')) continue;
      }
      // The original BM 01 uses numeric STT for detail lines and has a signature block.
      if (header.includes('hinhanh') && !/^\d+$/.test(serial) && !asText('dvt') && !asText('khoiluong')) continue;
      const date = (field: string) => planDate(value(field), !!workbook.Workbook?.WBProps?.date1904) || asText(field);
      const quantity = asText('khoiluong').replace(',', '.');
      const number = /^-?\d+(?:\.\d+)?$/.test(quantity) ? Number(quantity) : null;
      items.push({ key: randomUUID(), title, jobId: '', workLocation: asText('vitri'), outputUnit: asText('dvt'),
        sourceRow: range.s.r + headerIndex + offset + 2, ...(number === null && quantity ? { quantityInput: asText('khoiluong') } : {}),
        targetQuantity: number != null && Number.isFinite(number) ? number : null, startDate: date('thoigianbatdau'),
        expectedEndDate: date('thoigianhoanthanh'), notes: asText('ghichudiengiai') });
      if (items.length > 200) throw new BadRequestException('Kế hoạch vượt 200 hạng mục. Hãy chia tệp.');
    }
  }
  if (tableCount !== 1) throw new BadRequestException('Tệp phải có đúng một bảng với đủ 8 cột theo mẫu.');
  if (!items.length) throw new BadRequestException('Bảng chưa có hạng mục công việc.');
  return { items };
}
