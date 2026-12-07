import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { Role, Unit } from '@prisma/client';
import { mkdtemp, readFile, rmdir, unlink } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { Readable, PassThrough, Writable } from 'stream';
import { pipeline } from 'stream/promises';
import * as ExcelJS from 'exceljs';
import { DispatchExportDto } from './dto/dispatch-export.dto';
import { DispatchExportService, exportSizeLimiter, MAX_EXPORT_BYTES, writeDispatchWorkbook } from './dispatch-export.service';
import { SheetReportRow } from '../work-orders/dispatch-sheet-import.service';
import { COMPACT_REPORT_FIELDS, compactReportValues } from './dispatch-compact-report';
import { PRODUCTION_REPORT_FIELDS, productionReportValues } from '../../../frontend/src/utils/dispatchOrderReport';

const layout = require('./dispatch-report-layout.json');
const actor = { id: 991, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
const filter = () => plainToInstance(DispatchExportDto, { source: 'production', scope: 'all', year: 2026, unit: 'CGTC AD', format: 'full' });

describe('Dispatch report streaming export', () => {
  it('uses current catalog units for an empty all-unit export and keeps long or duplicate sheet names valid', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dispatch-catalog-')), path = join(directory, 'empty.xlsx');
    const units = ['Đơn vị mới', 'Đơn vị / chưa báo cáo', 'Phạm vi có tên dài vượt giới hạn tên sheet Excel A', 'Phạm vi có tên dài vượt giới hạn tên sheet Excel B', 'ĐƠN VỊ MỚI'];
    try {
      await writeDispatchWorkbook(path, { ...filter(), unit: 'ALL' }, () => undefined, undefined, [], units);
      const book = new ExcelJS.Workbook(); await book.xlsx.readFile(path);
      expect(book.worksheets).toHaveLength(units.length);
      const names = book.worksheets.map(sheet => sheet.name);
      expect(names).toContain('Đơn vị mới');
      expect(names).not.toContain('CGTC AD');
      expect(new Set(names.map(name => name.toLocaleLowerCase())).size).toBe(units.length);
      expect(names.every(name => name.length <= 31 && !/[\\/*?:\[\]]/.test(name))).toBe(true);
    } finally { await unlink(path).catch(() => undefined); await rmdir(directory); }
  });
  it('exports the template 20 columns with one sheet per unit ID and separate year/month rows', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'confirmed-diaries-')), path = join(directory, 'diaries.xlsx');
    const make = (id: number, date: string, unitId = 186): SheetReportRow => ({ id: `FLEET-DIARY-${id}`, unitName: 'Cơ giới / DP', managementUnitId: unitId, enteredBy: 'Tài xế', source: 'Nhật ký đã duyệt', values: { workDate: date, equipmentCode: `XE-${id}`, actualOutput: 0, receivedFuel: 0 } as SheetReportRow['values'] });
    const request = plainToInstance(DispatchExportDto, { source: 'production', scope: 'all', unit: 'ALL', format: 'diary' });
    expect(validateSync(request)).toHaveLength(0);
    try {
      await writeDispatchWorkbook(path, request, () => undefined, undefined, [make(3, '2026-11-13'), make(1, '2025-12-31'), make(2, '2026-01-01'), make(4, '2026-11-13', 187)]);
      const book = new ExcelJS.Workbook(); await book.xlsx.readFile(path);
      expect(book.worksheets).toHaveLength(2);
      const sheet = book.worksheets[0];
      expect(sheet.columnCount).toBe(20);
      expect(sheet.getCell('C2').value).toBe('TÊN MMTB');
      expect(sheet.getCell('A6').value).toBe('NĂM 2025');
      expect(sheet.getCell('A7').value).toBe('THÁNG 12/2025');
      expect(sheet.getCell('A9').value).toBe('NĂM 2026');
      expect(sheet.getCell('A10').value).toBe('THÁNG 01/2026');
      expect(sheet.getCell('A12').value).toBe('THÁNG 11/2026');
      expect([8, 11, 13].map(row => sheet.getCell(row, 4).value)).toEqual(['XE-1', 'XE-2', 'XE-3']);
      expect(sheet.getCell('B8').value).toEqual(new Date('2025-12-31'));
      expect(sheet.getCell('N8').value).toBe(0); expect(sheet.getCell('S8').value).toBe(0);
      expect(sheet.getCell('A13').value).toBe(3);
      expect(book.worksheets[1].getCell('D8').value).toBe('XE-4');
    } finally { await unlink(path).catch(() => undefined); await rmdir(directory); }
  });
  it('keeps the common sequence across unit sheets and page exports, with approved diary values and approver evidence', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dispatch-diary-test-')), path = join(directory, 'diaries.xlsx');
    const diary: SheetReportRow = { id: 'FLEET-DIARY-9', sequence: 31, firstEnteredAt: '2026-10-27T05:00:00.000Z', enteredBy: 'Nguyễn Văn A', source: 'Nhật ký nhập hộ đã duyệt', unitName: 'DP1', managementUnitId: 138,
      values: { workDate: '2026-10-27', actualOutput: 0, actualHours: 2, fuelRate: 12.5, standardFuel: 25, receivedFuel: 0, notes: 'Nguyễn Văn A Nhập Hộ.' } as SheetReportRow['values'],
      fleetDiary: { reportId: 9, approvedBy: 'A04 duyệt', approvedAt: '2026-10-28T10:00:00.000Z', onBehalf: true, implementName: 'TB01 · Thiết bị kéo', assignmentTitle: 'Ủi đường' } };
    try {
      expect(compactReportValues(diary)).toEqual(productionReportValues(diary));
      expect(compactReportValues(diary)).toMatchObject({ plannedOutput: null, driverOutput: 0, actualOutput: 0, actualHours: 2, receivedFuel: 0 });
      const request = { ...filter(), scope: 'page', format: 'compact', page: 2 } as DispatchExportDto;
      await writeDispatchWorkbook(path, request, () => undefined, undefined, [diary, { ...diary, id: 'FLEET-DIARY-10', sequence: 32, unitName: 'DP2', managementUnitId: 139 }, { ...diary, id: 'FLEET-DIARY-11', sequence: 33 }]);
      const book = new ExcelJS.Workbook(); await book.xlsx.readFile(path); const sheet = book.worksheets[0];
      expect(book.worksheets.map(unit => unit.getCell('A6').value)).toEqual([31, 32]); expect(sheet.getCell('A7').value).toBe(33);
      expect(sheet.columnCount).toBe(23); expect(sheet.getCell('A6').note).toContain(diary.firstEnteredAt);
      expect(['E6', 'O6', 'P6', 'Q6', 'R6', 'T6', 'U6', 'V6', 'W6'].map(address => sheet.getCell(address).value)).toEqual(['TB01 · Thiết bị kéo', null, 0, 0, 2, 12.5, 25, 0, 'Nguyễn Văn A Nhập Hộ.']);
      expect(sheet.getCell('Q6').note).toContain('Nhật ký nhập hộ đã duyệt');
      await writeDispatchWorkbook(path, { ...request, format: 'full' }, () => undefined, undefined, [diary]);
      const full = new ExcelJS.Workbook(); await full.xlsx.readFile(path); const detail = full.worksheets[0];
      expect(detail.columnCount).toBe(80); expect(detail.getCell('A6').value).toBe(31); expect(detail.getCell('V6').value).toBeNull();
      expect(detail.getCell(6, 73).value).toBe('A04 duyệt'); expect(detail.getCell(6, 74).value).toBe(diary.fleetDiary.approvedAt);
      expect(detail.getCell('T6').value).toBe('Nguyễn Văn A Nhập Hộ.');
    } finally { await unlink(path).catch(() => undefined); await rmdir(directory); }
  });
  it('defaults to exactly the 23 UI columns, merged groups, numeric values and original notes', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dispatch-compact-test-')), path = join(directory, 'compact.xlsx');
    const entry = (quantity: number, rest: number) => ({ values: { actualOutput: quantity, idleHours: rest } as SheetReportRow['values'], enteredBy: 'Người nhập', enteredAt: null, status: 'DRAFT' });
    const live: SheetReportRow = { id: 'LIVE', enteredBy: 'Quản lý', source: 'Lệnh trên phần mềm', unitName: 'DP1', managementUnitId: 138,
      values: { workDate: '2026-10-27', actualOutput: 19, notes: 'Nội dung gốc\nDòng thứ hai' } as SheetReportRow['values'],
      comparison: { planned: entry(20, 2), driver: entry(0, 0), manager: entry(19, 1), startAt: '2026-10-27T15:00:00Z', endAt: '2026-10-28T01:00:00Z', implementName: 'TB-01 · Gầu', driverHistoryMissing: false, reviewedAt: null, reviewedBy: null } };
    const raw = Array<string | number | null>(23).fill(null); raw[6] = 'Gầu'; raw[7] = 'TB-02';
    const imported: SheetReportRow = { id: 'EXCEL', enteredBy: 'Người import', source: 'Import Excel', unitName: 'DP1', managementUnitId: 138, values: { workDate: '2026-10-27', actualOutput: 0, actualHours: 0, notes: '=ghi chú gốc' } as SheetReportRow['values'], importSource: { format: 'BCN23', values: raw, fileName: 'file.xlsx', sheetName: 'BCN', rowNumber: 7 } };
    try {
      expect(COMPACT_REPORT_FIELDS.map(([key, label]) => ({ key, label }))).toEqual(PRODUCTION_REPORT_FIELDS.map(({ key, label }) => ({ key, label })));
      for (const record of [live, imported]) expect(compactReportValues(record)).toEqual(productionReportValues(record));
      const request = plainToInstance(DispatchExportDto, { source: 'production', scope: 'page', fromDate: '2026-10-27', toDate: '2026-10-27' });
      expect(request.format).toBe('compact');
      await writeDispatchWorkbook(path, request, () => undefined, undefined, [live, imported]);
      const book = new ExcelJS.Workbook(); await book.xlsx.readFile(path); const sheet = book.worksheets[0];
      expect(sheet.columnCount).toBe(23); expect(sheet.rowCount).toBe(7);
      expect(Array.from({ length: 23 }, (_, i) => sheet.getCell(5, i + 1).value)).toEqual(Array.from({ length: 23 }, (_, i) => i + 1));
      expect(sheet.model.merges).toEqual(expect.arrayContaining(['K2:L3', 'N2:S2', 'T2:V2', 'T3:U3', 'W2:W4']));
      expect(sheet.getCell('O3').value).toBe('Năng suất dự kiến'); expect(sheet.getCell('Q3').value).toBe('Năng suất thực tế');
      expect(sheet.getCell('B6').value).toEqual(new Date('2026-10-27T00:00:00Z')); expect(sheet.getCell('B6').numFmt).toBe('dd/mm/yyyy');
      expect(['O6', 'P6', 'Q6', 'R6', 'S6'].map(address => sheet.getCell(address).value)).toEqual([20, 0, 19, 9, 1]);
      expect(sheet.getCell('Q6').note).toContain('Chưa xác nhận'); expect(sheet.getCell('W6').value).toBe('Nội dung gốc\nDòng thứ hai');
      expect(['E7', 'O7', 'P7', 'Q7', 'R7', 'W7'].map(address => sheet.getCell(address).value)).toEqual(['TB-02 · Gầu', null, null, 0, 0, '=ghi chú gốc']);
      expect(sheet.getCell('Q7').note).toContain('Import Excel');
    } finally { await unlink(path).catch(() => undefined); await rmdir(directory); }
  });
  it('exports BCN source quotas separately from actuals and leaves execution groups empty', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dispatch-bcn-test-')), path = join(directory, 'bcn.xlsx');
    const values = Array<string | number | null>(23).fill(null); values[0] = 'Bộ phận nguồn'; values[4] = '120 HP'; values[6] = 'Gầu'; values[7] = 'TB-01'; values[17] = 999; values[20] = 0;
    const record: SheetReportRow = { id: 'EXCEL-1', enteredBy: 'Người import', source: 'Import Excel', unitName: 'DP1', managementUnitId: 138, values: { workDate: '2026-10-27', actualOutput: 0, standardFuel: null } as SheetReportRow['values'], importSource: { format: 'BCN23', fileName: 'bcn.xlsx', sheetName: '0.BCN', rowNumber: 7, values } };
    try {
      await writeDispatchWorkbook(path, filter(), () => undefined, undefined, [record]);
      const book = new ExcelJS.Workbook(); await book.xlsx.readFile(path); const sheet = book.worksheets[0];
      expect(sheet.getCell('N6').value).toBe(0); expect(sheet.getCell('R6').value).toBeNull();
      expect(Array.from({ length: 6 }, (_, i) => sheet.getCell(6, i + 75).value)).toEqual(['Bộ phận nguồn', '120 HP', 'Gầu', 'TB-01', 999, 0]);
      expect(sheet.getCell(2, 79).value).toBe('Nguồn BCN · Khối lượng định mức KL/ca');
      expect(sheet.getCell(6, 28).value).toBeNull();
    } finally { await unlink(path).catch(() => undefined); await rmdir(directory); }
  });
  it('requires a year or valid dates, rejects invalid sizes and unknown units', () => {
    expect(validateSync(plainToInstance(DispatchExportDto, { source: 'production', scope: 'all' })).length).toBeGreaterThan(0);
    expect(validateSync(plainToInstance(DispatchExportDto, { source: 'production', scope: 'page', fromDate: '2026-10-01', toDate: '2026-10-17', pageSize: 200 }))).toHaveLength(0);
    expect(validateSync(plainToInstance(DispatchExportDto, { ...filter(), pageSize: 201 })).length).toBeGreaterThan(0);
    expect(validateSync(plainToInstance(DispatchExportDto, { ...filter(), format: 'invalid' })).length).toBeGreaterThan(0);
    const service = new DispatchExportService();
    try {
      expect(() => service.create({ ...filter(), scope: 'page', fromDate: '2026-10-17', toDate: '2026-10-01' }, actor)).toThrow('Đến ngày');
      expect(() => service.create({ ...filter(), unit: '../private' }, actor)).toThrow('Sheet đơn vị');
      expect(() => service.create({ ...filter(), format: 'invalid' as 'full' }, actor)).toThrow('Nội dung Excel');
      expect(() => service.create(filter(), { ...actor, role: Role.DRIVER })).toThrow('Tài xế');
    } finally { void service.onModuleDestroy(); }
  });
  it('accepts all-row exports by date range without a year and rejects incomplete or impossible dates', async () => {
    const request = plainToInstance(DispatchExportDto, { source: 'production', scope: 'all', unit: 'CGTC AD', fromDate: '2026-11-15', toDate: '2026-11-16' });
    expect(validateSync(request)).toHaveLength(0);
    expect(validateSync(plainToInstance(DispatchExportDto, { ...request, toDate: undefined })).length).toBeGreaterThan(0);
    const service = new DispatchExportService();
    try {
      expect(() => service.create({ ...request, fromDate: '2026-02-31' }, actor)).toThrow('không hợp lệ');
      expect(() => service.create({ ...request, toDate: '2026-11-14' }, actor)).toThrow('Đến ngày');
      const job = service.create(request, actor);
      expect(job.filename).toContain('2026-11-15_2026-11-16');
      expect(job.filename).not.toContain('undefined');
      service.cancel(job.id, actor);
    } finally { await service.onModuleDestroy(); }
  });
  it('exports plan, driver zero and manager figures separately while preserving the source header', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dispatch-compare-test-'));
    const path = join(directory, 'compare.xlsx');
    const entry = (enteredBy: string, quantity: number) => ({ values: { actualOutput: quantity } as any, enteredBy, enteredAt: '2026-10-27T09:00:00Z', status: 'DRAFT' });
    try {
      await writeDispatchWorkbook(path, filter(), () => undefined, undefined, [{ id: 'DISPATCH-427', orderCode: 'LDX-427', status: 'ASSIGNED', enteredBy: 'Quản lý', source: 'Lệnh trên phần mềm', unitName: 'DP1', managementUnitId: 138, values: { workDate: '2026-10-27', actualOutput: 19 } as any, comparison: { planned: entry('Người lập', 20), driver: entry('Tài xế', 0), manager: entry('Quản lý', 19), startAt: '', endAt: '', implementName: null, driverHistoryMissing: false, reviewedBy: null, reviewedAt: null } }]);
      const book = new ExcelJS.Workbook(); await book.xlsx.readFile(path);
      const sheet = book.worksheets[0];
      expect(sheet.getCell('V2').value).toBe('Mã lệnh');
      expect(sheet.columnCount).toBe(80);
      expect(sheet.getCell('V6').value).toBe('LDX-427');
      expect(sheet.getCell('W6').value).toBe('ASSIGNED');
      const columnFor = (label: string) => {
        for (let index = 22; index <= sheet.columnCount; index++) if (sheet.getCell(2, index).value === label) return index;
        throw new Error(`Missing column ${label}`);
      };
      expect(sheet.getCell(6, columnFor('Dự kiến · Khối lượng')).value).toBe(20);
      expect(sheet.getCell(6, columnFor('Tài xế nhập · Khối lượng')).value).toBe(0);
      expect(sheet.getCell(6, columnFor('Quản lý nhập · Khối lượng')).value).toBe(19);
    } finally { await unlink(path).catch(() => undefined); await rmdir(directory); }
  });
  it('keeps source header values, widths, row heights, merges and styles without source records', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'dispatch-export-test-'));
    const path = join(directory, 'report.xlsx');
    try {
      let bytes = 0; await writeDispatchWorkbook(path, filter(), value => { bytes = value; });
      const book = new ExcelJS.Workbook(); await book.xlsx.readFile(path);
      expect(book.worksheets.map(sheet => sheet.name)).toEqual(['CGTC AD']);
      const sheet = book.worksheets[0];
      expect(sheet.rowCount).toBe(5);
      for (const header of layout.headers) {
        expect(sheet.getRow(header.number).height).toBe(header.height);
        for (const cell of header.cells) if (cell.value !== null) expect(sheet.getCell(cell.address).value).toEqual(cell.value);
      }
      expect(sheet.getCell('C2').font.name).toBe(layout.styles[layout.headers[1].cells[2].styleId].font.name);
      expect(sheet.getCell('C2').fill).toEqual(layout.styles[layout.headers[1].cells[2].styleId].fill);
      expect(sheet.getCell('U2').value).toBe('User nhập');
      expect(sheet.model.merges).toEqual(expect.arrayContaining([...layout.merges, 'U2:U4']));
      expect(sheet.views[0]).toMatchObject({ state: 'frozen', xSplit: Number(layout.pane.xSplit), ySplit: Number(layout.pane.ySplit) });
      expect(sheet.getColumn(3).width).toBe(layout.columns.find(col => col.min <= 3 && col.max >= 3).width);
      expect(bytes).toBe((await readFile(path)).length);
    } finally { await unlink(path).catch(() => undefined); await rmdir(directory); }
  });
  it('enforces 10 GB with a bounded stream instead of buffering the file', async () => {
    expect(MAX_EXPORT_BYTES).toBe(10_000_000_000);
    const output = new PassThrough(); output.resume();
    await expect(pipeline(Readable.from([Buffer.alloc(600), Buffer.alloc(600)]), exportSizeLimiter(() => {}, 1000), output)).rejects.toThrow('10 GB');
  });
  it('passes a 10 GB logical stream with fixed-size buffers and no disk allocation', async () => {
    const chunk = Buffer.alloc(256 * 1024);
    let received = 0;
    async function* chunks() { for (let remaining = MAX_EXPORT_BYTES; remaining > 0; remaining -= chunk.length) yield chunk.subarray(0, Math.min(remaining, chunk.length)); }
    await pipeline(Readable.from(chunks()), exportSizeLimiter(() => {}), new Writable({ write(data, _encoding, next) { received += data.length; next(); } }));
    expect(received).toBe(MAX_EXPORT_BYTES);
  }, 15000);
  it('isolates jobs by user and consumes the download link once', async () => {
    const service = new DispatchExportService();
    try {
      const job = service.create(filter(), actor);
      expect(() => service.status(job.id, { ...actor, id: 992 })).toThrow('Không tìm thấy');
      for (let attempt = 0; attempt < 200 && service.status(job.id, actor).state === 'PREPARING'; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
      expect(service.status(job.id, actor).state).toBe('READY');
      const response = new PassThrough() as any; response.setHeader = jest.fn(); response.resume();
      expect(() => service.download(job.id, 'bad-token', response)).toThrow('Liên kết');
      service.download(job.id, job.downloadToken, response);
      expect(() => service.download(job.id, job.downloadToken, response)).toThrow('được sử dụng');
      await new Promise<void>(resolve => response.on('finish', resolve));
      for (let attempt = 0; attempt < 200 && service.status(job.id, actor).state === 'DOWNLOADING'; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
      expect(service.status(job.id, actor).state).toBe('COMPLETED');
      expect(response.setHeader).toHaveBeenCalledWith('Content-Length', expect.any(Number));
    } finally { await service.onModuleDestroy(); }
  });
});
