import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ARCHIVED_SAMPLE_ACCOUNT_PREFIX } from '../common/utils/organization-sample-archive';
import { headerViewScope } from '../common/utils/header-view-scope';

export const AUDIT_RESTORE = 'AUDIT_RESTORE';

const headers = { fullName: 'Họ tên', email: 'Email', phone: 'Số điện thoại' } as const;
const contactFields = Object.keys(headers) as (keyof typeof headers)[];
const snapshot = (value: Prisma.JsonValue | undefined) =>
  value && typeof value === 'object' && !Array.isArray(value) ? value : {};
type RecoveryPreview = {
  title: string;
  target: string;
  path: string;
  changes: { label: string; current: string | null; restored: string | null }[];
  notice?: string;
};
type Recovery = { preview: RecoveryPreview; apply: () => Promise<unknown> };

export function auditRecoveryPath(row: { entityType: string; action: string; newValue?: Prisma.JsonValue }) {
  if (row.entityType === 'EMPLOYEE_RECORD' && (row.action === 'EMPLOYEE_UPDATE' ||
      row.action === 'EMPLOYEE_DELETE' && snapshot(row.newValue).recoveryVersion === 1)) return '/danh-muc/nhan-vien';
  if (row.entityType === 'HTTP_REQUEST' && row.action === 'FLEET_SAMPLE_ACCOUNT_ARCHIVE') return '/phan-quyen/nguoi-dung';
}

@Injectable()
export class AuditRecoveryService {
  constructor(private readonly db: PrismaService) {}

  async preview(id: number): Promise<RecoveryPreview> {
    return headerViewScope.exit(async () => (await this.plan(this.db, id)).preview);
  }

  async restore(id: number, actorId: number, reason: string) {
    const note = reason.trim();
    if (!note) throw new BadRequestException('Nhập lý do khôi phục.');
    return this.db.$transaction(async tx => {
      const { preview, apply } = await this.plan(tx, id);
      await apply();
      const result = await tx.operationalAuditLog.create({ data: {
        entityType: 'HTTP_REQUEST', entityId: id, action: AUDIT_RESTORE, actorId,
        reason: `${preview.title} · ${preview.target} · ${note}`,
        newValue: { restoredAuditId: id, operation: preview.title, reference: preview.target, screenPath: preview.path, status: 200 },
      }, select: { id: true } });
      return { id: result.id, path: preview.path };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }).catch(error => {
      if (['P2002', 'P2003', 'P2025', 'P2034'].includes(error?.code)) {
        throw new ConflictException('Dữ liệu vừa thay đổi hoặc trùng mã. Tải lại nhật ký trước khi khôi phục.');
      }
      throw error;
    });
  }

  private async plan(tx: Prisma.TransactionClient, id: number): Promise<Recovery> {
    const event = await tx.operationalAuditLog.findUnique({ where: { id } });
    if (!event) throw new NotFoundException('Không tìm thấy dòng nhật ký.');
    const path = auditRecoveryPath(event);
    if (!event.entityId || !path) throw new BadRequestException('Nhật ký này chưa có đủ dữ liệu để khôi phục tự động.');
    const handled = await tx.operationalAuditLog.findFirst({
      where: { entityType: 'HTTP_REQUEST', entityId: id, action: AUDIT_RESTORE }, select: { id: true },
    });
    if (handled) throw new ConflictException(`Thao tác đã được khôi phục ở nhật ký #${handled.id}.`);

    const recordId = event.entityId;
    const before = snapshot(event.oldValue);
    if (event.action === 'FLEET_SAMPLE_ACCOUNT_ARCHIVE') {
      const account = await tx.user.findUnique({ where: { id: recordId }, select: {
        id: true, username: true, application: true, isActive: true, notes: true,
      } });
      if (!account || account.application !== 'FLEET' || account.isActive || before.username !== account.username ||
          !account.notes?.startsWith(ARCHIVED_SAMPLE_ACCOUNT_PREFIX)) {
        throw new ConflictException('Trạng thái tài khoản đã thay đổi. Mở trang Người dùng để đối chiếu.');
      }
      const notes = account.notes.slice(ARCHIVED_SAMPLE_ACCOUNT_PREFIX.length).replace(/^\r?\n/, '') || null;
      return {
        preview: { title: 'Khôi phục tài khoản về danh sách', target: account.username, path,
          changes: [{ label: 'Tài khoản', current: 'Đã lưu trữ', restored: 'Ngưng hoạt động' }],
          notice: 'Sau khi khôi phục, Admin có thể đặt mật khẩu riêng rồi kích hoạt nếu tài khoản còn cần dùng.' },
        apply: () => tx.user.update({ where: { id: account.id, isActive: false, notes: account.notes }, data: { notes } }),
      };
    }

    const { empCode, fullName, createdAt } = before;
    if (before.id !== recordId || typeof empCode !== 'string' || typeof fullName !== 'string') {
      throw new BadRequestException('Nhật ký chưa có bản chụp hồ sơ đầy đủ.');
    }
    if (event.action === 'EMPLOYEE_DELETE') {
      if (typeof createdAt !== 'string' || !Number.isFinite(Date.parse(createdAt))) {
        throw new BadRequestException('Nhật ký chưa có bản chụp hồ sơ đầy đủ.');
      }
      const existing = await tx.employeeRecord.findFirst({ where: { OR: [{ id: recordId }, { empCode }] }, select: { id: true } });
      if (existing) throw new ConflictException('Đã có hồ sơ dùng mã hoặc ID này. Mở danh mục nhân viên để đối chiếu.');
      // This snapshot is written only by the transactional employee delete operation.
      const data = { ...before, id: recordId, empCode, fullName, createdAt: new Date(createdAt),
        updatedAt: new Date(), allowancesJson: before.allowancesJson ?? Prisma.DbNull } as Prisma.EmployeeRecordUncheckedCreateInput;
      return {
        preview: { title: 'Khôi phục hồ sơ nhân viên', target: `${empCode} · ${fullName}`, path,
          changes: [{ label: 'Hồ sơ', current: 'Đã xóa', restored: typeof before.status === 'string' ? before.status : 'Đã phục hồi' }] },
        apply: () => tx.employeeRecord.create({ data }),
      };
    }

    const after = snapshot(event.newValue);
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    const changed = [...keys].filter(key => key !== 'updatedAt' && JSON.stringify(before[key]) !== JSON.stringify(after[key]));
    if (!changed.length || !changed.every(key => contactFields.includes(key as keyof typeof headers))) {
      throw new BadRequestException('Thao tác này có trường nghiệp vụ cần chỉnh lại từ màn hình nhân viên.');
    }
    const current = await tx.employeeRecord.findUnique({ where: { id: recordId }, include: { hrmLink: { select: { employeeId: true } } } });
    if (!current || current.updatedAt.toISOString() !== after.updatedAt ||
        contactFields.some(key => current[key] !== after[key])) {
      throw new ConflictException('Hồ sơ đã thay đổi sau thao tác này. Mở danh mục nhân viên để xem dữ liệu hiện tại.');
    }
    if (current.hrmLink && changed.includes('fullName')) throw new BadRequestException('Họ tên hồ sơ đồng bộ cần chỉnh từ nguồn HRM.');
    const changes = contactFields.filter(key => changed.includes(key));
    const value = (input: unknown) => typeof input === 'string' ? input : null;
    const patch = Object.fromEntries(changes.map(key => [key, value(before[key])]));
    return {
      preview: { title: 'Hoàn tác chỉnh sửa thông tin liên hệ', target: `${empCode} · ${current.fullName}`, path,
        changes: changes.map(key => ({ label: headers[key], current: value(current[key]), restored: value(before[key]) })) },
      apply: async () => {
        const employee = await tx.employeeRecord.update({ where: { id: recordId, updatedAt: current.updatedAt }, data: patch });
        if (changes.some(key => key === 'fullName' || key === 'phone')) {
          await tx.driverManagementUnit.updateMany({ where: { responsibleEmployeeId: recordId },
            data: { managerName: employee.fullName, managerPhone: employee.phone || null } });
        }
      },
    };
  }
}
