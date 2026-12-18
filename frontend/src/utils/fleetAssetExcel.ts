import { isLiquidatedAssignedUnit } from './vehicleLifecycle';
import { fleetOperatingLabels } from './fleetSummary';
import { assetCodeConflict, RECEPTION_CONDITIONS } from './fleetReception';
import * as XLSX from 'xlsx';
import { FleetAssetRow, fleetDeadlineWarnings } from './fleetAssets';
import { getOperationalTemplateDefinition } from './operationalExcelTemplates';
import { excelHeader, excelText, readExcelFile, worksheetRows } from './excelFile';
import { VehicleTypeMaster } from '../types';
import { CatalogItem } from '../data/catalogData';
import { DriverManagementUnit } from '../api/driverManagementApi';
import { normalizeMasterDataKey } from './masterDataNormalization';

export type AssetKind = 'VEHICLE' | 'IMPLEMENT';
export const IMPLEMENT_CATEGORY_CODES = ['DAN_CAY', 'DAN_BUA', 'DAN_XOI', 'DAN_RAI_PHAN', 'RO_MOOC', 'DAN_PHUN_THUOC'];
const fuelQuotaUnitAliases: Record<string, string> = {
  'LIT/H': 'L_PER_HOUR', 'L/H': 'L_PER_HOUR', 'LIT/GIO': 'L_PER_HOUR', 'LIT/GIOMAY': 'L_PER_HOUR',
  'LIT/KM': 'L_PER_KM', 'L/KM': 'L_PER_KM', 'LIT/100KM': 'L_PER_KM', 'L/100KM': 'L_PER_KM',
  'LIT/HA': 'L_PER_HA', 'L/HA': 'L_PER_HA',
};
const aliases: Record<string, string> = {
  'LOẠI HỒ SƠ': 'assetType', 'MÃ XE/MMTB': 'code', 'TÊN XE/MMTB': 'name', 'BIỂN SỐ': 'plate',
  'THUỘC': 'ownership', 'SỐ HỢP ĐỒNG THUÊ': 'rentalContractNumber', 'NHÀ THẦU CHO THUÊ': 'rentalContractor', 'ĐƠN VỊ CHO THUÊ XE': 'rentalContractor', 'NGÀY BẮT ĐẦU THUÊ': 'rentalStartDate', 'NGÀY KẾT THÚC THUÊ': 'rentalEndDate', 'TRẠNG THÁI THUÊ': 'rentalState',
  'MÃ NHÓM': 'assetGroup', 'NHÓM DANH MỤC': 'groupLabel', 'LOẠI XE/MMTB': 'typeLabel', 'MÃ CHỦNG LOẠI': 'category', 'KHU LIÊN HỢP': 'complexCode',
  'NGÀY TIẾP NHẬN (TÙY CHỌN)': 'allocationDate', 'ĐƠN VỊ SỬ DỤNG': 'assignedUnitCode', 'NƠI TẬP KẾT': 'currentLocationName', 'NGƯỜI PHỤ TRÁCH': 'managerName', 'SĐT': 'managerPhone',
  'NHÂN SỰ QUẢN LÝ': 'managerName', 'NGÀY PHÂN BỔ': 'allocationDate',
  'MÃ TÀI SẢN (BRAVO)': 'bravoCode', 'MÃ KẾ TOÁN CẦN ĐỐI CHIẾU': 'assetCode', 'NĂM BẮT ĐẦU SỬ DỤNG': 'firstUseYear', 'NĂM NHẬP': 'receivedYear', 'SỐ NĂM ĐÃ SỬ DỤNG KHI NHẬP': 'usedYearsAtReception',
  'TÌNH TRẠNG KHI TIẾP NHẬN': 'purchaseCondition', 'CÔNG VIỆC CỦA XE': 'work',
  'ĐỊNH MỨC THEO GIỜ (LÍT/H)': 'fuelQuotaHour', 'ĐỊNH MỨC THEO KM (LÍT/KM)': 'fuelQuotaKm', 'LOẠI NHIÊN LIỆU': 'fuelType', 'TÌNH TRẠNG ĐỒNG HỒ': 'meterStatus',
  'MÃ CŨ': 'oldCode', 'MÃ BRAVO': 'bravoCode', 'MÃ TÀI SẢN': 'assetCode', 'NHÃN HIỆU': 'manufacturer', 'MODEL': 'modelName',
  'XUẤT XỨ': 'origin', 'NĂM SẢN XUẤT': 'manufactureYear', 'SỐ KHUNG': 'frameNumber', 'SỐ MÁY': 'engineNumber',
  'GIỜ MÁY': 'totalMachineHours', 'ODO KM': 'odoKm', 'HẠN KIỂM ĐỊNH': 'inspectionExpiryDate',
  'MÃ TRẠNG THÁI': 'status', 'MÃ TÌNH TRẠNG KỸ THUẬT': 'technicalCondition', 'CÔNG NĂNG': 'standardPurpose', 'CHẾ ĐỘ THIẾT BỊ': 'usageMode',
};

const exportStatusLabels = new Map([
  ['Tại bãi / Trong kho', 'Đang chờ vận hành'],
  ['Đang bảo dưỡng', 'Bảo dưỡng / Cần bảo dưỡng'],
  ['Hao mòn / Cần bảo dưỡng', 'Bảo dưỡng / Cần bảo dưỡng'],
  ['Đang sửa chữa', 'Hư hỏng / Cần sửa chữa'],
  ['Hư hỏng', 'Hư hỏng / Cần sửa chữa'],
]);

export function fleetAssetWorkbook(rows: FleetAssetRow[], groupLabel: (code: string) => string, ownership?: 'KLH' | 'THUÊ', profileStatuses = false) {
  const book = XLSX.utils.book_new();
  const headers = ['STT', 'MÃ XE/MMTB', 'TÊN XE/MMTB', 'BIỂN SỐ', 'NHÓM DANH MỤC', 'LOẠI XE/MMTB', 'KHU LIÊN HỢP', 'ĐƠN VỊ SỬ DỤNG', 'NƠI TẬP KẾT', 'NGƯỜI PHỤ TRÁCH', 'SĐT', 'MÃ CŨ', 'MÃ BRAVO', 'MÃ TÀI SẢN', 'NHÃN HIỆU', 'MODEL', 'XUẤT XỨ', 'NĂM SẢN XUẤT', 'SỐ KHUNG', 'SỐ MÁY', 'GIỜ MÁY', 'ODO KM', 'HẠN KIỂM ĐỊNH', 'TRẠNG THÁI', 'CHẾ ĐỘ THIẾT BỊ'];
  const data = rows.map((r, i) => {
    const values = [
      i + 1, r.code, r.name, r.plate, groupLabel(r.group), r.typeName, r.complex, r.assignedUnit, r.location,
      r.manager, r.phone, r.oldCode, r.bravoCode, r.assetCode, r.manufacturer, r.modelName, r.origin,
      r.year, r.frame, r.engine, r.hours, r.km,
      r.inspectionExpiryDate ? new Date(r.inspectionExpiryDate).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '',
      profileStatuses ? r.status : r.operatingState && !r.liquidated && !isLiquidatedAssignedUnit(r.implement?.assignedUnitCode) ? fleetOperatingLabels[r.operatingState] : exportStatusLabels.get(r.status) ?? r.status, r.implement?.usageMode,
    ];
    return Object.fromEntries(headers.map((header, index) => [header, values[index] ?? '']));
  });
  const hasCodeConflict = rows.some(assetCodeConflict);
  headers.splice(headers.indexOf('MÃ BRAVO'), 2, 'MÃ TÀI SẢN (BRAVO)', ...(hasCodeConflict ? ['MÃ KẾ TOÁN CẦN ĐỐI CHIẾU'] : []), 'NĂM NHẬP', 'SỐ NĂM ĐÃ SỬ DỤNG KHI NHẬP');
  data.forEach((row, index) => {
    const asset = rows[index];
    row['MÃ TÀI SẢN (BRAVO)'] = asset.bravoCode || asset.assetCode || '';
    if (hasCodeConflict) row['MÃ KẾ TOÁN CẦN ĐỐI CHIẾU'] = assetCodeConflict(asset) ? asset.assetCode || '' : '';
    const attributes = asset.vehicle?.catalogAttributes || asset.implement?.catalogAttributes;
    row['NĂM NHẬP'] = attributes?.receivedYear || '';
    row['SỐ NĂM ĐÃ SỬ DỤNG KHI NHẬP'] = attributes?.usedYearsAtReception ?? '';
    delete row['MÃ BRAVO']; delete row['MÃ TÀI SẢN'];
  });
  headers.push('GHI NHẬN KỸ THUẬT', 'CẢNH BÁO HẠN');
  data.forEach((row, index) => {
    row['GHI NHẬN KỸ THUẬT'] = rows[index].vehicle?.conditionStatus || '';
    row['CẢNH BÁO HẠN'] = fleetDeadlineWarnings(rows[index], undefined, !profileStatuses).map(item => item.label).join('; ');
  });
  headers.push('THUỘC', 'SỐ HỢP ĐỒNG THUÊ', 'ĐƠN VỊ CHO THUÊ XE', 'NGÀY BẮT ĐẦU THUÊ', 'NGÀY KẾT THÚC THUÊ', 'TRẠNG THÁI THUÊ');
  data.forEach((row, index) => Object.assign(row, { 'THUỘC': rows[index].ownership || '', 'SỐ HỢP ĐỒNG THUÊ': rows[index].rentalContractNumber || '', 'ĐƠN VỊ CHO THUÊ XE': rows[index].rentalContractor || '', 'NGÀY BẮT ĐẦU THUÊ': rows[index].rentalStartDate?.slice(0, 10) || '', 'NGÀY KẾT THÚC THUÊ': rows[index].rentalEndDate?.slice(0, 10) || '', 'TRẠNG THÁI THUÊ': rows[index].rentalState === 'PAUSED' ? 'Tạm dừng thuê' : rows[index].rentalState === 'ACTIVE' ? 'Chưa tạm dừng' : '' }));
  headers.push('ĐỐI CHIẾU PHÂN LOẠI');
  data.forEach((row, index) => { row['ĐỐI CHIẾU PHÂN LOẠI'] = rows[index].reviewNote || ''; });
  headers.splice(headers.indexOf('LOẠI XE/MMTB') + 1, 0, 'CÔNG VIỆC CỦA XE');
  data.forEach((row, index) => { row['CÔNG VIỆC CỦA XE'] = (rows[index].vehicle?.catalogAttributes || rows[index].implement?.catalogAttributes)?.work || ''; });
  if (ownership === 'KLH') {
    const rentalHeaders = headers.splice(headers.indexOf('THUỘC') + 1, 5);
    for (const row of data) for (const header of rentalHeaders) delete row[header];
  }
  const sheet = XLSX.utils.json_to_sheet(data, { header: headers });
  sheet['!cols'] = headers.map(header => ({ wch: header === 'STT' ? 7 : header === 'TÊN XE/MMTB' || header === 'CÔNG VIỆC CỦA XE' ? 45 : 24 }));
  sheet['!autofilter'] = { ref: sheet['!ref'] || 'A1' };
  XLSX.utils.book_append_sheet(book, sheet, 'Xe_MMTB');
  return book;
}

export async function styledFleetAssetWorkbook(...args: Parameters<typeof fleetAssetWorkbook>) {
  const { default: ExcelJS } = await import('exceljs');
  const source = fleetAssetWorkbook(...args);
  const values = XLSX.utils.sheet_to_json<(string | number)[]>(source.Sheets.Xe_MMTB, { header: 1, defval: '' });
  const headers = values[0] as string[];
  const book = new ExcelJS.Workbook();
  book.creator = 'THACO AGRI';
  book.title = args[2] === 'THUÊ' ? 'Danh sách Xe/MMTB thuê' : args[2] === 'KLH' ? 'Danh sách Xe/MMTB KLH' : 'Danh sách Xe/MMTB tổng hợp';
  const sheet = book.addWorksheet('Xe_MMTB', {
    views: [{ state: 'frozen', xSplit: 3, ySplit: 1, showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '1:1' },
    headerFooter: { oddHeader: `&LTHACO AGRI&C${book.title}`, oddFooter: `&LTổng số: ${args[0].length} hồ sơ&C&D&RTrang &P / &N` },
  });
  const numberHeaders = new Set(['STT', 'GIỜ MÁY', 'ODO KM', 'NĂM SẢN XUẤT', 'NĂM NHẬP', 'SỐ NĂM ĐÃ SỬ DỤNG KHI NHẬP']);
  const rentalHeaders = new Set(['SỐ HỢP ĐỒNG THUÊ', 'ĐƠN VỊ CHO THUÊ XE', 'NGÀY BẮT ĐẦU THUÊ', 'NGÀY KẾT THÚC THUÊ', 'TRẠNG THÁI THUÊ']);
  sheet.columns = headers.map(header => ({ width: header === 'STT' ? 7 : ['TÊN XE/MMTB', 'CÔNG VIỆC CỦA XE', 'GHI NHẬN KỸ THUẬT', 'CẢNH BÁO HẠN'].includes(header) ? 44 : numberHeaders.has(header) ? 16 : 25 }));
  for (const [index, valuesRow] of values.entries()) {
    const row = sheet.addRow(valuesRow);
    row.height = index === 0 ? 44 : Math.min(409, Math.max(32, ...valuesRow.map((value, col) => String(value ?? '').split('\n').reduce((lines, text) => lines + Math.max(1, Math.ceil(text.length / Math.max(1, (sheet.getColumn(col + 1).width || 25) - 3))), 0) * 13 + 8)));
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      const header = headers[col - 1];
      cell.font = { name: 'Calibri', size: index === 0 ? 11 : 10, color: { argb: index === 0 ? 'FFFFFFFF' : 'FF243B33' }, bold: index === 0 || header === 'MÃ XE/MMTB' };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: index === 0 ? rentalHeaders.has(header) ? 'FF1E6478' : header === 'TRẠNG THÁI' || header === 'CẢNH BÁO HẠN' ? 'FF8A641D' : 'FF12523D' : index % 2 === 0 ? 'FFF0F7F3' : 'FFFFFFFF' } };
      cell.alignment = { vertical: 'middle', wrapText: true, horizontal: index === 0 || header === 'STT' ? 'center' : numberHeaders.has(header) ? 'right' : 'left' };
      cell.border = { bottom: { style: 'hair', color: { argb: 'FFDCE8E1' } } };
      cell.numFmt = index === 0 || !numberHeaders.has(header) ? '@' : ['GIỜ MÁY', 'ODO KM'].includes(header) ? '#,##0.########' : '0';
      if (index > 0 && (header === 'TRẠNG THÁI' || header === 'CẢNH BÁO HẠN') && cell.value) {
        const label = String(cell.value);
        const color = /hư hỏng|quá hạn|hết hạn/i.test(label) ? 'FF9F1239' : /bảo dưỡng|còn \d+ ngày/i.test(label) ? 'FF92400E' : 'FF166534';
        cell.font = { ...cell.font, color: { argb: color }, bold: true };
      }
    });
  }
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: values.length, column: headers.length } };
  sheet.pageSetup.printArea = `A1:${XLSX.utils.encode_col(headers.length - 1)}${values.length}`;
  return book;
}

export const assetFieldLabel = (field: string, kind: AssetKind) => getOperationalTemplateDefinition(kind).columns.find(c => c.field === field)?.header.replace(' (*)', '') || ({ unit: 'Khu liên hợp', status: 'Trạng thái khi tạo', vehicleTypeId: 'ID chủng loại', sourceGroup: 'Nhóm tài sản', assetType: 'Loại hồ sơ' } as Record<string, string>)[field] || Object.entries(aliases).find(([, value]) => value === field)?.[0] || field;
export function assetImportField(header: string, kind: AssetKind) {
  const definition = getOperationalTemplateDefinition(kind);
  const field = definition.columns.find(column => excelHeader(column.header) === excelHeader(header))?.field
    || Object.entries(aliases).find(([label]) => excelHeader(label) === excelHeader(header))?.[1] || header;
  return { key: header, sourceKey: ({ groupLabel: 'assetGroup', typeLabel: 'category' } as Record<string, string>)[field] || field, label: header, aliases: [field, assetFieldLabel(field, kind), ...(['manufacturer', 'brand'].includes(field) ? ['Hãng sản xuất'] : []), ...Object.entries(aliases).filter(([, value]) => value === field).map(([label]) => label)] };
}

const templateRows = 50;
const catalogTabs: Record<string, { sheet: string; label: string }> = {
  MANUFACTURER: { sheet: 'Hang_San_Xuat', label: 'Hãng sản xuất' },
  MODEL: { sheet: 'Model', label: 'Model' },
  VEHICLE_ORIGIN: { sheet: 'Xuat_Xu', label: 'Quốc gia xuất xứ' },
  SUPPLIER: { sheet: 'Nha_Cung_Cap', label: 'Nhà cung cấp' },
  RENTAL_CONTRACTOR: { sheet: 'Don_Vi_Cho_Thue', label: 'Đơn vị cho thuê xe' },
  COMPANY_OWNER: { sheet: 'Phap_Nhan', label: 'Pháp nhân sở hữu' },
  PURCHASE_CONDITION: { sheet: 'Tinh_Trang_Tiep_Nhan', label: 'Tình trạng khi tiếp nhận' },
  FUEL_TYPE: { sheet: 'Loai_Nhien_Lieu', label: 'Loại nhiên liệu' },
  METER_STATUS: { sheet: 'Tinh_Trang_Dong_Ho', label: 'Tình trạng đồng hồ' },
  COMPLEX: { sheet: 'Khu_Lien_Hop', label: 'Khu liên hợp' },
};

type TemplateReference = { id?: number | string; code?: string; name: string; manufacturerId?: number; manufacturerName?: string };

export async function buildFleetAssetTemplate(
  kind: AssetKind | 'ALL', types: VehicleTypeMaster[] = [], categories: CatalogItem[] = [],
  ownership: 'KLH' | 'THUÊ' = 'KLH', groups: CatalogItem[] = [], units: DriverManagementUnit[] = [],
  references: Record<string, TemplateReference[]> = {},
  existingAssets: Pick<FleetAssetRow, 'name' | 'code' | 'complex' | 'typeName'>[] = [],
) {
  const { default: ExcelJS } = await import('exceljs');
  const book = new ExcelJS.Workbook();
  book.creator = 'THACO AGRI';
  book.calcProperties.fullCalcOnLoad = true;
  const rented = ownership === 'THUÊ';
  const definition = getOperationalTemplateDefinition(kind === 'ALL' ? 'VEHICLE' : kind);
  const sheetName = kind === 'ALL' ? 'Xe_MMTB' : definition.dataSheet;
  const guide = book.addWorksheet('Huong_Dan', { views: [{ showGridLines: false }] });
  const input = book.addWorksheet(sheetName, { views: [{ state: 'frozen', xSplit: 2, ySplit: 1, showGridLines: false }] });
  const filename = kind === 'ALL' ? 'Mau_Ho_So_Xe_MMTB.xlsx' : definition.filename;

  const commonHeaders: Record<string, string> = { code: 'MÃ XE/MMTB (*)', name: 'TÊN XE/MMTB (*)', assetGroup: 'MÃ NHÓM (*)', category: 'MÃ CHỦNG LOẠI (*)', complexCode: 'KHU LIÊN HỢP (*)' };
  const excluded = ['vehicleSubtype', 'attachedVehicleCode', 'attachedAt', 'alertTier', 'gpsImei', 'fuelSensorImei', 'unit', 'managerName', 'managerPhone', 'assignedUnitCode', 'assetCode', 'regionCode', 'status'];
  const extraColumns = [
    { field: 'lastCode', header: 'MÃ CUỐI ĐÃ CẤP (THAM KHẢO)' },
    { field: 'codeReason', header: 'GIẢI THÍCH MÃ GỢI Ý' },
    { field: 'ownership', header: 'THUỘC' },
    { field: 'assignedUnitCode', header: 'ĐƠN VỊ SỬ DỤNG' },
    { field: 'allocationDate', header: 'NGÀY TIẾP NHẬN (TÙY CHỌN)' },
    { field: 'receivedYear', header: 'Năm nhập' },
    { field: 'usedYearsAtReception', header: 'Số năm đã sử dụng khi nhập' },
    { field: 'fuelQuotaHour', header: 'Định mức theo giờ (Lít/h)' },
    { field: 'fuelQuotaKm', header: 'Định mức theo km (Lít/km)' },
    { field: 'fuelType', header: 'Loại nhiên liệu' },
    { field: 'meterStatus', header: 'Tình trạng đồng hồ' },
    { field: 'work', header: 'Công việc của xe' },
  ];
  const rentalColumns = [
    { field: 'rentalContractNumber', header: 'SỐ HỢP ĐỒNG THUÊ' },
    { field: 'rentalContractor', header: 'ĐƠN VỊ CHO THUÊ XE' },
    { field: 'rentalStartDate', header: 'NGÀY BẮT ĐẦU THUÊ' },
    { field: 'rentalEndDate', header: 'NGÀY KẾT THÚC THUÊ' },
  ];
  const baseColumns = definition.columns.filter(c => !excluded.includes(c.field));
  if (!baseColumns.some(c => c.field === 'bravoCode')) baseColumns.push({ field: 'bravoCode', header: 'Mã tài sản (Bravo)' });
  const allColumns = [...baseColumns, ...extraColumns, ...(rented ? rentalColumns : [])];
  const front = ['name','code','lastCode','codeReason','assetGroup','category','complexCode','ownership', ...(rented ? rentalColumns.map(c => c.field) : []), 'assignedUnitCode','allocationDate','fuelQuotaHour','fuelQuotaKm'];
  const columns = [...front.flatMap(field => allColumns.filter(c => c.field === field)), ...allColumns.filter(c => !front.includes(c.field))];
  const required = new Set(['name','assetGroup','category','complexCode', ...(rented ? rentalColumns.map(c => c.field) : [])]);
  const header = ({ field, header }: typeof columns[number]) =>
    field === 'code' ? 'MÃ XE/MMTB' : field === 'bravoCode' ? 'Mã tài sản (Bravo)' : field === 'purchaseCondition' ? 'Tình trạng khi tiếp nhận'
      : kind === 'ALL' && commonHeaders[field] ? commonHeaders[field]
        : header.replace(/\s*\(\*\)/, '') + (required.has(field) && !field.startsWith('rental') ? ' (*)' : '');

  const fill = (color: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: color } });
  const headerStyle = (cell: import('exceljs').Cell, color = 'FF12523D') => {
    cell.fill = fill(color);
    cell.font = { name: 'Calibri', bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  };

  guide.columns = [{ width: 30 }, { width: 96 }];
  guide.mergeCells('A1:B1');
  guide.getCell('A1').value = rented ? 'MẪU NHẬP HỒ SƠ XE/MMTB THUÊ' : 'MẪU NHẬP HỒ SƠ XE/MMTB KLH';
  headerStyle(guide.getCell('A1'));
  guide.getCell('A1').font = { name: 'Calibri', bold: true, size: 17, color: { argb: 'FFFFFFFF' } };
  guide.getRow(1).height = 34;
  const steps = [
    ['01. Điền hồ sơ mới', `Chỉ nhập dữ liệu tại sheet ${sheetName}, mỗi dòng một hồ sơ. Điền đủ các cột màu xanh đậm. Cột Thuộc tự hiện ${ownership} ở 50 dòng đầu khi có mã hoặc tên xe.`],
    ['02. Chọn nhóm và loại', 'Chọn mã nhóm ở Nhom_Xe, sau đó tra chủng loại và nhóm tương ứng trong Danh_Muc_Chuan. Chọn đúng khu liên hợp.'],
    ['03. Nhập tên trước, mã sau', 'Chọn tên để gợi ý mã nhỏ nhất còn trống trong dãy, tránh các mã cũ và dòng trước; có thể nhập đè. Tên mới hoặc nhiều dãy cần nhập mã. Tra cứu theo dữ liệu lúc tải file, không giữ chỗ mã; hệ thống kiểm trùng khi nhập.'],
    ...(rented ? [['04. Điền hợp đồng thuê', 'Nhập số hợp đồng, chọn đơn vị cho thuê và điền cả hai ngày. Ngày kết thúc phải từ ngày bắt đầu. Nếu khai năm nhập, chọn tình trạng tiếp nhận và số năm đã sử dụng lúc nhập.']] : [['04. Điền thông tin tiếp nhận', 'Nếu khai năm nhập, chọn tình trạng khi tiếp nhận. Với xe đã qua sử dụng, điền thêm số năm xe đã sử dụng lúc nhập.']]),
    ['05. Đơn vị sử dụng', 'Có thể để trống để tạo hồ sơ chưa phân bổ. Nếu điền, chọn đơn vị thuộc khu liên hợp của xe. Ngày tiếp nhận là tùy chọn và chỉ điền khi đã chọn đơn vị. Nhân sự và SĐT lấy từ cơ cấu hiện tại.'],
    ['06. Định mức nhiên liệu', 'Nhập Lít/h, Lít/km hoặc cả hai. Ví dụ 12,5 Lít/h và 0,35 Lít/km. Cặp cột định mức dầu chuẩn và đơn vị chỉ dùng nếu cần nhập mức cũ hoặc Lít/ha.'],
    ['07. Tra cứu danh mục', 'Chọn hoặc sao chép tên ở sheet tương ứng. Tra model theo hãng đã chọn. Ô có danh sách chọn hỗ trợ nhập nhanh, hệ thống vẫn kiểm tra nhóm, loại và danh mục khi xem trước.'],
    ['08. Kiểm tra và lưu', `Nhập ngày theo dd/mm/yyyy hoặc yyyy-mm-dd. Lưu file .xlsx rồi chọn Nhập Xe/MMTB tại menu ${rented ? 'Xe/MMTB thuê' : 'Xe/MMTB KLH'}. Xem trước, sửa dòng lỗi và lưu các dòng hợp lệ.`],
  ];
  for (const [label, body] of steps) {
    const row = guide.addRow([label, body]);
    row.height = body.length > 157 ? 50 : 38;
    row.eachCell(cell => {
      cell.fill = fill(row.number % 2 === 0 ? 'FFF0F7F3' : 'FFFFFFFF');
      cell.font = { name: 'Calibri', color: { argb: 'FF243B33' }, bold: cell.col === 'A' };
      cell.alignment = { wrapText: true, vertical: 'middle', indent: 1 };
    });
  }
  guide.addRow([]);
  const exampleTitle = guide.addRow(['Ví dụ minh họa', 'Chỉ tham khảo tại Hướng dẫn. Điền hồ sơ thực tế ở sheet nhập.']);
  exampleTitle.height = 27;
  exampleTitle.eachCell(cell => headerStyle(cell));
  for (const values of [
    ['Mã Xe/MMTB', 'VD-XE-001 — thay bằng mã riêng của tài sản khi nhập'],
    ['Tên Xe/MMTB', 'Máy đào bánh xích — có thể ghi thêm hãng và model'],
    ['Nhóm / Chủng loại', 'Chọn đúng cặp mã trong Danh_Muc_Chuan'],
    ['Hai định mức', '12,5 Lít/h và 0,35 Lít/km. Báo cáo ngày chọn h hoặc km để dùng mức tương ứng.'],
    ...(rented ? [['Hợp đồng thuê', 'VD-HD-001, tên đơn vị trong Don_Vi_Cho_Thue, thời hạn 01/11/2026 đến 30/11/2026']] : []),
    ['Quy ước màu', 'Xanh đậm — cần điền. Xanh nhạt — thông tin bổ sung. Xám — Thuộc tự điền. Ô trống là chưa khai báo, số 0 là giá trị đã khai báo.'],
  ]) {
    const row = guide.addRow(values);
    row.height = values[1].length > 105 ? 38 : 27;
    row.eachCell(cell => {
      cell.font = { name: 'Calibri', size: 11, color: { argb: 'FF243B33' } };
      cell.alignment = { wrapText: true, vertical: 'middle', indent: 1 };
      cell.fill = fill('FFFFF8E8');
    });
  }

  const referenceSheet = (name: string, headers: string[], rows: (string | number)[][], widths: number[]) => {
    const sheet = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1, showGridLines: false }] });
    sheet.columns = widths.map(width => ({ width }));
    sheet.addRow(headers).eachCell(cell => headerStyle(cell));
    sheet.getRow(1).height = 29;
    for (const values of rows) {
      const row = sheet.addRow(values);
      row.eachCell(cell => {
        cell.alignment = { wrapText: true, vertical: 'middle' };
        cell.font = { name: 'Calibri', color: { argb: 'FF243B33' } };
        if (row.number % 2 === 0) cell.fill = fill('FFF0F7F3');
      });
      row.height = values.some((value, index) => String(value).length > widths[index] * 2) ? 45 : values.some((value, index) => String(value).length > widths[index]) ? 32 : 19;
    }
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length + 1, column: headers.length } };
    return rows.length ? `INDIRECT("'${name}'!$A$2:$A$${rows.length + 1}")` : undefined;
  };

  const activeGroups = groups.filter(group => group.status === 'HOAT_DONG');
  const groupRows = activeGroups.map(group => [group.code, group.name]);
  const typeRows = kind === 'IMPLEMENT'
    ? categories.filter(item => item.status === 'HOAT_DONG' && IMPLEMENT_CATEGORY_CODES.includes(item.code)).map(item => [item.code, item.name, item.metadataJson?.assetGroup || ''])
    : types.filter(type => type.active).map(type => [type.code, type.name, type.assetGroup || '']);
  const unitRows = units.filter(unit => unit.status === 'ACTIVE' && unit.level === 'TEAM').map(unit => [unit.code, unit.name, unit.complexCode]);
  const lists: Record<string, string | undefined> = {
    assetGroup: referenceSheet('Nhom_Xe', ['Mã nhóm','Tên nhóm'], groupRows, [29,55]),
    category: referenceSheet('Danh_Muc_Chuan', ['Mã chủng loại','Tên chủng loại','Mã nhóm','Tên nhóm'], typeRows.map(([code,name,group]) => [code,name,group,activeGroups.find(item=>item.code===group)?.name || '']), [30,45,29,45]),
    assignedUnitCode: referenceSheet('Don_Vi_Su_Dung', ['Mã đơn vị','Tên đơn vị','Khu liên hợp'], unitRows, [30,53,24]),
    fuelQuotaUnit: '"Lít/h,Lít/km,Lít/100km,Lít/ha"',
  };
  const seriesCodes = existingAssets.flatMap(asset => {
    const match = asset.code.trim().match(/^(.+-)(\d+)$/);
    return match && Number.isSafeInteger(Number(match[2])) ? [{ prefix: match[1], number: Number(match[2]), width: Math.max(3, match[2].length) }] : [];
  });
  referenceSheet('Day_Ma_Hien_Co', ['Tiền tố', 'Số đã dùng'], seriesCodes.map(item => [item.prefix, item.number]), [30, 20]);
  book.getWorksheet('Day_Ma_Hien_Co')!.state = 'hidden';
  const names = new Map<string, { name: string; count: number; codes: Map<string, string> }>();
  for (const asset of existingAssets) {
    const key = normalizeMasterDataKey(asset.name);
    if (!key) continue;
    const entry = names.get(key) || { name: asset.name, count: 0, codes: new Map<string, string>() };
    entry.count++;
    const code = asset.code.trim();
    const series = code.match(/^(.+-)(\d+)$/);
    const prefix = series?.[1] || code;
    const prior = entry.codes.get(prefix);
    if (code && (!prior || code.localeCompare(prior, 'vi', { numeric: true }) > 0)) entry.codes.set(prefix, code);
    names.set(key, entry);
  }
  if (names.size) {
    const entries = [...names.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    lists.name = referenceSheet('Ten_Hien_Co', ['Tên Xe/MMTB', 'Số lượng hiện có', 'Mã cuối đã cấp (tham khảo)', 'Tiền tố gợi ý', 'Giới hạn dò số trống', 'Độ dài số thứ tự', 'Giải thích dãy mã'], entries.map(entry => {
      const codes = [...entry.codes.values()].sort((a,b) => a.localeCompare(b, 'vi', { numeric: true }));
      const match = codes.length === 1 ? codes[0].match(/^(.+-)(\d+)$/) : null;
      const series = match ? seriesCodes.filter(item => item.prefix === match[1]) : [];
      const usable = match && series.length > 0;
      const lastAsset = usable ? existingAssets.filter(asset => asset.code.trim().match(/^(.+-)(\d+)$/)?.[1] === match[1]).sort((a,b) => a.code.localeCompare(b.code, 'vi', { numeric: true })).slice(-1)[0] : undefined;
      const explanation = usable
        ? `Cùng dãy ${match[1]}: mã ${lastAsset!.code} đã dùng cho ${lastAsset!.name}. Mã mới xét mọi tên trong dãy và các dòng phía trên, chọn số nhỏ nhất còn trống. Cột C chỉ là mã cuối theo tên đang chọn.`
        : 'Tên này có nhiều dãy mã hoặc chưa có dãy số xác định; cần nhập mã rõ ràng, không tự chọn một dãy.';
      return [entry.name, entry.count, codes.join(' | '), usable ? match[1] : '', usable ? series.length + templateRows + 1 : '', usable ? Math.max(...series.map(item => item.width)) : '', explanation];
    }), [58, 22, 55, 26, 20, 22, 95]);
    referenceSheet('Ma_Hien_Co', ['Tên Xe/MMTB', 'Mã đang dùng', 'Khu liên hợp', 'Chủng loại'], existingAssets.map(asset => [asset.name, asset.code, asset.complex, asset.typeName]), [58, 24, 24, 32]);
  }
  const referenceFields: Record<string, string> = { MANUFACTURER: kind === 'IMPLEMENT' ? 'brand' : 'manufacturer', MODEL: kind === 'IMPLEMENT' ? 'model' : 'modelName', VEHICLE_ORIGIN: 'origin', SUPPLIER: 'supplier', RENTAL_CONTRACTOR: 'rentalContractor', COMPANY_OWNER: 'companyOwner', PURCHASE_CONDITION: 'purchaseCondition', FUEL_TYPE: 'fuelType', METER_STATUS: 'meterStatus', COMPLEX: 'complexCode' };
  for (const [type, tab] of Object.entries(catalogTabs)) {
    const field = referenceFields[type];
    const items = references[type];
    if (!items || !columns.some(column => column.field === field)) continue;
    const available: TemplateReference[] = type === 'PURCHASE_CONDITION' ? RECEPTION_CONDITIONS.map(name => ({ name }))
      : type === 'MODEL' ? [...items].sort((a,b) => (a.manufacturerId || 0) - (b.manufacturerId || 0) || a.name.localeCompare(b.name, 'vi')) : items;
    const rows = type === 'COMPLEX' ? available.filter(item => item.code).map(item => [item.code!,item.name])
      : type === 'MODEL' ? available.map(item => [item.name,item.manufacturerName || references.MANUFACTURER?.find(brand => brand.id === item.manufacturerId)?.name || ''])
        : available.map(item => [item.name]);
    const headers = type === 'COMPLEX' ? ['Mã khu liên hợp',tab.label] : type === 'MODEL' ? [tab.label,'Hãng sản xuất'] : [tab.label];
    const list = referenceSheet(tab.sheet,headers,rows,headers.map((_,index)=>index===0&&type==='COMPLEX'?25:52));
    if (type === 'MODEL' && available.length) {
      const manufacturerColumn = XLSX.utils.encode_col(columns.findIndex(column => column.field === referenceFields.MANUFACTURER));
      lists[field] = `IFERROR(OFFSET(INDIRECT("'Model'!$A$2"),MATCH($${manufacturerColumn}2,INDIRECT("'Model'!$B$2:$B$${rows.length + 1}"),0)-1,0,COUNTIF(INDIRECT("'Model'!$B$2:$B$${rows.length + 1}"),$${manufacturerColumn}2),1),INDIRECT("'Model'!$A$${rows.length + 2}"))`;
    } else lists[field] = list;
  }

  input.columns = columns.map(({field}) => ({ width: field === 'name' || field === 'notes' ? 39 : field === 'ownership' ? 12 : field === 'codeReason' ? 78 : field === 'lastCode' ? 35 : required.has(field) ? 24 : 27 }));
  const helperStart = columns.length + 1;
  for (let offset = 0; offset < 3; offset++) input.getColumn(helperStart + offset).hidden = true;
  input.addRow(columns.map(header));
  input.getRow(1).height = 39;
  const dateFields = new Set(['inspectionExpiryDate','roadFeeExpiryDate','allocationDate','rentalStartDate','rentalEndDate']);
  const numberFields = new Set(['manufactureYear','year','receivedYear','usedYearsAtReception','fuelQuotaHour','fuelQuotaKm','fuelQuotaRate','fuelTankCapacity','totalMachineHours','odoKm']);
  const nameColumn = XLSX.utils.encode_col(columns.findIndex(c => c.field === 'name'));
  columns.forEach(({field},index) => {
    headerStyle(input.getCell(1,index+1), required.has(field) ? 'FF12523D' : ['ownership', 'lastCode', 'codeReason'].includes(field) ? 'FF4B5563' : 'FF326653');
    for (let row = 2; row <= templateRows + 1; row++) {
      const cell = input.getCell(row,index+1);
      input.getRow(row).height = 78;
      cell.fill = fill(['ownership', 'lastCode', 'codeReason'].includes(field) ? 'FFF1F5F9' : row % 2 === 0 ? 'FFF0F7F3' : 'FFFFFFFF');
      cell.numFmt = dateFields.has(field) ? 'dd/mm/yyyy' : numberFields.has(field) ? '0.########' : '@';
      if (lists[field]) {
        const formula = field === 'modelName' || field === 'model'
          ? lists[field]!.replace(/(\$[A-Z]+)2/g, (_, column) => `${column}${row}`) : lists[field]!;
        cell.dataValidation = { type: 'list', allowBlank: true, formulae: [formula], showInputMessage: true, promptTitle: 'Tra cứu danh mục', prompt: 'Chọn một giá trị có sẵn. Hệ thống kiểm tra lại khi xem trước nhập file.' };
      }
      if (field === 'code' && names.size) {
        const escapedName = `SUBSTITUTE(SUBSTITUTE(SUBSTITUTE($${nameColumn}${row},"~","~~"),"*","~*"),"?","~?")`;
        for (let offset = 0; offset < 3; offset++) input.getCell(row, helperStart + offset).value = { formula: `IFERROR(VLOOKUP(${escapedName},'Ten_Hien_Co'!$A$2:$F$${names.size + 1},${offset + 4},FALSE),"")`, result: '' };
        const prefix = `$${XLSX.utils.encode_col(helperStart - 1)}${row}`;
        const base = `$${XLSX.utils.encode_col(helperStart)}${row}`;
        const width = `$${XLSX.utils.encode_col(helperStart + 1)}${row}`;
        const prior = `$${XLSX.utils.encode_col(index)}$1:${XLSX.utils.encode_col(index)}${row - 1}`;
        const candidates = `ROW(INDIRECT("1:"&${base}))`;
        const numbersEnd = Math.max(2, seriesCodes.length + 1);
        const usedInDatabase = `COUNTIFS('Day_Ma_Hien_Co'!$A$2:$A$${numbersEnd},${prefix},'Day_Ma_Hien_Co'!$B$2:$B$${numbersEnd},${candidates})`;
        // So sánh số thứ tự để cả mã nhập tay khác số chữ số 0 cũng không bị gợi ý lại.
        const priorUsed = `MMULT(TRANSPOSE(--(LEFT(${prior},LEN(${prefix}))=${prefix})),--(IFERROR(VALUE(MID(${prior},LEN(${prefix})+1,50)),-1)=TRANSPOSE(${candidates})))`;
        const firstFree = `MATCH(0,${usedInDatabase}+TRANSPOSE(${priorUsed}),0)`;
        cell.value = { formula: `IF(OR($${nameColumn}${row}="",${prefix}="",NOT(ISTEXT(${prefix}))),"",${prefix}&TEXT(${firstFree},REPT("0",${width})))`, shareType: 'array', ref: cell.address, result: '' } as import('exceljs').CellFormulaValue;
        cell.note = 'Tìm số nhỏ nhất còn trống trong cùng dãy mã, kiểm tất cả tên và các dòng phía trên. Có thể nhập đè mã riêng; hệ thống kiểm tra trùng khi nhập. Tên mới hoặc nhiều dãy cần nhập mã thủ công.';
      }
      if (field === 'codeReason') {
        const escapedName = `SUBSTITUTE(SUBSTITUTE(SUBSTITUTE($${nameColumn}${row},"~","~~"),"*","~*"),"?","~?")`;
        const message = names.size ? `IFERROR(VLOOKUP(${escapedName},'Ten_Hien_Co'!$A$2:$G$${names.size + 1},7,FALSE),"Tên mới chưa có dãy mã trong dữ liệu tra cứu; cần nhập mã rõ ràng.")` : '"Chưa có dữ liệu dãy mã để gợi ý; cần nhập mã rõ ràng."';
        cell.value = { formula: `IF($${nameColumn}${row}="","",${message}&IF($B${row}="",""," Mã tại cột B: "&$B${row}&" (nếu nhập đè thì dùng mã bạn đã chọn)."))`, result: '' };
        cell.alignment = { wrapText: true, vertical: 'middle' };
        cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF475569' } };
      }
      if (field === 'lastCode') {
        const escapedName = `SUBSTITUTE(SUBSTITUTE(SUBSTITUTE($${nameColumn}${row},"~","~~"),"*","~*"),"?","~?")`;
        cell.value = { formula: names.size ? `IF($${nameColumn}${row}="","",IFERROR(VLOOKUP(${escapedName},'Ten_Hien_Co'!$A$2:$C$${names.size + 1},3,FALSE),"Chưa có mã trong dữ liệu tra cứu"))` : `IF($${nameColumn}${row}="","","Chưa có mã trong dữ liệu tra cứu")`, result: '' };
        cell.note = 'Tự tra theo tên; mã cuối theo từng dãy trong dữ liệu lúc tải file. Đây không phải mã mới và không giữ chỗ mã. Không nhập lại mã này cho xe mới.';
        cell.alignment = { wrapText: true, vertical: 'middle' };
      }
      if (field === 'ownership') cell.value = { formula: `IF($${nameColumn}${row}<>"","${ownership}","")`, result: '' };
    }
  });
  input.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  return { book, filename: rented ? filename.replace('.xlsx', '_Xe_Thue.xlsx') : filename };
}

export async function downloadFleetAssetTemplate(...args: Parameters<typeof buildFleetAssetTemplate>) {
  const { book, filename } = await buildFleetAssetTemplate(...args);
  const buffer = await book.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export async function readFleetAssetFile(file: File, kind: AssetKind) {
  if (/^DU_LIEU_MAU/i.test(file.name)) throw new Error('File dữ liệu mẫu chỉ để minh họa, không nhập vào DB thật.');
  const book = await readExcelFile(file);
  const definition = getOperationalTemplateDefinition(kind);
  const sheet = book.Sheets.Xe_MMTB || book.Sheets[definition.dataSheet];
  if (!sheet) throw new Error(`Cần file xuất Xe_MMTB hoặc mẫu ${definition.dataSheet} của ứng dụng.`);
  const fields = new Map([...definition.columns.map(c => [excelHeader(c.header), c.field] as const), ...Object.entries(aliases).map(([header, field]) => [excelHeader(header), field] as const)]);
  const headers = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1 })[0] || [];
  const inputFields = new Set(headers.map(header => fields.get(excelHeader(header))));
  for (const key of ['code', 'name', 'complexCode']) if (!inputFields.has(key)) throw new Error(`File thiếu cột ${key}.`);
  if (!inputFields.has('category') && !inputFields.has('typeLabel')) throw new Error('File thiếu cột Mã chủng loại hoặc Loại Xe/MMTB.');
  return worksheetRows(sheet).map(({ line, values }) => {
    const source: Record<string, unknown> = {};
    const parseErrors: string[] = [];
    const parseFieldErrors: Record<string, string[]> = {};
    for (const [header, value] of Object.entries(values)) {
      const field = fields.get(excelHeader(header));
      if (!field) continue;
      const text = typeof value === 'string' ? excelText(value) : value;
      if (source[field] != null && source[field] !== '' && text != null && text !== '' && String(source[field]) !== String(text)) {
        const message = `Các cột cùng nghĩa ${assetFieldLabel(field, kind)} có giá trị khác nhau.`;
        parseErrors.push(message); (parseFieldErrors[field] ||= []).push(message);
        continue;
      }
      // Older templates contained both contractor aliases; an empty alias must not erase a supplied value.
      if (source[field] == null || source[field] === '' || text != null && text !== '') source[field] = text;
    }
    const fuelUnit = excelText(source.fuelQuotaUnit).normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\s/g, '').toUpperCase();
    if (source.rentalState === 'Tạm dừng thuê') source.rentalState = 'PAUSED';
    if (source.rentalState === 'Chưa tạm dừng') source.rentalState = 'ACTIVE';
    if (fuelQuotaUnitAliases[fuelUnit]) source.fuelQuotaUnit = fuelQuotaUnitAliases[fuelUnit];
    // The existing vehicle API stores L_PER_KM as litres per 100 km.
    if (['LIT/KM', 'L/KM'].includes(fuelUnit) && source.fuelQuotaRate !== '' && source.fuelQuotaRate != null) source.fuelQuotaRate = Number(source.fuelQuotaRate) * 100;
    if (kind === 'IMPLEMENT') {
      source.gatheringLocation ??= source.currentLocationName;
      source.brand ??= source.manufacturer; source.model ??= source.modelName; source.year ??= source.manufactureYear;
    }
    return { line, source, original: values, parseErrors, parseFieldErrors };
  }).filter(({ source }) => !String(source.code || '').startsWith('<'));
}
