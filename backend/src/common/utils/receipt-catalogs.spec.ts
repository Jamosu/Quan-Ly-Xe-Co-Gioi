import { receiptCatalogs } from './receipt-catalogs';

const setup = () => {
  const catalogItem = { findMany: jest.fn().mockResolvedValue([]), create: jest.fn().mockImplementation(async ({ data }) => data) };
  const manufacturer = { id: 1, name: 'KOBELCO' };
  const tx: any = {
    catalogItem,
    vehicleManufacturer: { findMany: jest.fn().mockResolvedValue([manufacturer]), create: jest.fn().mockImplementation(async ({ data }) => ({ id: 2, ...data })) },
    vehicleModel: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn().mockImplementation(async ({ data }) => ({ id: 3, ...data })) },
  };
  return tx;
};
it('adds descriptive names without fuzzy merging and never creates protected classifications', async () => {
  const tx = setup();
  const result = await receiptCatalogs(tx, { manufacturer: 'KOBELCOO', modelName: 'SK200', origin: 'Xuất xứ mới', ownership: 'KLH', complexCode: 'MỚI', assetGroup: 'MỚI', category: 'MỚI', receivedYear: '2028' }, { id: 1 } as any);
  expect(tx.vehicleManufacturer.create).toHaveBeenCalledWith({ data: { name: 'KOBELCOO' } });
  expect(tx.vehicleModel.create).toHaveBeenCalledWith({ data: { name: 'SK200', manufacturerId: 2 } });
  expect(tx.catalogItem.create).toHaveBeenCalledTimes(1);
  expect(tx.catalogItem.create).toHaveBeenCalledWith({ data: expect.objectContaining({ type: 'VEHICLE_ORIGIN', name: 'Xuất xứ mới', code: expect.stringMatching(/^R[A-F0-9]{7}$/) }) });
  expect(result.references).toMatchObject({ manufacturerRefId: 2, modelRefId: 3 });
  expect(result.attributes).toEqual({});
});
it('reuses a unique canonical name without changing the catalog status', async () => {
  const tx = setup();
  tx.catalogItem.findMany.mockResolvedValue([{ id: 'old', type: 'VEHICLE_ORIGIN', code: 'CN', name: 'TRUNG QUỐC', status: 'NGUNG_HOAT_DONG' }]);
  const result = await receiptCatalogs(tx, { manufacturer: 'kobelco', origin: 'trungquoc' }, { id: 1 } as any);
  expect(result.references).toMatchObject({ manufacturer: 'KOBELCO', manufacturerRefId: 1, origin: 'TRUNG QUỐC' });
  expect(tx.vehicleManufacturer.create).not.toHaveBeenCalled();
  expect(tx.catalogItem.create).not.toHaveBeenCalled();
});
