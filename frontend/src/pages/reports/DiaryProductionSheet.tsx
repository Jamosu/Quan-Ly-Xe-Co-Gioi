import { dailyReportCellValue } from '../../utils/dailyReportFields';
import type { ReactNode } from 'react';
import type { DailyEntry } from '../../api/dailyReportsApi';
import { PRODUCTION_REPORT_FIELDS } from '../../utils/dispatchOrderReport';
import { RecordSheet } from './OperationSheet';

export function diaryProductionValues(row: DailyEntry) {
  const values = row.valuesJson;
  return {
    ...values,
    workDate: row.reportDate.slice(0, 10),
    implementName: [values.supplementalAssetCode, values.supplementalAssetName].filter(Boolean).join(' · ') || null,
    plannedOutput: null,
    driverOutput: values.reportedOutput ?? values.actualOutput,
    actualHours: values.actualHours ?? null,
  };
}

export function DiaryProductionSheet({ values, diaryCode, unit, title, editor, editedAt, sequence, editFields }: {
  values: Record<string, ReactNode>; diaryCode?: string; unit?: string;
  title?: ReactNode; editor?: ReactNode; editedAt?: ReactNode; sequence?: number;
  editFields?: Record<string, ReactNode>;
}) {
  const timestamp = typeof editedAt === 'string' && Number.isFinite(Date.parse(editedAt))
    ? new Date(editedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : editedAt;
  return <RecordSheet editable={!!editFields} label={editFields ? 'Chỉnh sửa số liệu' : 'Nhật ký công việc dạng bảng'} fields={[
    ['STT', sequence ?? 1],
    ...PRODUCTION_REPORT_FIELDS.map(({ key, label }) => [key === 'actualHours' ? 'Số giờ thực tế' : label, editFields?.[key] ?? dailyReportCellValue(key, values[key])] as const),
    ...(['workStartTime', 'workEndTime', 'lateEntryReason'] as const).map((key, index) =>
      [['Từ giờ', 'Đến giờ', 'Nguyên nhân nhập bù'][index], editFields?.[key] ?? values[key]] as const),
    ['Đơn vị', unit], ['Công việc được giao', title], ['Người chỉnh sửa', editor], ['Thời điểm sửa', timestamp],
    ['Mã nhật ký', diaryCode],
  ]} />;
}

