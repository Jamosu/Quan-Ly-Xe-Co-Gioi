import { BadRequestException } from '@nestjs/common';
import { reportDay } from '../daily-reports/daily-report-values';
import { localToday } from './work-exceptions.rules';

// UC19–21 only. Historical work orders and diaries have their own entry rules.
export function exceptionStart(day: string) {
  const first = process.env.FLEET_EXCEPTION_START_ON;
  if (!first) return day;
  reportDay(first);
  return first > day ? first : day;
}

export function checkExceptionDate(at: Date) {
  if (!process.env.FLEET_EXCEPTION_START_ON) return;
  const day = localToday(at);
  const first = exceptionStart(day);
  if (first > day) throw new BadRequestException(`Chỉ ghi nhận từ ngày ${first.split('-').reverse().join('/')}.`);
}
