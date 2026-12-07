import { vehicleStatusName } from '../store/useFleetStatusCatalog';
import * as XLSX from 'xlsx';
import { FleetReport, FleetReportRow, ReportCategory } from '../api/fleetReportApi';
import { FLEET_GROUP_META } from '../config/fleetCatalogs';
import { TRANSFER_STAGES } from '../api/fleetTransfersApi';

export const REPORT_LABELS: Record<ReportCategory, string> = { vehicles: 'Tổng hợp xe', repairs: 'Hư hỏng & sửa chữa', maintenance: 'Bảo dưỡng', inspections: 'Đăng kiểm / Kiểm định', transfers: 'Điều chuyển' };
export const REPORT_STATUS: Record<string, string> = {
  get HOAT_DONG() { return vehicleStatusName('HOAT_DONG'); }, get CHO_PHAN_CONG() { return vehicleStatusName('CHO_PHAN_CONG'); }, get TAM_DUNG() { return vehicleStatusName('TAM_DUNG'); }, get BAO_DUONG() { return vehicleStatusName('BAO_DUONG'); }, get SUA_CHUA() { return vehicleStatusName('SUA_CHUA'); },
  get DANG_XU_LY_XUONG() { return vehicleStatusName('DANG_XU_LY_XUONG'); },
  RECEIVED: 'Chờ tiếp nhận', ASSESSED: 'Đã đánh giá', PLANNED: 'Đã lập kế hoạch', SCHEDULED: 'Đã lên lịch', IN_PROGRESS: 'Đang thực hiện',
  IN_REPAIR: 'Đang sửa chữa', IN_SERVICE: 'Đang bảo dưỡng', WAITING_PARTS: 'Chờ vật tư', WAITING_VENDOR: 'Chờ nhà cung cấp', READY_FOR_ACCEPTANCE: 'Chờ nghiệm thu', REWORK_REQUIRED: 'Cần làm lại',
  HANDED_OVER: 'Đã bàn giao', COMPLETED: 'Hoàn tất', CANCELLED: 'Đã hủy', VALID: 'Còn hạn', DUE_SOON: 'Hết hạn trong 30 ngày', EXPIRED: 'Quá hạn', UNKNOWN: 'Chưa có hạn kiểm định',
};
export const reportDate = (date?: string | null) => date ? new Date(date).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
export const reportStatus = (row: FleetReportRow) => row.liquidated ? 'Loại biên' : row.fromUnit ? TRANSFER_STAGES[row.status] || row.status : REPORT_STATUS[row.status] || row.status;
export const reportGroup = (group?: string, name?: string) => name || FLEET_GROUP_META.find(g => g.code === group)?.name || group || 'Chưa phân nhóm';

export const currentServiceVehicles = (report: FleetReport, category: ReportCategory) => report.vehicles.filter(r => !r.liquidated && r.status === (category === 'repairs' ? 'SUA_CHUA' : 'BAO_DUONG'));
export interface ReportExportContext { complexCode?: string; filters?: string; inspectionScope?: string }
export type ReportExcelScope = 'all' | 'current' | 'period';
export function reportExcelData(category: ReportCategory, rows: FleetReportRow[], scope: ReportExcelScope) {
  const common = (r: FleetReportRow) => ({ 'Mã xe': r.code, 'Biển số': r.plate, 'Tên xe / MMTB': r.name, 'Khu liên hợp': r.complexName });
  const vehicleLike = category === 'vehicles' || scope === 'current' && (category === 'repairs' || category === 'maintenance');
  const data = rows.map(r => ({
    ...common(r),
    ...(category === 'transfers' ? {
      'Mã phiếu': r.recordCode, 'KLH đi': r.fromComplexName, 'Khu vực đi': r.fromRegion, 'Đơn vị đi': r.fromUnit,
      'KLH đến': r.toComplexName, 'Khu vực đến': r.toRegion, 'Đơn vị đến': r.toUnit,
      'Ngày đề nghị': reportDate(r.requestedDate), 'Ngày tiếp nhận hoàn tất': reportDate(r.date), 'Lý do': r.description,
      'Người bàn giao': r.handoverPerson, 'Người tiếp nhận': r.receiverPerson, 'Chứng từ': r.documentRef,
    } : {
      'Đơn vị': r.unitName, 'Khu vực': r.regionName, 'Nhóm tài sản': reportGroup(r.group, r.groupName), 'Loại xe': r.typeName,
      ...(vehicleLike ? { 'Tình trạng kỹ thuật': r.condition } : category === 'inspections' ? {
        'Ngày kiểm định mới nhất': reportDate(r.inspectionDate), 'Hạn kiểm định': reportDate(r.inspectionExpiryDate), 'Ngày kiểm định tiếp theo': reportDate(r.nextInspectionDate), 'Kiểm định trong kỳ': r.inPeriod ? 'Có' : 'Không',
      } : { 'Mã phiếu': r.recordCode, 'Nguồn hồ sơ': r.source, 'Ngày lập / tiếp nhận': reportDate(r.date), 'Ngày hoàn tất': reportDate(r.completedAt), 'Nội dung': r.description, 'Nguyên nhân': r.rootCause, 'Kết quả xử lý': r.resolution, 'Chi phí thực tế (VND)': r.cost }),
    }), 'Trạng thái hiện tại': reportStatus(r),
  }));
  const headers = category === 'transfers' ? ['Mã xe', 'Biển số', 'Tên xe / MMTB', 'Khu liên hợp', 'Mã phiếu', 'KLH đi', 'Khu vực đi', 'Đơn vị đi', 'KLH đến', 'Khu vực đến', 'Đơn vị đến', 'Ngày đề nghị', 'Ngày tiếp nhận hoàn tất', 'Lý do', 'Người bàn giao', 'Người tiếp nhận', 'Chứng từ', 'Trạng thái hiện tại'] : category === 'inspections' ? ['Mã xe', 'Biển số', 'Tên xe / MMTB', 'Khu liên hợp', 'Đơn vị', 'Khu vực', 'Nhóm tài sản', 'Loại xe', 'Ngày kiểm định mới nhất', 'Hạn kiểm định', 'Ngày kiểm định tiếp theo', 'Kiểm định trong kỳ', 'Trạng thái hiện tại'] : vehicleLike ? ['Mã xe', 'Biển số', 'Tên xe / MMTB', 'Khu liên hợp', 'Đơn vị', 'Khu vực', 'Nhóm tài sản', 'Loại xe', 'Tình trạng kỹ thuật', 'Trạng thái hiện tại'] : ['Mã xe', 'Biển số', 'Tên xe / MMTB', 'Khu liên hợp', 'Đơn vị', 'Khu vực', 'Nhóm tài sản', 'Loại xe', 'Mã phiếu', 'Nguồn hồ sơ', 'Ngày lập / tiếp nhận', 'Ngày hoàn tất', 'Nội dung', 'Nguyên nhân', 'Kết quả xử lý', 'Chi phí thực tế (VND)', 'Trạng thái hiện tại'];
  return { data, headers };
}
export function fleetReportWorkbook(report: FleetReport, category: ReportCategory, rows: FleetReportRow[], scope: ReportExcelScope = 'all', context: ReportExportContext = {}) {
  const book = XLSX.utils.book_new();
  const { data, headers } = reportExcelData(category, rows, scope);
  const sheet = XLSX.utils.json_to_sheet(data, { header: headers });
  sheet['!cols'] = headers.map(() => ({ wch: 24 }));
  sheet['!autofilter'] = { ref: sheet['!ref'] || 'A1:A1' };
  XLSX.utils.book_append_sheet(book, sheet, 'Chi tiết');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ['Định dạng', 'FLEET_REPORT_V1'], ['Mã loại báo cáo', category], ['Mã KLH', context.complexCode || report.summary.map(row => row.id).sort().join(',')], ['Chế độ', scope], ['Bộ lọc', context.filters || ''], ['Phạm vi kiểm định', context.inspectionScope || ''],
    ['Báo cáo', REPORT_LABELS[category]], ['Kỳ', `${report.startDate} → ${report.endDate}`], ['Múi giờ', report.timezone], ['Ngày lấy dữ liệu', report.generatedAt],
    ['Số dòng sau lọc', rows.length], ['Số xe riêng biệt', new Set(rows.map(r => r.vehicleId)).size],
    ['Phạm vi', 'Hồ sơ xe và máy độc lập; không bao gồm nông cụ rời.'],
    ['Cách tính', category === 'transfers' ? 'Điều chuyển đã tiếp nhận hoàn tất trong kỳ; khu vực theo liên kết danh mục hiện tại.' : category === 'inspections' ? 'Thông tin kiểm định mới nhất và hạn hiện tại; không phải toàn bộ lịch sử giấy kiểm định.' : category === 'vehicles' || scope === 'current' ? 'Tình trạng tại ngày lấy dữ liệu; không phải tình trạng tại cuối kỳ quá khứ.' : 'Phiếu lập / tiếp nhận trong kỳ, trạng thái tại ngày lấy dữ liệu; gồm hồ sơ xưởng và phiếu nghiệp vụ cũ.'],
  ]), 'Thông tin báo cáo');
  if (scope === 'all' && (category === 'repairs' || category === 'maintenance')) {
    const current = currentServiceVehicles(report, category);
    const currentData = reportExcelData(category, current, 'current');
    const sheet = XLSX.utils.json_to_sheet(currentData.data, { header: currentData.headers });
    XLSX.utils.book_append_sheet(book, sheet, 'Xe hiện tại');
  }
  if (category === 'vehicles') {
    const summary = [...new Set(rows.map(r => r.complexCode))].map(code => {
      const vehicles = rows.filter(r => r.complexCode === code);
      const count = (statuses: string[]) => vehicles.filter(r => !r.liquidated && statuses.includes(r.status)).length;
      return { 'KLH': vehicles[0].complexName, 'Tổng xe': vehicles.length, 'Sẵn sàng / Vận hành': count(['HOAT_DONG', 'CHO_PHAN_CONG']), 'Hư hỏng / Sửa chữa': count(['SUA_CHUA']), 'Bảo dưỡng': count(['BAO_DUONG']), 'Đang sửa chữa / Bảo dưỡng': count(['DANG_XU_LY_XUONG']), 'Tạm dừng': count(['TAM_DUNG']), 'Loại biên': vehicles.filter(r => r.liquidated).length };
    });
    XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(summary, { header: ['KLH', 'Tổng xe', 'Sẵn sàng / Vận hành', 'Hư hỏng / Sửa chữa', 'Bảo dưỡng', 'Đang sửa chữa / Bảo dưỡng', 'Tạm dừng', 'Loại biên'] }), 'Tổng hợp KLH');
  }
  return book;
}
export function exportFleetReport(report: FleetReport, category: ReportCategory, rows: FleetReportRow[], scope: ReportExcelScope = 'all', context: ReportExportContext = {}) {
  XLSX.writeFile(fleetReportWorkbook(report, category, rows, scope, context), `Bao-cao-${category}-${scope}-${report.startDate}-${report.endDate}.xlsx`);
}
