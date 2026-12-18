import { BadRequestException, ConflictException } from '@nestjs/common';
import { SaveDailyReportDto } from './daily-reports.dto';

export type ReportValues = Record<string, string | number | null>;
export function markProxyEntry(values: ReportValues, actor: { id: number; fullName?: string; permissionGroup?: { code?: string } | null }, prior?: ReportValues, enteredOnBehalf = false) {
  const proxyWriter = /^A04(?:_|$)/.test(actor.permissionGroup?.code || '') || enteredOnBehalf;
  if (!proxyWriter && prior?.entryMode !== 'ON_BEHALF') return values;
  const proxyId = proxyWriter ? actor.id : prior.proxyEnteredById;
  const proxyName = prior?.proxyEnteredById === proxyId ? String(prior.proxyEnteredByName || '') : actor.fullName?.trim();
  if (!proxyName) throw new BadRequestException('Không xác định được tên người nhập hộ. Vui lòng đăng nhập lại.');
  const prefix = `${proxyName} Nhập Hộ.`, previousPrefix = prior?.proxyEnteredByName ? `${prior.proxyEnteredByName} Nhập Hộ.` : '';
  let notes = String(values.notes || '');
  if (previousPrefix && notes.startsWith(previousPrefix)) notes = notes.slice(previousPrefix.length).trimStart();
  values.notes = notes.startsWith(prefix) ? notes : `${prefix}${notes ? ` ${notes}` : ''}`;
  if (String(values.notes).length > 2000) throw new BadRequestException('Ghi chú quá dài sau khi thêm tên người nhập hộ. Vui lòng rút gọn nội dung.');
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
  if (!dto.operatorName.trim() || !dto.workLocation.trim()) throw new BadRequestException('Nhập nhân sự vận hành và vị trí làm việc.');
  const numeric = Object.fromEntries(['meterStart', 'meterEnd', 'actualOutput', 'actualHours', 'idleHours', 'fuelRate', 'receivedFuel'].map(key => {
    const value = dto[key as keyof SaveDailyReportDto];
    if (value != null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) throw new BadRequestException('Số liệu thực tế phải là số không âm.');
    return [key, value ?? null];
  })) as Record<string, number | null>;
  if (numeric.meterEnd != null && numeric.meterStart == null) throw new BadRequestException('Nhập đồng hồ bắt đầu trước đồng hồ kết thúc.');
  const total = numeric.meterStart != null && numeric.meterEnd != null ? Math.round((numeric.meterEnd - numeric.meterStart) * 1e6) / 1e6 : null;
  if (total != null && total < 0) throw new BadRequestException('Đồng hồ kết thúc không được nhỏ hơn bắt đầu.');
  if ((numeric.actualHours ?? 0) + (numeric.idleHours ?? 0) > 24 || dto.meterType === 'HOURS' && total != null && (total > 24 || (numeric.actualHours ?? 0) > total)) throw new BadRequestException('Tổng giờ không quá 24 giờ/ngày; giờ thực tế không vượt chênh lệch đồng hồ giờ.');
  if ((numeric.actualOutput ?? 0) > 0 && !dto.outputUnit?.trim()) throw new BadRequestException('Nhập đơn vị tính cho khối lượng thực tế.');
  if (total != null && numeric.fuelRate != null && !Number.isFinite(total * numeric.fuelRate)) throw new BadRequestException('Số liệu nhiên liệu vượt giới hạn tính toán.');
  return { ...snapshot, ...numeric, workDate: dto.reportDate, operatorName: dto.operatorName.trim(), workLocation: dto.workLocation.trim(), outputUnit: dto.outputUnit?.trim() || '', notes: dto.notes?.trim() || '', operatingTotal: total,
    ...(dto.lateEntryReason !== undefined ? { lateEntryReason: dto.lateEntryReason.trim() } : {}),
    standardFuel: total != null && numeric.fuelRate != null ? Math.round(total * numeric.fuelRate * 1e6) / 1e6 : null };
}
export function assertLateEntryReason(dateText: string, reason: string | undefined, prior?: { createdAt: Date; lateEntryReason?: unknown }, now = new Date()) {
  const today = reportDay(new Date(+now + 7 * 3600000).toISOString().slice(0, 10));
  if (+today - +reportDay(dateText) <= 3 * 86400000) return;
  if (prior && +reportDay(new Date(+prior.createdAt + 7 * 3600000).toISOString().slice(0, 10)) - +reportDay(dateText) <= 3 * 86400000) return;
  if (!(reason?.trim() || String(prior?.lateEntryReason || '').trim())) throw new BadRequestException('Nhập nguyên nhân nhập bù cho ngày đã quá D+3.');
}
export function assertDailyTotals(values: ReportValues, rows: Array<{ meterType: string; valuesJson: unknown }>, meterType: string, allowBothMeters = false) {
  const workHours = (v: ReportValues, type: string) => Number(v.actualHours ?? (type === 'HOURS' ? v.operatingTotal ?? (v.meterStart != null && v.meterEnd != null ? Number(v.meterEnd) - Number(v.meterStart) : 0) : 0));
  const hours = rows.reduce((sum, row) => { const v = row.valuesJson as ReportValues; return sum + workHours(v, row.meterType) + Number(v.idleHours ?? 0); }, workHours(values, meterType) + Number(values.idleHours ?? 0));
  if (hours > 24 + 1e-6) throw new ConflictException('Tổng giờ của các dòng cùng xe/MMTB trong ngày vượt 24 giờ.');
  if (!allowBothMeters && rows.some(row => row.meterType !== meterType)) throw new ConflictException('Các dòng cùng xe/MMTB trong ngày phải dùng cùng loại đồng hồ.');
  if (values.meterStart != null && values.meterEnd != null && rows.filter(row=>row.meterType===meterType && ((row.valuesJson as ReportValues).meterChangeId ?? null) === (values.meterChangeId ?? null)).some(row => {
    const v = row.valuesJson as ReportValues;
    return v.meterStart != null && v.meterEnd != null && Number(v.meterStart) < Number(values.meterEnd) && Number(v.meterEnd) > Number(values.meterStart);
  })) throw new ConflictException('Khoảng đồng hồ bị trùng với dòng báo cáo khác của xe/MMTB trong ngày.');
}
export function assertReady(values: ReportValues) {
  if (['meterStart', 'meterEnd', 'actualOutput', 'idleHours', 'receivedFuel'].some(key => values[key] == null)) throw new BadRequestException('Trước khi gửi, nhập đủ đồng hồ đầu/cuối, khối lượng, giờ ngừng và nhiên liệu thực nhận (có thể bằng 0).');
}
