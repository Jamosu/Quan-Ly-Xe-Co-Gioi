import type { SheetReportRow } from '../work-orders/dispatch-sheet-import.service';

export const COMPACT_REPORT_FIELDS = [
  ['workDate', 'Ngày làm việc'], ['equipmentName', 'Tên MMTB'], ['equipmentCode', 'Mã MMTB'],
  ['implementName', 'Thiết bị gắn kéo'], ['operatorName', 'Tên nhân sự vận hành'],
  ['teamLeaderName', 'Tên đội trưởng quản lý'], ['workLocation', 'Khu vực - Vị trí làm việc'],
  ['jobCode', 'Mã công việc'], ['jobName', 'Hạng mục công việc'],
  ['meterStart', 'Chỉ số đồng hồ giờ/km bắt đầu'], ['meterEnd', 'Chỉ số đồng hồ giờ/km kết thúc'],
  ['operatingTotal', 'Tổng giờ/km hoạt động'], ['outputUnit', 'ĐVT'],
  ['plannedOutput', 'Năng suất dự kiến'], ['driverOutput', 'Năng suất tài xế nhập'], ['actualOutput', 'Năng suất thực tế'],
  ['actualHours', 'Số giờ hoạt động'], ['idleHours', 'Giờ nghỉ'],
  ['fuelRate', 'Định mức nhiên liệu l/h hoặc l/km'], ['standardFuel', 'Tiêu hao theo định mức (l)'],
  ['receivedFuel', 'Nhiên liệu thực nhận (l)'], ['notes', 'Ghi chú'],
] as const;

export function compactReportValues(row: SheetReportRow): Record<string, string | number | null> {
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
    driverOutput: data?.driver?.values.actualOutput ?? (row.fleetDiary ? row.values.actualOutput : null),
    actualOutput: data ? data.manager?.values.actualOutput ?? null : row.values.actualOutput,
    actualHours: data ? hours : row.values.actualHours,
    idleHours: rest ?? null,
    notes: row.values.notes ?? '',
  };
}
