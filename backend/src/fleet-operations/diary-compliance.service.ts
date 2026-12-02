import { Prisma } from '@prisma/client';
import { effectiveContacts } from './data-contacts.rules';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { assertManagementUnitAccess, scopedManagementUnitIds } from '../common/utils/management-scope';
import { reportDay } from '../daily-reports/daily-report-values';
import { entryComplexes } from '../permissions/entry-scope';
import { requireOperation } from './technical-standards.service';
import { OperationalInsightsService } from './operational-insights.service';
import { ContactDto, ComplianceRemindDto } from './diary-compliance.dto';
import { complianceDeadline } from './report-compliance';
import { permits } from '../permissions/permission-catalog';

@Injectable()
export class DiaryComplianceService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;
  private running = false;
  private readonly logger = new Logger(DiaryComplianceService.name);
  constructor(private readonly db: PrismaService, private readonly insights: OperationalInsightsService) {}
  onModuleInit() { this.timer = setInterval(() => void this.automatic(), 3600000); this.timer.unref(); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  private today() { return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10); }
  private async mayAssign(actor: OperationalActor, unitId: number) {
    requireOperation(actor, 'diaryCompliance', 'edit');
    const unit = await assertManagementUnitAccess(this.db, actor, unitId);
    if (actor.role !== 'SUPER_ADMIN' && (actor.permissionGroup?.code !== 'A03' || !(await entryComplexes(this.db, actor)).includes(unit.complexCode))) throw new ForbiddenException('Chỉ Admin hoặc Chuyên viên Ban Cơ giới trong KLH được phân công đầu mối.');
  }
  async context(actor: OperationalActor, unitId?: number) {
    requireOperation(actor, 'diaryCompliance', 'view');
    if (unitId) await assertManagementUnitAccess(this.db, actor, unitId);
    const scope = await scopedManagementUnitIds(this.db, actor);
    const contacts = await this.db.fleetDataContact.findMany({ where: { ...(unitId ? { managementUnitId: unitId } : scope ? { managementUnitId: { in: scope } } : {}) }, include: { user: { select: { id: true, fullName: true } }, assignedBy: { select: { fullName: true } } }, orderBy: [{ effectiveFrom: 'desc' }, { id: 'desc' }] });
    const users: Array<{ id: number; fullName: string }> = [];
    if (unitId && (actor.role === 'SUPER_ADMIN' || actor.permissionGroup?.code === 'A03' && permits(actor.permissionGroup.permissions, 'diaryCompliance', 'edit'))) {
      await this.mayAssign(actor, unitId);
      const candidates = await this.db.user.findMany({ where: { isActive: true, application: 'FLEET', role: { in: ['FARM_MANAGER', 'FUEL_STOREKEEPER'] }, permissionGroup: { isActive: true } }, include: { permissionGroup: true }, orderBy: { fullName: 'asc' } });
      for (const user of candidates) {
        if (!['create', 'edit'].some(action => permits(user.permissionGroup.permissions, 'dailyReports', action as 'create' | 'edit'))) continue;
        const ids = await scopedManagementUnitIds(this.db, user); if (ids?.includes(unitId)) users.push({ id: user.id, fullName: user.fullName });
      }
    }
    return { contacts, users };
  }
  async assign(dto: ContactDto, actor: OperationalActor) {
    await this.mayAssign(actor, dto.managementUnitId);
    if (dto.contactRole === 'PRIMARY' && dto.effectiveTo !== undefined) throw new BadRequestException('Đầu mối chính không đặt ngày kết thúc. Dùng Thay người để giữ trách nhiệm liên tục hoặc Ủy quyền khi nghỉ tạm thời.');
    const start = reportDay(dto.effectiveFrom), end = dto.effectiveTo ? reportDay(dto.effectiveTo) : null;
    if (dto.effectiveFrom < this.today() || end && end <= start || !dto.reason.trim()) throw new BadRequestException('Ngày bắt đầu từ hôm nay; ngày kết thúc phải sau ngày bắt đầu. Nhập lý do phân công.');
    if (!(await this.context(actor, dto.managementUnitId)).users.some(row => row.id === dto.userId)) throw new BadRequestException('Đầu mối phải là tài khoản Fleet đang hoạt động, có phạm vi XN được chọn.');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM driver_management_units WHERE id = ${dto.managementUnitId} FOR UPDATE`;
      const effectiveFrom = dto.effectiveFrom === this.today() ? new Date() : new Date(`${dto.effectiveFrom}T00:00:00+07:00`), effectiveTo = dto.effectiveTo ? new Date(`${dto.effectiveTo}T00:00:00+07:00`) : null;
      const sourceCode = dto.sourceCode || 'XN';
      const all = await tx.fleetDataContact.findMany({ where: { managementUnitId: dto.managementUnitId, sourceCode } });
      const replacement = dto.replaceContactId ? all.find(row => row.id === dto.replaceContactId && row.contactRole === dto.contactRole && !row.revokedAt && (!row.effectiveTo || row.effectiveTo > effectiveFrom)) : null;
      if (dto.replaceContactId && (!replacement || replacement.effectiveFrom > effectiveFrom || replacement.userId === dto.userId)) throw new ConflictException('Phân công thay thế không còn hiệu lực hoặc trùng người. Tải lại trước khi lưu.');
      if (replacement && all.some(row => row.delegatesContactId === replacement.id && !row.revokedAt && (!row.effectiveTo || row.effectiveTo > effectiveFrom))) throw new ConflictException('Kết thúc ủy quyền của đầu mối cũ trước khi thay người.');
      const overlaps = all.filter(row => row.id !== replacement?.id && (!row.revokedAt || row.revokedAt > effectiveFrom) && (!effectiveTo || row.effectiveFrom < effectiveTo) && (!row.effectiveTo || row.effectiveTo > effectiveFrom));
      const parent = dto.delegatesContactId ? all.find(row => row.id === dto.delegatesContactId && row.contactRole !== 'DELEGATE' && !row.revokedAt && row.effectiveFrom <= effectiveFrom && (!row.effectiveTo || effectiveTo && row.effectiveTo >= effectiveTo)) : null;
      if (dto.contactRole === 'DELEGATE' && (!parent || !effectiveTo || dto.replaceContactId || parent.userId === dto.userId) || dto.contactRole !== 'DELEGATE' && dto.delegatesContactId) throw new BadRequestException('Ủy quyền cần đầu mối gốc cùng nguồn, người thay khác và ngày kết thúc nằm trong hiệu lực đầu mối gốc.');
      if (overlaps.some(row => row.userId === dto.userId || (dto.contactRole === 'DELEGATE' ? row.contactRole === 'DELEGATE' && row.delegatesContactId === dto.delegatesContactId : row.contactRole === dto.contactRole))) throw new ConflictException('Trùng người hoặc vai trò đầu mối trong khoảng hiệu lực. Dùng Thay người để kết thúc và tạo phân công trong cùng giao dịch.');
      if (dto.contactRole === 'BACKUP' && !all.some(row => row.contactRole === 'PRIMARY' && !row.revokedAt && row.effectiveFrom <= effectiveFrom && (!row.effectiveTo || effectiveTo && row.effectiveTo >= effectiveTo))) throw new BadRequestException('Nguồn phải có đầu mối chính bao phủ thời gian phân công dự phòng.');
      if (replacement) await tx.fleetDataContact.update({ where: { id: replacement.id }, data: +replacement.effectiveFrom === +effectiveFrom ? { revokedAt: new Date() } : { effectiveTo: effectiveFrom } });
      const row = await tx.fleetDataContact.create({ data: { managementUnitId: dto.managementUnitId, userId: dto.userId, sourceCode, contactRole: dto.contactRole, delegatesContactId: parent?.id ?? null, effectiveFrom, effectiveTo, assignedById: actor.id, reason: dto.reason.trim() } });
      await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', actorId: actor.id, action: 'UC32_CONTACT_ASSIGNED', reason: dto.reason.trim(), ...(replacement ? { oldValue: { contactId: replacement.id, effectiveTo: replacement.effectiveTo?.toISOString() ?? null } } : {}), newValue: { contactId: row.id, unitId: row.managementUnitId, userId: row.userId, sourceCode, contactRole: row.contactRole, replacesContactId: replacement?.id ?? null, delegatesContactId: parent?.id ?? null, effectiveFrom: row.effectiveFrom.toISOString(), effectiveTo: row.effectiveTo?.toISOString() ?? null } } });
      return row;
    });
  }
  async revoke(id: number, reason: string, actor: OperationalActor) {
    const row = await this.db.fleetDataContact.findUnique({ where: { id } });
    if (!row || !reason.trim()) throw new BadRequestException('Chọn phân công và nhập lý do kết thúc.');
    await this.mayAssign(actor, row.managementUnitId);
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM driver_management_units WHERE id = ${row.managementUnitId} FOR UPDATE`;
      const now = new Date();
      if (row.contactRole === 'PRIMARY' && (!row.effectiveTo || row.effectiveTo > now)) throw new BadRequestException('Nguồn cần đầu mối chính. Dùng Thay người để giữ trách nhiệm liên tục.');
      if (await tx.fleetDataContact.count({ where: { delegatesContactId: id, revokedAt: null, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] } })) throw new BadRequestException('Kết thúc ủy quyền liên quan trước khi kết thúc đầu mối gốc.');
      const updated = await tx.fleetDataContact.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
      if (updated.count !== 1) throw new ConflictException('Phân công đã kết thúc.');
      await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', actorId: actor.id, action: 'UC22_CONTACT_REVOKED', reason: reason.trim(), newValue: { contactId: id } } });
      return { id };
    });
  }
  private async personalReminderScope(actor: OperationalActor): Promise<Prisma.AlertEventWhereInput> {
    requireOperation(actor, 'diaryCompliance', 'view');
    const scope = await scopedManagementUnitIds(this.db, actor);
    return { sourceType: 'FLEET_COMPLIANCE', driverId: actor.id, ...(scope ? { managementUnitId: { in: scope } } : {}) };
  }
  async personalReminders(actor: OperationalActor) {
    const items = await this.db.alertEvent.findMany({
      where: { ...await this.personalReminderScope(actor), status: { in: ['OPEN', 'IN_PROGRESS'] }, readReceipts: { none: { userId: actor.id } } },
      select: { id: true, sourceType: true, sourceId: true, title: true, message: true, severity: true, category: true, targetUrl: true, occurredAt: true, createdAt: true },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      take: 50,
    });
    return { items };
  }
  async markPersonalReminderRead(id: number, actor: OperationalActor) {
    const item = await this.db.alertEvent.findFirst({ where: { ...await this.personalReminderScope(actor), id }, select: { id: true } });
    if (!item) throw new NotFoundException('Không tìm thấy thông báo nhắc nhật ký.');
    const { readAt } = await this.db.alertReadReceipt.upsert({
      where: { alertId_userId: { alertId: id, userId: actor.id } },
      create: { alertId: id, userId: actor.id },
      update: {},
    });
    return { id, isRead: true, readAt };
  }
  async remind(dto: ComplianceRemindDto, actor: OperationalActor, automatic = false) {
    if (!automatic) { requireOperation(actor, 'diaryCompliance', 'create'); await assertManagementUnitAccess(this.db, actor, dto.managementUnitId); }
    reportDay(dto.date);
    if (new Date() < complianceDeadline(dto.date)) throw new BadRequestException('Ngày này chưa hết hạn D+3. Không tự áp dụng mốc nhắc D+1 đang là đề xuất.');
    const summary = await this.insights.summary({ date: dto.date, managementUnitId: dto.managementUnitId, includeAllAssets: '1' }, actor);
    const missing = summary.daily.filter(row => row.compliance === 'MISSING');
    if (!missing.length) return { sent: 0, missing: 0, alreadySent: 0, eligibleRecipients: 0 };
    const now = new Date();
    const contacts = await this.db.fleetDataContact.findMany({
      where: { managementUnitId: dto.managementUnitId, sourceCode: 'XN', revokedAt: null, effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }], user: { isActive: true, application: 'FLEET' } },
      include: { user: { include: { permissionGroup: true } } },
    });
    const eligible = [];
    for (const contact of effectiveContacts(contacts, now)) {
      const recipient = contacts.find(row => row.id === contact.id)?.user;
      if (!recipient?.permissionGroup?.isActive || !permits(recipient.permissionGroup.permissions, 'dailyReports', 'view')) continue;
      const scope = await scopedManagementUnitIds(this.db, recipient);
      if (!scope || scope.includes(dto.managementUnitId)) eligible.push(contact);
    }
    const recipients = [...new Map(eligible.map(contact => [contact.userId, contact])).values()];
    if (!recipients.length) return { sent: 0, missing: missing.length, alreadySent: 0, eligibleRecipients: 0 };

    const sentDay = this.today();
    const notifications: Prisma.AlertEventCreateManyInput[] = recipients.map(contact => ({
      dedupeKey: `UC22:${dto.managementUnitId}:${dto.date}:${contact.userId}:${sentDay}`,
      sourceType: 'FLEET_COMPLIANCE', sourceId: `${dto.managementUnitId}:${dto.date}`,
      category: 'SYSTEM', severity: 'WARNING', alertType: 'DIARY_OVERDUE', managementUnitId: dto.managementUnitId,
      complexCode: summary.units[0]?.complexCode, driverId: contact.userId,
      title: 'Nhắc hoàn thiện nhật ký quá hạn D+3',
      message: `${dto.date}: ${missing.length} xe/MMTB chưa hoàn tất nhật ký đã xác nhận. Đầu mối ${contact.contactRole === 'PRIMARY' ? 'chính' : 'dự phòng'} cần kiểm tra và đề nghị mở nhập bù khi cần.`,
      targetUrl: `/bao-cao/hieu-qua-van-hanh?report=tuan-thu&date=${dto.date}&unit=${dto.managementUnitId}`,
      metadataJson: { recipientId: contact.userId, contactRole: contact.contactRole, missing: missing.length, automatic },
    }));
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.db.$transaction(async tx => {
          const { count: sent } = await tx.alertEvent.createMany({ data: notifications, skipDuplicates: true });
          if (sent) await tx.operationalAuditLog.create({ data: { entityType: 'HTTP_REQUEST', actorId: actor.id, action: 'UC22_REMINDER_SENT', newValue: { unitId: dto.managementUnitId, date: dto.date, sent, automatic } } });
          return { sent, missing: missing.length, alreadySent: recipients.length - sent, eligibleRecipients: recipients.length };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
      } catch (error) {
        const code = (error as { code?: string })?.code;
        if (!['P1008', 'P2024', 'P2028', 'P2034'].includes(code ?? '')) throw error;
        if (attempt >= 2) throw new ServiceUnavailableException('Chưa gửi được nhắc do hệ thống đang xử lý dữ liệu. Vui lòng thử lại.');
        await new Promise(resolve => setTimeout(resolve, 100 * (attempt + 1)));
      }
    }
  }
  async automatic() {
    if (this.running) return;
    this.running = true;
    try {
      const now = new Date(), contacts = await this.db.fleetDataContact.findMany({ where: { sourceCode: 'XN', revokedAt: null, effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] }, distinct: ['managementUnitId'], include: { assignedBy: { include: { permissionGroup: true } } } });
      const date = new Date(+reportDay(this.today()) - 4 * 86400000).toISOString().slice(0, 10);
      for (const contact of contacts) {
        if (!contact.assignedBy.isActive) continue;
        await this.remind({ managementUnitId: contact.managementUnitId, date }, contact.assignedBy, true);
      }
    } catch (error) { this.logger.error('Không gửi được nhắc nhật ký tự động; sẽ thử lại vào chu kỳ sau.', error instanceof Error ? error.message : 'Lỗi dữ liệu'); }
    finally { this.running = false; }
  }
}
