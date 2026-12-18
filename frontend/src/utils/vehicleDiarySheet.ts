import type { VehicleMonthDiary } from '../api/fleetOperationsApi';
import { workHours } from '../../../backend/src/fleet-operations/vehicle-month-report';
import { dayActivityLabels } from '../pages/reports/DiaryControlsPage';
import { DAILY_STATUSES } from './dailyReportForm';

export const diaryTitle = 'BẢNG TỔNG HỢP HOẠT ĐỘNG MÁY MÓC THIẾT BỊ';

export type FormColumn = { key: string; label: string; english: string; width: number };
export type FormSection = { title?: string; titleEnglish?: string; columns: FormColumn[] };

export const diarySections: FormSection[] = [
  { columns: [{ key: 'index', label: 'STT', english: 'No', width: 6 }] },
  { columns: [{ key: 'date', label: 'Ngày làm việc', english: 'Workday', width: 17 }] },
  { columns: [{ key: 'location', label: 'Vị trí làm việc', english: 'Work location', width: 17 }] },
  { columns: [{ key: 'job', label: 'Nội dung công việc', english: 'Work contents', width: 28 }] },
  { columns: [{ key: 'outputUnit', label: 'Đơn vị tính', english: 'Unit', width: 8 }] },
  { columns: [{ key: 'output', label: 'Khối lượng công việc', english: 'Workload', width: 11 }] },
  { title: 'Giờ hoặc Km theo đồng hồ (đối với MMTB có gắn đồng hồ)', titleEnglish: 'Hours or Kilometers on the clock (For vehicles equipped with meters)', columns: [
    { key: 'meterStart', label: 'Bắt đầu', english: 'Begin', width: 9 }, { key: 'meterEnd', label: 'Kết thúc', english: 'End', width: 9 },
  ] },
  { title: 'Thời gian trong ngày (h)', titleEnglish: 'Time of day (h)', columns: [
    { key: 'startTime', label: 'Bắt đầu', english: 'Begin', width: 8 }, { key: 'endTime', label: 'Kết thúc', english: 'End', width: 8 },
  ] },
  { title: 'Thời gian hoạt động (h)', titleEnglish: 'Operating time (h)', columns: [
    { key: 'activityCode', label: 'Mã số hoạt động', english: 'Operation Code', width: 11 },
    { key: 'hours', label: 'Thời gian làm việc (h)', english: 'Office hours (h)', width: 10 },
    { key: 'overtime', label: 'Tăng ca (h)', english: 'Overtime (h)', width: 10 },
  ] },
  { title: 'Thời gian tạm dừng', titleEnglish: 'Downtime', columns: [
    { key: 'weatherHours', label: 'Tạm dừng do thời tiết (h)', english: 'Out of service due to weather (h)', width: 13 },
    { key: 'fuelWaitHours', label: 'Tạm dừng chờ nhiên liệu (h)', english: 'Out of service due to waiting for fuel (h)', width: 14 },
  ] },
  { columns: [{ key: 'received', label: 'Số lượng nhiên liệu đã nhận (lít)', english: 'Amount of fuel received (liter)', width: 13 }] },
  { columns: [{ key: 'notes', label: 'Ghi chú', english: 'Note', width: 22 }] },
];

export const diaryColumns = diarySections.flatMap(section => section.columns);
const longText = new Set(['location', 'job', 'notes']);
export const diaryTextColumn = (key: string) => longText.has(key);
export const diaryDateLabel = (date: string) => date.split('-').reverse().join('/');
export const diaryMonthLabel = (month: string) => month.split('-').reverse().join('/');

export function vehicleDiaryRows(source: VehicleMonthDiary['rows']) {
  return source.map((row, index) => {
    const v = row.values;
    const notes = [
      v.notes,
      typeof v.idleHours === 'number' && v.idleHours > 0 && v.weatherIdleHours == null && v.fuelWaitHours == null
        ? 'Giờ tạm dừng chưa phân loại: ' + v.idleHours.toLocaleString('vi-VN')
        : null,
    ].filter(Boolean).join('\n');
    const values: Record<string, string | number | null> = {
      index: index + 1, date: diaryDateLabel(row.date), location: v.workLocation ?? null,
      job: row.kind === 'EMPTY' ? null : v.jobName || row.reason || dayActivityLabels[row.activity] || null,
      outputUnit: v.outputUnit ?? null, output: v.actualOutput ?? null,
      meterStart: v.meterStart ?? null, meterEnd: v.meterEnd ?? null,
      startTime: v.actualStartTime ?? null, endTime: v.actualEndTime ?? null,
      activityCode: v.activityCode ?? null, hours: workHours(row), overtime: v.overtimeHours ?? null,
      weatherHours: v.weatherIdleHours ?? null, fuelWaitHours: v.fuelWaitHours ?? null,
      received: v.receivedFuel ?? null, notes: notes || null,
    };
    return {
      key: row.key, date: row.date, unitId: row.unitId, values, meterType: row.meterType,
      unit: row.unit, operator: v.operatorName ?? null,
      status: row.status === 'NO_REPORT' ? 'Chưa có nhật ký' : DAILY_STATUSES[row.status as keyof typeof DAILY_STATUSES] || row.status,
    };
  });
}

export function diaryDisplayValue(row: ReturnType<typeof vehicleDiaryRows>[number], key: string) {
  const value = row.values[key];
  if (value == null) return '';
  if (typeof value !== 'number') return value;
  const formatted = value.toLocaleString('vi-VN', { maximumFractionDigits: 6 });
  if (key !== 'meterStart' && key !== 'meterEnd') return formatted;
  return formatted + (row.meterType === 'KM' ? ' km' : row.meterType === 'HOURS' ? ' giờ' : '');
}

export function diaryTotals(rows: ReturnType<typeof vehicleDiaryRows>) {
  const units = new Set(rows.filter(row => typeof row.values.output === 'number').map(row => row.values.outputUnit));
  const keys = ['hours', 'overtime', 'weatherHours', 'fuelWaitHours', 'received'];
  if (units.size === 1 && !units.has(null) && !units.has('')) keys.push('output');
  return Object.fromEntries(keys.map(key => {
    const values = rows.map(row => row.values[key]).filter((value): value is number => typeof value === 'number');
    return [key, values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) * 1e6) / 1e6 : null];
  }));
}

export async function vehicleDiaryWorkbook(data: VehicleMonthDiary, month: string) {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('BM04 - Tong hop hoat dong', {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 8, showGridLines: false }],
    pageSetup: {
      paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:8',
      margins: { left: 0.28, right: 0.28, top: 0.28, bottom: 0.28, header: 0.1, footer: 0.1 },
    },
  });
  const rows = vehicleDiaryRows(data.rows.filter(row => row.official));
  const count = diaryColumns.length;
  sheet.columns = diaryColumns.map(column => ({ width: column.width }));
  const asset = data.assets[0];
  sheet.mergeCells('A1:C1');
  sheet.getCell('A1').value = 'THACO AGRI';
  sheet.mergeCells('D1:N2');
  sheet.getCell('D1').value = 'SUMMARY TABLE OF MECHANICAL EQUIPMENT ACTIVITIES\n' + diaryTitle + ' · THÁNG ' + diaryMonthLabel(month);
  sheet.mergeCells('O1:Q1');
  sheet.getCell('O1').value = 'QT.KLHK.QLNL/01-BM04';
  sheet.mergeCells('O2:Q2');
  sheet.getCell('O2').value = 'Số (No):';
  sheet.getRow(1).height = 22;
  sheet.getRow(2).height = 22;
  ['Equipment code / Mã số MMTB:', 'Equipment name / Tên MMTB:'].forEach((label, index) => {
    const number = index + 3;
    sheet.mergeCells(number, 1, number, 3);
    sheet.getCell(number, 1).value = label;
    sheet.mergeCells(number, 4, number, 6);
    sheet.getCell(number, 4).value = index === 0 ? asset?.code ?? '' : asset?.name ?? '';
  });
  sheet.mergeCells(5, 1, 5, count);
  sheet.getCell('A5').value = 'Kỳ báo cáo: ' + diaryDateLabel(data.from) + ' – ' + diaryDateLabel(data.to) + ' · Nhật ký đã xác nhận';
  let col = 1;
  for (const section of diarySections) {
    if (section.title) {
      sheet.mergeCells(6, col, 6, col + section.columns.length - 1);
      sheet.getCell(6, col).value = section.titleEnglish + '\n' + section.title;
      section.columns.forEach((column, offset) => { sheet.getCell(7, col + offset).value = column.english + '\n' + column.label; });
    } else {
      sheet.mergeCells(6, col, 7, col);
      const column = section.columns[0];
      sheet.getCell(6, col).value = column.english + '\n' + column.label;
    }
    col += section.columns.length;
  }
  sheet.getRow(6).height = 48;
  sheet.getRow(7).height = 60;
  sheet.getRow(8).height = 15;
  sheet.getRow(8).values = diaryColumns.map((_, index) => '(' + (index + 1) + ')');
  rows.forEach(row => {
    const line = sheet.addRow(diaryColumns.map(column => column.key === 'date' ? new Date(row.date + 'T00:00:00Z') : row.values[column.key] ?? null));
    line.getCell(2).numFmt = 'dd/mm/yyyy';
    line.height = Math.min(260, 16 * Math.max(1, ...diaryColumns.map(column =>
      String(row.values[column.key] ?? '').split('\n').reduce((size, text) => size + Math.max(1, Math.ceil(text.length / (column.width - 2))), 0)
    )));
    for (const index of [7, 8]) {
      const cell = line.getCell(index);
      if (typeof cell.value === 'number' && row.meterType) {
        cell.numFmt = '0.######"' + (row.meterType === 'KM' ? ' km' : ' giờ') + '"';
      }
    }
  });
  const total = diaryTotals(rows);
  const totalRow = sheet.addRow(diaryColumns.map(column => total[column.key] ?? null));
  sheet.mergeCells(totalRow.number, 1, totalRow.number, 5);
  totalRow.getCell(1).value = 'Total/Tổng cộng';
  const line = { style: 'thin' as const, color: { argb: 'FF58616B' } };
  for (let number = 1; number <= sheet.rowCount; number++) {
    for (let column = 1; column <= count; column++) {
      const cell = sheet.getCell(number, column);
      cell.font = { name: 'Arial', size: number === 1 ? 12 : 9, bold: number <= 8 || number === totalRow.number, color: { argb: 'FF14181E' } };
      cell.alignment = { vertical: 'middle', wrapText: true, horizontal: number <= 2 || number >= 6 && (number <= 8 || !diaryTextColumn(diaryColumns[column - 1].key)) ? 'center' : 'left' };
      if (number >= 6) cell.border = { top: line, right: line, bottom: line, left: line };
    }
  }
  sheet.pageSetup.printArea = 'A1:Q' + sheet.rowCount;
  return book;
}

