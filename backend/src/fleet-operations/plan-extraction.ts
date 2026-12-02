import { ocrPlanRows, OcrPlanWord } from './ocr-plan-table';
import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { mkdir, readFile, readdir, writeFile, unlink } from 'fs/promises';
import { basename, extname, join, resolve } from 'path';
import * as XLSX from 'xlsx';

const run = promisify(execFile);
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
export function proposedPlanItems(rows: unknown[][], date1904 = false) {
  const fields = { title: ['congviec', 'tencongviec', 'hangmuc', 'noidung', 'noidungcongviec', 'hangmuccongviec'], workLocation: ['diadiem', 'vitri', 'khuvuc', 'vitrilamviec'], targetQuantity: ['khoiluong', 'khoiluongkehoach', 'soluong', 'kehoach'], outputUnit: ['dvt', 'donvitinh'], startDate: ['ngaybatdau', 'tungay', 'thoigianbatdau'], expectedEndDate: ['ngayketthuc', 'denngay', 'thoigianhoanthanh'] };
  const headerIndex = rows.findIndex(row => row.some(cell => fields.title.includes(normalized(cell))));
  if (headerIndex < 0) return [];
  const header = rows[headerIndex].map(normalized);
  const serialIndex = header.indexOf('stt');
  return rows.slice(headerIndex + 1).filter(row => serialIndex < 0 || /^\d+$/.test(String(row[serialIndex] ?? '').trim())).map(row => {
    const item: Record<string, unknown> = { key: randomUUID(), jobId: '' };
    for (const [field, names] of Object.entries(fields)) {
      const value = row[header.findIndex(cell => names.includes(cell))];
      item[field] = (field === 'startDate' || field === 'expectedEndDate') ? planDate(value, date1904) : field === 'targetQuantity' ? value !== '' && value != null && Number.isFinite(Number(value)) ? Number(value) : null : String(value ?? '').trim();
    }
    return item;
  }).filter(row => row.title);
}
export async function extractPlan(key: string) {
  const path = privateDocumentPath(key), extension = extname(key).toLowerCase();
  if (['.xlsx', '.xls', '.csv'].includes(extension)) {
    const workbook = XLSX.read(await readFile(path), { type: 'buffer', cellDates: false });
    const items: Record<string, unknown>[] = [];
    let text = '';
    const warnings: string[] = [];
    for (const sheet of workbook.SheetNames.slice(0, 20)) {
      const data = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheet], { header: 1, defval: '', raw: true }).slice(0, 2000);
      const proposed = proposedPlanItems(data, !!workbook.Workbook?.WBProps?.date1904);
      items.push(...proposed);
      for (const item of proposed) {
        if (!item.startDate || !item.expectedEndDate) warnings.push(`${sheet} · ${item.title} · ${item.workLocation}: kiểm tra ngày bắt đầu/kết thúc trên file gốc.`);
      }
      const display = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[sheet], { header: 1, defval: '', raw: false }).slice(0, 2000);
      text += `\n${sheet}\n${display.map(row => row.join('\t')).join('\n')}`;
    }
    if (items.length > 200) throw new BadRequestException('Kế hoạch vượt 200 hạng mục. Chia file để không bỏ sót dữ liệu.');
    return { text: text.slice(0, 1000000), items, note: `Đã đọc ${items.length} hạng mục từ Excel/CSV, giữ giá trị số gốc, bỏ dòng tổng và ký tên. Kiểm tra trước khi tạo đợt.${warnings.length ? '\n' + warnings.join('\n') : ''}` };
  }
  const images: string[] = [], temporary: string[] = [];
  try {
    if (extension === '.pdf') {
      // shortcut: OCR tối đa 20 trang; tăng giới hạn hoặc dùng hàng đợi khi có kế hoạch dài hơn.
      const prefix = join(privateDocumentRoot(), `${key}-page`);
      await run(process.env.FLEET_PDFTOPPM || 'pdftoppm', ['-f', '1', '-l', '20', '-scale-to', '1800', '-png', path, prefix], { timeout: 120000, windowsHide: true, maxBuffer: 1024 * 1024 });
      const pages = (await readdir(privateDocumentRoot())).filter(name => name.startsWith(`${key}-page-`) && name.endsWith('.png')).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      images.push(...pages.map(name => join(privateDocumentRoot(), name))); temporary.push(...images);
    } else images.push(path);
    if (!images.length) throw new Error('Không đọc được trang ảnh trong tệp.');
    const items: Record<string, unknown>[] = [];
    const texts: string[] = [], languages = new Set<string>();
    for (const image of images) {
      const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', resolve(process.cwd(), 'scripts/ocr-fleet-plan.ps1'), '-ImagePath', image], { windowsHide: true, timeout: 45000, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8' });
      const result = JSON.parse(stdout.replace(/^\uFEFF/, '').trim()); texts.push(result.text); languages.add(result.language);
      items.push(...proposedPlanItems(ocrPlanRows((result.words || []) as OcrPlanWord[])));
    }
    if (items.length > 200) throw new BadRequestException('Kế hoạch vượt 200 hạng mục. Chia file để không bỏ sót dữ liệu.');
    return { text: texts.join('\n\n').slice(0, 1000000), items, note: `OCR ${[...languages].join(', ')}; tối đa 20 trang. Đã điền sẵn ${items.length} hạng mục theo bảng STT / Hạng mục công việc / Vị trí / ĐVT / Khối lượng. Kiểm tra dấu tiếng Việt, số và ngày trước khi tạo đợt; bổ sung thủ công nếu ảnh mờ hoặc ô nhiều dòng.` };
  } finally { await Promise.all(temporary.map(path => unlink(path).catch(() => {}))); }
}
