import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SaveFleetWorkDayDto, SaveFleetWorkDto } from './fleet-work.dto';
import { planAssignmentRowLimit } from '../common/utils/work-plan-excel-columns';
import { workDriverMatches, workPeriod } from './fleet-work.service';

const valid = { clientRequestId: '55555555-5555-4555-8555-555555555555', managementUnitId: 1, driverEmployeeId: 2, vehicleId: 3, jobId: 'job-1', title: 'Ủi đường', workLocation: 'Lô 7', startAt: '2026-11-11T07:00:00+07:00', endAt: '2026-11-11T17:00:00+07:00' };
it('validates identities, dates, trimmed input and finite nonnegative quantities', async () => {
  expect(await validate(plainToInstance(SaveFleetWorkDto, valid))).toEqual([]);
  for (const patch of [{ title: '  ' }, { workLocation: ' ' }, { driverEmployeeId: '2' }, { startAt: '31/11/2026' }, { plannedQuantity: -1 }, { plannedQuantity: Infinity }, { clientRequestId: 'bad' }]) expect((await validate(plainToInstance(SaveFleetWorkDto, { ...valid, ...patch }))).length).toBeGreaterThan(0);
  expect(() => workPeriod({ ...valid, endAt: valid.startAt })).toThrow('kết thúc');
  for (const supplementalAssetKey of ['VEHICLE:0', 'OTHER:1', 32]) expect((await validate(plainToInstance(SaveFleetWorkDto, { ...valid, supplementalAssetKey }))).length).toBeGreaterThan(0);
});
it('requires a current driver record matching the execution unit, not the team-leader flag', () => {
  const units = [{ complexCode: 'KOUN_MOM', code: 'DP1', name: 'XN DP1' }];
  const employee = { position: 'Tài xế', status: 'Đang làm việc', complex: 'KOUN_MOM', enterprise: 'XN DP1' };
  expect(workDriverMatches(employee, units)).toBe(true);
  expect(workDriverMatches({ ...employee, enterprise: ' xn dp1 '.normalize('NFD') }, units)).toBe(true);
  for (const patch of [{ status: 'Đã nghỉ việc' }, { complex: 'SNOUL' }, { enterprise: 'XN DP2' }, { position: 'Trưởng cơ giới XN' }]) expect(workDriverMatches({ ...employee, ...patch }, units)).toBe(false);
});

it('accepts the complete plan and still validates the last row', async () => {
  const rows = Array.from({ length: planAssignmentRowLimit }, () => valid);
  expect(await validate(plainToInstance(SaveFleetWorkDayDto, { items: rows }))).toEqual([]);
  expect(await validate(plainToInstance(SaveFleetWorkDayDto, { items: [...rows, valid] }))).toHaveLength(1);
  expect(await validate(plainToInstance(SaveFleetWorkDayDto, { items: [...rows.slice(1), { ...valid, title: '' }] }))).toHaveLength(1);
});
