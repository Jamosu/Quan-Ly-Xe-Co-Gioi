const DAY = 86400000,
  VN = 7 * 3600000
const date = (ms: number) => new Date(ms + VN).toISOString().slice(0, 10)
type Job = {
  id: number
  driverId: number
  status: string
  purpose?: string
  cargoType?: string
  code: string
  departureTime?: string
  executionDate?: string
  plannedEndTime?: string
  vehicle?: { code?: string }
}
export type Orders = { dispatchOrders?: Job[]; transportOrders?: Job[]; activeOrderKeys?: string[] }

export function dailyPlan(payload: Orders, driver: number, minute: number, now: number) {
  const active = payload.activeOrderKeys && new Set(payload.activeOrderKeys)
  const rows = ['DISPATCH', 'TRANSPORT']
    .flatMap((type) =>
      (type === 'DISPATCH' ? payload.dispatchOrders || [] : payload.transportOrders || [])
        .filter(
          (x) =>
            x.driverId === driver &&
            (!active || active.has(type + ':' + x.id)) &&
            !['COMPLETED', 'CANCELLED', 'DELIVERED', 'CLOSED', 'SHIFT_FINISHED', 'WAITING_REVIEW'].includes(
              x.status,
            ),
        )
        .map((x) => ({
          x,
          start: Date.parse(x.departureTime || x.executionDate || ''),
          end: Date.parse(x.plannedEndTime || ''),
        })),
    )
    .filter((r) => Number.isFinite(r.start))
    .sort((a, b) => a.start - b.start)
  const midnight = Math.floor((now + VN) / DAY) * DAY - VN
  const result = []
  for (let i = 0; i < 7; i++) {
    const day = midnight + i * DAY,
      at = day + minute * 60000
    const tasks = rows.filter(
      (r) => r.start < day + DAY && (Number.isFinite(r.end) ? r.end > Math.max(now, at) : r.start >= day),
    )
    if (!tasks.length) continue
    const { x, start } = tasks[0]
    const time = start < day ? 'Tiếp tục' : new Date(start + VN).toISOString().slice(11, 16)
    const body = [tasks.length + ' việc', time, x.vehicle?.code, x.purpose || x.cargoType || x.code]
      .filter(Boolean)
      .join(' · ')
      .slice(0, 155)
    result.push({ day: date(day), at, body })
  }
  return result
}
