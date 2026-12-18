import { Role, Unit } from '@prisma/client';
import { DispatchSheetImportService } from './dispatch-sheet-import.service';
import { scopedManagementUnitIds } from '../common/utils/management-scope';

jest.mock('../common/utils/management-scope', () => ({ ...jest.requireActual('../common/utils/management-scope'), scopedManagementUnitIds: jest.fn() }));

it('reads every accepted diary across years and pages, preserving zero and the granted unit scope', async () => {
  jest.mocked(scopedManagementUnitIds).mockResolvedValue([186]);
  const records = Array.from({ length: 10001 }, (_, i) => ({ id: i + 1, reportDate: new Date(i % 2 ? '2025-12-31' : '2026-01-01'), createdAt: new Date('2026-01-02'), meterType: 'HOURS', valuesJson: { actualOutput: 0, receivedFuel: 0, operatingTotal: 2 }, managementUnitId: 186, managementUnit: { name: 'Đơn vị thử' }, createdBy: { fullName: 'Tài xế' }, confirmedBy: { fullName: 'Trưởng Cơ giới XN' }, confirmedAt: new Date('2026-01-03'), status: 'ACCEPTED' }));
  const findMany = jest.fn().mockImplementation(({ cursor }) => Promise.resolve(records.filter(row => row.id > (cursor?.id ?? 0)).slice(0, 1000)));
  const result = await new DispatchSheetImportService({ fleetDailyReport: { findMany } } as never).confirmedDiaries({ id: 3, role: Role.DISPATCHER, unit: Unit.KOUN_MOM });
  expect(result.rows).toHaveLength(10001);
  expect(findMany).toHaveBeenCalledTimes(11);
  expect(findMany.mock.calls[0][0].where).toEqual({ managementUnitId: { in: [186] }, status: 'ACCEPTED', confirmedById: { not: null }, confirmedAt: { not: null } });
  expect(result.rows[0].values).toMatchObject({ actualOutput: 0, receivedFuel: 0, actualHours: 2, workDate: '2026-01-01' });
  expect(new Set(result.rows.map(row => row.id)).size).toBe(10001);
  expect(result.rows[1].values.workDate).toBe('2025-12-31');
});

it('rejects driver access before reading diary data', async () => {
  const findMany = jest.fn();
  await expect(new DispatchSheetImportService({ fleetDailyReport: { findMany } } as never).confirmedDiaries({ id: 9, role: Role.DRIVER, unit: Unit.KOUN_MOM })).rejects.toThrow('Tài xế');
  expect(findMany).not.toHaveBeenCalled();
});
