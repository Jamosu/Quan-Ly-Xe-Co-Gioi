import { DiaryComplianceService } from './diary-compliance.service';
import { ContactDto } from './diary-compliance.dto';

it('does not generate an overdue reminder for an A01 contact with diary access', async () => {
  const db = { fleetDataContact: { findMany: jest.fn().mockResolvedValue([
    { id: 1, userId: 1, contactRole: 'PRIMARY', effectiveFrom: new Date(0), user: { id: 1, role: 'FARM_MANAGER', application: 'FLEET',
      permissionGroup: { code: 'A01', isActive: true, permissions: { dailyReports: ['view'] } } } },
  ]) }, $transaction: jest.fn() };
  const insights = { summary: jest.fn().mockResolvedValue({ daily: [{ compliance: 'MISSING' }] }) };
  const service = new DiaryComplianceService(db as never, insights as never);
  await expect(service.remind({ managementUnitId: 1, date: '2025-01-01' }, {} as never, true)).resolves.toMatchObject({ sent: 0, eligibleRecipients: 0 });
  expect(db.$transaction).not.toHaveBeenCalled();
});

describe('UC32 — primary continuity at the service boundary', () => {
  it.each(['2026-12-01', '', null])('rejects a primary end date (%s) before any write', async effectiveTo => {
    const db = { $transaction: jest.fn() };
    const service = new DiaryComplianceService(db as never, {} as never);
    jest.spyOn(service as never, 'mayAssign').mockResolvedValue(undefined as never);
    await expect(service.assign({ contactRole: 'PRIMARY', effectiveTo } as ContactDto, {} as never)).rejects.toThrow('Đầu mối chính không đặt ngày kết thúc');
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
