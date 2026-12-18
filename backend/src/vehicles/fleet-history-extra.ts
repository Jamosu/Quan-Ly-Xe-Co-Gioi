import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export async function fleetHistoryExtra(db: PrismaService, vehicleWhere: Prisma.VehicleWhereInput, type: string) {
  const vehicles = await db.vehicle.findMany({ where: vehicleWhere, select: { id: true, code: true, name: true, plate: true, unit: true, complexCode: true, importMetadata: true, createdAt: true } });
  if (!vehicles.length) return [];
  const ids = vehicles.map(row => row.id), events: any[] = [], byId = new Map(vehicles.map(row => [row.id, row]));
  const event = (vehicleId: number, data: Record<string, unknown>) => { const asset = byId.get(vehicleId); if (asset) events.push({ vehicleId, vehicleCode: asset.code, vehicleName: asset.name, plate: asset.plate, unit: asset.unit, complexCode: asset.complexCode, actionText: 'Xem lịch sử', ...data }); };
  if (type === 'ALL' || type === 'diary') {
    const [reports, changes, days, audits] = await Promise.all([
      db.fleetDailyReport.findMany({ where: { vehicleId: { in: ids } }, include: { createdBy: { select: { fullName: true } }, confirmedBy: { select: { fullName: true } } } }),
      db.fleetMeterChange.findMany({ where: { vehicleId: { in: ids } }, include: { createdBy: { select: { fullName: true } } } }),
      db.fleetVehicleDayReport.findMany({ where: { vehicleId: { in: ids } }, include: { createdBy: { select: { fullName: true } } } }),
      db.operationalAuditLog.findMany({ where: { entityType: 'VEHICLE', entityId: { in: ids }, OR: [{ AND: [{ action: { startsWith: 'UC21_' } }, { action: { not: 'UC21_DRAFT' } }] }, { action: { startsWith: 'FIELD_INSPECTION_' } }, { action: { startsWith: 'FLEET_DAILY_REPORT_' } }, { action: { startsWith: 'FLEET_REPORT_WINDOW_' } }, { action: { startsWith: 'FLEET_WORK_WITHDRAW_' } }, { action: { contains: 'SYNC' } }, { action: { contains: 'IMPORT' } }] }, include: { actor: { select: { fullName: true } } } }),
    ]);
    for (const row of reports) {
      const values = row.valuesJson as Prisma.JsonObject;
      event(row.vehicleId, { id: `DIARY-${row.id}`, code: `NK-${row.id}`, title: `Nhật ký: ${values.assignmentTitle || values.jobName || ''}`, description: `${values.workLocation || ''} · ${values.actualOutput ?? '—'} ${values.outputUnit || ''} · ${values.actualHours ?? values.operatingTotal ?? '—'} giờ · ${values.receivedFuel ?? '—'} l cấp / ${values.standardFuel ?? '—'} l định mức · ${row.status}${values.returnReason ? ` · Trả lại: ${values.returnReason}` : ''}`, meta: `${row.reportDate.toISOString().slice(0, 10)} · ${row.createdBy.fullName}${row.confirmedBy ? ` · Duyệt: ${row.confirmedBy.fullName}` : ''}`, actorName: row.createdBy.fullName, createdAt: row.createdAt, badgeType: 'diary', actionUrl: `/nhap-bao-cao-ngay/theo-cong-viec?date=${row.reportDate.toISOString().slice(0, 10)}` });
    }
    for (const row of changes) event(row.vehicleId, { id: `METER-${row.id}`, code: `DH-${row.id}`, title: `Thay đồng hồ ${row.meterType === 'HOURS' ? 'giờ máy' : 'km'}`, description: `${row.oldReading} → ${row.newReading}. ${row.reason}`, meta: row.createdBy.fullName, actorName: row.createdBy.fullName, createdAt: row.effectiveAt, badgeType: 'diary' });
    for (const row of days) event(row.vehicleId, { id: `DAY-${row.id}`, code: `TT-${row.id}`, title: `Tình trạng xe-ngày: ${{ READY_IDLE: 'Sẵn sàng không hoạt động', BROKEN_WAITING: 'Hỏng chờ xử lý', IN_WORKSHOP: 'Đang sửa chữa / bảo dưỡng' }[row.activity] || row.activity}`, description: `${row.reason} · ${row.status}`, meta: `${row.reportDate.toISOString().slice(0, 10)} · ${row.createdBy.fullName}`, actorName: row.createdBy.fullName, createdAt: row.createdAt, badgeType: 'diary' });
    for (const row of audits) event(row.entityId, { id: `AUDIT-${row.id}`, code: `LS-${row.id}`, title: ({ UC21_CREATE: 'Lập yêu cầu giải trình', UC21_DRAFT: 'Lưu nháp giải trình', UC21_SUBMIT: 'Gửi giải trình ngoại lệ', UC21_SUPPLEMENT: 'Yêu cầu bổ sung giải trình', UC21_CLOSED: 'Chấp nhận và đóng giải trình', FIELD_INSPECTION_CREATE: 'Lập biên bản kiểm tra hiện trường', FIELD_INSPECTION_EDIT: 'Cập nhật biên bản kiểm tra hiện trường', FIELD_INSPECTION_CLOSE: 'Đánh giá và đóng biên bản kiểm tra' } as Record<string, string>)[row.action] || row.action, description: row.reason || 'Đã lưu trước/sau trong nhật ký hệ thống.', meta: row.actor.fullName, actorName: row.actor.fullName, createdAt: row.createdAt, badgeType: 'diary', ...(row.action.startsWith('UC21_') ? {} : { before: row.oldValue, after: row.newValue }) });
    for (const row of vehicles.filter(row => row.importMetadata)) event(row.id, { id: `SOURCE-${row.id}`, code: `NGUON-${row.id}`, title: 'Nguồn nhập / đồng bộ hồ sơ', description: JSON.stringify(row.importMetadata), meta: 'Dữ liệu nguồn lưu trên hồ sơ', createdAt: row.createdAt, badgeType: 'diary' });
  }
  if (type === 'ALL' || type === 'delivery') {
    const rows = await db.fleetTransfer.findMany({ where: { vehicleId: { in: ids } }, include: { createdBy: { select: { fullName: true } }, documents: { select: { id: true, filename: true } } } });
    for (const row of rows) event(row.vehicleId, { id: `TRANSFER-${row.id}`, code: `GN-${row.id}`, title: `${row.kind}: ${row.fromUnitName || 'Chưa phân bổ'} → ${row.toUnitName || 'Chưa phân bổ'}`, description: `${row.reason} · ${row.stage} · ${row.documents.map(file => file.filename).join(', ')}`, meta: row.createdBy.fullName, actorName: row.createdBy.fullName, createdAt: row.createdAt, badgeType: 'delivery', actionUrl: `/doi-xe/lich-su?transferId=${row.id}` });
  }
  if (type === 'ALL' || type === 'alert') {
    const rows = await db.alertEvent.findMany({ where: { vehicleId: { in: ids } } });
    for (const row of rows) event(row.vehicleId, { id: `ALERT-${row.id}`, code: `CB-${row.id}`, title: row.title, description: `${row.message || ''} · ${row.status}`, meta: row.category, createdAt: row.createdAt, badgeType: 'alert' });
  }
  return events;
}
