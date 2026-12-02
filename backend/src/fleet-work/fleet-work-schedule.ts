import { BadRequestException } from '@nestjs/common';

export const workDayWindow = (date: string) => {
  const start = new Date(`${date}T00:00:00+07:00`);
  return { start, end: new Date(start.getTime() + 86400000) };
};
export function scheduledForDay<T extends { startAt: Date; endAt: Date; schedules: Array<{ startAt: Date; endAt: Date; active: boolean; reportable: boolean }> }>(task: T, date: string) {
  const { start, end } = workDayWindow(date);
  const slots = task.schedules.filter(slot => slot.reportable && slot.startAt < end && slot.endAt > start);
  const slot = slots.find(row => row.active) || slots[0];
  if (!slot) throw new BadRequestException('Ngày báo cáo không nằm trong lịch công việc đã giao.');
  return { ...task, startAt: slot.startAt, endAt: slot.endAt, scheduleActive: slot.active };
}
