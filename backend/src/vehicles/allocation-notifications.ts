import { FleetTransfer, Prisma } from '@prisma/client';

export async function notifyAllocation(tx: Prisma.TransactionClient, row: FleetTransfer, milestone: string) {
  const files = await tx.fleetDocument.findMany({ where: { transfers: { some: { id: row.id } } }, select: { id: true, filename: true } });
  const workflow = row.workflow as Prisma.JsonObject;
  const condition = workflow.condition as Prisma.JsonObject | undefined;
  const signedHandover = workflow.signedHandover as Prisma.JsonObject | undefined;
  const kind = ({ INITIAL_ALLOCATION: 'Phân bổ', TRANSFER: 'Điều chuyển', RECALL: 'Thu hồi' } as Record<string, string>)[row.kind];
  const status = milestone === 'COMPLETED' ? signedHandover ? 'đã ghi chứng từ ký' : 'đã tiếp nhận' : milestone === 'prepare_handover' ? 'đã lập biên bản' : milestone === 'discrepancy' ? 'có sai khác' : milestone === 'DECIDED' ? 'đã ghi quyết định TGĐ' : 'có đề xuất mới';
  const handoverDate = row.requestedDate.toLocaleDateString('vi-VN', { timeZone: 'Asia/Bangkok' });
  const reference = signedHandover?.reference || condition?.reference || null;
  const metadata: Prisma.InputJsonObject = { targetGroupCode: 'A03', transferId: row.id, kind: row.kind, stage: row.stage, recordCode: `GN-${row.id}`, handoverRef: reference, handoverDate: row.requestedDate.toISOString(), handoverPerson: row.handoverPerson, receiverPerson: row.receiverPerson, documents: files, fromUnitName: row.fromUnitName, toUnitName: row.toUnitName };
  await tx.alertEvent.upsert({ where: { dedupeKey: `ALLOCATION:${row.id}:${milestone}:${workflow.version}` }, update: {}, create: { dedupeKey: `ALLOCATION:${row.id}:${milestone}:${workflow.version}`, sourceType: 'FLEET_TRANSFER', sourceId: String(row.id), category: 'SYSTEM', severity: milestone === 'discrepancy' ? 'WARNING' : 'INFO', alertType: 'ALLOCATION_WORKFLOW', complexCode: row.complexCode, vehicleId: row.vehicleId, implementId: row.implementId, title: `${kind} ${row.assetCode} ${status}`, message: `GN-${row.id} · ${row.fromUnitName || 'Ban Cơ giới'} → ${row.toUnitName}. Biên bản: ${reference || 'Chưa lập'}. Ngày giao: ${handoverDate}. Người giao: ${row.handoverPerson || 'Chưa ghi'}; người nhận: ${row.receiverPerson || 'Chưa ghi'}. ${files.length} tệp${files.length ? ': ' + files.map(f => f.filename).join(', ') : ''}.`, targetUrl: `/doi-xe/lich-su?transferId=${row.id}`, metadataJson: metadata } });
}
