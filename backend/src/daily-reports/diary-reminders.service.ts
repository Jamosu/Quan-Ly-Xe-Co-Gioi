import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { OperationalActor } from '../common/utils/operational-access';
import { DailyReportsService } from './daily-reports.service';
import { RemindDiaryDto } from './daily-reports.dto';
import { reportDay } from './daily-report-values';
import { requireOperation } from '../fleet-operations/technical-standards.service';
import { Prisma } from '@prisma/client';

@Injectable()
export class DiaryRemindersService {
  constructor(private readonly db: PrismaService, private readonly reports: DailyReportsService) {}

  async send(id: number, dto: RemindDiaryDto, actor: OperationalActor) {
    if (!['SUPER_ADMIN', 'FARM_MANAGER'].includes(actor.role)) throw new ForbiddenException('Chưa được cấp quyền đôn đốc nhật ký.');
    requireOperation(actor, 'workReminders', 'create');
    const date = reportDay(dto.date);
    if (dto.date > new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10)) throw new BadRequestException('Chưa đôn đốc nhật ký của ngày tương lai.');
    const task = (await this.reports.assignments(dto.date, actor)).find(row => row.id === id);
    if (!task) throw new NotFoundException('Công việc không thuộc ngày hoặc đơn vị được quản lý.');
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM fleet_work_assignments WHERE id = ${id} FOR UPDATE`;
      const key = `DIARY_REMIND:${actor.id}:${id}:${dto.date}:${dto.clientRequestId}`;
      const existing = await tx.alertEvent.findUnique({ where: { dedupeKey: key } });
      if (existing) return { sent: 1, driverName: (task.snapshotJson as Prisma.JsonObject).driverName, repeatedRequest: true };
      if (await tx.fleetDailyReport.count({ where: { assignmentId: id, reportDate: date, status: { in: ['SUBMITTED_ON_TIME', 'ACCEPTED'] } } }))
        throw new ConflictException('Tài xế đã gửi nhật ký, không cần đôn đốc. Làm mới danh sách để kiểm tra.');
      const drivers = await tx.user.findMany({ where: { employeeRecordId: task.driverEmployeeId, role: 'DRIVER', application: 'FLEET', isActive: true }, select: { id: true, fullName: true } });
      if (drivers.length !== 1) throw new BadRequestException('Tài xế chưa có tài khoản Fleet đang hoạt động liên kết hồ sơ nhân viên.');
      const driver = drivers[0];
      await tx.alertEvent.create({ data: {
        dedupeKey: key, sourceType: 'FLEET_DIARY_REMINDER', sourceId: `${id}:${dto.date}`, category: 'SYSTEM', severity: 'INFO', alertType: 'FLEET_DIARY_REMINDER',
        driverId: driver.id, managementUnitId: task.managementUnitId, vehicleId: task.vehicleId, implementId: task.implementId,
        title: 'Trưởng Cơ giới XN nhắc gửi nhật ký công việc', message: `${dto.date} · ${task.title} · ${task.workLocation}. Vui lòng nhập hoặc hoàn thiện nhật ký và gửi Trưởng Cơ giới XN kiểm tra.`,
        targetUrl: `/nhap-bao-cao-ngay/theo-cong-viec?assignmentId=${id}&date=${dto.date}`, metadataJson: { assignmentId: id, date: dto.date, actorId: actor.id },
      } });
      await tx.operationalAuditLog.create({ data: { entityType: task.vehicleId ? 'VEHICLE' : 'IMPLEMENT', entityId: task.vehicleId || task.implementId, actorId: actor.id, action: 'FLEET_DIARY_REMIND', newValue: { assignmentId: id, driverId: driver.id, date: dto.date } } });
      return { sent: 1, driverName: driver.fullName, repeatedRequest: false };
    });
  }
}
