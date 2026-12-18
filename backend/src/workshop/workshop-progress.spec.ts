import { WorkshopDocumentStatus as D, WorkshopDocumentType as T, WorkshopRequestStatus as S, WorkshopRequestType as R, Role, Unit } from '@prisma/client';
import { validateProcessedAt, validateWorkshopProgress } from './workshop-progress';
import { WorkshopService } from './workshop.service';

describe('Manual workshop progress', () => {
  const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
  const docs = Object.values(T).map(type => ({ type, status: D.COMPLETED, notes: 'Nội dung thật' }));
  const request = (status: S, type: R = R.REPAIR) => ({ id: 7, createdAt: new Date('2026-01-01'), lastProcessedAt: null, type, status, repairRoute: 'INTERNAL', vehicleId: 3, documents: docs, rootCause: 'Nguyên nhân thật', resolution: 'Giải pháp thật' });
  it('requires entered notes, proper documents and an immediate next step', () => {
    expect(() => validateWorkshopProgress(request(S.RECEIVED), S.IN_PROGRESS, {}, 'Ghi nhận')).toThrow('bỏ qua');
    expect(() => validateWorkshopProgress(request(S.RECEIVED), S.ASSESSED, {}, '')).toThrow('nội dung');
    expect(() => validateWorkshopProgress({ ...request(S.RECEIVED), documents: [] }, S.ASSESSED, { rootCause: 'Hỏng bơm' }, 'Đã đánh giá')).toThrow('BM09');
    expect(() => validateWorkshopProgress(request(S.RECEIVED), S.ASSESSED, { rootCause: 'Hỏng bơm' }, 'Đã đánh giá')).not.toThrow();
    expect(() => validateWorkshopProgress(request(S.ASSESSED), S.PLANNED, { resolution: 'Sửa bơm' }, 'Lập kế hoạch')).toThrow('thời gian');
    expect(() => validateWorkshopProgress(request(S.READY_FOR_ACCEPTANCE), S.COMPLETED, {}, 'Xong')).toThrow('bỏ qua');
  });
  it('preserves rework and waiting branches but excludes inspection repair branches', () => {
    expect(() => validateWorkshopProgress(request(S.READY_FOR_ACCEPTANCE), S.REWORK_REQUIRED, {}, 'Nghiệm thu chưa đạt')).not.toThrow();
    expect(() => validateWorkshopProgress(request(S.IN_PROGRESS), S.WAITING_PARTS, {}, 'Thiếu bơm')).not.toThrow();
    expect(() => validateWorkshopProgress(request(S.IN_PROGRESS, R.INSPECTION), S.WAITING_PARTS, {}, 'Thiếu bơm')).toThrow('Kiểm định');
  });
  it('checks processing time against creation, last entry and the present', () => {
    const created = new Date('2026-01-01'), last = new Date('2026-02-01');
    expect(() => validateProcessedAt(undefined, created)).toThrow();
    expect(() => validateProcessedAt(new Date('2025-01-01'), created)).toThrow();
    expect(() => validateProcessedAt(new Date('2026-01-05'), created, last)).toThrow();
    expect(() => validateProcessedAt(new Date(Date.now() + 60_000), created)).toThrow();
    expect(() => validateProcessedAt(last, created, last)).not.toThrow();
  });
  it('requires inspection result dates before acceptance and only real acceptance permits handover', () => {
    expect(() => validateWorkshopProgress(request(S.IN_PROGRESS, R.INSPECTION), S.READY_FOR_ACCEPTANCE, { resolution: 'Đạt' }, 'Nhận kết quả')).toThrow('ngày kiểm định');
    expect(() => validateWorkshopProgress(request(S.IN_PROGRESS, R.INSPECTION), S.READY_FOR_ACCEPTANCE, { resolution: 'Đạt', inspectionDate: new Date('2026-10-01'), inspectionExpiryDate: new Date('2027-10-01') }, 'Nhận kết quả')).not.toThrow();
    expect(() => validateWorkshopProgress({ ...request(S.READY_FOR_ACCEPTANCE), documents: [] }, S.HANDED_OVER, {}, 'Bàn giao')).toThrow('BM12');
    expect(() => validateWorkshopProgress(request(S.COMPLETED), S.CANCELLED, { cancellationReason: 'Sai' }, 'Hủy')).toThrow('đã đóng');
  });
  const setup = (row: any) => {
    const tx = { $queryRaw: jest.fn(), maintenanceOccurrence: { update: jest.fn() }, agriculturalImplement: { update: jest.fn() }, workshopRequest: { findMany: jest.fn().mockResolvedValue([]), findUnique: jest.fn().mockResolvedValue(row), update: jest.fn().mockImplementation(({ data }) => Promise.resolve({ ...row, ...data })) }, workshopRequestDocument: { updateMany: jest.fn(), upsert: jest.fn().mockImplementation(({ update }) => Promise.resolve({ id: 1, ...update })) }, operationalAuditLog: { create: jest.fn() }, vehicle: { update: jest.fn() } };
    const service = new WorkshopService({ $transaction: (fn: any) => fn(tx) } as any, {} as any);
    jest.spyOn(service, 'findOne').mockResolvedValue(row);
    jest.spyOn(service, 'detail').mockResolvedValue({ ...row, status: S.RECEIVED, history: [] } as any);
    return { service, tx };
  };
  it.each([R.REPAIR, R.MAINTENANCE])('moves the asset to workshop only when processing begins for %s', async type => {
    const row = { ...request(S.ASSESSED, type), plannedStartAt: new Date('2026-01-02'), plannedEndAt: new Date('2026-01-03') };
    const planning = setup(row);
    await planning.service.update(7, { status: S.PLANNED, processedAt: new Date(), explanationReason: 'Lập kế hoạch xử lý' }, actor);
    expect(planning.tx.vehicle.update).not.toHaveBeenCalled();
    const processing = setup({ ...row, status: S.PLANNED });
    await processing.service.update(7, { status: S.IN_PROGRESS, processedAt: new Date(), explanationReason: 'Bắt đầu xử lý tại xưởng' }, actor);
    expect(processing.tx.vehicle.update).toHaveBeenCalledWith({ where: { id: 3 }, data: { status: 'DANG_XU_LY_XUONG' } });
  });
  it('keeps the equipment attachment when the workshop begins processing', async () => {
    const row = { ...request(S.PLANNED), vehicleId: null, implementId: 4, implement: { currentVehicleId: 3 } };
    const { service, tx } = setup(row);
    await service.update(7, { status: S.IN_PROGRESS, processedAt: new Date(), explanationReason: 'Bắt đầu sửa chữa' }, actor);
    expect(tx.agriculturalImplement.update).toHaveBeenCalledWith({ where: { id: 4 }, data: { status: 'DANG_XU_LY_XUONG' } });
  });
  it('cancel resets the same request to intake and forms to empty, keeps a snapshot and never releases the broken asset', async () => {
    const row = { ...request(S.IN_PROGRESS), rootCause: 'Hỏng động cơ', actualCostVnd: 150000 };
    const { service, tx } = setup(row);
    await service.update(7, { status: S.CANCELLED, processedAt: new Date(), explanationReason: 'Lập lại phiếu', cancellationReason: 'Nhập sai phương án' }, actor);
    expect(tx.workshopRequest.update.mock.calls[0][0].data).toMatchObject({ status: S.RECEIVED, rootCause: null, resolution: null, startedAt: null, completedAt: null, actualCostVnd: 0 });
    expect(tx.workshopRequestDocument.updateMany).toHaveBeenCalledWith({ where: { requestId: 7 }, data: { status: D.NOT_STARTED, notes: null, documentNo: null, fileUrl: null } });
    expect(tx.operationalAuditLog.create.mock.calls[0][0].data).toMatchObject({ actorId: 1, action: 'RESET_TO_RECEIVED', oldValue: { rootCause: 'Hỏng động cơ', actualCostVnd: 150000 }, newValue: { status: S.RECEIVED } });
    expect(tx.vehicle.update).toHaveBeenCalledWith({ where: { id: 3 }, data: { status: 'SUA_CHUA' } });
  });
  it('reset returns the linked maintenance occurrence to scheduled without completing it', async () => {
    const { service, tx } = setup({ ...request(S.IN_PROGRESS, R.MAINTENANCE), maintenanceOccurrenceId: 10 });
    await service.update(7, { status: S.CANCELLED, explanationReason: 'Làm lại', cancellationReason: 'Sai kế hoạch', processedAt: new Date() }, actor);
    expect(tx.maintenanceOccurrence.update).toHaveBeenCalledWith({ where: { id: 10 }, data: { status: 'SCHEDULED' } });
    expect(tx.vehicle.update).toHaveBeenCalledWith({ where: { id: 3 }, data: { status: 'BAO_DUONG' } });
  });
  it('rejects empty document completion and stores document information/time with actor', async () => {
    const { service, tx } = setup(request(S.RECEIVED));
    await expect(service.updateDocument(7, T.BM09_REQUEST, { status: D.COMPLETED, processedAt: new Date(), notes: ' ' }, actor)).rejects.toThrow('nội dung biểu mẫu');
    expect(tx.workshopRequestDocument.upsert).not.toHaveBeenCalled();
    await service.updateDocument(7, T.BM09_REQUEST, { status: D.COMPLETED, processedAt: new Date(), notes: 'Báo hỏng bơm', documentNo: 'BM09-07' }, actor);
    expect(tx.operationalAuditLog.create.mock.calls[0][0].data).toMatchObject({ action: 'DOCUMENT', actorId: 1, newValue: { notes: 'Báo hỏng bơm', documentNo: 'BM09-07' } });
    expect(tx.workshopRequest.update.mock.calls[0][0].data.lastProcessedAt).toBeInstanceOf(Date);
  });
  it('only completed inspection updates vehicle dates and never marks the vehicle repaired', async () => {
    const row = { ...request(S.HANDED_OVER, R.INSPECTION), inspectionDate: new Date('2026-10-01'), inspectionExpiryDate: new Date('2027-10-01') };
    const { service, tx } = setup(row);
    await service.update(7, { status: S.COMPLETED, explanationReason: 'Đã bàn giao chứng nhận', processedAt: new Date() }, actor);
    expect(tx.vehicle.update).toHaveBeenCalledWith({ where: { id: 3 }, data: { inspectionDate: row.inspectionDate, inspectionExpiryDate: row.inspectionExpiryDate, nextInspectionDate: null } });
    expect(tx.vehicle.update.mock.calls[0][0].data).not.toHaveProperty('status');
    expect(tx.vehicle.update.mock.calls[0][0].data).not.toHaveProperty('hoursSinceLastService');
  });
});
