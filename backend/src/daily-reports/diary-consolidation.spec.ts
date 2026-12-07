import { assertLateEntryReason } from './daily-report-values';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SaveDailyReportDto } from './daily-reports.dto';
import { requestPermission } from '../permissions/permission-catalog';
import { DiaryControlsService } from '../fleet-operations/diary-controls.service';

const now = new Date('2026-11-14T12:00:00+07:00');
it('distinguishes a previous day, D+3, overdue entry and a draft originally entered on time', () => {
  expect(() => assertLateEntryReason('2026-11-13', '', undefined, now)).not.toThrow();
  expect(() => assertLateEntryReason('2026-11-11', '', undefined, now)).not.toThrow();
  expect(() => assertLateEntryReason('2026-11-10', '  ', undefined, now)).toThrow('nguyên nhân nhập bù');
  expect(() => assertLateEntryReason('2026-11-10', 'Bổ sung biên bản ngày', undefined, now)).not.toThrow();
  expect(() => assertLateEntryReason('2026-11-10', '', { createdAt: new Date('2026-11-10T08:00:00+07:00') }, now)).not.toThrow();
});
it('accepts a nonworking day without a fabricated operator/job but validates working rows and the activity enum', async () => {
  const day = { clientRequestId: '55555555-5555-4555-8555-555555555555', managementUnitId: 1, vehicleId: 1, reportDate: '2026-11-14', activity: 'READY_IDLE', activityReason: 'Chưa có việc', receivedFuel: 0 };
  expect(await validate(plainToInstance(SaveDailyReportDto, day))).toHaveLength(0);
  expect((await validate(plainToInstance(SaveDailyReportDto, { ...day, activity: 'WORKING' }))).map(error => error.property)).toContain('jobId');
  expect((await validate(plainToInstance(SaveDailyReportDto, { ...day, activity: 'UNKNOWN' }))).map(error => error.property)).toContain('activity');
});
it('keeps day creation, reopening, and profile meter writes under their own permission checks', () => {
  expect(requestPermission('/daily-reports/batch', 'POST', { rows: [{ activity: 'READY_IDLE' }] }).screens).toEqual(['vehicleDayReports']);
  expect(requestPermission('/daily-reports/windows', 'POST').screens).toEqual(['reportWindows']);
  expect(requestPermission('/vehicles/1/meter-evidence', 'PATCH').action).toBe('edit');
  expect(requestPermission('/daily-reports/activity/1/history', 'GET').screens).toEqual(['vehicleDayReports']);
});
it.each(['A02', 'A04'])('does not substitute group %s for the specialist reopening an overdue diary', async code => {
  const service = new DiaryControlsService({} as never);
  const actor = { id: 1, role: 'FARM_MANAGER', permissionGroup: { code, isActive: true, permissions: { reportWindows: ['view', 'create'] } } };
  await expect(service.openWindow({} as never, actor as never)).rejects.toThrow('Chuyên viên Ban Cơ giới');
});
it.each([
  { receivedFuel: 5 },
  { lateEntryReason: 'Nội dung nhập bù khác' },
  { submit: false },
])('rejects a reused day-report request whose content changed: %j', async changed => {
  const service = new DiaryControlsService({} as never);
  jest.spyOn(service as any, 'asset').mockResolvedValue({ kind: 'VEHICLE', id: 1, date: new Date('2026-11-14'), where: { vehicleId: 1, implementId: null } });
  jest.spyOn(service, 'writable').mockResolvedValue();
  const request = { clientRequestId: '55555555-5555-4555-8555-555555555555', managementUnitId: 1, assetKey: 'VEHICLE:1', reportDate: '2026-11-14', activity: 'READY_IDLE', reason: 'Chưa có việc', receivedFuel: 0, lateEntryReason: '', submit: true };
  const old = { ...request, reportDate: new Date(request.reportDate), createdById: 1, version: 1, status: 'SUBMITTED_ON_TIME', snapshotJson: { receivedFuel: 0, lateEntryReason: '' } };
  const tx = { $queryRaw: jest.fn().mockResolvedValue([]), fleetVehicleDayReport: { findUnique: jest.fn().mockResolvedValue(old) } };
  await expect(service.saveDayRow(tx as never, { ...request, ...changed }, { id: 1, role: 'FARM_MANAGER' } as never)).rejects.toThrow('nội dung khác');
});
