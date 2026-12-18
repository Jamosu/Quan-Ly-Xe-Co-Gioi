import type { DailyEntry } from '../../api/dailyReportsApi';
import type { FleetWorkEntry } from '../../api/fleetWorkApi';
import { fleetLocalDay } from '../../../../backend/src/common/utils/fleet-record-code';

const localTime = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false });
const assetLabel = (code?: string | number | null, name?: string | number | null) => [code, name].filter(Boolean).join(' · ') || null;

export function assignmentFields(row: FleetWorkEntry, includeQuantity = true) {
  const { snapshotJson: work } = row;
  const primaryKey = row.vehicleId ? 'VEHICLE:' + row.vehicleId : 'IMPLEMENT:' + row.implementId;
  return [
    ['Ngày làm việc', fleetLocalDay(row.startAt).split('-').reverse().join('/')],
    ['Bắt đầu', localTime.format(new Date(row.startAt))], ['Kết thúc', localTime.format(new Date(row.endAt))],
    ['Đơn vị', work.unitName], ['Hạng mục', row.title], ['Công việc danh mục', assetLabel(work.jobCode, work.jobName)],
    ['Vị trí', row.workLocation], ['ĐVT', row.outputUnit],
    ['Xe/MMTB', work.supplementalAssetKey === primaryKey ? null : assetLabel(work.assetCode, work.assetName)],
    ['Khác xe', assetLabel(work.supplementalAssetCode, work.supplementalAssetName)],
    ['Tài xế', work.driverName], ['Đội trưởng quản lý', work.teamLeaderName],
    ...(includeQuantity ? [['Khối lượng giao', row.plannedQuantity] as const] : []),
    ['Ghi chú công việc', row.notes],
  ] as const;
}

export function diaryMeasurementFields(row: DailyEntry) {
  const v = row.valuesJson;
  let fenceName = v.workFenceId || null;
  if (typeof v.workFenceSnapshot === 'string') {
    try {
      const fence = JSON.parse(v.workFenceSnapshot);
      if (typeof fence?.name === 'string') fenceName = fence.name;
    } catch {
      // A historical snapshot can be incomplete. Keep the recorded identifier.
    }
  }
  return [
    ['Loại đồng hồ', row.meterType === 'HOURS' ? 'Giờ máy' : 'Kilômét'],
    ['Đồng hồ áp dụng', row.meterChangeId == null ? 'Ban đầu' : '#' + row.meterChangeId],
    ['Đồng hồ đầu', v.meterStart], ['Đồng hồ cuối', v.meterEnd], ['Tổng giờ/km hoạt động', v.operatingTotal],
    ['Giờ làm thực tế', v.actualHours ?? (row.meterType === 'HOURS' ? v.operatingTotal : null)],
    ['Giờ ngừng', v.idleHours], ['Định mức nhiên liệu', v.fuelRate],
    ['Tiêu hao theo định mức (lít)', v.standardFuel], ['Ranh giới vị trí làm việc', fenceName],
    ['Nguyên nhân nhập bù', v.lateEntryReason || null], ['Ghi chú nhật ký', v.notes || null],
  ] as const;
}

