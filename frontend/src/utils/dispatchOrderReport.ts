export const DISPATCH_REPORT_SOURCES = [
  { id: 'delivery', label: 'Giao nhận vận chuyển' },
  { id: 'internal', label: 'Vận chuyển nội bộ' },
  { id: 'production', label: 'Điều xe sản xuất' },
] as const;
export type DispatchReportSource = typeof DISPATCH_REPORT_SOURCES[number]['id'];
export const BCN_SOURCE_FIELDS = [
  { index: 0, label: 'Bộ phận' }, { index: 4, label: 'Công suất' },
  { index: 6, label: 'Tên thiết bị' }, { index: 7, label: 'Mã thiết bị' },
  { index: 17, label: 'Khối lượng định mức KL/ca' }, { index: 20, label: 'Định mức nhiên liệu NL/ca' },
] as const;

export interface DispatchComparisonEntry {
  values: Record<string, string | number | null>; enteredBy: string; enteredAt: string | null; status: string;
  fuelLiters?: number | null; reason?: string | null;
}
export interface DispatchReportRow {
  id: string; values: Record<string, string | number | null>; enteredBy: string; source: string; unitName: string;
  firstEnteredAt?: string | null; sequence?: number;
  fleetDiary?: { reportId: number; displayCode?: string; approvedBy: string; approvedAt: string; onBehalf: boolean; implementName: string | null; assignmentTitle: string | null; lastEditorName?: string | null; lastEditedAt?: string | null; reportedOutput?: number | null };
  orderCode?: string; status?: string; workOrderStatus?: string; reportStatus?: string;
  importSource?: { format: string; fileName: string; sheetName: string; rowNumber: number | null; values: Array<string | number | null> };
  comparison?: { planned: DispatchComparisonEntry; driver: DispatchComparisonEntry | null; manager: DispatchComparisonEntry | null; driverHistoryMissing: boolean; startAt: string; endAt: string; implementName: string | null; reviewedBy: string | null; reviewedAt: string | null; assignmentReleased?: boolean };
}

export function productionReportValues(row: DispatchReportRow): DispatchReportRow['values'] {
  const data = row.comparison;
  const rest = data ? data.manager?.values.idleHours ?? data.driver?.values.idleHours ?? data.planned.values.idleHours : row.values.idleHours;
  const duration = data ? (Date.parse(data.endAt) - Date.parse(data.startAt)) / 3600000 : NaN;
  const restHours = rest === null || rest === undefined || rest === '' ? NaN : Number(rest);
  const hours = Number.isFinite(duration) && Number.isFinite(restHours) && restHours >= 0 && duration >= restHours ? Math.round((duration - restHours) * 1000000) / 1000000 : null;
  const importedImplement = row.importSource?.format === 'BCN23'
    ? [row.importSource.values[7], row.importSource.values[6]].filter(value => value !== null && value !== undefined && value !== '').join(' · ') : null;
  return {
    ...row.values,
    implementName: data?.implementName ?? row.fleetDiary?.implementName ?? importedImplement,
    plannedOutput: data?.planned.values.actualOutput ?? null,
    driverOutput: data?.driver?.values.actualOutput ?? (row.fleetDiary ? row.fleetDiary.reportedOutput ?? row.values.actualOutput : null),
    // An imported result has no driver/manager history; keep it as supplied by the file.
    actualOutput: data ? data.manager?.values.actualOutput ?? null : row.values.actualOutput,
    actualHours: data ? hours : row.values.actualHours,
    idleHours: rest ?? null,
    notes: row.values.notes ?? '',
  };
}

// B:T of CGTC AD, in source order. DataTable supplies column A (STT).
export const DISPATCH_REPORT_FIELDS = [
  { key: 'workDate', label: 'Ngày làm việc', group: 'Làm việc' },
  { key: 'equipmentName', label: 'Tên MMTB', group: 'MMTB và nhân sự' },
  { key: 'equipmentCode', label: 'Mã MMTB', group: 'MMTB và nhân sự' },
  { key: 'operatorName', label: 'Tên nhân sự vận hành', group: 'MMTB và nhân sự' },
  { key: 'teamLeaderName', label: 'Tên đội trưởng quản lý', group: 'MMTB và nhân sự' },
  { key: 'workLocation', label: 'Khu vực - Vị trí làm việc', group: 'Công việc' },
  { key: 'jobCode', label: 'Mã công việc', group: 'Công việc' },
  { key: 'jobName', label: 'Hạng mục công việc', group: 'Công việc' },
  { key: 'meterStart', label: 'Chỉ số đồng hồ giờ/km bắt đầu', group: 'Đồng hồ' },
  { key: 'meterEnd', label: 'Chỉ số đồng hồ giờ/km kết thúc', group: 'Đồng hồ' },
  { key: 'operatingTotal', label: 'Tổng giờ/km hoạt động', group: 'Đồng hồ' },
  { key: 'outputUnit', label: 'ĐVT', group: 'Năng suất hoạt động' },
  { key: 'actualOutput', label: 'Khối lượng thực tế', group: 'Năng suất hoạt động' },
  { key: 'actualHours', label: 'Số giờ thực tế', group: 'Năng suất hoạt động' },
  { key: 'idleHours', label: 'Số giờ không hoạt động', group: 'Năng suất hoạt động' },
  { key: 'fuelRate', label: 'Định mức nhiên liệu l/h hoặc l/km', group: 'Quản trị nhiên liệu' },
  { key: 'standardFuel', label: 'Tiêu hao theo định mức (l)', group: 'Quản trị nhiên liệu' },
  { key: 'receivedFuel', label: 'Nhiên liệu thực nhận (l)', group: 'Quản trị nhiên liệu' },
  { key: 'notes', label: 'Ghi chú', group: 'Ghi chú' },
] as const;

export const PRODUCTION_REPORT_FIELDS = DISPATCH_REPORT_FIELDS.flatMap<{ key: string; label: string; group: string }>(field => {
  if (field.key === 'equipmentCode') return [field, { key: 'implementName', label: 'Thiết bị gắn kéo', group: field.group }];
  if (field.key === 'actualOutput') return [
    { ...field, key: 'plannedOutput', label: 'Năng suất dự kiến' },
    { ...field, key: 'driverOutput', label: 'Năng suất tài xế nhập' },
    { ...field, label: 'Năng suất thực tế' },
  ];
  return [{ ...field, label: field.key === 'actualHours' ? 'Số giờ hoạt động' : field.key === 'idleHours' ? 'Giờ nghỉ' : field.label }];
});

