import * as XLSX from 'xlsx';
import { MonthlyActivity, OperationalReport } from '../api/fleetOperationsApi';

const sum = (rows: MonthlyActivity[], key: 'quantity' | 'receivedFuel' | 'standardFuel') => rows.length && rows.every(row => typeof row[key] === 'number') ? rows.reduce((total, row) => total + Number(row[key]), 0) : null;
export function monthlyManagementSheet(data: OperationalReport) {
  const dates: string[] = [];
  if (data.from.slice(0, 7) === data.to.slice(0, 7)) for (let day = +new Date(data.from); day <= +new Date(data.to); day += 86400000) dates.push(new Date(day).toISOString().slice(0, 10));
  const fixed = ['STT', 'Tên MMTB', 'Số khung / mã nhận dạng', 'Công suất HP/CC', 'Mã MMTB', 'Đơn vị cơ giới', 'Loại xe', 'Nhân sự vận hành', 'Đội trưởng', 'Công việc thực hiện', 'Đồng hồ'];
  const totals = ['Tổng giờ/km đã duyệt', 'Tổng NL nhận (l)', 'NL theo định mức (l)', 'Định mức − thực nhận (l)', 'Thực nhận / định mức (%)', 'Ghi chú'];
  const last = fixed.length + dates.length * 2 + totals.length - 1;
  const rows: (string | number | null)[][] = [
    [`BÁO CÁO THÁNG QUẢN TRỊ MMTB · ${data.from} – ${data.to}`],
    ['Chỉ số liệu đã xác nhận; ô ngày trống = chưa có số liệu chính thức. Giờ và km tách dòng. Định mức giữ snapshot, không tính lại từ hồ sơ hiện tại.'],
    [...fixed, ...dates.flatMap(date => [date.slice(8) + '/' + date.slice(5, 7), null]), ...totals],
    [...fixed.map(() => null), ...dates.flatMap(() => ['Giờ / km', 'NL nhận (l)']), ...totals.map(() => null)],
  ];
  const groups = new Map<string, { assetKey: string; unitId: number; meterType: string; items: MonthlyActivity[] }>();
  for (const item of data.monthlyActivity || []) {
    const key = JSON.stringify([item.assetKey, item.unitId, item.meterType]);
    const group = groups.get(key) || { assetKey: item.assetKey, unitId: item.unitId, meterType: item.meterType, items: [] };
    group.items.push(item); groups.set(key, group);
  }
  for (const asset of data.usage) if (![...groups.values()].some(group => group.assetKey === asset.assetKey)) groups.set(asset.assetKey, { assetKey: asset.assetKey, unitId: asset.reportUnitId || 0, meterType: 'HOURS', items: [] });
  const uniqueText = (items: MonthlyActivity[], key: 'operator' | 'teamLeader' | 'jobName') => [...new Set(items.map(row => String(row[key] || '')).filter(Boolean))].join('; ');
  for (const group of [...groups.values()].sort((a, b) => a.unitId - b.unitId || a.assetKey.localeCompare(b.assetKey) || a.meterType.localeCompare(b.meterType))) {
    const profile = data.registry.find(row => row.assetKey === group.assetKey), usage = data.usage.find(row => row.assetKey === group.assetKey);
    const actual = sum(group.items, 'receivedFuel'), standard = sum(group.items, 'standardFuel');
    rows.push([rows.length - 3, profile?.name || usage?.name || '', profile?.frameNumber || '', profile?.powerHp || '', profile?.code || usage?.code || group.assetKey, data.units.find(unit => unit.id === group.unitId)?.name || 'Chưa phân bổ', profile?.vehicleType || '', uniqueText(group.items, 'operator'), uniqueText(group.items, 'teamLeader'), uniqueText(group.items, 'jobName'), group.meterType === 'KM' ? 'km' : 'giờ',
      ...dates.flatMap(date => { const daily = group.items.filter(row => row.date === date); return [sum(daily, 'quantity'), sum(daily, 'receivedFuel')]; }),
      sum(group.items, 'quantity'), actual, standard, actual == null || standard == null ? null : standard - actual, actual == null || standard == null || standard <= 0 ? null : actual * 100 / standard,
      !dates.length ? 'Chọn một tháng để xuất lưới từng ngày.' : !group.items.length ? 'Chưa có nhật ký đã xác nhận trong kỳ.' : ['quantity', 'receivedFuel', 'standardFuel'].some(key => group.items.some(item => item[key as keyof MonthlyActivity] == null)) ? 'Có bản ghi thiếu chỉ số; không quy thành 0.' : '',
    ]);
  }
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: last } }, { s: { r: 1, c: 0 }, e: { r: 1, c: last } }, ...fixed.map((_, c) => ({ s: { r: 2, c }, e: { r: 3, c } })), ...dates.map((_, i) => ({ s: { r: 2, c: fixed.length + i * 2 }, e: { r: 2, c: fixed.length + i * 2 + 1 } })), ...totals.map((_, i) => ({ s: { r: 2, c: fixed.length + dates.length * 2 + i }, e: { r: 3, c: fixed.length + dates.length * 2 + i } }))];
  sheet['!cols'] = Array.from({ length: last + 1 }, (_, c) => ({ wch: c === 0 ? 6 : [1, 7, 8, 9, last].includes(c) ? 32 : c < fixed.length ? 22 : 17 }));
  sheet['!rows'] = [{ hpt: 30 }, { hpt: 30 }, { hpt: 32 }, { hpt: 28 }];
  for (const address of Object.keys(sheet)) if (!address.startsWith('!') && sheet[address].t === 'n' && XLSX.utils.decode_cell(address).c >= fixed.length) sheet[address].z = '#,##0.00';
  return sheet;
}
