import { BCN_SOURCE_FIELDS, DispatchSheetImportService, SHEET_FIELDS, SheetReportRow } from '../work-orders/dispatch-sheet-import.service';
import { BadRequestException, ForbiddenException, HttpException, Injectable, NotFoundException, OnModuleDestroy, Optional } from '@nestjs/common';
import { Role } from '@prisma/client';
import { createReadStream, createWriteStream, mkdirSync } from 'fs';
import { stat, unlink } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { PassThrough, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import * as ExcelJS from 'exceljs';
import { OperationalActor } from '../common/utils/operational-access';
import { fleetReportRange } from './fleet-report.service';
import { DispatchExportDto } from './dto/dispatch-export.dto';
import { COMPACT_REPORT_FIELDS, compactReportValues } from './dispatch-compact-report';

const layout = require('./dispatch-report-layout.json');
export const MAX_EXPORT_BYTES = 10_000_000_000;
export const DISPATCH_UNIT_SHEETS = ['CGTC AD', 'CGLD LP', 'CGLD DP & LP', 'CAT DP', 'XDCB', 'LP1', 'LP3', 'CGTC LP', 'CGTC DP', 'DP1', 'DP2', 'DP3', 'GIAO NHẬN', 'ĐIỆN NƯỚC', 'IDME'];
const SOURCES = { delivery: 'Giao nhận vận chuyển', internal: 'Vận chuyển nội bộ', production: 'Điều xe sản xuất' };
const TTL = 30 * 60_000;
const comparisonFields = [
  ['actualOutput', 'Khối lượng'], ['outputUnit', 'ĐVT'], ['meterStart', 'Đồng hồ đầu'], ['meterEnd', 'Đồng hồ cuối'],
  ['actualHours', 'Giờ làm việc'], ['idleHours', 'Giờ nghỉ'], ['fuelRate', 'Định mức nhiên liệu'],
  ['standardFuel', 'Tiêu hao định mức (l)'], ['receivedFuel', 'Thực nhận (l)'], ['notes', 'Ghi chú'],
] as const;
const comparisonHeaders = ['Mã lệnh', 'Trạng thái lệnh', 'Trạng thái báo cáo', 'Từ giờ dự kiến', 'Đến giờ dự kiến', 'Thiết bị gắn kéo', ...['Dự kiến', 'Tài xế nhập', 'Quản lý nhập'].flatMap(label => [
  ...comparisonFields.map(([, field]) => `${label} · ${field}`), `${label} · Người nhập`, `${label} · Thời điểm`, `${label} · Trạng thái`, `${label} · Tiêu hao báo cáo (l)`, `${label} · Lý do`,
]), 'Người xác nhận', 'Thời điểm xác nhận', ...BCN_SOURCE_FIELDS.map(field => `Nguồn BCN · ${field.label}`)];
type State = 'PREPARING' | 'READY' | 'DOWNLOADING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
interface ExportJob { id: string; ownerId: number; tokenHash: Buffer; filename: string; path: string; state: State; bytes: number; size: number; rows: number; expires: number; error?: string; sourceConnected?: boolean; abort: AbortController }

export function exportSizeLimiter(onBytes: (bytes: number) => void, maxBytes = MAX_EXPORT_BYTES) {
  let bytes = 0;
  return new Transform({ transform(chunk, _encoding, next) {
    bytes += chunk.length;
    if (bytes > maxBytes) return next(new Error('File vượt giới hạn 10 GB.'));
    onBytes(bytes); next(null, chunk);
  } });
}

export async function writeDispatchWorkbook(path: string, filter: DispatchExportDto, onBytes: (bytes: number) => void, signal?: AbortSignal, records: SheetReportRow[] = [], availableUnits: string[] = []) {
  const output = new PassThrough();
  const done = pipeline(output, exportSizeLimiter(onBytes), createWriteStream(path), { signal });
  void done.catch(() => undefined);
  const book = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: output, useStyles: true, useSharedStrings: false, zip: { forceZip64: true } });
  book.creator = 'THACO AGRI';
  const diary = filter.format === 'diary';
  book.subject = diary ? 'Toàn bộ nhật ký đã xác nhận theo đơn vị, năm và tháng' : filter.scope === 'all' ? filter.fromDate ? `Toàn bộ · ${filter.fromDate} – ${filter.toDate}` : `Toàn bộ năm ${filter.year}` : `Trang ${filter.page} · ${filter.fromDate} – ${filter.toDate}`;
  book.description = 'Cấu trúc CGTC AD; chỉ xuất dữ liệu từ database dùng chung, giữ nguồn và người nhập.';
  const compact = filter.source === 'production' && !diary && filter.format !== 'full';
  const names = records.length ? [...new Set(records.map(row => row.unitName))] : diary ? ['Nhật ký'] : filter.source === 'production' ? filter.unit === 'ALL' || !filter.unit ? availableUnits.length ? availableUnits : [SOURCES.production] : [filter.unit] : [SOURCES[filter.source]];
  const groups = diary && records.length
    ? [...new Map(records.map(row => [row.managementUnitId, { name: row.unitName, unitId: row.managementUnitId }])).values()]
    : names.map(name => ({ name, unitId: records.find(row => row.unitName === name)?.managementUnitId }));
  const usedNames = new Set<string>();
  try {
    for (const { name, unitId } of groups) {
      if (signal?.aborted) throw new Error('Đã hủy chuẩn bị file.');
      const cleanName = name.replace(/[\\/*?:\[\]]/g, '-').replace(/^'+|'+$/g, '') || 'Đơn vị';
      let sheetName = records.length ? `${cleanName.slice(0, 23)}-${unitId}` : cleanName.slice(0, 31);
      let duplicate = 1;
      while (usedNames.has(sheetName.toLocaleLowerCase())) sheetName = `${cleanName.slice(0, 23)}-${++duplicate}`;
      usedNames.add(sheetName.toLocaleLowerCase());
      const sheet = book.addWorksheet(sheetName, { views: [{ state: 'frozen', xSplit: Number(layout.pane?.xSplit || 0), ySplit: Number(layout.pane?.ySplit || 5) }], pageSetup: { orientation: layout.pageSetup?.orientation || 'landscape', paperSize: Number(layout.pageSetup?.paperSize || 9), fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: layout.margins } });
      if (compact) {
        for (const header of layout.headers) sheet.getRow(header.number).height = header.height;
        const style = layout.styles[layout.headers[1].cells.find(cell => cell.address === 'C2').styleId];
        for (let column = 1; column <= 23; column++) {
          sheet.getColumn(column).width = column === 1 ? 7.57 : column === 2 ? 14.86 : column === 23 ? 30 : 20;
          for (let row = 2; row <= 5; row++) sheet.getCell(row, column).style = structuredClone(style);
          sheet.getCell(5, column).value = column;
        }
        const header = (top: number, left: number, bottom: number, right: number, label: string) => {
          if (top !== bottom || left !== right) sheet.mergeCells(top, left, bottom, right);
          sheet.getCell(top, left).value = label;
        };
        header(2, 1, 4, 1, 'STT');
        COMPACT_REPORT_FIELDS.slice(0, 9).forEach(([, label], index) => header(2, index + 2, 4, index + 2, label));
        header(2, 11, 3, 12, 'Chỉ số đồng hồ giờ/km');
        header(2, 13, 4, 13, COMPACT_REPORT_FIELDS[11][1]);
        header(2, 14, 2, 19, 'Năng suất hoạt động');
        COMPACT_REPORT_FIELDS.slice(12, 18).forEach(([, label], index) => header(3, index + 14, 4, index + 14, label));
        header(2, 20, 2, 22, 'Quản trị nhiên liệu');
        header(3, 20, 3, 21, 'Định mức nhiên liệu tiêu hao (l)');
        header(3, 22, 4, 22, COMPACT_REPORT_FIELDS[20][1]);
        header(2, 23, 4, 23, COMPACT_REPORT_FIELDS[21][1]);
        [9, 10, 18, 19].forEach(index => header(4, index + 2, 4, index + 2, COMPACT_REPORT_FIELDS[index][1]));
      } else {
        for (const col of layout.columns) for (let index = col.min; index <= Math.min(col.max, 20); index++) sheet.getColumn(index).width = col.width;
        for (const header of layout.headers) {
          const row = sheet.getRow(header.number); row.height = header.height;
          for (const cell of header.cells) {
            sheet.getCell(cell.address).value = cell.value;
          }
        }
        for (const merge of layout.merges) if (!diary || !/^[A-Z]+1:[A-Z]+1$/.test(merge)) sheet.mergeCells(merge);
        for (const header of layout.headers) for (const cell of header.cells) sheet.getCell(cell.address).style = structuredClone(layout.styles[cell.styleId]);
        if (!diary) {
          sheet.getColumn(21).width = 22;
          sheet.mergeCells('U2:U4'); sheet.getCell('U2').value = 'User nhập';
          sheet.getCell('U2').style = sheet.getCell('T2').style;
          sheet.getCell('U5').value = 21; sheet.getCell('U5').style = sheet.getCell('T5').style;
          (filter.source === 'production' ? comparisonHeaders : []).forEach((label, index) => {
            const column = index + 22;
            sheet.getColumn(column).width = 24;
            sheet.mergeCells(2, column, 4, column);
            sheet.getCell(2, column).value = label; sheet.getCell(2, column).style = sheet.getCell('U2').style;
            sheet.getCell(5, column).value = column; sheet.getCell(5, column).style = sheet.getCell('U5').style;
          });
        }
      }
      if (diary) {
        sheet.mergeCells('A1:T1'); sheet.getCell('A1').value = `NHẬT KÝ ĐÃ XÁC NHẬN · ${name}`;
        sheet.getCell('A1').font = { name: 'Calibri', size: 12, bold: true, color: { argb: 'FF006B4E' } };
        sheet.getRow(1).height = 32; sheet.getCell('A1').alignment = { vertical: 'middle', wrapText: true };
        sheet.getRow(3).height = 60;
      }
      const sheetRecords = records.filter(row => diary ? row.managementUnitId === unitId : row.unitName === name);
      if (diary) sheetRecords.sort((a, b) => String(a.values.workDate).localeCompare(String(b.values.workDate)) || (a.firstEnteredAt ?? '').localeCompare(b.firstEnteredAt ?? '') || a.id.localeCompare(b.id, 'en', { numeric: true }));
      let rowNumber = 5;
      const heading = (label: string, year = false) => {
        if (++rowNumber > 1_048_576) throw new BadRequestException('Một đơn vị vượt giới hạn số dòng của sheet Excel; không thể tải thiếu nhật ký.');
        const row = sheet.addRow([label]);
        sheet.mergeCells(row.number, 1, row.number, 20); row.height = 25;
        row.getCell(1).font = { name: 'Calibri', size: 11, bold: true, color: { argb: year ? 'FFFFFFFF' : 'FF006B4E' } };
        row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: year ? 'FF006B4E' : 'FFE2EFDA' } };
        row.getCell(1).alignment = { vertical: 'middle', indent: year ? 0 : 1 }; row.commit();
      };
      if (diary && !sheetRecords.length) heading('Chưa có nhật ký đã xác nhận trong phạm vi được cấp.');
      let index = 0;
      let year = '', month = '';
      for (const record of sheetRecords) {
        if (signal?.aborted) throw new Error('Đã hủy chuẩn bị file.');
        if (diary) {
          const date = String(record.values.workDate);
          if (year !== date.slice(0, 4)) { year = date.slice(0, 4); heading(`NĂM ${year}`, true); }
          if (month !== date.slice(0, 7)) { month = date.slice(0, 7); heading(`THÁNG ${date.slice(5, 7)}/${year}`); }
          if (++rowNumber > 1_048_576) throw new BadRequestException('Một đơn vị vượt giới hạn số dòng của sheet Excel; không thể tải thiếu nhật ký.');
        }
        const comparison = record.comparison;
        const compareValues = [comparison?.planned, comparison?.driver, comparison?.manager].flatMap(entry => [
          ...comparisonFields.map(([key]) => entry?.values[key] ?? null), entry?.enteredBy ?? null, entry?.enteredAt ?? null, entry?.status ?? null, entry?.fuelLiters ?? null, entry?.reason ?? null,
        ]);
        const values = compact ? compactReportValues(record) : record.values;
        const fields = compact ? COMPACT_REPORT_FIELDS.map(([key]) => key) : SHEET_FIELDS;
        index++;
        const cells = [diary ? index : record.sequence ?? index, ...fields.map(field => field === 'workDate' && values.workDate ? new Date(`${values.workDate}T00:00:00Z`) : values[field])];
        if (!compact && !diary) cells.push(`${record.enteredBy} · ${record.source}`, ...(filter.source === 'production' ? [record.orderCode ?? null, record.status ?? null, record.reportStatus ?? null, comparison?.startAt ?? null, comparison?.endAt ?? null, comparison?.implementName ?? record.fleetDiary?.implementName ?? null, ...compareValues, comparison?.reviewedBy ?? record.fleetDiary?.approvedBy ?? null, comparison?.reviewedAt ?? record.fleetDiary?.approvedAt ?? null, ...BCN_SOURCE_FIELDS.map(field => record.importSource?.format === 'BCN23' ? record.importSource.values[field.index] ?? null : null)] : []));
        const row = sheet.addRow(cells);
        if (record.firstEnteredAt) row.getCell(1).note = `Nhập lần đầu: ${record.firstEnteredAt}\n${record.id}`;
        if (diary) { row.getCell(1).note = `${record.id}\nNgười nhập: ${record.enteredBy}\nXác nhận: ${record.fleetDiary?.approvedBy ?? ''} · ${record.fleetDiary?.approvedAt ?? ''}`; row.height = 30; row.font = { name: 'Calibri', size: 11 }; }
        if (compact && values.actualOutput !== null && values.actualOutput !== undefined) row.getCell(17).note = comparison ? comparison.reviewedAt ? 'Đã xác nhận' : 'Chưa xác nhận' : record.source;
        row.getCell(2).numFmt = 'dd/mm/yyyy'; row.alignment = { vertical: 'middle', wrapText: true }; row.commit();
      }
      sheet.commit();
    }
    await Promise.all([book.commit(), done]);
  } catch (error) {
    output.destroy(error as Error); await done.catch(() => undefined); throw error;
  }
}

@Injectable()
export class DispatchExportService implements OnModuleDestroy {
  private readonly jobs = new Map<string, ExportJob>();
  private readonly directory = join(tmpdir(), 'thaco-dispatch-report-exports');
  private readonly timer = setInterval(() => { void this.cleanup(); }, 60_000).unref();
  constructor(@Optional() private readonly sheets?: DispatchSheetImportService) { mkdirSync(this.directory, { recursive: true }); }

  create(filter: DispatchExportDto, actor: OperationalActor) {
    if (actor.role === Role.DRIVER) throw new ForbiddenException('Tài xế không có quyền tải báo cáo tổng hợp.');
    if (!SOURCES[filter.source] || !['all', 'page'].includes(filter.scope)) throw new BadRequestException('Nguồn hoặc phạm vi tải không hợp lệ.');
    if (filter.format !== undefined && !['compact', 'full', 'diary'].includes(filter.format)) throw new BadRequestException('Nội dung Excel không hợp lệ.');
    const diary = filter.format === 'diary';
    if (diary && (filter.source !== 'production' || filter.scope !== 'all')) throw new BadRequestException('Nhật ký đã xác nhận chỉ tải toàn bộ từ nguồn sản xuất.');
    if (filter.unit && filter.unit !== 'ALL' && (!this.sheets && !DISPATCH_UNIT_SHEETS.includes(filter.unit) || /[\\/]/.test(filter.unit))) throw new BadRequestException('Sheet đơn vị không hợp lệ.');
    if (!diary && (filter.scope === 'page' || filter.fromDate !== undefined || filter.toDate !== undefined)) fleetReportRange('custom', '', filter.fromDate, filter.toDate);
    else if (filter.scope === 'all' && !diary) {
      if (!Number.isInteger(filter.year) || filter.year < 1900 || filter.year > 2100) throw new BadRequestException('Chọn năm trước khi tải toàn bộ.');
    }
    const active = [...this.jobs.values()].filter(job => ['PREPARING', 'READY', 'DOWNLOADING'].includes(job.state) && job.expires > Date.now());
    if (this.jobs.size >= 200 || active.length >= 8 || active.filter(job => job.ownerId === actor.id).length >= 2) throw new HttpException('Đang có file được xử lý. Vui lòng chờ hoặc hủy file trước.', 429);
    const id = randomUUID(), token = randomBytes(32).toString('hex');
    const period = filter.fromDate ? `${filter.fromDate}_${filter.toDate}${filter.scope === 'page' ? `_trang-${filter.page}` : ''}` : String(filter.year);
    const formatName = filter.source === 'production' ? filter.format === 'full' ? '_day-du-80-cot' : '_23-cot' : '';
    const job: ExportJob = { id, ownerId: actor.id, tokenHash: createHash('sha256').update(token).digest(), filename: diary ? 'Nhat-ky-da-xac-nhan_toan-bo_don-vi_nam-thang.xlsx' : `Lenh-dieu-xe_${filter.source}_${period}${formatName}.xlsx`, path: join(this.directory, `${id}.xlsx`), state: 'PREPARING', bytes: 0, size: 0, rows: 0, expires: Date.now() + TTL, abort: new AbortController() };
    this.jobs.set(id, job);
    const prepare = async () => {
      const data = this.sheets ? diary ? await this.sheets.confirmedDiaries(actor) : await this.sheets.report(filter, actor) : { rows: [], total: 0, sourceConnected: false };
      job.rows = data.rows.length; job.sourceConnected = data.sourceConnected;
      await writeDispatchWorkbook(job.path, filter, bytes => { job.bytes = bytes; job.expires = Date.now() + TTL; }, job.abort.signal, data.rows, 'availableUnits' in data ? data.availableUnits : []);
    };
    void prepare().then(async () => {
      if (job.state === 'CANCELLED') return;
      job.size = (await stat(job.path)).size; job.bytes = 0; job.state = 'READY';
    }).catch(async () => {
      if (job.state !== 'CANCELLED') { job.state = 'FAILED'; job.error = 'Không tạo được file Excel. Vui lòng thử lại.'; }
      await unlink(job.path).catch(() => undefined);
    });
    return { ...this.snapshot(job), downloadToken: token };
  }

  private owned(id: string, actor: OperationalActor) {
    const job = this.jobs.get(id);
    if (!job || job.expires < Date.now() || job.ownerId !== actor.id) throw new NotFoundException('Không tìm thấy phiên tải file.');
    return job;
  }
  private snapshot(job: ExportJob) { return { id: job.id, state: job.state, filename: job.filename, bytes: job.bytes, size: job.size, rows: job.rows, sourceConnected: job.sourceConnected ?? false, error: job.error }; }
  status(id: string, actor: OperationalActor) { return this.snapshot(this.owned(id, actor)); }
  async cancel(id: string, actor: OperationalActor) {
    const job = this.owned(id, actor); job.state = 'CANCELLED'; job.abort.abort();
    await unlink(job.path).catch(() => undefined); return this.snapshot(job);
  }
  download(id: string, token: string, response: import('express').Response) {
    const job = this.jobs.get(id);
    const hash = createHash('sha256').update(token || '').digest();
    if (!job || job.expires < Date.now() || !/^[a-f0-9]{64}$/.test(token || '') || !timingSafeEqual(job.tokenHash, hash)) throw new NotFoundException('Liên kết tải không hợp lệ hoặc đã hết hạn.');
    if (job.state !== 'READY') throw new BadRequestException('File chưa sẵn sàng hoặc liên kết đã được sử dụng.');
    job.state = 'DOWNLOADING';
    response.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    response.setHeader('Content-Disposition', `attachment; filename="${job.filename}"`);
    response.setHeader('Content-Length', job.size);
    response.setHeader('Cache-Control', 'private, no-store');
    const stream = createReadStream(job.path, { highWaterMark: 64 * 1024 });
    stream.on('data', chunk => { job.bytes += chunk.length; job.expires = Date.now() + TTL; });
    void pipeline(stream, response, { signal: job.abort.signal }).then(() => { job.state = 'COMPLETED'; }).catch(() => { if (job.state !== 'CANCELLED') { job.state = 'FAILED'; job.error = 'Tải file bị gián đoạn. Vui lòng tải lại.'; } }).finally(() => { void unlink(job.path).catch(() => undefined); });
  }
  private async cleanup() {
    for (const [id, job] of this.jobs) if (job.expires < Date.now()) {
      job.abort.abort(); this.jobs.delete(id); await unlink(job.path).catch(() => undefined);
    }
  }
  async onModuleDestroy() { clearInterval(this.timer); for (const job of this.jobs.values()) { job.abort.abort(); await unlink(job.path).catch(() => undefined); } this.jobs.clear(); }
}
