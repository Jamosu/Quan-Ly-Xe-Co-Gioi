import { FleetWorkService } from './fleet-work.service'
import { DriverPushService, todayNotice } from './driver-push.service'
import { sendPhone } from './web-push'
jest.mock('./web-push', () => ({ ...jest.requireActual('./web-push'), sendPhone: jest.fn() }))
const now = new Date('2031-01-01T23:00:00Z')
const task = {
  id: 1,
  assetCode: 'CG-1',
  title: 'Cày đất',
  startAt: new Date('2031-01-02T01:00Z'),
  endAt: new Date('2031-01-02T05:00Z'),
}
it('Giờ Việt Nam, bỏ lịch dừng và hết ca, tránh nhắc lại khi ca trước kết thúc', () => {
  const rows = [task, { ...task, id: 2, endAt: new Date('2031-01-02T11:00Z') }] as any
  const before = todayNotice(rows, now)
  expect(before.body).toBe('2 việc · 08:00 · CG-1 · Cày đất')
  expect(todayNotice(rows, task.endAt).signature).toEqual(before.signature)
  expect(todayNotice([{ ...task, workStop: {} }] as any, now)).toBeUndefined()
  expect(todayNotice([task] as any, task.endAt)).toBeUndefined()
})
it('Chỉ nhắc đúng tài xế có quyền, chống lặp và ngừng khi bị khóa', async () => {
  const driver = {
    id: 2,
    employeeRecordId: 7,
    role: 'DRIVER',
    application: 'FLEET',
    employmentStatus: 'DANG_LAM_VIEC',
    isActive: true,
    employeeRecord: { id: 7, status: 'Hoạt động', isFleetDriver: true },
  }
  const row = { driver, id: 'test', employeeId: 7, subscription: {}, sentDay: null, signature: null }
  const table = {
    findMany: jest.fn().mockResolvedValue([row]),
    deleteMany: jest.fn(),
    updateMany: jest.fn(async ({ data }) => {
      Object.assign(row, data)
      return { count: 1 }
    }),
  }
  const mine = jest.fn().mockResolvedValue([task])
  const service = new DriverPushService({ driverPushDevice: table } as any, { mine } as any)
  await expect(service.subscribe({ ...driver, role: 'ADMIN' } as any, {} as any)).rejects.toThrow()
  ;(sendPhone as jest.Mock).mockResolvedValue('sent')
  await service.tick(now)
  expect(table.findMany.mock.calls[0][0].where.minute.lte).toBe(360)
  expect(mine).toHaveBeenCalledWith('2031-01-02', expect.objectContaining({ employeeRecordId: 7 }), true)
  await service.tick(now)
  expect(sendPhone).toHaveBeenCalledTimes(1)
  mine.mockResolvedValue([{ ...task, title: 'Đổi việc' }])
  await service.tick(now)
  expect(sendPhone).toHaveBeenCalledTimes(2)
  driver.isActive = false
  await service.tick(now)
  expect(table.deleteMany).toHaveBeenCalledTimes(1)
  expect(sendPhone).toHaveBeenCalledTimes(2)
})

it('Lịch đã thu hồi hoặc chốt vẫn có trong lịch sử, không nhắc lái xe đi làm', async () => {
  const schedule = { startAt: task.startAt, endAt: task.endAt, active: true, reportable: true }
  const job = { ...task, job: { metadataJson: {} }, snapshotJson: {}, schedules: [schedule] }
  const tasks = [
    job,
    { ...job, id: 2, schedules: [{ ...schedule, active: false }] },
    { ...job, id: 3, batch: { closedAt: now } },
  ]
  const db = {
    fleetWorkAssignment: { findMany: jest.fn().mockResolvedValue(tasks) },
    operationalAuditLog: { findMany: jest.fn().mockResolvedValue([]) },
  }
  const service = new FleetWorkService(db as any)
  const actor = {
    role: 'DRIVER',
    employeeRecordId: 7,
    permissionGroupId: 1,
    permissionGroup: { code: 'DRIVER', isActive: true, permissions: { driverDailyReports: ['view'] } },
  } as any
  expect((await service.mine('2031-01-02', actor, true)).map((t) => t.id)).toEqual([1])
  expect(db.operationalAuditLog.findMany).not.toHaveBeenCalled()
  expect((await service.mine('2031-01-02', actor)).map((t) => t.id)).toEqual([1, 2, 3])
})
