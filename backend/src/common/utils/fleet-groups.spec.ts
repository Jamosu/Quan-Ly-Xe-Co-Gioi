import { resolveAssetClassification } from './fleet-groups';

it('uses the shared type/group, rejects reference or inactive choices, and preserves an unchanged historical classification', async () => {
  const db: any = { vehicleType: { findUnique: jest.fn().mockResolvedValue({ id: 7, code: 'XE_CAU', active: true, assetGroup: 'XE_VAN_TAI_CONG_VU' }) } };
  expect(await resolveAssetClassification(db, { vehicleTypeId: 7 })).toEqual({ vehicleTypeId: 7, assetGroup: 'XE_VAN_TAI_CONG_VU', clearReview: false });
  await expect(resolveAssetClassification(db, { vehicleTypeId: 7, assetGroup: 'THIET_BI_PHU_TRO' })).rejects.toThrow('không thuộc nhóm');
  expect(await resolveAssetClassification(db, { vehicleTypeId: 7, assetGroup: 'XE_VAN_TAI_CONG_VU' }, { vehicleTypeId: 4, assetGroup: 'THIET_BI_PHU_TRO' })).toMatchObject({ clearReview: true });
  db.vehicleType.findUnique.mockResolvedValue({ id: 7, code: 'OLD', active: false, assetGroup: 'TAI_SAN_KHAC' });
  expect(await resolveAssetClassification(db, { vehicleTypeId: 7 }, { vehicleTypeId: 7, assetGroup: 'THIET_BI_PHU_TRO' })).toEqual({ vehicleTypeId: 7, clearReview: false });
  await expect(resolveAssetClassification(db, { vehicleTypeId: 7 })).rejects.toThrow('ngưng hoạt động');
  db.vehicleType.findUnique.mockResolvedValue({ id: 7, code: 'KM_TH_01', active: true });
  await expect(resolveAssetClassification(db, { vehicleTypeId: 7 })).rejects.toThrow('không hợp lệ');
});
