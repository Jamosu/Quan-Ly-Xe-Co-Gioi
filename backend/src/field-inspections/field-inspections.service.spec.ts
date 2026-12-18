import { Role, Unit } from '@prisma/client';
import * as XLSX from 'xlsx';
import { FieldInspectionsService } from './field-inspections.service';

it('reports all inspection cell errors while preserving raw source values and their column positions', async () => {
  const service = new FieldInspectionsService({} as never);
  jest.spyOn(service, 'context').mockResolvedValue({ units: [{ id: 1, name: 'XN1', code: 'XN1', complexCode: 'KOUN_MOM' }], assets: [{ id: 1, code: 'XE01', name: 'Xe thật', managementUnitId: 1, assetType: 'VEHICLE' }] } as never);
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ['Mã MMTB', 'Đơn vị', 'Thời gian', 'Phân loại', 'Tóm tắt nội dung'],
    ['XE01', 'XN KHÁC', '31/02/2026', 'Sai phân loại', ''],
  ]), 'LỊCH SỬ GHI NHẬN SV');
  const result = await service.importExcel({ originalname: 'kiem-tra.xlsx', buffer: XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) } as Express.Multer.File,
    {}, { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH }, true) as { sourceHash: string; rows: { fieldErrors: Record<string, string[]>; columns: Record<string, number>; values: Record<string, unknown> }[] };
  expect(Object.keys(result.rows[0].fieldErrors).sort()).toEqual(['classification', 'description', 'inspectedAt', 'unitName']);
  expect(result.rows[0].fieldErrors.assetCode).toBeUndefined();
  expect(result.rows[0].values.inspectedAt).toBe('31/02/2026');
  expect(result.rows[0].values.unitName).toBe('XN KHÁC');
  expect(result.rows[0].columns).toMatchObject({ assetCode: 1, unitName: 2, inspectedAt: 3, classification: 4, description: 5 });
  expect(result.sourceHash).toMatch(/^[a-f0-9]{64}$/);
});

it('creates one inspection and a dedicated explanation for multiple vehicles even with a diary reference', async () => {
  const unit = { id: 138, name: 'DP1', complexCode: 'KOUN_MOM' };
  let saved: any;
  const db = {
    $transaction: (fn: any) => fn(db), $queryRaw: jest.fn(),
    driverManagementAccessScope: { findMany: async () => [] },
    driverManagementUnit: { findUnique: async () => unit, findUniqueOrThrow: async () => unit },
    vehicle: { findUnique: async () => ({ code: 'XE1', name: 'Máy', managementUnitId: 138 }),
      findFirst: jest.fn().mockResolvedValue({ code: 'XE2', name: 'Máy 2' }) },
    user: { findUniqueOrThrow: async () => ({ username: 'user', fullName: 'CG' }) },
    alertEvent: { findFirst: async () => ({ managementUnitId: 138 }) },
    fleetFieldInspection: { create: jest.fn(({ data }) => saved = { ...data, id: 10 }), findUniqueOrThrow: async () => ({ ...saved, explanation: { id: 11 } }) },
    fleetExceptionExplanation: { findUnique: jest.fn(), create: jest.fn() },
    operationalAuditLog: { create: jest.fn() },
  };
  const service = new FieldInspectionsService(db as never);
  const dto = { description: 'Kiểm tra', inspectedAt: '2026-01-01', classification: 'VAN_HANH', assetId: 1, assetType: 'VEHICLE', additionalAssetKeys: ['VEHICLE:2'], alertEventId: 5 } as const;
  const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.KOUN_MOM };
  await service.save(null, { ...dto, additionalAssetKeys: [...dto.additionalAssetKeys] }, actor, []);
  expect(db.fleetFieldInspection.create).toHaveBeenCalledTimes(1);
  expect(saved.detailsJson.assets.map((a: any) => a.code)).toEqual(['XE1', 'XE2']);
  expect(db.fleetExceptionExplanation.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ inspectionId: 10 }) }));
  expect(db.operationalAuditLog.create).toHaveBeenCalledTimes(2);
  db.vehicle.findFirst.mockResolvedValueOnce(null);
  await expect(service.save(null, { ...dto, additionalAssetKeys: ['VEHICLE:3'] }, actor, [])).rejects.toThrow(/cùng xí nghiệp/);
  expect(db.fleetFieldInspection.create).toHaveBeenCalledTimes(1);
});
