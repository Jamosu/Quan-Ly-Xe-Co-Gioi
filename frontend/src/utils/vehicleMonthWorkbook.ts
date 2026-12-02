import type { VehicleMonthFuel } from '../api/fleetOperationsApi';
import { dayActivityLabels } from '../pages/reports/DiaryControlsPage';
import { diaryDateLabel, type FormSection } from './vehicleDiarySheet';

export const fuelTitle = 'BẢNG KÊ NHIÊN LIỆU SỬ DỤNG CHO MMTB';
export const fuelSections: FormSection[] = [
  { columns: [{ key: 'index', label: 'TT', english: 'No', width: 5 }] },
  { columns: [{ key: 'code', label: 'Mã số MMTB', english: 'Equipment code', width: 16 }] },
  { columns: [{ key: 'name', label: 'Tên MMTB', english: 'Equipment name', width: 22 }] },
  { columns: [{ key: 'job', label: 'Nội dung công việc', english: 'Job content', width: 33 }] },
  { columns: [{ key: 'unit', label: 'Đvt', english: 'Unit', width: 7 }] },
  { columns: [{ key: 'quantity', label: 'Tổng thời gian hoặc Km hoạt động', english: 'Total hours or km of operation', width: 13 }] },
  { columns: [{ key: 'rateUnit', label: 'Đvt', english: 'Unit', width: 8 }] },
  { columns: [{ key: 'rate', label: 'Định mức nhiên liệu (Lít/giờ hoặc Lít/Km)', english: 'Fuel Quota (Lit/Hour or Lit/Km)', width: 17 }] },
  { columns: [{ key: 'standard', label: 'Số nhiên liệu theo định mức (lít)', english: 'Fuel quota amount (Liter)', width: 15 }] },
  { title: 'Nhiên liệu sử dụng thực tế trong kỳ (lít)', titleEnglish: 'Amount of fuel used during the period (Liter)', columns: [
    { key: 'opening', label: 'Đầu kỳ', english: 'Beginning of period', width: 13 },
    { key: 'received', label: 'Nhận trong kỳ', english: 'Received during the period', width: 11 },
    { key: 'closing', label: 'Số dư cuối kỳ', english: 'Ending balance', width: 11 },
    { key: 'used', label: 'Sử dụng trong kỳ', english: 'Use during period', width: 11 },
  ] },
  { columns: [{ key: 'difference', label: 'Chênh lệch định mức (Lít)', english: 'Difference from standard (Liter)', width: 12 }] },
  { columns: [{ key: 'averagePrice', label: 'Đơn giá nhiên liệu tháng', english: 'Fuel unit price of month', width: 13 }] },
  { columns: [{ key: 'notes', label: 'Ghi chú', english: 'Note', width: 26 }] },
];
export const fuelColumns = fuelSections.flatMap(section => section.columns);
export const fuelColumnNumbers = ['(1)', '(2)', '(3)', '(4)', '', '(5)', '', '(6)', '(7)=(5)*(6)', '(8)', '(9)', '(10)', '(11)=(8)+(9)-(10)', '(12)=(11)-(7)', '(13)', '(14)'];

const periodKeys = ['opening', 'received', 'closing', 'used', 'difference', 'averagePrice'] as const;
export const fuelMergedKeys = new Set(['index', 'code', 'name', ...periodKeys, 'notes']);
export const fuelSignatures = ['TGĐ. KHU LIÊN HỢP', 'KẾ TOÁN', 'BAN CƠ GIỚI', 'XÍ NGHIỆP', 'NHÀ THẦU'];

export function vehicleFuelRows(data: VehicleMonthFuel) {
  const asset = data.assets[0];
  const multipleUnits = new Set(data.groups.map(group => group.unit)).size > 1;
  const period = Object.fromEntries(periodKeys.map(key => [key, data.totals[key]]));
  const notes = ['Chưa có nguồn số dư và đơn giá.', data.totals.workWithoutStandard > 0 ? data.totals.workWithoutStandard + ' dòng chưa có số lít định mức.' : ''].filter(Boolean).join(' ');
  const rows: Record<string, string | number | null>[] = data.groups.map(group => ({
    job: [group.activityCode, group.job || dayActivityLabels[group.activity] || group.activity].filter(Boolean).join(' – ') +
      (multipleUnits ? '\n' + group.unit : ''),
    unit: group.operationUnit, quantity: group.quantity,
    rateUnit: group.basis === 'KM' ? 'Lít/Km' : group.basis === 'HOURS' ? 'Lít/h' : null,
    rate: group.rate, standard: group.standard,
  }));
  const header = { index: 1, code: asset?.code ?? null, name: asset?.name ?? null, ...period, notes };
  if (!rows.length) rows.push({ job: 'Chưa có nhật ký đã xác nhận trong kỳ.' });
  rows[0] = { ...header, ...rows[0] };
  return { rows, totals: { standard: data.totals.standard, ...period } as Record<string, number | null> };
}

export async function vehicleFuelWorkbook(data: VehicleMonthFuel) {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('BM05 - Ke nhien lieu', {
    views: [{ state: 'frozen', ySplit: 6, showGridLines: false }],
    pageSetup: {
      paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:6',
      margins: { left: 0.28, right: 0.28, top: 0.28, bottom: 0.28, header: 0.1, footer: 0.1 },
    },
  });
  sheet.columns = fuelColumns.map(column => ({ width: column.width }));
  sheet.mergeCells('A1:D1');
  sheet.getCell('A1').value = 'THACO AGRI';
  sheet.mergeCells('E1:N2');
  sheet.getCell('E1').value = 'FUEL TABLE USED FOR MACHINERY EQUIPMENT\n' + fuelTitle + ' TỪ ' + diaryDateLabel(data.from) + ' ĐẾN ' + diaryDateLabel(data.to);
  sheet.mergeCells('O1:P1');
  sheet.getCell('O1').value = 'QT.KLHK.QLNL/01-BM05';
  sheet.mergeCells('O2:P2');
  sheet.getCell('O2').value = 'Số (No):';
  sheet.getRow(1).height = 25;
  sheet.getRow(2).height = 25;
  let col = 1;
  for (const section of fuelSections) {
    if (section.title) {
      sheet.mergeCells(4, col, 4, col + section.columns.length - 1);
      sheet.getCell(4, col).value = section.titleEnglish + '\n' + section.title;
      section.columns.forEach((column, offset) => { sheet.getCell(5, col + offset).value = column.english + '\n' + column.label; });
    } else {
      sheet.mergeCells(4, col, 5, col);
      const column = section.columns[0];
      sheet.getCell(4, col).value = column.english + '\n' + column.label;
    }
    col += section.columns.length;
  }
  sheet.getRow(4).height = 41;
  sheet.getRow(5).height = 44;
  sheet.getRow(6).height = 17;
  sheet.getRow(6).values = fuelColumnNumbers;
  const { rows, totals } = vehicleFuelRows(data);
  rows.forEach(row => {
    const line = sheet.addRow(fuelColumns.map(column => row[column.key] ?? null));
    line.height = Math.min(200, Math.max(35, 14 * Math.ceil(String(row.job ?? '').length / 30)));
  });
  if (rows.length > 1) {
    fuelColumns.forEach((column, index) => {
      if (fuelMergedKeys.has(column.key)) sheet.mergeCells(7, index + 1, 6 + rows.length, index + 1);
    });
  }
  const subtotal = sheet.addRow(fuelColumns.map(column => totals[column.key] ?? null));
  sheet.mergeCells(subtotal.number, 1, subtotal.number, 8);
  subtotal.getCell(1).value = 'Total/Tổng cộng';
  subtotal.getCell(15).value = null;
  const last = 6 + rows.length;
  subtotal.getCell(9).value = {
    formula: 'IF(COUNT(I7:I' + last + ')=0,"",SUM(I7:I' + last + '))',
    ...(data.totals.standard != null ? { result: data.totals.standard } : {}),
  };
  sheet.getCell('M7').value = {
    formula: 'IF(COUNT(J7:L7)=3,J7+K7-L7,"")',
  };
  sheet.getCell('N7').value = {
    formula: 'IF(AND(ISNUMBER(M7),ISNUMBER(I' + subtotal.number + ')),M7-I' + subtotal.number + ',"")',
  };
  subtotal.getCell(13).value = { formula: 'IF(ISNUMBER(M7),M7,"")' };
  const signatureRow = subtotal.number + 2;
  const signatures = [[1, 3], [5, 7], [9, 11], [12, 14], [15, 16]];
  fuelSignatures.forEach((label, index) => {
    const [from, to] = signatures[index];
    sheet.mergeCells(signatureRow, from, signatureRow, to);
    sheet.getCell(signatureRow, from).value = label;
  });
  const line = { style: 'thin' as const, color: { argb: 'FF58616B' } };
  for (let number = 1; number <= signatureRow; number++) {
    for (let column = 1; column <= fuelColumns.length; column++) {
      const cell = sheet.getCell(number, column);
      const bold = number <= 6 || number === subtotal.number || number === signatureRow;
      cell.font = { name: 'Arial', size: number <= 2 ? 11 : 9, bold, color: { argb: 'FF14181E' } };
      cell.alignment = { vertical: 'middle', wrapText: true, horizontal: !bold && [4, 16].includes(column) ? 'left' : 'center' };
      if (number >= 4 && number <= subtotal.number) cell.border = { top: line, right: line, bottom: line, left: line };
    }
  }
  sheet.pageSetup.printArea = 'A1:P' + signatureRow;
  return book;
}

