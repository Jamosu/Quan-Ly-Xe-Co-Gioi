import { DiaryComplianceService } from './diary-compliance.service';
import { ContactDto } from './diary-compliance.dto';

describe('UC32 — primary continuity at the service boundary', () => {
  it.each(['2026-12-01', '', null])('rejects a primary end date (%s) before any write', async effectiveTo => {
    const db = { $transaction: jest.fn() };
    const service = new DiaryComplianceService(db as never, {} as never);
    jest.spyOn(service as never, 'mayAssign').mockResolvedValue(undefined as never);
    await expect(service.assign({ contactRole: 'PRIMARY', effectiveTo } as ContactDto, {} as never)).rejects.toThrow('Đầu mối chính không đặt ngày kết thúc');
    expect(db.$transaction).not.toHaveBeenCalled();
  });
});
