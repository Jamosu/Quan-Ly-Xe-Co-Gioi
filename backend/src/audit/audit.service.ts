import { accountScope, adminComplexes, ScopeActor } from '../permissions/administration';
import { BadRequestException, Injectable } from '@nestjs/common';
import { OperationalEntityType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditQueryDto } from './audit-query.dto';
import { auditActor, auditDescription, auditOutcome, auditScreen } from './audit-activity';
import { auditRecoveryPath } from './audit-recovery.service';

const select = {
  id: true, createdAt: true, entityType: true, entityId: true, action: true, reason: true,
  newValue: true,
  // Domain values and arbitrary HTTP metadata are excluded from the public response.
  actor: { select: { id: true, username: true, fullName: true } },
} satisfies Prisma.OperationalAuditLogSelect;

type StoredAudit = Prisma.OperationalAuditLogGetPayload<{ select: typeof select }>;
const object = (value: Prisma.JsonValue | undefined) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
const text = (value: Prisma.JsonValue | undefined) => typeof value === 'string' ? value : undefined;

function publicAudit({ newValue, ...row }: StoredAudit) {
  const recoveryPath = auditRecoveryPath({ ...row, newValue });
  const visible = { ...row, ...(recoveryPath ? { recoveryPath } : {}) };
  if (row.entityType !== OperationalEntityType.HTTP_REQUEST) return visible;
  const event = object(newValue);
  const path = text(event.path)?.split('?')[0] || '';
  const method = text(event.method);
  const status = typeof event.status === 'number' ? event.status : undefined;
  const actor = object(event.actor);
  const action = /^(?:\/api)?\/auth\/logout$/.test(path) ? 'LOGOUT' : row.action;
  const description = auditDescription(action, path);
  return {
    ...visible, action,
    actor: {
      id: row.actor.id,
      username: text(actor.username) || row.actor.username,
      fullName: text(actor.fullName) || row.actor.fullName,
    },
    activity: {
      operation: text(event.operation) || description.operation,
      resource: action === 'SCREEN_VIEW' ? undefined : text(event.resource) || description.resource,
      reference: text(event.reference),
      ...auditScreen(event.screenPath),
      path: path || undefined,
      method,
      status,
      outcome: status === undefined ? undefined : auditOutcome(status),
      durationMs: typeof event.durationMs === 'number' ? event.durationMs : undefined,
      groupCode: text(actor.groupCode),
    },
  };
}

export function csvCell(value: unknown): string {
  let text = String(value ?? '');
  if (/^[\s]*[=+@-]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async recordScreen(user: Parameters<typeof auditActor>[0], path: string) {
    const screen = auditScreen(path);
    if (!screen) return;
    const actor = auditActor(user);
    const operation = 'Mở màn hình';
    await this.prisma.operationalAuditLog.create({ data: {
      entityType: OperationalEntityType.HTTP_REQUEST,
      actorId: actor.id, action: 'SCREEN_VIEW',
      reason: [operation, screen.screenName, [actor.fullName, actor.username].filter(Boolean).join(' · ')].join(' · '),
      newValue: { ...screen, actor, operation, status: 204 },
    } });
  }

  private async where(query: AuditQueryDto, viewer?: ScopeActor): Promise<Prisma.OperationalAuditLogWhereInput> {
    const from = new Date(query.from), to = new Date(query.to);
    if (!query.from || !query.to || !Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from > to) {
      throw new BadRequestException('Nhập khoảng thời gian hợp lệ: từ ngày giờ không được sau đến ngày giờ.');
    }
    const actor = query.actor?.trim();
    const term = query.action?.trim();
    const filters: Prisma.OperationalAuditLogWhereInput[] = [];
    const codes = await adminComplexes(this.prisma, viewer);
    if (codes) filters.push({ actor: accountScope(codes), entityType: 'HTTP_REQUEST' });
    if (actor) filters.push({ OR: [
      { actor: { username: { contains: actor } } }, { actor: { fullName: { contains: actor } } },
      { entityType: 'HTTP_REQUEST', newValue: { path: '$.actor.username', string_contains: actor } },
      { entityType: 'HTTP_REQUEST', newValue: { path: '$.actor.fullName', string_contains: actor } },
    ] });
    if (term) filters.push({ OR: [{ action: { contains: term } }, { reason: { contains: term } }] });
    if (query.event) filters.push({ action: query.event });
    return { createdAt: { gte: from, lte: to }, ...(filters.length ? { AND: filters } : {}) };
  }

  async list(query: AuditQueryDto, viewer?: ScopeActor) {
    const where = await this.where(query, viewer);
    const direction = query.sortDirection ?? 'asc';
    const [items, total] = await this.prisma.$transaction([
      this.prisma.operationalAuditLog.findMany({ where, select, orderBy: [{ createdAt: direction }, { id: direction }], skip: (query.page - 1) * query.limit, take: query.limit }),
      this.prisma.operationalAuditLog.count({ where }),
    ]);
    return { items: items.map(publicAudit), pagination: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
  }

  async *exportCsv(query: AuditQueryDto, viewer?: ScopeActor) {
    const where = await this.where(query, viewer);
    yield '\uFEFF' + ['Mã nhật ký', 'Thời gian (Asia/Ho_Chi_Minh)', 'Họ và tên', 'Tên đăng nhập', 'Thao tác', 'Màn hình', 'Đối tượng', 'Mã đối tượng', 'Kết quả', 'Nội dung'].map(csvCell).join(',') + '\r\n';
    // Freeze the upper ID so concurrent writes cannot keep extending a download.
    const last = await this.prisma.operationalAuditLog.findFirst({ where, orderBy: { id: 'desc' }, select: { id: true } });
    if (!last) return;
    const direction = query.sortDirection ?? 'asc';
    let cursor: number | undefined;
    while (true) {
      const items = await this.prisma.operationalAuditLog.findMany({ where: { AND: [where, { id: { lte: last.id } }] }, select, orderBy: [{ createdAt: direction }, { id: direction }], ...(cursor === undefined ? {} : { cursor: { id: cursor }, skip: 1 }), take: 500 });
      if (!items.length) return;
      for (const item of items) {
        const row = publicAudit(item);
        const activity = 'activity' in row ? row.activity : undefined;
        yield [
          row.id, row.createdAt.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
          row.actor.fullName, row.actor.username, activity?.operation || row.action,
          activity?.screenName, activity?.resource || (activity ? undefined : row.entityType), row.entityId ?? activity?.reference,
          activity?.outcome, row.reason,
        ].map(csvCell).join(',') + '\r\n';
      }
      cursor = items[items.length - 1].id;
    }
  }
}
