import { fleetLocalDay } from './fleet-record-code';

export function workReceiptStart(scheduled: number, assigned: number) {
  return Number.isFinite(assigned) && Number.isFinite(scheduled) &&
    fleetLocalDay(new Date(assigned)) >= fleetLocalDay(new Date(scheduled)) ? assigned : scheduled;
}

export const workReceiptDeadline = (start: number) => start + 3 * 3600000;
