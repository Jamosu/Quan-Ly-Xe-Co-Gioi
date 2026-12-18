export const planHeaders = [
  'STT', 'Hạng mục công việc', 'Vị trí', 'ĐVT', 'Khối lượng', 'Thời gian bắt đầu', 'Thời gian hoàn thành', 'Ghi chú – Diễn giải',
];

export const planAssignmentColumns = {
  date: 'Ngày làm việc',
  vehicleCode: 'Mã xe/MMTB',
  driverName: 'Tên tài xế',
  leaderName: 'Tên đội trưởng',
  quantity: 'Khối lượng giao',
  startTime: 'Giờ bắt đầu',
  endTime: 'Giờ kết thúc',
  supplementalCode: 'Mã thiết bị bổ sung',
  notes: 'Ghi chú phân công',
} as const;

export const planAssignmentCodes = {
  batchCode: 'Mã hạng mục kế hoạch',
  workCode: 'ID giao việc',
  planCode: 'ID kế hoạch',
} as const;

export const legacyPlanPersonnelColumns = { driverName: 'Mã tài xế', leaderName: 'Mã đội trưởng' } as const;
export const defaultPlanAssignmentHours = { start: '07:00', end: '17:00' } as const;

export const planAssignmentSheet = 'Giao công việc';
export const planAssignmentUnitHeader = 'Đơn vị thực hiện';
export const planAssignmentReferenceHeader = 'Căn cứ kế hoạch / Hạng mục';
export const planAssignmentRowLimit = 200;

export const planAssignmentNameColumns = { vehicleName: 'Tên xe/MMTB', supplementalName: 'Tên thiết bị bổ sung' } as const;
export const outsideWorkSheet = 'Công việc phát sinh';
export const outsideWorkColumns = {
  date: planAssignmentColumns.date,
  startTime: planAssignmentColumns.startTime,
  endTime: planAssignmentColumns.endTime,
  jobName: 'Hạng mục công việc',
  jobCode: 'Mã công việc',
  workLocation: 'Vị trí',
  vehicleCode: planAssignmentColumns.vehicleCode,
  supplementalCode: planAssignmentColumns.supplementalCode,
  driverName: planAssignmentColumns.driverName,
  leaderName: 'Đội trưởng quản lý',
  unit: planAssignmentUnitHeader,
  outputUnit: 'ĐVT',
  quantity: planAssignmentColumns.quantity,
  notes: 'Ghi chú công việc',
} as const;
export const assignmentReferenceSheets = [
  { kind: 'vehicles', sheet: 'Xe MMTB', input: planAssignmentColumns.vehicleCode, output: planAssignmentNameColumns.vehicleName },
  { kind: 'drivers', sheet: 'Tài xế', input: planAssignmentColumns.driverName, output: undefined },
  { kind: 'leaders', sheet: 'Đội trưởng', input: planAssignmentColumns.leaderName, output: undefined },
  { kind: 'supplements', sheet: 'Thiết bị bổ sung', input: planAssignmentColumns.supplementalCode, output: planAssignmentNameColumns.supplementalName },
] as const;

interface AssignmentReferenceEntry { code: string; name: string }
export interface AssignmentReferenceUnit {
  id: number;
  name: string;
  vehicles: AssignmentReferenceEntry[];
  drivers: AssignmentReferenceEntry[];
  leaders: AssignmentReferenceEntry[];
  supplements: (AssignmentReferenceEntry & { kind: 'VEHICLE' | 'IMPLEMENT' })[];
}

export const excelChoiceLabel = (code: string, name: string, context?: string) => [code, name, context].filter(Boolean).join(' · ');
export const excelChoiceKey = (value: string) => value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLocaleLowerCase('vi-VN');
export const excelChoiceCode = (value: string) => value.split(' · ')[0].trim();
export const excelAssetKind = (kind: 'VEHICLE' | 'IMPLEMENT') => kind === 'VEHICLE' ? 'Xe/MMTB' : 'Nông cụ/thiết bị';
