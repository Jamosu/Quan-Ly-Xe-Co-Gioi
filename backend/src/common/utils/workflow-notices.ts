import type { Prisma } from '@prisma/client';

// An acknowledgement belongs to the recipient. It does not close the underlying task.
export async function workflowNotices(db: Pick<Prisma.TransactionClient, 'alertEvent'>, userId: number,
  where: Prisma.AlertEventWhereInput, orderBy: Prisma.AlertEventOrderByWithRelationInput[] = [{ id: 'desc' }]) {
  const select = { id: true, alertType: true, sourceType: true, sourceId: true, title: true, message: true,
    severity: true, category: true, targetUrl: true, occurredAt: true, createdAt: true } as const;
  // Keep the existing unread capacity even when there are many previously viewed tasks.
  const [unread, viewed] = await Promise.all([
    db.alertEvent.findMany({ where: { ...where, readReceipts: { none: { userId } } }, select, orderBy, take: 50 }),
    db.alertEvent.findMany({ where: { ...where, readReceipts: { some: { userId } } }, select, orderBy, take: 50 }),
  ]);
  return [...unread.map(row => ({ ...row, isRead: false })), ...viewed.map(row => ({ ...row, isRead: true }))];
}
