import { MaintenanceService } from './maintenance.service';
import { Role, Unit } from '@prisma/client';

describe('MaintenanceService schedule', () => {
  it('reads the profile without updating occurrences or alerts when refresh is disabled', async () => {
    const empty = { findMany: jest.fn().mockResolvedValue([]) };
    const repairTicket = { findMany: jest.fn().mockResolvedValue([{ id: 12, code: 'SC-12', issueDescription: 'Thay lọc', status: 'COMPLETED', createdAt: new Date() }]) };
    const db = { maintenanceOccurrence: empty, bdc1Log: empty, workshopRequest: empty, maintenanceRecord: empty, repairTicket, alertEvent: empty, operationalAuditLog: empty };
    const service = new MaintenanceService(db as never, {} as never, {} as never);
    const refresh = jest.spyOn(service, 'refreshVehicleOccurrences');
    jest.spyOn(service, 'assignedStandards').mockResolvedValue({ vehicle: { maintenanceHourStandardId: null, maintenanceKmStandardId: null, totalMachineHours: 10, odoKm: 20 }, standards: [] } as never);
    await expect(service.getVehicleMaintenanceSummary(1, undefined, false)).resolves.toMatchObject({ mode: 'UNCONFIGURED', totalMachineHours: 10, history: [{ label: 'SC-12', description: 'Thay lọc' }] });
    expect(refresh).not.toHaveBeenCalled();
  });
  it('returns synchronized occurrences without a legacy 250-hour fallback or a fleet-wide refresh', async () => {
    const occurrences = [{ id: 1 }];
    const legacy = [{ id: 2, hoursSinceLastService: 125 }];
    const prisma = {
      maintenanceStandard: { findMany: jest.fn().mockResolvedValue([]) },
      maintenanceOccurrence: { findMany: jest.fn().mockResolvedValue(occurrences) },
      vehicle: { findMany: jest.fn().mockResolvedValue(legacy) },
    };
    const service = new MaintenanceService(prisma as any, {} as any, {} as any);
    const refresh = jest.spyOn(service, 'refreshVehicleOccurrences');

    await expect(service.getUpcomingSchedule()).resolves.toEqual({ occurrences, legacy: [], pendingMeters: [] });
    expect(refresh).not.toHaveBeenCalled();
    expect(prisma.vehicle.findMany).not.toHaveBeenCalled();
  });

  it('keeps the configured checklist and meter when recording manually entered intake notes', async () => {
    const checklist = { check_brakes: false };
    const prisma = {
      vehicle: { findUnique: jest.fn().mockResolvedValue({ id: 2, code: 'XE-02', unit: Unit.KOUN_MOM, totalMachineHours: 250 }) },
      maintenanceOccurrence: { findUnique: jest.fn().mockResolvedValue({ id: 8, vehicleId: 2, implementId: null, status: 'DUE', standard: { metric: 'ENGINE_HOUR' }, milestone: { label: '250 giờ', checklistTemplateJson: checklist } }) },
    };
    const workshop = { create: jest.fn().mockResolvedValue({ id: 9 }) };
    const service = new MaintenanceService(prisma as any, {} as any, workshop as any);
    const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
    await expect(service.createRecord({ vehicleId: 2, occurrenceId: 8, currentHours: 250, issueDescription: '  Kiểm tra phanh ở kỳ 250 giờ  ' }, actor)).resolves.toEqual({ id: 9 });
    expect(workshop.create).toHaveBeenCalledWith(expect.objectContaining({ issueDescription: 'Kiểm tra phanh ở kỳ 250 giờ', maintenanceOccurrenceId: 8, checklistJson: checklist, currentHours: 250 }), actor);
    await expect(service.createRecord({ vehicleId: 2, currentHours: 250, issueDescription: '  ' }, actor)).rejects.toThrow('Nhập nội dung');
    expect(workshop.create).toHaveBeenCalledTimes(1);
  });
});

