import { RentalState } from '@prisma/client';
import { changeRental, guardRentalEdit, rentalData, rentalFilterWhere, vietnamToday, saveRentalContractor, rentalContractorHistory, nextRentalContractorCode } from './rental';
const asset = { id: 1, updatedAt: new Date('2026-10-01T00:00:00Z'), catalogAttributes: { ownership: 'THUÊ' }, rentalContractor: 'Nhà thầu', rentalStartDate: new Date('2026-09-01'), rentalEndDate: new Date('2026-10-15'), rentalState: RentalState.ACTIVE };
describe('Rental lifecycle', () => {
  beforeEach(() => jest.useFakeTimers().setSystemTime(new Date('2026-10-16T01:00:00Z')));
  afterEach(() => jest.useRealTimers());
  it('uses Vietnam day boundaries and keeps the end day inclusive', () => {
    expect(vietnamToday(new Date('2026-10-15T16:59:59Z')).toISOString()).toBe('2026-10-15T00:00:00.000Z');
    expect(vietnamToday(new Date('2026-10-15T17:00:00Z')).toISOString()).toBe('2026-10-16T00:00:00.000Z');
    expect(rentalFilterWhere({ rentalStatus: 'EXPIRED' })).toMatchObject({ rentalEndDate: { lt: new Date('2026-10-16') } });
  });
  it('requires real dates for new rentals but retains incomplete legacy profiles', () => {
    expect(() => rentalData({}, 'THUÊ')).toThrow('yêu cầu đơn vị cho thuê xe');
    expect(() => rentalData({}, 'THUÊ', { ...asset, rentalStartDate: null, rentalEndDate: null })).not.toThrow();
    expect(() => rentalData({ rentalStartDate: '2026-02-30' }, 'THUÊ', asset)).toThrow('Ngày thuê');
  });
  it('requires a contract number only on new rentals, and keeps unchanged legacy fields editable', () => {
    const input = { rentalContractor: 'Nhà thầu', rentalStartDate: '2026-10-01', rentalEndDate: '2026-12-31' };
    expect(() => rentalData(input, 'THUÊ')).toThrow('số hợp đồng');
    expect(rentalData({ ...input, rentalContractNumber: ' HD-01 ' }, 'THUÊ')).toMatchObject({ rentalContractNumber: 'HD-01' });
    expect(() => rentalData({ rentalContractor: 'Nhà thầu' }, 'THUÊ', { ...asset, rentalStartDate: null, rentalEndDate: null })).not.toThrow();
    expect(() => rentalData({ ...input, rentalContractNumber: 'HD' }, 'KLH')).toThrow('chỉ áp dụng');
  });
  it('uses the independent rental catalog, normalizes names and rejects inactive choices', async () => {
    const tx: any = { $queryRaw: jest.fn().mockResolvedValue([{ code: 'NT-001' }, { code: 'NT-009' }]), catalogItem: { findMany: jest.fn().mockResolvedValue([{ name: 'Nhà thầu A', status: 'HOAT_DONG' }]), upsert: jest.fn() }, user: { findUniqueOrThrow: jest.fn().mockResolvedValue({ username: 'admin' }) } };
    await saveRentalContractor(tx, ' NHÀ  THẦU A ', { id: 1 } as any);
    expect(tx.catalogItem.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { type: 'RENTAL_CONTRACTOR' } }));
    expect(tx.catalogItem.upsert).not.toHaveBeenCalled();
    await saveRentalContractor(tx, 'Nhà thầu mới', { id: 1 } as any);
    expect(tx.catalogItem.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ type: 'RENTAL_CONTRACTOR', code: 'NT-010', name: 'Nhà thầu mới', createdUser: 'admin' }) }));
    tx.catalogItem.findMany.mockResolvedValueOnce([{ name: 'Nhà thầu A', status: 'TAM_DUNG' }]);
    await expect(saveRentalContractor(tx, 'Nhà thầu A', { id: 1 } as any)).rejects.toThrow('ngưng hoạt động');
  });
  it('allocates the next readable code under a row lock and keeps alias choices on the canonical item', async () => {
    const tx: any = { $queryRaw: jest.fn().mockResolvedValue([{ code: 'NT-999' }, { code: 'LEGACY' }]), catalogItem: { findMany: jest.fn().mockResolvedValue([
      { name: 'VIENG THY LONG', status: 'TAM_DUNG', metadataJson: { rentalMergedIntoId: 'canonical' } },
      { name: 'VIENG THILONG', status: 'HOAT_DONG', metadataJson: { rentalPreviousNames: ['VIENG THY LONG'] } },
    ]), upsert: jest.fn() } };
    expect(await nextRentalContractorCode(tx)).toBe('NT-1000');
    expect(tx.$queryRaw.mock.calls[0][0].join('')).toContain('FOR UPDATE');
    await saveRentalContractor(tx, 'VIENG THY LONG', { id: 1 } as any);
    expect(tx.catalogItem.upsert).not.toHaveBeenCalled();
  });
  it('limits contractor history to accessible assets and sorts the latest twenty events', async () => {
    const db: any = { catalogItem: { findFirst: jest.fn().mockResolvedValue({ name: 'Nhà thầu', metadataJson: { rentalPreviousNames: ['Tên cũ'] } }) }, driverManagementUnit: { findMany: jest.fn().mockResolvedValue([{ id: 8 }]) }, vehicle: { findMany: jest.fn().mockResolvedValue([{ id: 4, code: 'XE-4' }]) }, agriculturalImplement: { findMany: jest.fn().mockResolvedValue([]) }, operationalAuditLog: { findMany: jest.fn().mockResolvedValue([{ id: 7, entityType: 'VEHICLE', entityId: 4 }]) } };
    expect(await rentalContractorHistory(db, { id: 2, role: 'WORKSHOP_MANAGER', unit: 'SNOUL' } as any, 'Nhà thầu')).toEqual([expect.objectContaining({ assetCode: 'XE-4' })]);
    expect(db.vehicle.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { managementUnitId: { in: [8] } } }));
    expect(db.operationalAuditLog.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 20, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], where: { AND: expect.arrayContaining([{ OR: [{ entityType: 'VEHICLE', entityId: { in: [4] } }, { entityType: 'IMPLEMENT', entityId: { in: [] } }] }]) } }));
  });
  it('prevents expired alert bypass via generic edit', async () => {
    const db = { alertEvent: { findFirst: jest.fn().mockResolvedValue(null) } } as any;
    await expect(guardRentalEdit(db, 'VEHICLE', asset, { rentalEndDate: '2027-01-01' }, 'THUÊ')).rejects.toThrow('Gia hạn');
    await expect(guardRentalEdit(db, 'VEHICLE', asset, { rentalState: RentalState.PAUSED }, 'THUÊ')).rejects.toThrow('Gia hạn');
    await expect(guardRentalEdit(db, 'VEHICLE', asset, {}, 'KLH')).rejects.toThrow('Không được đổi sở hữu');
  });
  it.each(['VEHICLE', 'IMPLEMENT'] as const)('locks %s ownership and permits only the same-owner state or retirement', async kind => {
    const db = { alertEvent: { findFirst: jest.fn() } } as any;
    for (const ownership of ['THUÊ', 'KLH']) {
      const current = { ...asset, catalogAttributes: { ownership }, contractStatus: ownership === 'THUÊ' ? 'Đang thuê' : 'KLH' };
      const opposite = ownership === 'THUÊ' ? 'KLH' : 'THUÊ';
      await expect(guardRentalEdit(db, kind, current, { catalogAttributes: { ownership: opposite } }, opposite)).rejects.toThrow('Không được đổi sở hữu');
      await expect(guardRentalEdit(db, kind, current, { contractStatus: ownership === 'THUÊ' ? 'KLH' : 'Đang thuê' }, ownership)).rejects.toThrow('cùng sở hữu');
      await expect(guardRentalEdit(db, kind, current, { catalogAttributes: { contractStatus: ownership === 'THUÊ' ? 'KLH' : 'Đang thuê' } }, ownership)).rejects.toThrow('cùng sở hữu');
      await expect(guardRentalEdit(db, kind, current, { catalogAttributes: { contractStatus: 'Loại biên' }, contractStatus: 'Loại biên' }, ownership)).resolves.toBeUndefined();
      await expect(guardRentalEdit(db, kind, { ...current, contractStatus: 'Loại biên', catalogAttributes: { ownership, contractStatus: 'Loại biên' } }, { catalogAttributes: { contractStatus: ownership === 'THUÊ' ? 'Đang thuê' : 'KLH' } }, ownership)).resolves.toBeUndefined();
    }
    expect(db.alertEvent.findFirst).not.toHaveBeenCalled();
  });
  it('renews atomically, records old/new values, resolves only rental alerts and rejects stale writes', async () => {
    const updated = { ...asset, rentalEndDate: new Date('2026-12-31') };
    const tx = { vehicle: { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUniqueOrThrow: jest.fn().mockResolvedValue(updated) }, alertEvent: { updateMany: jest.fn() }, operationalAuditLog: { create: jest.fn() } };
    const db = { $transaction: (fn: any) => fn(tx) } as any;
    const actor = { id: 1 } as any;
    await changeRental(db, 'VEHICLE', asset, actor, asset.updatedAt.toISOString(), { expectedUpdatedAt: asset.updatedAt.toISOString(), rentalEndDate: '2026-12-31' });
    expect(tx.vehicle.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 1, updatedAt: asset.updatedAt } }));
    expect(tx.alertEvent.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ dedupeKey: 'RENTAL:VEHICLE:1' }), data: expect.objectContaining({ status: 'RESOLVED' }) }));
    expect(tx.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'RENTAL_RENEW' }) }));
    await expect(changeRental(db, 'VEHICLE', asset, actor, '2026-09-01T00:00:00Z')).rejects.toThrow('đã thay đổi');
    tx.vehicle.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(changeRental(db, 'VEHICLE', asset, actor, asset.updatedAt.toISOString())).rejects.toThrow('đã thay đổi');
  });
  it('pauses and resumes an implement without changing its unit, technical status or attachment', async () => {
    const paused = { ...asset, rentalState: RentalState.PAUSED, unit: 'KOUN_MOM', status: 'ATTACHED', currentVehicleId: 7 };
    const model = { updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUniqueOrThrow: jest.fn().mockResolvedValue(paused) };
    const tx = { agriculturalImplement: model, alertEvent: { updateMany: jest.fn() }, operationalAuditLog: { create: jest.fn() } };
    const db = { $transaction: (fn: any) => fn(tx) } as any;
    const actor = { id: 8 } as any;
    await changeRental(db, 'IMPLEMENT', asset, actor, asset.updatedAt.toISOString());
    expect(model.updateMany.mock.calls[0][0].data).toEqual({ rentalState: 'PAUSED' });
    expect(tx.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ actorId: 8, action: 'RENTAL_PAUSE', oldValue: expect.objectContaining({ rentalState: 'ACTIVE' }), newValue: expect.objectContaining({ rentalState: 'PAUSED' }) }) }));
    model.findUniqueOrThrow.mockResolvedValue({ ...paused, rentalState: RentalState.ACTIVE, rentalStartDate: new Date('2026-11-01'), rentalEndDate: new Date('2027-01-01') });
    await changeRental(db, 'IMPLEMENT', paused, actor, paused.updatedAt.toISOString(), { expectedUpdatedAt: paused.updatedAt.toISOString(), rentalStartDate: '2026-11-01', rentalEndDate: '2027-01-01' });
    expect(model.updateMany.mock.calls[1][0].data).toMatchObject({ rentalState: 'ACTIVE', rentalStartDate: new Date('2026-11-01') });
    expect(model.updateMany.mock.calls[1][0].data).not.toHaveProperty('status');
    expect(model.updateMany.mock.calls[1][0].data).not.toHaveProperty('managementUnitId');
  });
  it('rejects invalid renewal dates before saving and accepts legacy date completion', async () => {
    const db = { $transaction: jest.fn() } as any;
    for (const rentalEndDate of ['2026-10-14', '2026-10-15']) {
      await expect(changeRental(db, 'VEHICLE', asset, { id: 1 } as any, asset.updatedAt.toISOString(), { expectedUpdatedAt: asset.updatedAt.toISOString(), rentalEndDate })).rejects.toThrow('Ngày kết thúc mới');
    }
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(() => rentalData({ rentalContractor: '' }, 'THUÊ', asset)).toThrow('yêu cầu đơn vị cho thuê xe');
    expect(rentalData({ rentalContractor: 'Đơn vị thuê', rentalStartDate: '2026-10-16', rentalEndDate: '2027-01-01' }, 'THUÊ', { ...asset, rentalStartDate: null, rentalEndDate: null })).toMatchObject({ rentalStartDate: new Date('2026-10-16') });
  });
});
