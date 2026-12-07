import { describe, expect, it } from 'vitest';
import { CatalogItem } from '../data/catalogData';
import { fleetOwnershipStatus, ownershipCatalogRows, ownershipStatusOptions, ownershipStatusUpdate } from './ownershipCatalog';

const item = (id: string, type: string, name: string, status: CatalogItem['status'] = 'HOAT_DONG'): CatalogItem => ({ id, type, code:id, name, status });
describe('one ownership and contract reference catalog', () => {
  const klh=item('owner-klh','ASSET_OWNERSHIP','KLH'),rental=item('owner-rental','ASSET_OWNERSHIP','THUÊ'),retired=item('contract-retired','CONTRACT_STATUS','Loại biên');
  it('shows KLH, rental and retired once and preserves the original IDs/types/audit data', () => {
    const source=[item('contract-klh','CONTRACT_STATUS','KLH'),retired,item('contract-rental','CONTRACT_STATUS','Đang thuê'),klh,rental];
    const original=structuredClone(source);
    expect(ownershipCatalogRows(source)).toEqual([klh,rental,retired]);
    expect(source).toEqual(original);
    expect(ownershipCatalogRows(source)[2]).toBe(retired);
  });
  it('does not reactivate an inactive ownership value through its legacy alias', () => {
    const inactive=item('owner-rental','ASSET_OWNERSHIP','THUÊ','TAM_DUNG');
    expect(ownershipCatalogRows([item('legacy','CONTRACT_STATUS','Đang thuê'),inactive])).toEqual([inactive]);
  });
  it('shows only supported ownership values and keeps a legacy rental when no canonical value exists', () => {
    const legacy=item('legacy','CONTRACT_STATUS','Đang thuê'),unknown=item('old','CONTRACT_STATUS','Giá trị cũ');
    expect(ownershipCatalogRows([legacy,unknown,item('fuel','FUEL_TYPE','Dầu')])).toEqual([legacy]);
  });
});

describe('one ownership/status profile field without rewriting legacy storage', () => {
  const items=[item('o1','ASSET_OWNERSHIP','KLH'),item('o2','ASSET_OWNERSHIP','THUÊ'),item('c1','CONTRACT_STATUS','KLH'),item('c2','CONTRACT_STATUS','Đang thuê'),item('c3','CONTRACT_STATUS','Loại biên')];
  it.each([
    [{ownership:'KLH'},'KLH','KLH'], [{ownership:'THUÊ'},'Đang thuê','THUÊ'],
    [{ownership:'KLH'},'Loại biên','Loại biên'], [{ownership:'THUÊ',contractStatus:'Loại biên'},'Đang thuê','Loại biên'],
    [{},'Đang thuê','THUÊ'], [{},undefined,''], [{ownership:'Giá trị cũ'},undefined,'Giá trị cũ'],
  ])('reads old attributes and the flat contract column: %j / %s', (attributes,legacy,expected) => expect(fleetOwnershipStatus(attributes,legacy)).toBe(expected));
  it('leaves the exact original object unchanged for the current choice or a blank click', () => {
    const current={ownership:'KLH',classificationReview:'Chờ Excel'};
    expect(ownershipStatusUpdate(current,'Loại biên',items,'Loại biên')).toBe(current);
    expect(current).not.toHaveProperty('contractStatus');
    expect(ownershipStatusUpdate(current,'',items)).toBeUndefined();
  });
  it('keeps original ownership and all other metadata when selecting retirement', () => {
    const current={ownership:'THUÊ',work:'Cày',classificationReview:'Chờ Excel'};
    expect(ownershipStatusUpdate(current,'Loại biên',items)).toEqual({...current,contractStatus:'Loại biên'});
    expect(ownershipStatusUpdate({},'Loại biên',items)).toBeUndefined();
    expect(current).not.toHaveProperty('contractStatus');
  });
  it('synchronizes the two canonical values only after an explicit change', () => {
    const current={ownership:'KLH',contractStatus:'Loại biên',work:'Cày'};
    expect(ownershipStatusUpdate(current,'THUÊ',items)).toBeUndefined();
    expect(ownershipStatusUpdate(current,'KLH',items)).toEqual({...current,contractStatus:'KLH'});
  });
  it('disables choices whose underlying catalog values cannot be saved, while retaining historical values', () => {
    const unavailable=items.map(row=>row.id==='c2'?{...row,status:'TAM_DUNG' as const}:row);
    expect(ownershipStatusOptions(unavailable,{ownership:'KLH'})).toEqual([{value:'KLH',label:'Đang vận hành',disabled:false},{value:'Loại biên',label:'Loại biên',disabled:false}]);
    expect(ownershipStatusOptions(unavailable,{ownership:'THUÊ',contractStatus:'Loại biên'})).toEqual([{value:'THUÊ',label:'Đang thuê',disabled:true},{value:'Loại biên',label:'Loại biên',disabled:false}]);
    expect(ownershipStatusOptions([],{ownership:'Cũ'})).toEqual([]);
  });
});
