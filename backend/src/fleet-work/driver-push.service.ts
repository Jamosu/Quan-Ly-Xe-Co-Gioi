import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Post,
} from '@nestjs/common'
import { Role } from '@prisma/client'
import { IsIn, IsInt, IsObject, IsOptional, Max, Min } from 'class-validator'
import { CurrentUser } from '../common/decorators/current-user.decorator'
import { Roles } from '../common/decorators/roles.decorator'
import { OperationalActor } from '../common/utils/operational-access'
import { assertFleetDriverEmployee } from '../common/utils/fleet-driver-access'
import { assertEmployeeSoftwareAccess } from '../common/utils/employee-software-role'
import { effectivePermissions } from '../permissions/account-permissions'
import { PrismaService } from '../prisma/prisma.service'
import { FleetWorkService } from './fleet-work.service'
import { queueDeviceTest, digest, parseDevice, publicKey, sendPhone, pushEnabled } from './web-push'

class PushSetting {
  @IsIn(['on', 'off', 'status', 'test']) mode: 'on' | 'off' | 'status' | 'test'
  @IsOptional() @IsInt() @Min(0) @Max(1439) minute?: number
  @IsObject() subscription: Record<string, unknown>
}
function driver(actor: OperationalActor) {
  if (actor.application !== 'FLEET' || actor.role !== 'DRIVER' || !actor.employeeRecordId)
    throw new ForbiddenException('Chỉ tài xế được đăng ký nhắc việc.')
}

export function todayNotice(tasks: Awaited<ReturnType<FleetWorkService['mine']>>, now: Date) {
  const scheduled = tasks
    .filter((t) => !t.workStop)
    .sort((a, b) => +new Date(a.startAt) - +new Date(b.startAt) || a.id - b.id)
  const list = scheduled.filter((t) => +new Date(t.endAt) > +now)
  if (!list.length) return
  const first = list[0]
  const time = new Date(+new Date(first.startAt) + 7 * 3600000).toISOString().slice(11, 16)
  return {
    signature: digest(
      JSON.stringify(scheduled.map((t) => [t.id, t.assetCode, t.startAt, t.endAt, t.title, t.workLocation])),
    ),
    body: [list.length + ' việc', time, first.assetCode, first.title || first.jobName]
      .filter(Boolean)
      .join(' · ')
      .slice(0, 170),
  }
}
@Injectable()
export class DriverPushService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout
  private busy = false
  private log = new Logger(DriverPushService.name)
  constructor(
    private db: PrismaService,
    private work: FleetWorkService,
  ) {}
  onModuleInit() {
    if (process.env.NODE_ENV === 'test' || process.env.BACKEND_APPLICATION === 'UNIT_DISPATCH') return
    this.timer = setInterval(
      () =>
        pushEnabled() &&
        void this.tick().catch(() =>
          this.log.warn('Chưa gửi được nhắc việc. Kiểm tra cấu hình và migration.'),
        ),
      60000,
    )
    this.timer.unref()
  }
  onModuleDestroy() {
    clearInterval(this.timer)
  }
  async subscribe(actor: OperationalActor, p: PushSetting) {
    driver(actor)
    const sub = parseDevice(p.subscription)
    if (!sub) throw new BadRequestException('Đăng ký thông báo không hợp lệ.')
    const id = digest(sub.endpoint)
    const devices = this.db.driverPushDevice
    const mine = { id, driverId: actor.id, employeeId: actor.employeeRecordId }
    if (p.mode === 'off') {
      await devices.deleteMany({ where: mine })
      return { enabled: false }
    }
    const before = await devices.findUnique({ where: { id } })
    const same = before?.driverId === actor.id && before.employeeId === actor.employeeRecordId
    if (p.mode === 'test') {
      if (!same) throw new ForbiddenException('Hãy bật thông báo trước khi thử.')
      const queued = queueDeviceTest(
        before.subscription,
        async () =>
          !!(await devices.findFirst({
            where: {
              ...mine,
              driver: {
                isActive: true,
                role: 'DRIVER',
                application: 'FLEET',
                employmentStatus: 'DANG_LAM_VIEC',
                employeeRecordId: actor.employeeRecordId,
              },
            },
            select: { id: true },
          })),
      )
      if (!queued)
        throw new BadRequestException('Chờ một phút trước khi thử lại hoặc kiểm tra cấu hình thông báo.')
      return { queued }
    }
    if (p.mode === 'status') return { enabled: same, minute: same ? before.minute : 360 }
    if (!publicKey() || !Number.isInteger(p.minute))
      throw new BadRequestException('Chưa có cấu hình hoặc giờ nhắc không hợp lệ.')
    if (!same && (await devices.count({ where: { driverId: actor.id } })) >= 10)
      throw new BadRequestException('Hãy tắt thông báo trên máy cũ trước.')
    const data = {
      ...mine,
      subscription: JSON.parse(JSON.stringify(sub)),
      minute: p.minute,
      leaseUntil: null,
    }
    await devices.upsert({
      where: { id },
      create: data,
      update: { ...data, ...(!same ? { sentDay: null, signature: null } : {}) },
    })
    return { enabled: true, minute: p.minute }
  }
  async tick(now = new Date()) {
    if (this.busy) return
    this.busy = true
    try {
      const local = new Date(+now + 7 * 3600000)
      const day = local.toISOString().slice(0, 10)
      const table = this.db.driverPushDevice
      const rows = await table.findMany({
        where: {
          minute: { lte: local.getUTCHours() * 60 + local.getUTCMinutes() },
          OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }],
        },
        include: {
          driver: {
            select: {
              id: true,
              code: true,
              unit: true,
              isActive: true,
              employmentStatus: true,
              role: true,
              application: true,
              employeeRecordId: true,
              permissionGroupId: true,
              permissionGroup: true,
              personalAccess: true,
              employeeRecord: {
                select: { id: true, position: true, softwareRole: true, isFleetDriver: true, status: true },
              },
            },
          },
        },
      })
      for (const row of rows) {
        const { personalAccess, ...actor } = row.driver
        const where = { id: row.id, updatedAt: row.updatedAt }
        try {
          if (
            !actor.isActive ||
            actor.employmentStatus !== 'DANG_LAM_VIEC' ||
            actor.employeeRecordId !== row.employeeId ||
            (actor.permissionGroupId && !actor.permissionGroup?.isActive)
          )
            throw new ForbiddenException()
          driver(actor)
          assertFleetDriverEmployee(actor.employeeRecordId, actor.employeeRecord)
          assertEmployeeSoftwareAccess(actor, actor.employeeRecord)
          if (actor.permissionGroup)
            actor.permissionGroup.permissions = effectivePermissions(
              actor.permissionGroup,
              personalAccess,
            ) as any
          const notice = todayNotice(await this.work.mine(day, actor, true), now)
          if (!notice || (row.sentDay === day && row.signature === notice.signature)) continue
          const leaseUntil = new Date(+now + 120000)
          if (!(await table.updateMany({ where, data: { leaseUntil } })).count) continue
          const result = await sendPhone(row.subscription, {
            title: row.sentDay === day ? 'Lịch hôm nay thay đổi' : 'Công việc hôm nay',
            body: notice.body,
            day,
            tag: 'work-' + day,
            ttl: Math.min(
              3600,
              86400 - local.getUTCHours() * 3600 - local.getUTCMinutes() * 60 - local.getUTCSeconds(),
            ),
          })
          const lock = { id: row.id, driverId: actor.id, leaseUntil }
          if (result === 'expired') await table.deleteMany({ where: lock })
          else if (result === 'sent')
            await table.updateMany({
              where: lock,
              data: { sentDay: day, signature: notice.signature, leaseUntil: null },
            })
        } catch (e: any) {
          if ([401, 403].includes(e.getStatus?.())) await table.deleteMany({ where })
          else this.log.warn('Chưa gửi được một lịch tài xế, sẽ kiểm tra lại.')
        }
      }
    } finally {
      this.busy = false
    }
  }
}

@Controller('fleet-work/push')
@Roles(Role.DRIVER)
export class DriverPushController {
  constructor(private service: DriverPushService) {}
  @Get() key(@CurrentUser() actor: OperationalActor) {
    driver(actor)
    return { publicKey: publicKey() || '' }
  }
  @Post() configure(@CurrentUser() actor: OperationalActor, @Body() body: PushSetting) {
    return this.service.subscribe(actor, body)
  }
}
