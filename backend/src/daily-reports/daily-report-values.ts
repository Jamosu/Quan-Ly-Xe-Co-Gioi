import { BadRequestException, ConflictException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { dailyWorkTimeError } from '../common/utils/daily-work-time';
import { completeDiaryMeterPair, diaryUserNotes, requiredDiaryMeasures } from '../common/utils/daily-diary-workflow';
import { SaveDailyReportDto } from './daily-reports.dto';

export type ReportValues = Record<string, string | number | null>;
export function planDiaryDemoId(label: string) {
  const hash = createHash('sha256').update('fleet-plan-diary-demo:' + label).digest('hex');
  return [hash.slice(0, 8), hash.slice(8, 12), '4' + hash.slice(13, 16), '8' + hash.slice(17, 20), hash.slice(20, 32)].join('-');
}

// Match both the fixture's ID and its original generated text to preserve any later user edits.
const demoNotes = new Map<string, string>();
for (let day = 0; day < 3; day++) {
  for (let item = 0; item < 6; item++) {
    demoNotes.set(planDiaryDemoId('diary-' + planDiaryDemoId(`work-${day}-${item}`)),
      'Dữ liệu mẫu DP1. Đã đối chiếu vị trí và khối lượng theo đoạn.');
  }
}
for (let item = 0; item < 2; item++) {
  demoNotes.set(planDiaryDemoId('unplanned-' + item), 'Dữ liệu mẫu. Xử lý sau mưa, đã thu dọn mặt đường.');
}

export function storedDiaryUserNotes(values: ReportValues, clientRequestId?: string) {
  const notes = diaryUserNotes(values);
  return values.notesEnteredByUser !== 1 && clientRequestId && demoNotes.get(clientRequestId) === notes ? '' : notes;
}

export function withDiaryUserNotes<T extends { valuesJson?: unknown; clientRequestId?: string }>(row: T): T {
  if (!row.valuesJson || typeof row.valuesJson !== 'object' || Array.isArray(row.valuesJson)) return row;
  const values = row.valuesJson as ReportValues;
  if (typeof values.notes !== 'string') return row;
  const notes = storedDiaryUserNotes(values, row.clientRequestId);
  return notes === values.notes ? row : { ...row, valuesJson: { ...values, notes } };
}
export function markProxyEntry(values: ReportValues, actor: { id: number; fullName?: string; permissionGroup?: { code?: string } | null }, prior?: ReportValues, enteredOnBehalf = false) {
  const proxyWriter = /^A04(?:_|$)/.test(actor.permissionGroup?.code || '') || enteredOnBehalf;
  if (!proxyWriter && prior?.entryMode !== 'ON_BEHALF') return values;
  const proxyId = proxyWriter ? actor.id : prior.proxyEnteredById;
  const proxyName = prior?.proxyEnteredById === proxyId ? String(prior.proxyEnteredByName || '') : actor.fullName?.trim();
  if (!proxyName) throw new BadRequestException('Không xác định được tên người nhập hộ. Vui lòng đăng nhập lại.');
  return { ...values, entryMode: 'ON_BEHALF', proxyEnteredByName: proxyName, proxyEnteredById: proxyId };
}
export function reportPeriod(query: { date?: string; month?: string; fromDate?: string; toDate?: string }) {
  if (query.fromDate != null || query.toDate != null) {
    if (!query.fromDate || !query.toDate || query.date || query.month) throw new BadRequestException('Chọn đủ từ ngày và đến ngày.');
    const gte = reportDay(query.fromDate), lte = reportDay(query.toDate);
    if (gte > lte) throw new BadRequestException('Đến ngày phải từ ngày bắt đầu.');
    return { gte, lte };
  }
  if (!!query.date === !!query.month) throw new BadRequestException('Chọn một tháng hoặc một ngày báo cáo.');
  if (query.date) return reportDay(query.date);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(query.month || '')) throw new BadRequestException('Tháng báo cáo không hợp lệ.');
  const first = reportDay(`${query.month}-01`);
  const last = new Date(first); last.setUTCMonth(last.getUTCMonth() + 1); last.setUTCDate(0);
  return { gte: first, lte: last };
}
export const reportDay = (value: string, writable = false, now = new Date()) => {
  const date = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) throw new BadRequestException('Ngày báo cáo không hợp lệ.');
  const today = new Date(new Date(now.getTime() + 7 * 3600000).toISOString().slice(0, 10) + 'T00:00:00Z');
  if (writable && (date > today || today.getTime() - date.getTime() > 3 * 86400000)) throw new BadRequestException('Chỉ nhập và xác nhận báo cáo từ ngày hiện tại trở về tối đa 3 ngày.');
  return date;
};
export function reportValues(dto: SaveDailyReportDto, snapshot: ReportValues): ReportValues {
  const timeError = dailyWorkTimeError(dto.workStartTime, dto.workEndTime);
  if (timeError) throw new BadRequestException(timeError);
  if (!dto.operatorName.trim() || !dto.workLocation.trim()) throw new BadRequestException('Nhập nhân sự vận hành và vị trí làm việc.');
  const numeric = Object.fromEntries(['meterStart', 'meterEnd', 'actualOutput', 'actualHours', 'idleHours', 'fuelRate', 'receivedFuel'].map(key => {
    const value = dto[key as keyof SaveDailyReportDto];
    if (value != null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) throw new BadRequestException('Số liệu thực tế phải là số không âm.');
    return [key, value ?? null];
  })) as Record<string, number | null>;
  if (numeric.meterEnd != null && numeric.meterStart == null) throw new BadRequestException('Nhập đồng hồ bắt đầu trước đồng hồ kết thúc.');
  if (numeric.meterStart != null && numeric.meterEnd != null && numeric.meterStart >= numeric.meterEnd)
    throw new BadRequestException('Đồng hồ bắt đầu phải nhỏ hơn đồng hồ kết thúc.');
  const total = numeric.meterStart != null && numeric.meterEnd != null ? Math.round((numeric.meterEnd - numeric.meterStart) * 1e6) / 1e6 : null;
  if ((numeric.actualHours ?? 0) + (numeric.idleHours ?? 0) > 24 || dto.meterType === 'HOURS' && total != null && total > 24) throw new BadRequestException('Tổng giờ thực tế và không hoạt động không quá 24 giờ/ngày; chênh lệch đồng hồ giờ không quá 24.');
  if ((numeric.actualOutput ?? 0) > 0 && !dto.outputUnit?.trim()) throw new BadRequestException('Nhập đơn vị tính cho khối lượng thực tế.');
  if (total != null && numeric.fuelRate != null && !Number.isFinite(total * numeric.fuelRate)) throw new BadRequestException('Số liệu nhiên liệu vượt giới hạn tính toán.');
  return { ...snapshot, ...numeric, ...(dto.workStartTime !== undefined || dto.workEndTime !== undefined ? { workStartTime: dto.workStartTime || null, workEndTime: dto.workEndTime || null } : {}), workDate: dto.reportDate, operatorName: dto.operatorName.trim(), workLocation: dto.workLocation.trim(), outputUnit: dto.outputUnit?.trim() || '', notes: dto.notes?.trim() || '', operatingTotal: total,
    ...(dto.lateEntryReason !== undefined ? { lateEntryReason: dto.lateEntryReason.trim() } : {}),
    standardFuel: total != null && numeric.fuelRate != null ? Math.round(total * numeric.fuelRate * 1e6) / 1e6 : null };
}
export function assertDiaryDate(dateText: string, now = new Date()) {
  const today = new Date(+now + 7 * 3600000).toISOString().slice(0, 10);
  if (reportDay(dateText) > reportDay(today)) throw new BadRequestException('Không nhập hoặc xác nhận nhật ký tương lai.');
}
export function assertDailyTotals(values: ReportValues, rows: Array<{ meterType: string; valuesJson: unknown }>, meterType: string, allowBothMeters = false) {
  const workHours = (v: ReportValues, type: string) => Number(v.actualHours ?? (type === 'HOURS' ? v.operatingTotal ?? (v.meterStart != null && v.meterEnd != null ? Number(v.meterEnd) - Number(v.meterStart) : 0) : 0));
  const hours = rows.reduce((sum, row) => { const v = row.valuesJson as ReportValues; return sum + workHours(v, row.meterType) + Number(v.idleHours ?? 0); }, workHours(values, meterType) + Number(values.idleHours ?? 0));
  if (hours > 24 + 1e-6) throw new ConflictException('Tổng giờ của các dòng cùng xe/MMTB trong ngày vượt 24 giờ.');
  if (values.jobUsage !== 'DOWNTIME' && !allowBothMeters && rows.some(row => row.meterType !== meterType && (row.valuesJson as ReportValues).jobUsage !== 'DOWNTIME'))
    throw new ConflictException('Các dòng cùng xe/MMTB trong ngày phải dùng cùng loại đồng hồ.');
  if (values.meterStart != null && values.meterEnd != null && rows.filter(row=>row.meterType===meterType && ((row.valuesJson as ReportValues).meterChangeId ?? null) === (values.meterChangeId ?? null)).some(row => {
    const v = row.valuesJson as ReportValues;
    return v.meterStart != null && v.meterEnd != null && Number(v.meterStart) < Number(values.meterEnd) && Number(v.meterEnd) > Number(values.meterStart);
  })) throw new ConflictException('Khoảng đồng hồ bị trùng với dòng báo cáo khác của xe/MMTB trong ngày.');
}
export function assertReady(values: ReportValues) {
  if (values.jobUsage === 'DOWNTIME') {
    if (values.idleHours == null || Number(values.idleHours) <= 0)
      throw new BadRequestException('Nhập số giờ không hoạt động lớn hơn 0 cho dòng xe nghỉ.');
    return;
  }
  if (!completeDiaryMeterPair(values.meterStart, values.meterEnd))
    throw new BadRequestException('Trước khi gửi, để trống cả hai ô đồng hồ hoặc nhập đủ chỉ số đầu và cuối.');
  if (requiredDiaryMeasures.some(key => values[key] == null))
    throw new BadRequestException('Trước khi gửi, nhập đủ khối lượng, giờ ngừng và nhiên liệu thực nhận (có thể bằng 0).');
}
