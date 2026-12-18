import { setUnitDepots, setUnitPersonnel, syncEmployeePersonnel } from './unit-personnel';
import { CatalogsService } from '../../catalogs/catalogs.service';

const employee = (id: number) => ({ id, empCode: `NV-${id}`, fullName: `Nhân viên ${id}`, phone: `090000000${id}`, complex: 'KOUN_MOM', position: 'Trưởng cơ giới XN', softwareRole: 'A04', status: 'Đang làm việc' });
const fixture = () => {
  const depots = [3, 4].map(id => ({ id, type: 'DEPOT', complexCode: 'KOUN_MOM', active: true }));
  const unit: any = { id: 10, name: 'XN Chuối LP1', complexCode: 'KOUN_MOM', status: 'ACTIVE', responsibleEmployeeId: null, mainDepotId: 3, managerName: null, depots: depots.map(depot => ({ depotId: depot.id, depot })) };
  const history: any[] = [];
  const db: any = {
    $queryRaw: jest.fn().mockResolvedValue([]),
    driverManagementUnit: {
      findUnique: jest.fn(async () => unit),
      findMany: jest.fn(async ({ where }) => unit.responsibleEmployeeId === where.responsibleEmployeeId ? [unit] : []),
      update: jest.fn(async ({ data }) => { Object.assign(unit, data); return unit; }), updateMany: jest.fn(),
    },
    employeeRecord: { findUnique: jest.fn(async ({ where }) => employee(where.id)), create: jest.fn(async ({ data }) => ({ ...data, id: 1 })), update: jest.fn() },
    employeeHrmLink: { findUnique: jest.fn().mockResolvedValue(null) },
    operationalLocation: { findMany: jest.fn(async ({ where }) => depots.filter(depot => where.id.in.includes(depot.id))) },
    managementUnitDepot: { deleteMany: jest.fn(), createMany: jest.fn() },
    unitPersonnelAssignment: {
      create: jest.fn(async ({ data }) => { history.push({ kind: 'MECHANICAL_HEAD', ...data, endedAt: null }); }),
      updateMany: jest.fn(async ({ where, data }) => { history.filter(row => !row.endedAt && (!where.kind || row.kind === where.kind) && (!where.employeeId || row.employeeId === where.employeeId)).forEach(row => Object.assign(row, data)); }),
    },
  };
  db.$transaction = jest.fn(async body => {
    const savedUnit = { ...unit }, savedHistory = [...history];
    try { return await body(db); }
    catch (error) { Object.assign(unit, savedUnit); history.splice(0, history.length, ...savedHistory); throw error; }
  });
  return { db, unit, history };
};

it('records each replacement once, closes previous periods and keeps the same two depots throughout', async () => {
  const { db, unit, history } = fixture();
  const depotSnapshot = JSON.stringify(unit.depots);
  await setUnitPersonnel(db, 10, 1);
  await setUnitPersonnel(db, 10, 1);
  expect(history).toHaveLength(1);
  await expect(setUnitPersonnel(db, 10, 2)).rejects.toThrow('đã có người');
  await setUnitPersonnel(db, 10, 2, { replaceExisting: true, expectedEmployeeId: 1 });
  expect(history).toHaveLength(2);
  expect(history[0].endedAt).toEqual(history[1].startedAt);
  expect(history[0].employeeName).toBe('Nhân viên 1');
  await setUnitPersonnel(db, 10, null, { expectedEmployeeId: 2 });
  expect(history.every(row => row.endedAt instanceof Date)).toBe(true);
  expect(unit.responsibleEmployeeId).toBeNull();
  expect(unit.mainDepotId).toBe(3);
  expect(JSON.stringify(unit.depots)).toBe(depotSnapshot);
  expect(db.managementUnitDepot.deleteMany).not.toHaveBeenCalled();
});

it('rejects missing/inactive depots, cross-complex depots and an invalid primary before changing links', async () => {
  const { db, unit } = fixture();
  unit.depots = [];
  await expect(setUnitPersonnel(db, 10, 1)).rejects.toThrow('chưa có bãi');
  expect(db.unitPersonnelAssignment.create).not.toHaveBeenCalled();
  await expect(setUnitDepots(db, 10, 'KOUN_MOM', [])).rejects.toThrow('ít nhất một bãi');
  await expect(setUnitDepots(db, 10, 'SNOUL', [3])).rejects.toThrow('cùng Khu liên hợp');
  await expect(setUnitDepots(db, 10, 'KOUN_MOM', [3, 4])).rejects.toThrow('Chọn một bãi chính');
  await expect(setUnitDepots(db, 10, 'KOUN_MOM', [3, 4], 99)).rejects.toThrow('Bãi chính');
  expect(db.managementUnitDepot.deleteMany).not.toHaveBeenCalled();
  await setUnitDepots(db, 10, 'KOUN_MOM', [3, 4], 4);
  expect(db.managementUnitDepot.createMany).toHaveBeenCalledWith({ data: [{ managementUnitId: 10, depotId: 3 }, { managementUnitId: 10, depotId: 4 }], skipDuplicates: true });
  expect(unit.mainDepotId).toBe(4);
  await setUnitDepots(db, 10, 'KOUN_MOM', [3]);
  expect(unit.mainDepotId).toBe(3);
});

it('saves a new A04 profile without assigning a scope or touching accounts', async () => {
  const { db, unit, history } = fixture();
  const service = new CatalogsService(db);
  const saved = await service.createEmployee({ ...employee(1), managementUnitId: 10 });
  expect(db.$transaction).toHaveBeenCalled();
  expect(saved.id).toBe(1);
  expect(unit.responsibleEmployeeId).toBeNull();
  expect(history).toHaveLength(0);
  expect(db.employeeRecord.create.mock.calls[0][0].data).not.toHaveProperty('managementUnitId');
  expect(Object.keys(db)).not.toContain('user');
});

it('keeps the current assignment when creating another employee profile', async () => {
  const { db, unit, history } = fixture();
  await setUnitPersonnel(db, 10, 2);
  await new CatalogsService(db).createEmployee({ ...employee(1), managementUnitId: 10 });
  expect(unit.responsibleEmployeeId).toBe(2);
  expect(history).toHaveLength(1);
  expect(history[0].endedAt).toBeNull();
});

it('ends responsibility when employment/title changes, preserving the employee snapshot and all depots', async () => {
  const { db, unit, history } = fixture();
  await setUnitPersonnel(db, 10, 1);
  await syncEmployeePersonnel(db, { ...employee(1), status: 'Đã nghỉ việc' });
  expect(history[0].endedAt).toBeInstanceOf(Date);
  expect(history[0].employeeName).toBe('Nhân viên 1');
  expect(unit.responsibleEmployeeId).toBeNull();
  expect(unit.depots).toHaveLength(2);
  expect(unit.mainDepotId).toBe(3);
});

it('ends old responsibility when an A04 profile moves complex without assigning a new scope', async () => {
  const { db, unit, history } = fixture();
  await setUnitPersonnel(db, 10, 1);
  db.employeeRecord.update.mockResolvedValue({ ...employee(1), complex: 'SNOUL' });
  await new CatalogsService(db).updateEmployee(1, { complex: 'SNOUL' });
  expect(unit.responsibleEmployeeId).toBeNull();
  expect(history[0].endedAt).toBeInstanceOf(Date);
});

it('keeps checked drivers independent from enterprise mechanical responsibility', async () => {
  const { db, unit, history } = fixture();
  const driver = { ...employee(1), position: 'Tài xế', softwareRole: 'EMPLOYEE', isFleetDriver: true, isTeamLeader: true };
  db.employeeRecord.findUnique.mockResolvedValue(driver);
  await expect(setUnitPersonnel(db, 10, 1)).rejects.toThrow('Trưởng cơ giới XN');
  const saved = await new CatalogsService(db).createEmployee(driver);
  expect(saved).toMatchObject({position: 'Tài xế', softwareRole: 'EMPLOYEE', isFleetDriver: true, isTeamLeader:true});
  expect(unit.responsibleEmployeeId).toBeNull(); expect(history).toHaveLength(0);
  expect(unit.depots).toHaveLength(2); expect(unit.mainDepotId).toBe(3);
  expect(db).not.toHaveProperty('user');
});
it('validates the report leader flag and rejects it for non-drivers', async () => {
  const { db } = fixture(); const service = new CatalogsService(db);
  await expect(service.createEmployee({...employee(1), position:'Tài xế', isTeamLeader:'true'})).rejects.toThrow('có/không');
  expect(db.employeeRecord.create).not.toHaveBeenCalled();
  await expect(service.createEmployee({ ...employee(1), position: 'Đội trưởng', softwareRole: 'A05', isTeamLeader: true })).rejects.toThrow('Chỉ gán Đội trưởng');
  expect(db.unitPersonnelAssignment.create).not.toHaveBeenCalled();
});
it('does not replace the enterprise manager or touch depots when adding a checked driver in the same unit', async () => {
  const { db, unit, history } = fixture(); await setUnitPersonnel(db,10,2);
  const driver = {...employee(1), position: 'Tài xế', softwareRole: 'EMPLOYEE', isFleetDriver: true, isTeamLeader:true}; db.employeeRecord.findUnique.mockResolvedValue(driver);
  await new CatalogsService(db).createEmployee(driver);
  expect(unit.responsibleEmployeeId).toBe(2);expect(history).toHaveLength(1);expect(history[0].endedAt).toBeNull();
  expect(db.managementUnitDepot.deleteMany).not.toHaveBeenCalled();
});

it('replaces the assigned employee and synchronizes a phone change while preserving every vehicle depot and assignment snapshot', async () => {
  const { db, unit, history } = fixture();
  const employees = new Map([1, 2].map(id => [id, employee(id)]));
  const vehicles = [
    { id: 101, homeDepotId: 3, currentLocationName: 'Bãi xe A', managementUnitId: 10, managerName: 'Tên giao nhận cũ', managerPhone: '0900000001' },
    { id: 102, homeDepotId: 4, currentLocationName: 'Bãi xe B', managementUnitId: 10, managerName: 'Tên giao nhận cũ', managerPhone: '0900000001' },
  ];
  const vehicleBefore = structuredClone(vehicles);
  const depotBefore = structuredClone(unit.depots);
  db.vehicle = { update: jest.fn(), updateMany: jest.fn() };
  db.employeeRecord.findUnique.mockImplementation(async ({ where }) => employees.get(where.id));
  db.employeeRecord.update.mockImplementation(async ({ where, data }) => {
    const current = employees.get(where.id)!;
    Object.assign(current, Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)));
    return current;
  });
  db.driverManagementUnit.updateMany.mockImplementation(async ({ where, data }) => {
    if (unit.responsibleEmployeeId === where.responsibleEmployeeId) Object.assign(unit, data);
    return { count: 1 };
  });
  await setUnitPersonnel(db, 10, 1);
  await setUnitPersonnel(db, 10, 2, { replaceExisting: true, expectedEmployeeId: 1 });
  expect(unit).toMatchObject({ responsibleEmployeeId: 2, managerName: 'Nhân viên 2', managerPhone: '0900000002' });
  await new CatalogsService(db).updateEmployee(2, { phone: '0987654321' });
  expect(unit.managerPhone).toBe('0987654321');
  expect(history[0]).toMatchObject({ employeeId: 1, employeeName: 'Nhân viên 1', employeePhone: '0900000001', endedAt: expect.any(Date) });
  expect(history[1]).toMatchObject({ employeeId: 2, employeePhone: '0900000002', endedAt: null });
  await new CatalogsService(db).updateEmployee(2, { phone: '' });
  expect(unit.managerPhone).toBeNull();
  expect(vehicles).toEqual(vehicleBefore);
  expect(unit.depots).toEqual(depotBefore);
  expect(unit.mainDepotId).toBe(3);
  expect(db.vehicle.update).not.toHaveBeenCalled();
  expect(db.vehicle.updateMany).not.toHaveBeenCalled();
});
