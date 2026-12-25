import { expect, it } from 'vitest'
import { dailyPlan } from './dailyReminderPlan'
it('Chỉ nhắc việc đúng tài xế đang được phân công và đúng ngày tại Việt Nam', () => {
  const start = '2031-01-01T17:30:00Z'
  const job = { id: 1, driverId: 7, status: 'ASSIGNED', code: 'CG1', departureTime: start }
  const rows = {
    dispatchOrders: [
      job,
      { ...job, id: 2, driverId: 4 },
      { ...job, id: 3, status: 'CANCELLED' },
      { ...job, id: 4 },
    ],
    activeOrderKeys: ['DISPATCH:1', 'DISPATCH:2', 'DISPATCH:3'],
  }
  expect(dailyPlan(rows, 7, 360, Date.parse('2031-01-01T08:00:00Z'))).toEqual([
    { day: '2031-01-02', at: Date.parse('2031-01-01T23:00Z'), body: '1 việc · 00:30 · CG1' },
  ])
  expect(dailyPlan({ ...rows, activeOrderKeys: [] }, 7, 360, Date.parse(start))).toEqual([])
})
it('Việc qua ngày vẫn còn hiệu lực, lịch hết hạn bị loại', () => {
  const job = {
    id: 1,
    driverId: 1,
    status: 'IN_TRANSIT',
    code: 'TX',
    departureTime: '2031-01-01T02:00Z',
    plannedEndTime: '2031-01-03T06:00Z',
  }
  const rows = { transportOrders: [job] }
  expect(dailyPlan(rows, 1, 360, Date.parse('2031-01-02T06:00Z'))).toHaveLength(2)
  expect(dailyPlan(rows, 1, 360, Date.parse('2031-01-03T07:00Z'))).toHaveLength(0)
})
