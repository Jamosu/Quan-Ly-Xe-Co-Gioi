import { DailyReport, Prisma } from '@prisma/client';

// Snapshot only operational values; later manager edits must not erase the driver's figures.
export function dailyReportSnapshot(report: Partial<DailyReport>): Prisma.InputJsonObject {
  return {
    actorId: report.submittedByUserId ?? null, submittedByType: report.submittedByType ?? null,
    status: report.status ?? null, enteredAt: (report.updatedAt ?? report.reportSubmittedAt ?? report.reportStartedAt)?.toISOString() ?? null,
    quantityToday: report.quantityToday ?? null, unit: report.unit ?? null,
    meterType: report.meterType ?? null, startMachineHours: report.startMachineHours ?? null,
    endMachineHours: report.endMachineHours ?? null, startOdoKm: report.startOdoKm ?? null,
    endOdoKm: report.endOdoKm ?? null, actualHours: report.actualHours ?? null,
    idleHours: report.idleHours ?? null, fuelRate: report.fuelRate ?? null,
    fuelLiters: report.fuelLiters ?? null, receivedFuelLiters: report.receivedFuelLiters ?? null,
    note: report.note ?? null, managerReason: report.managerReason ?? null,
  };
}
