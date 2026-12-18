import { canonicalFleetAttributes, recordOwnershipStatusAudit } from './fleet-catalog-attributes';
import { validate } from 'class-validator';
import { FleetCatalogAttributesDto } from '../dto/fleet-catalog-attributes.dto';

it('keeps imported receipt years on unrelated edits while checking newly changed years', async () => {
  const db: any = { catalogItem: { findMany: jest.fn().mockResolvedValue([]) } };
  const current = { receiptSource: '{"receivedYear":"2028"}', receivedYear: '2028', firstUseYear: '2027' };
  expect(await canonicalFleetAttributes(db, { work: 'Mô tả mới', receivedYear: '2028' }, current)).toEqual({ ...current, work: 'Mô tả mới' });
  await expect(canonicalFleetAttributes(db, { receivedYear: '2999' }, current)).rejects.toThrow('Năm bắt đầu sử dụng');
});

it('accepts work as a description while keeping other references validated and historical fields intact', async () => {
  const db: any = { catalogItem: { findMany: jest.fn().mockResolvedValue([]) } };
  const current = { ownership: 'KLH', work: 'Phun thuốc', classificationReview: 'Chờ đối chiếu' };
  expect(await canonicalFleetAttributes(db, { work: '  Đào đất và vét mương  ' }, current)).toEqual({ ...current, work: 'Đào đất và vét mương' });
  expect(await canonicalFleetAttributes(db, {}, current)).toEqual(current);
  expect(await canonicalFleetAttributes(db, { work: '' }, current)).toEqual({ ...current, work: '' });
  await expect(canonicalFleetAttributes(db, { work: 'Đào đất', fuelType: 'Không hợp lệ' }, current)).rejects.toThrow('chưa có trong danh mục');
});

it('keeps the DTO string and length checks on work descriptions', async () => {
  expect(await validate(Object.assign(new FleetCatalogAttributesDto(), { work: 'Đào đất' }))).toHaveLength(0);
  expect(await validate(Object.assign(new FleetCatalogAttributesDto(), { work: 'x'.repeat(192) }))).toEqual(expect.arrayContaining([expect.objectContaining({ property: 'work', constraints: expect.objectContaining({ maxLength: expect.any(String) }) })]));
  expect(await validate(Object.assign(new FleetCatalogAttributesDto(), { work: 123 }))).toEqual(expect.arrayContaining([expect.objectContaining({ property: 'work', constraints: expect.objectContaining({ isString: expect.any(String) }) })]));
});

it('rejects unknown reference choices, keeps historical values and preserves fields on a partial edit', async () => {
  const db: any = { catalogItem: { findMany: jest.fn().mockResolvedValue([{ type: 'FUEL_TYPE', name: 'Dầu' }]) } };
  expect(await canonicalFleetAttributes(db, { fuelType: 'dầu' }, { work: 'Công việc cũ' })).toEqual({ work: 'Công việc cũ', fuelType: 'Dầu' });
  expect(await canonicalFleetAttributes(db, { fuelType: 'Xăng cũ' }, { fuelType: 'Xăng cũ' })).toEqual({ fuelType: 'Xăng cũ' });
  expect(await canonicalFleetAttributes(db, { fuelType: '' }, { fuelType: 'Xăng cũ' })).toEqual({ fuelType: '' });
  await expect(canonicalFleetAttributes(db, { fuelType: '42' })).rejects.toThrow('chưa có trong danh mục');
  expect(await canonicalFleetAttributes(db, { fuelType: 'Dầu' }, { classification: 'Xe cơ giới', newClassification: 'Máy kéo', work: 'Cày' })).toEqual({ work: 'Cày', fuelType: 'Dầu' });
});

it('does not copy or clear the legacy flat contract field on an unrelated edit', async () => {
  const db:any={catalogItem:{findMany:jest.fn().mockResolvedValue([])}};
  const current={ownership:'KLH',classificationReview:'Chờ Excel'};
  expect(await canonicalFleetAttributes(db,current,current,false,'Loại biên')).toEqual(current);
  expect(await canonicalFleetAttributes(db,{contractStatus:'Loại biên'},current,false,'Loại biên')).toEqual({...current,contractStatus:'Loại biên'});
  await expect(canonicalFleetAttributes(db,{contractStatus:'Không có'},current,false,'Loại biên')).rejects.toThrow('chưa có trong danh mục');
});

it.each(['VEHICLE','IMPLEMENT'] as const)('records before/after ownership and retirement for %s without modifying other history', async kind => {
  const tx:any={operationalAuditLog:{create:jest.fn()}},before={id:7,catalogAttributes:{ownership:'THUÊ',fuelType:'Dầu'},...(kind==='VEHICLE'?{contractStatus:'Đang thuê'}:{})};
  const after={...before,catalogAttributes:{...before.catalogAttributes,contractStatus:'Loại biên'},...(kind==='VEHICLE'?{contractStatus:'Loại biên'}:{})};
  await recordOwnershipStatusAudit(tx,kind,1,before,after);
  expect(tx.operationalAuditLog.create).toHaveBeenCalledWith({data:expect.objectContaining({entityType:kind,entityId:7,actorId:1,action:'ASSET_OWNERSHIP_STATUS_UPDATED',oldValue:{ownership:'THUÊ',contractStatus:null,legacyContractStatus:kind==='VEHICLE'?'Đang thuê':null},newValue:{ownership:'THUÊ',contractStatus:'Loại biên',legacyContractStatus:kind==='VEHICLE'?'Loại biên':null}})});
  tx.operationalAuditLog.create.mockClear();await recordOwnershipStatusAudit(tx,kind,1,before,{...before,catalogAttributes:{...before.catalogAttributes,fuelType:'Xăng'}});expect(tx.operationalAuditLog.create).not.toHaveBeenCalled();
});

it('keeps review metadata on ordinary edits and clears only a validated classification change', async () => {
  const db: any = { catalogItem: { findMany: jest.fn().mockResolvedValue([]) } };
  const current = { work: 'Công việc cũ', classificationReview: 'Chưa khớp nguồn' };
  expect(await canonicalFleetAttributes(db, {}, current)).toEqual(current);
  expect(await canonicalFleetAttributes(db, undefined, current, true)).toEqual({ work: 'Công việc cũ' });
});

it('validates, persists and clears first service year without requiring a catalog entry', async () => {
  const db: any = { catalogItem: { findMany: jest.fn().mockResolvedValue([]) } };
  const current = { ownership: 'THUÊ', work: 'Đào đất', firstUseYear: '2020' };
  expect(await canonicalFleetAttributes(db, { firstUseYear: ' 2021 ' }, current, false, undefined, 2020)).toEqual({ ...current, firstUseYear: '2021' });
  expect(await canonicalFleetAttributes(db, { firstUseYear: '' }, current)).toEqual({ ...current, firstUseYear: '' });
  expect(await canonicalFleetAttributes(db, {}, current)).toEqual(current);
  expect(await canonicalFleetAttributes(db, undefined, undefined, false, undefined, 2020)).toBeUndefined();
  await expect(canonicalFleetAttributes(db, { firstUseYear: '2999' })).rejects.toThrow('Năm bắt đầu sử dụng');
  await expect(canonicalFleetAttributes(db, { firstUseYear: '20.5' })).rejects.toThrow('Năm bắt đầu sử dụng');
  await expect(canonicalFleetAttributes(db, { firstUseYear: '2019' }, {}, false, undefined, 2020)).rejects.toThrow('trước năm sản xuất');
  await expect(canonicalFleetAttributes(db, undefined, current, false, undefined, 2022)).rejects.toThrow('trước năm sản xuất');
  await expect(canonicalFleetAttributes(db, { firstUseYear: '2019' }, {}, false, undefined, 'Hãng: A · Năm SX: 2020 · Số khung: 001')).rejects.toThrow('trước năm sản xuất');
  expect(await validate(Object.assign(new FleetCatalogAttributesDto(), { firstUseYear: 2020 }))).not.toHaveLength(0);
});

it('validates receipt year and prior use for both vehicle columns and equipment text without inventing missing history', async () => {
  const db: any = { catalogItem: { findMany: jest.fn().mockResolvedValue([]) } };
  const input = { receivedYear: '2025', usedYearsAtReception: '1' };
  expect(await canonicalFleetAttributes(db, input, { ownership: 'THUÊ' }, false, undefined, 2020, 'ĐQSD')).toEqual({ ownership: 'THUÊ', ...input });
  expect(await canonicalFleetAttributes(db, input, {}, false, undefined, 'Năm SX: 2020 · Tình trạng mua: ĐQSD')).toEqual(input);
  await expect(canonicalFleetAttributes(db, { receivedYear: '2025' }, {}, false, undefined, 2020, 'ĐQSD')).rejects.toThrow('số năm');
  await expect(canonicalFleetAttributes(db, { receivedYear: '2999' }, {}, false, undefined, 2020, 'Mua mới')).rejects.toThrow('Năm nhập');
  await expect(canonicalFleetAttributes(db, { receivedYear: '2019' }, {}, false, undefined, 2020, 'Mua mới')).rejects.toThrow('trước năm sản xuất');
  await expect(canonicalFleetAttributes(db, { ...input, usedYearsAtReception: '-1' }, {}, false, undefined, 2020, 'ĐQSD')).rejects.toThrow('số nguyên');
  await expect(canonicalFleetAttributes(db, input, {}, false, undefined, 2020, 'ATT-A23-0034')).rejects.toThrow('Chọn Mua mới');
  expect(await canonicalFleetAttributes(db, {}, { ownership: 'THUÊ' })).toEqual({ ownership: 'THUÊ' });
});
