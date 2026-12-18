import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditQueryDto } from './audit-query.dto';

const select = {
  id: true, createdAt: true, entityType: true, entityId: true, action: true, reason: true,
  // Request metadata has no body, passwords or tokens; domain values stay in their original modules.
  actor: { select: { id: true, username: true, fullName: true } },
} satisfies Prisma.OperationalAuditLogSelect;

export function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (/^[\s]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  private where(query: AuditQueryDto): Prisma.OperationalAuditLogWhereInput {
    const from = new Date(query.from), to = new Date(query.to);
    if (!query.from || !query.to || !Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from > to) {
      throw new BadRequestException('Nhập khoảng thời gian hợp lệ: từ ngày giờ không được sau đến ngày giờ.');
    }
    return {
      createdAt: { gte: from, lte: to },
      ...(query.actor?.trim() ? { actor: { OR: [
        { username: { contains: query.actor.trim() } }, { fullName: { contains: query.actor.trim() } },
      ] } } : {}),
      ...(query.action?.trim() ? { OR: [
        { action: { contains: query.action.trim() } }, { reason: { contains: query.action.trim() } },
      ] } : {}),
    };
  }

  async list(query: AuditQueryDto) {
    const where = this.where(query);
    const direction = query.sortDirection ?? 'asc';
    const [items, total] = await this.prisma.$transaction([
      this.prisma.operationalAuditLog.findMany({ where, select, orderBy: [{ createdAt: direction }, { id: direction }], skip: (query.page - 1) * query.limit, take: query.limit }),
      this.prisma.operationalAuditLog.count({ where }),
    ]);
    return { items, pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
  }

  async *exportCsv(query: AuditQueryDto) {
    const where = this.where(query);
    yield '\uFEFF' + ['Mã nhật ký', 'Thời gian (Asia/Ho_Chi_Minh)', 'Họ và tên', 'Tên đăng nhập', 'Thao tác', 'Đối tượng', 'Mã đối tượng', 'Nội dung'].map(csvCell).join(',') + '\r\n';
    // Freeze the upper ID so concurrent writes cannot keep extending a download.
    const last = await this.prisma.operationalAuditLog.findFirst({ where, orderBy: { id: 'desc' }, select: { id: true } });
    if (!last) return;
    const direction = query.sortDirection ?? 'asc';
    let cursor: number | undefined;
    while (true) {
      const items = await this.prisma.operationalAuditLog.findMany({ where: { AND: [where, { id: { lte: last.id } }] }, select, orderBy: [{ createdAt: direction }, { id: direction }], ...(cursor === undefined ? {} : { cursor: { id: cursor }, skip: 1 }), take: 500 });
      if (!items.length) return;
      for (const row of items) {
        yield [row.id, row.createdAt.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }), row.actor.fullName, row.actor.username, row.action, row.entityType, row.entityId, row.reason].map(csvCell).join(',') + '\r\n';
      }
      cursor = items[items.length - 1].id;
    }
  }
}
