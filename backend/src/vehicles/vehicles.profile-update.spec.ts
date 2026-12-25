import { Role, Unit, VehicleStatus } from '@prisma/client';
import { validate } from 'class-validator';
import { UpdateVehicleDto } from './dto/update-vehicle.dto';
import { VehiclesService } from './vehicles.service';

function mockSavedProfile(vehicle: { create?: jest.Mock; update?: jest.Mock }) {
  return jest.fn(async () => await (vehicle.update ?? vehicle.create)!.mock.results.at(-1)!.value);
}

it.each(['KLH', 'THUÊ'])('rejects setting working status from the %s profile', async ownership => {
  const db = { vehicle: { update: jest.fn() }, $transaction: jest.fn() };
  const service = new VehiclesService(db as never, {} as never);
  jest.spyOn(service, 'findOne').mockResolvedValue({ id: 1, status: VehicleStatus.CHO_PHAN_CONG, catalogAttributes: { ownership } } as never);
  await expect(service.update(1, { status: VehicleStatus.HOAT_DONG, statusChangeReason: 'Nhập thủ công' }, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH })).rejects.toThrow('lịch làm việc');
  expect(db.$transaction).not.toHaveBeenCalled();
});

it.each([
  [VehicleStatus.SUA_CHUA, VehicleStatus.CHO_PHAN_CONG, 'Bình thường'],
  [VehicleStatus.DANG_XU_LY_XUONG, VehicleStatus.CHO_PHAN_CONG, 'Bình thường'],
  [VehicleStatus.BAO_DUONG, VehicleStatus.DANG_XU_LY_XUONG, 'Đang bảo dưỡng'],
])('allows a reasoned Fleet profile change from %s to %s with legacy repair tickets', async (status, target, condition) => {
  const current = { id: 1, code: 'CHT-MĐA-001', status, conditionStatus: 'Hư hỏng', complexCode: 'KOUN_MOM', maintenanceHourStandardId: 6 };
  const db: any = {
    vehicle: { update: jest.fn(async ({ data }) => ({ ...current, ...data })) },
    workshopRequest: { findMany: jest.fn().mockResolvedValue([{ type: 'REPAIR' }]), findFirst: jest.fn().mockResolvedValue(null) },
    repairTicket: { findFirst: jest.fn() }, maintenanceRecord: { findFirst: jest.fn() }, vehicleUnavailability: { findFirst: jest.fn() },
    catalogItem: { findMany: jest.fn().mockResolvedValue([]) },
    operationalAuditLog: { create: jest.fn(), findMany: jest.fn().mockResolvedValue([]) },
    fleetWorkSchedule: { findMany: jest.fn().mockResolvedValue([]) },
  };
  db.vehicle.findMany ||= jest.fn().mockResolvedValue([]);
  db.vehicle.findUnique = mockSavedProfile(db.vehicle);
  db.agriculturalImplement ||= {findMany:jest.fn().mockResolvedValue([])};
  db.$transaction = callback => callback(db);
  const maintenance = { refreshVehicleOccurrences: jest.fn(), confirmDueOnProfileRelease: jest.fn() };
  const service = new VehiclesService(db, maintenance as never);
  jest.spyOn(service, 'findOne').mockResolvedValue(current as never);
  const dto = { status: target, statusChangeReason: 'Ghi nhận tình trạng kỹ thuật thực tế' };
  const admin = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
  await expect(service.update(1, dto, { ...admin, role: Role.WORKSHOP_MANAGER })).rejects.toThrow('không có quyền');
  await expect(service.update(1, dto, { ...admin, application: 'UNIT_DISPATCH' })).rejects.toThrow('còn phiếu kỹ thuật');
  db.vehicleUnavailability.findFirst.mockResolvedValueOnce({ id: 9 });
  await expect(service.update(1, dto, admin)).rejects.toThrow('Xe đang tạm giữ');
  expect(db.vehicle.update).not.toHaveBeenCalled();
  db.workshopRequest.findMany.mockClear();
  const previous = process.env.QLSC_ENABLED;
  try {
    process.env.QLSC_ENABLED = '1';
    db.workshopRequest.findFirst.mockResolvedValueOnce({ id: 42 });
    await expect(service.update(1, dto, admin)).rejects.toThrow('Cập nhật tiến độ tại xưởng');
    expect(db.workshopRequest.findFirst).toHaveBeenCalledWith({
      where: { vehicleId: 1, code: { startsWith: 'QLSC-' }, status: { notIn: ['COMPLETED', 'CANCELLED'] } },
      select: { id: true },
    });
    expect(db.vehicle.update).not.toHaveBeenCalled();
  } finally {
    if (previous === undefined) delete process.env.QLSC_ENABLED;
    else process.env.QLSC_ENABLED = previous;
  }
  expect(await service.update(1, dto, admin)).toMatchObject({ status: target, conditionStatus: condition });
  expect(db.workshopRequest.findMany).not.toHaveBeenCalled();
  expect(db.operationalAuditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({ action: 'VEHICLE_STATUS_UPDATED', reason: dto.statusChangeReason }) });
  expect(maintenance.confirmDueOnProfileRelease).not.toHaveBeenCalled();
  expect(maintenance.refreshVehicleOccurrences).not.toHaveBeenCalled();
});

it('protects assigned personnel on both profile writes and keeps existing caller payloads harmless', async () => {
  const current = { id: 1, code: 'XE-1', complexCode: 'KOUN_MOM', managerName: 'Tên cũ', managerPhone: '0900000000',
    managementUnit: { managerName: 'Tên cơ cấu', managerPhone: null, responsibleEmployee: { fullName: 'Tên cơ cấu', phone: null } } };
  const db: any = { vehicle: { update: jest.fn(async ({ data }) => ({ ...current, ...data })) },
    operationalAuditLog: { create: jest.fn() } };
  db.vehicle.findMany ||= jest.fn().mockResolvedValue([]);
  db.vehicle.findUnique = mockSavedProfile(db.vehicle);
  db.agriculturalImplement ||= {findMany:jest.fn().mockResolvedValue([])};
  db.$transaction = jest.fn(callback => callback(db));
  const service = new VehiclesService(db, { refreshVehicleOccurrences: jest.fn().mockResolvedValue({ alertTier: 'GREEN' }) } as never);
  jest.spyOn(service, 'findOne').mockResolvedValue(current as never);
  const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
  for (const fields of [{ managerName: 'Nhân sự nhập tay' }, { managerPhone: '0900111222' }]) {
    await expect(service.create({ code: 'XE-NEW', ...fields } as never, actor)).rejects.toThrow('Nhân sự phụ trách');
    await expect(service.update(1, fields, actor)).rejects.toThrow('Nhân sự phụ trách');
  }
  expect(db.vehicle.update).not.toHaveBeenCalled();
  await service.update(1, { managerName: 'Tên cơ cấu', managerPhone: '' }, actor);
  expect(db.vehicle.update.mock.calls[0][0].data).not.toHaveProperty('managerName');
  expect(db.vehicle.update.mock.calls[0][0].data).not.toHaveProperty('managerPhone');
});

it('changes a vehicle depot without changing its assigned unit or staff, and clears the old depot link', async () => {
  const current = { id: 1, code: 'XE-1', complexCode: 'KOUN_MOM', homeDepotId: 2, currentLocationName: 'Bãi cũ', managerName: 'Phụ trách cũ' };
  const db: any = {
    vehicle: { update: jest.fn(async ({ data }) => ({ ...current, ...data })) },
    operationalLocation: { findFirst: jest.fn().mockResolvedValue({ id: 3 }), findUnique: jest.fn().mockResolvedValue({ name: 'Bãi mới' }), findMany: jest.fn().mockResolvedValue([{ name: 'Bãi mới' }]) },
    operationalAuditLog: { create: jest.fn() },
  };
  db.vehicle.findMany ||= jest.fn().mockResolvedValue([]);
  db.vehicle.findUnique = mockSavedProfile(db.vehicle);
  db.agriculturalImplement ||= {findMany:jest.fn().mockResolvedValue([])};
  db.$transaction = jest.fn(callback => callback(db));
  const service = new VehiclesService(db, { refreshVehicleOccurrences: jest.fn().mockResolvedValue({ alertTier: 'GREEN' }) } as never);
  jest.spyOn(service, 'findOne').mockResolvedValue(current as never);
  const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
  expect(await service.update(1, { homeDepotId: 3, currentLocationName: 'Tên người dùng gửi sai' }, actor))
    .toMatchObject({ homeDepotId: 3, currentLocationName: 'Bãi mới' });
  const saved = db.vehicle.update.mock.calls[0][0].data;
  for (const field of ['managementUnitId', 'managerName', 'managerPhone']) expect(saved).not.toHaveProperty(field);
  expect(db.operationalLocation.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ complexCode: 'KOUN_MOM', active: true }) }));
  expect(await service.update(1, { currentLocationName: '' }, actor)).toMatchObject({ homeDepotId: null, currentLocationName: null });
});

it('defaults a new vehicle to waiting even if the client submits active', async () => {
  const db: any = { catalogItem: { findFirst: jest.fn().mockResolvedValue({ code: 'KLH_MOI' }) }, vehicle: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn(async ({ data }) => ({ id: 1, ...data })) } };
  db.vehicle.findMany ||= jest.fn().mockResolvedValue([]);
  db.vehicle.findUnique = mockSavedProfile(db.vehicle);
  db.agriculturalImplement ||= {findMany:jest.fn().mockResolvedValue([])};
  db.$transaction = jest.fn(callback => callback(db));
  const service = new VehiclesService(db, { refreshVehicleOccurrences: jest.fn().mockResolvedValue({ alertTier: 'GREEN' }) } as never);
  expect(await service.create({ code: 'XE-NEW', complexCode: 'KLH_MOI', status: VehicleStatus.HOAT_DONG } as never, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH })).toMatchObject({ status: VehicleStatus.CHO_PHAN_CONG, unit: 'KLH_MOI', complexCode: 'KLH_MOI' });
});

it.each([null, 0])('accepts and persists an explicit quota %s without dropping cleared notes/capacity', async quota => {
  const dto = Object.assign(new UpdateVehicleDto(), { fuelQuotaRate: quota, fuelTankCapacity: null, notes: null });
  expect(await validate(dto)).toEqual([]);
  const current = { id: 1, code: 'CHT-MĐA-001', complexCode: 'KOUN_MOM', fuelQuotaRate: 17, fuelTankCapacity: 340, notes: 'Previous note' };
  const db: any = { vehicle: { update: jest.fn(async ({ data }) => ({ ...current, ...data })) }, catalogItem: { findMany: jest.fn().mockResolvedValue([]) }, operationalAuditLog: { create: jest.fn() } };
  db.vehicle.findMany ||= jest.fn().mockResolvedValue([]);
  db.vehicle.findUnique = mockSavedProfile(db.vehicle);
  db.agriculturalImplement ||= {findMany:jest.fn().mockResolvedValue([])};
  db.$transaction = async callback => callback(db);
  const service = new VehiclesService(db, { refreshVehicleOccurrences: jest.fn().mockResolvedValue({ alertTier: 'GREEN' }) } as never);
  jest.spyOn(service, 'findOne').mockResolvedValue(current as never);
  (current as typeof current & { updatedAt: Date }).updatedAt = new Date('2026-11-12T00:00:00Z');
  const result = await service.update(1, dto, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH }, { key: 'proof.pdf', name: 'Biên bản.pdf', reason: 'Kiểm tra', expectedUpdatedAt: (current as typeof current & { updatedAt: Date }).updatedAt.toISOString() });
  expect(db.vehicle.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ fuelQuotaRate: quota, fuelTankCapacity: null, notes: null }) }));
  expect(result).toMatchObject({ fuelQuotaRate: quota, fuelTankCapacity: null, notes: null });
  expect(db.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'VEHICLE_FUEL_QUOTA_CHANGE', newValue: expect.objectContaining({ rate: quota, unit: null, document: { key: 'proof.pdf', name: 'Biên bản.pdf' } }) }) }));
});

it('validates icon identifiers and persists selection/clear with an audit in the update transaction', async () => {
  expect((await validate(Object.assign(new UpdateVehicleDto(), { gpsIcon: '<svg onload=alert(1)>' }))).length).toBeGreaterThan(0);
  const current = { id: 1, code: 'V1', complexCode: 'KOUN_MOM', gpsIcon: null as string | null };
  const db: any = { catalogItem: { findFirst: jest.fn().mockResolvedValue({id:'gps-icon-boat'}) }, vehicle: { update: jest.fn(async ({ data }) => ({ ...current, ...data })) }, operationalAuditLog: { create: jest.fn() } };
  db.vehicle.findMany ||= jest.fn().mockResolvedValue([]);
  db.vehicle.findUnique = mockSavedProfile(db.vehicle);
  db.agriculturalImplement ||= {findMany:jest.fn().mockResolvedValue([])};
  db.$transaction = async callback => callback(db);
  const service = new VehiclesService(db, { refreshVehicleOccurrences: jest.fn().mockResolvedValue({ alertTier: 'GREEN' }) } as never);
  jest.spyOn(service, 'findOne').mockImplementation(async () => current as never);
  const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
  db.catalogItem.findFirst.mockResolvedValueOnce(null);
  await expect(service.update(1, { gpsIcon: 'truck' }, actor)).rejects.toThrow('đang hoạt động');
  expect(db.vehicle.update).not.toHaveBeenCalled();
  for (const icon of ['icon-custom', 'boat', null]) {
    const dto = Object.assign(new UpdateVehicleDto(), { gpsIcon: icon });
    expect(await validate(dto)).toEqual([]);
    expect((await service.update(1, dto, actor)).gpsIcon).toBe(icon);
    current.gpsIcon = icon;
  }
  expect(db.operationalAuditLog.create).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'GPS_ICON_UPDATED', oldValue: { gpsIcon: 'boat' }, newValue: { gpsIcon: null } }) }));
});

it('checks icon availability inside the creation transaction before writing a vehicle', async () => {
  const db: any = { catalogItem: { findFirst: jest.fn().mockResolvedValue(null) }, vehicle: { findFirst: jest.fn().mockResolvedValue(null), create: jest.fn(async ({ data }) => ({ id: 1, ...data })) } };
  db.vehicle.findMany ||= jest.fn().mockResolvedValue([]);
  db.vehicle.findUnique = mockSavedProfile(db.vehicle);
  db.agriculturalImplement ||= {findMany:jest.fn().mockResolvedValue([])};
  db.$transaction = jest.fn(async callback => callback(db));
  const service = new VehiclesService(db, { refreshVehicleOccurrences: jest.fn().mockResolvedValue({ alertTier: 'GREEN' }) } as never);
  const dto = { code: 'V1', complexCode: 'KOUN_MOM', gpsIcon: 'icon-custom' } as never;
  db.catalogItem.findFirst.mockResolvedValueOnce({ code: 'KOUN_MOM' });
  const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
  await expect(service.create(dto, actor)).rejects.toThrow('đang hoạt động');
  expect(db.vehicle.create).not.toHaveBeenCalled();
  expect(db.catalogItem.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { type: 'GPS_VEHICLE_ICON', code: 'icon-custom', status: 'HOAT_DONG', deletedUser: null } }));
  db.catalogItem.findFirst.mockResolvedValueOnce({ code: 'KOUN_MOM' }).mockResolvedValueOnce({ id: 'gps-icon-custom' });
  expect(await service.create(dto, actor)).toMatchObject({ gpsIcon: 'icon-custom' });
  expect(db.$transaction).toHaveBeenLastCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
});

it.each(['KLH', 'THUÊ'])('rejects duplicate plates across the shared fleet when creating or editing %s vehicles', async ownership => {
  const current = { id: 1, code: 'XE-1', plate: '2A-1111', catalogAttributes: { ownership }, complexCode: 'KOUN_MOM' };
  const db: any = { catalogItem: { findFirst: jest.fn().mockResolvedValue({ code: 'KOUN_MOM' }) }, vehicle: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([{ plate: '81C-04260' }]), create: jest.fn(), update: jest.fn() } };
  db.vehicle.findMany ||= jest.fn().mockResolvedValue([]);
  db.vehicle.findUnique = mockSavedProfile(db.vehicle);
  db.agriculturalImplement ||= {findMany:jest.fn().mockResolvedValue([])};
  db.$transaction = jest.fn(async callback => callback(db));
  const service = new VehiclesService(db, {} as never);
  jest.spyOn(service, 'findOne').mockResolvedValue(current as never);
  const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
  await expect(service.create({ code: 'XE-2', complexCode: 'KOUN_MOM', plate: '81c-042-60', catalogAttributes: { ownership }, ...(ownership === 'THUÊ' ? { rentalContractNumber: 'HD-01', rentalContractor: 'Nhà thầu', rentalStartDate: '2026-10-01', rentalEndDate: '2026-12-31' } : {}) } as never, actor)).rejects.toThrow('Trùng biển số');
  await expect(service.update(1, { plate: '81C 042.60' }, actor)).rejects.toThrow('Trùng biển số');
  expect(db.vehicle.create).not.toHaveBeenCalled(); expect(db.vehicle.update).not.toHaveBeenCalled();
  expect(db.vehicle.findMany).toHaveBeenCalledWith(expect.objectContaining({select:expect.objectContaining({code:true,plate:true,frameNumber:true,engineNumber:true})}));
  expect(db.$transaction).toHaveBeenLastCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
});

it('rejects another vehicle code and allows formatting its own plate without changing ownership', async () => {
  const current = { id: 1, code: 'XE-1', plate: '81C-04260', catalogAttributes: { ownership: 'THUÊ' }, complexCode: 'KOUN_MOM' };
  const db: any = { vehicle: { findFirst: jest.fn().mockResolvedValue({ id: 2 }), findMany: jest.fn().mockResolvedValue([{id:2,code:'XE-2'}]), update: jest.fn(async ({ data }) => ({ ...current, ...Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)) })) } };
  db.vehicle.findMany ||= jest.fn().mockResolvedValue([]);
  db.vehicle.findUnique = mockSavedProfile(db.vehicle);
  db.agriculturalImplement ||= {findMany:jest.fn().mockResolvedValue([])};
  db.$transaction = jest.fn(async callback => callback(db));
  const service = new VehiclesService(db, { refreshVehicleOccurrences: jest.fn().mockResolvedValue({ alertTier: 'GREEN' }) } as never);
  jest.spyOn(service, 'findOne').mockResolvedValue(current as never);
  const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
  await expect(service.update(1, { code: 'XE-2' }, actor)).rejects.toThrow('Trùng mã MMTB');
  expect(db.vehicle.update).not.toHaveBeenCalled();
  expect(await service.update(1, { plate: '81C-042-60' }, actor)).toMatchObject({ id: 1, code: 'XE-1', catalogAttributes: { ownership: 'THUÊ' } });
  expect(db.vehicle.findMany).toHaveBeenCalledTimes(1);
  expect(db.vehicle.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: expect.objectContaining({ plate: '81C-042-60' }) }));
  expect(db.vehicle.update.mock.calls[0][0].data).not.toHaveProperty('catalogAttributes.ownership');
  db.$transaction.mockRejectedValueOnce({ code: 'P2034' });
  await expect(service.update(1, { plate: '2A-2222' }, actor)).rejects.toThrow('Tải lại');
});

it('returns the persisted version after maintenance so the next evidenced fuel update can save', async () => {
  const originalVersion = new Date('2026-11-12T00:00:00Z');
  let profile = {
    id: 1, code: 'XE-1', complexCode: Unit.KOUN_MOM, fuelQuotaRate: 17,
    name: 'Máy ủi', updatedAt: originalVersion,
  };
  const vehicle = {
    update: jest.fn(async ({ data, where }) => {
      expect(where.updatedAt).toEqual(profile.updatedAt);
      profile = { ...profile, ...Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)), updatedAt: new Date(+profile.updatedAt + 1) };
      return profile;
    }),
    findUnique: jest.fn(async () => profile),
  };
  const db = { vehicle, operationalAuditLog: { create: jest.fn() }, $transaction: jest.fn(callback => callback(db)) };
  const maintenance = { refreshVehicleOccurrences: jest.fn(async () => {
    profile = { ...profile, updatedAt: new Date(+profile.updatedAt + 1) };
  }) };
  const service = new VehiclesService(db as never, maintenance as never);
  jest.spyOn(service, 'findOne').mockImplementation(async () => profile as never);
  const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };
  const saved = await service.update(1, { name: 'Máy ủi đã kiểm tra' }, actor);
  expect(saved.updatedAt).toEqual(profile.updatedAt);
  expect(saved.name).toBe('Máy ủi đã kiểm tra');
  const evidence = { url: 'https://example.com/biên-bản.pdf', name: 'Biên bản', reason: 'Đo lại định mức' };
  const dto = { fuelQuotaRate: 18 };
  await expect(service.update(1, dto, actor, { ...evidence, expectedUpdatedAt: originalVersion.toISOString() })).rejects.toThrow('Xe vừa thay đổi');
  const revised = await service.update(1, dto, actor, { ...evidence, expectedUpdatedAt: saved.updatedAt.toISOString() });
  expect(revised).toMatchObject({ fuelQuotaRate: 18, updatedAt: profile.updatedAt });
  expect(db.operationalAuditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: 'VEHICLE_FUEL_QUOTA_CHANGE' }) }));
});
