import { monthlyManagementSheet } from './monthlyManagementSheet';
import * as XLSX from 'xlsx';
import { BC08_DECISION_LABELS, OperationalReport, OperationQuery } from '../api/fleetOperationsApi';
import { dayActivityLabels } from '../pages/reports/DiaryControlsPage';
export function fuelComparison({ standardFuel, receivedFuel }: { standardFuel: number | null; receivedFuel: number | null }) {
  return {
    difference: standardFuel != null && receivedFuel != null ? Math.round((standardFuel - receivedFuel) * 1e6) / 1e6 : null,
    ratio: standardFuel != null && standardFuel > 0 && receivedFuel != null ? receivedFuel / standardFuel * 100 : null,
  };
}

export function monthlyReportMetrics(data: OperationalReport) {
  return {
    'Giờ đã xác nhận': data.hours,
    'Nhóm năng suất có nhật ký': data.productivity.length,
    'Nhiên liệu thực nhận (lít)': data.receivedFuel,
    'Nhiên liệu định mức (lít)': data.standardFuel,
    'Đợt công việc': data.batches.length,
    'Ngoại lệ vận hành': data.exceptions.length,
    'Biên bản kiểm tra': data.inspections.length,
    'Tỷ lệ đúng hạn D+3 (%)': data.compliance.onTimeRate,
  };
}

export function historicalRegistryUnit(row: OperationalReport['registry'][number], unitName: (id: number) => string) {
  if (row.unitId != null) return unitName(row.unitId);
  return row.allocationId != null ? 'Thu hồi / Chưa phân bổ' : 'Chưa đủ căn cứ phân bổ';
}

export function operationalWorkbook(data: OperationalReport, onlyCode?: string, filter?: OperationQuery) {
  const workbook = XLSX.utils.book_new(), unitName = (id: number | null) => data.units.find(row => row.id === id)?.name || 'Chưa phân bổ / ngoài phạm vi';
  const append = (name: string, rows: object[]) => { if (!onlyCode || !name.startsWith('BC') || name.startsWith(onlyCode + ' ')) XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), name); };
  append('Pham vi va dinh nghia', [{ 'Từ ngày': data.from, 'Đến ngày': data.to, ...(filter ? { 'KLH': filter.complexCode || 'Tất cả trong phạm vi', 'Khu vực': filter.regionCode || 'Tất cả trong phạm vi', 'XN chọn': filter.managementUnitId ? unitName(filter.managementUnitId) : '', 'Nhóm xe': filter.assetGroup || '', 'Loại xe': data.filterOptions?.types.find(row => row.id === filter.vehicleTypeId)?.name || filter.vehicleTypeId || '', 'Công việc': data.filterOptions?.jobs.find(row => row.id === filter.jobId)?.name || filter.jobId || '' } : {}), 'Phạm vi đơn vị cơ giới': data.unitSummary.map(row => row.name).join('; '), 'Nguồn chính thức': data.registryAsOf ? 'Giao nhận, phiếu mượn và nhật ký đã duyệt tại ngày xem' : 'Nhật ký và tình trạng đã duyệt', 'Tuân thủ D+3': 'Số xe-ngày đã hết hạn được nhập và xác nhận đúng hạn / số xe-ngày đã hết hạn. Còn hạn tách riêng.', 'GNVC': data.integrations.GNVC, 'Xe công vụ': data.integrations.COMPANY_CAR, 'Chế tài': data.sanctions, 'Nhiên liệu': 'Số lít được cấp; không phải đo tiêu hao. Cảnh báo theo tháng tại mục Ngoại lệ vận hành.', 'Ghi chú': data.note }]);
  append('BC01 Ho so', data.registry.map(row => ({ 'Mã xe': row.code, 'Tên xe': row.name, 'Loại xe': row.vehicleType, 'Nhóm': row.assetGroup, 'Đơn vị cơ giới ngày cuối kỳ': data.registryAsOf ? historicalRegistryUnit(row, unitName) : unitName(row.unitId), 'Phiếu hiệu lực': row.allocationId, 'Căn cứ phân bổ': row.allocationBasis })));
  append('BC02 Su dung', data.usage.map(row => ({ 'Mã xe': row.code, 'Tên xe': row.name, 'Đơn vị cơ giới ngày cuối': unitName(row.reportUnitId), 'Tình trạng ngày cuối': dayActivityLabels[row.activity], 'Ngày được sử dụng': row.allocatedDays, 'Ngày làm việc': row.workingDays, 'Tỷ lệ sử dụng (%)': row.utilization, 'Giờ': row.hours })));
  append('BC02 Theo XN', data.unitSummary.map(row => ({ 'Đơn vị cơ giới': row.name, 'Tổng xe ngày cuối': row.total, 'Hoạt động': row.working, 'Tỷ lệ hoạt động (%)': row.total ? row.working / row.total * 100 : null, ...Object.fromEntries(Object.entries(row.states).map(([key, value]) => [dayActivityLabels[key], value])) })));
  append('BC03 Nang suat', data.productivity.map(row => ({ 'Loại xe': row.vehicleTypeName, 'Công việc': row.jobName, 'ĐVT': row.outputUnit, 'Sản lượng': row.quantity, 'Giờ': row.hours, 'Năng suất thực tế': row.actualProductivity, 'Định mức': row.norm, 'Đạt (%)': row.attainment })));
  append('BC03 Xe tai xe', data.productivityByAsset.map(row => ({ 'Mã xe': row.code, 'Tài xế / vận hành': row.operator, 'Công việc': row.jobName, 'ĐVT': row.outputUnit, 'Sản lượng': row.quantity, 'Giờ': row.hours, 'Thực tế / giờ': row.actualProductivity, 'Định mức / giờ': row.norm, 'Đạt (%)': row.attainment })));
  append('BC04 Nhien lieu', (data.fuelUsage ?? data.usage).map(row => ({ 'Mã xe': row.code, 'Đơn vị ghi nhận': unitName(row.reportUnitId), 'Nhiên liệu định mức (l)': row.standardFuel, 'Nhiên liệu cấp (l)': row.receivedFuel, 'Định mức − Thực nhận (l)': fuelComparison(row).difference, 'Tỷ lệ cấp / định mức (%)': fuelComparison(row).ratio, 'Lưu ý': 'Tham khảo kỳ; ngưỡng cảnh báo tháng tại mục Ngoại lệ vận hành' })));
  append('BC05 Tien do', data.batches.map(row => ({ 'Đợt': row.id, 'Đơn vị cơ giới': unitName(row.managementUnitId), 'Công việc': row.title, 'Vị trí': row.workLocation, 'Bắt đầu': row.startDate.slice(0, 10), 'Đã kết thúc': row.closedAt, 'ĐVT': row.outputUnit, 'Mục tiêu': row.targetQuantity, 'Phát sinh trong kỳ': row.periodQuantity, 'Lũy kế đến ngày cuối': row.quantity, 'Hoàn thành (%)': row.progress, 'Ngày hoạt động': row.days, 'Giờ': row.hours, 'Xe tham gia': row.assets, 'Nhiên liệu cấp (l)': row.receivedFuel })));
  append('BC06 Ngoai le', data.exceptions.map(row => ({ 'Mã': row.id, 'Đơn vị cơ giới': unitName(row.managementUnitId), 'Loại': row.alertType, 'Nội dung': row.title, 'Trạng thái': row.status, 'Kết quả đối chiếu': row.evidence?.state, 'Căn cứ': row.evidence?.reason, 'Giải trình': row.explanation?.id, 'Trạng thái giải trình': row.explanation?.status })));
  append('BC06 Kiem tra', data.inspections.map(row => ({ 'Biên bản': row.id, 'Đơn vị cơ giới': unitName(row.managementUnitId), 'Mã xe': row.assetCode, 'Ngày kiểm tra': row.inspectedAt, 'Phân loại': row.classification, 'Khắc phục': row.status, 'Hạn': row.dueAt, 'Giải trình': row.explanation?.id, 'Trạng thái giải trình': row.explanation?.status })));
  append('BC07 Tuan thu', data.unitSummary.map(row => ({ 'Đơn vị cơ giới': row.name, 'Xe-ngày cần báo cáo': row.compliance.expectedDays, 'Đúng hạn': row.compliance.onTime, 'Trễ hạn': row.compliance.late, 'Quá hạn chưa hoàn tất': row.compliance.missing, 'Chờ duyệt trong hạn': row.compliance.pending, 'Còn hạn chưa gửi': row.compliance.withinDeadline, 'Đã hết hạn D+3': row.compliance.dueDays, 'Đúng hạn trong mẫu số': row.compliance.dueOnTime, 'Thiếu dấu thời gian': row.compliance.unverified, 'Thiếu thời gian trong mẫu số': row.compliance.dueUnverified, 'Tỷ lệ đúng hạn (%)': row.compliance.onTimeRate })));
  append('BC07 Dau moi', data.contactCompliance.map(row => ({ 'Đầu mối': row.name, 'Đơn vị cơ giới': unitName(row.managementUnitId), 'Vai trò': row.contactRole, 'Từ': row.effectiveFrom, 'Đến': row.effectiveTo, 'Kết thúc sớm': row.revokedAt, 'Xe-ngày được giao': row.compliance.expectedDays, 'Đúng hạn': row.compliance.onTime, 'Trễ': row.compliance.late, 'Quá hạn chưa hoàn tất': row.compliance.missing, 'Đúng hạn (%)': row.compliance.onTimeRate })));
  append('BC08 Tong hop', Object.entries(BC08_DECISION_LABELS).map(([result, label]) => ({ 'Kết quả': label, 'Số phiếu': data.decisionCounts?.[result] ?? null })));
  append('BC08 Nhu cau', data.demand.map(row => ({ 'Yêu cầu': row.id, 'Đơn vị cơ giới': unitName(row.unitId), 'Loại xe': row.vehicleTypeName, 'Cần': row.quantity, 'Đáp ứng': row.fulfilled, 'Còn thiếu': Math.max(0, row.quantity - row.fulfilled), 'Giờ đáp ứng': row.responseHours, 'Phiếu giao nhận liên kết': row.linkedTransfers.map(id => `GN-${id}`).join(', '), 'Phiếu mượn liên kết': row.linkedBorrowings?.join(', '), 'Trạng thái': row.stage })));
  append('BC08 Quyet dinh', data.decisions.map(row => ({ 'Phiếu': row.id, 'Mã xe': row.assetCode, 'Loại': row.kind, 'Trạng thái': row.stage, 'Kết quả quyết định': BC08_DECISION_LABELS[row.result || 'UNRECORDED'] || row.result, 'Ngày quyết định': row.decisionDate, 'Đơn vị đề xuất': row.proposedUnitId == null ? null : unitName(row.proposedUnitId), 'Đơn vị quyết định': row.decidedUnitId == null ? null : unitName(row.decidedUnitId), 'Hiệu lực': row.effectiveAt })));
  append('BC08 Muon', data.loans.map(row => ({ 'Phiếu': row.code, 'Xe': row.assetCode, 'Đơn vị cho mượn': row.fromUnitName, 'Đơn vị mượn': row.toUnitName, 'Bắt đầu': row.startAt, 'Hạn trả': row.endAt, 'Đã trả': row.returnedAt, 'Trạng thái': row.stage, 'Quá hạn ngày cuối kỳ': row.overdue ? 'Có' : 'Không', 'Sai lệch khi trả': row.discrepancy?.description, 'Trách nhiệm': row.discrepancy?.responsibility, 'Kết quả xử lý': row.discrepancy?.resolution })));
  append('BC09 Tong hop', [{ 'Từ ngày': data.from, 'Đến ngày': data.to, ...monthlyReportMetrics(data), 'Xe-ngày quá hạn chưa hoàn tất': data.compliance.missing, 'Mẫu': 'Tổng hợp vận hành, năng suất, nhiên liệu, tiến độ, ngoại lệ và tuân thủ; lưới xe/ngày theo cấu trúc báo cáo hiệu quả MMTB 2026.' }]);
  if (!onlyCode || onlyCode === 'BC09') XLSX.utils.book_append_sheet(workbook, monthlyManagementSheet(data), 'BC09 Theo ngay');
  workbook.SheetNames = [...workbook.SheetNames.filter(name => name.startsWith('BC09')), ...workbook.SheetNames.filter(name => !name.startsWith('BC09'))];
  return workbook;
}
