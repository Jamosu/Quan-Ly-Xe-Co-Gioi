import { afterEach, expect, it, vi } from 'vitest';
import { driverManagementApi } from '../api/driverManagementApi';
import { useAppStore } from '../store/useAppStore';
import { fleetImportUnits } from './fleetImportReferences';
import { buildFleetAssetTemplate } from './fleetAssetExcel';
vi.mock('../api/driverManagementApi', () => ({driverManagementApi:{getUnits:vi.fn()}}));
afterEach(() => { vi.restoreAllMocks(); });
it('exports only Koun Mom units for a Koun Mom management account even with ALL selected', async () => {
  useAppStore.setState({currentUser:{id:1,username:'km',fullName:'KM',role:'FARM_MANAGER',unit:'KLH Koun Mom'}});
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([
    {id:1,code:'KM1',name:'Đơn vị KM',complexCode:'KOUN_MOM',level:'TEAM',status:'ACTIVE',managerName:'Đơn vị KM'},
  ] as any);
  const units = await fleetImportUnits('ALL');
  expect(driverManagementApi.getUnits).toHaveBeenCalledWith({status:'ACTIVE',level:'TEAM'});
  const { book } = await buildFleetAssetTemplate('IMPLEMENT',[],[],'THUÊ',[],units);
  const text = JSON.stringify(book.getWorksheet('Don_Vi_Su_Dung')!.getSheetValues());
  expect(text).toContain('Đơn vị KM'); expect(text).not.toContain('Đơn vị Snoul');
  vi.mocked(driverManagementApi.getUnits).mockRejectedValueOnce(new Error('ngoài phạm vi'));
  await expect(fleetImportUnits('SNOUL')).rejects.toThrow('ngoài phạm vi');
});
it('includes both granted complexes in ALL and narrows to the selected complex', async () => {
  useAppStore.setState({currentUser:{id:2,username:'two',fullName:'Two',role:'FARM_MANAGER',unit:'KLH Koun Mom'}});
  const scoped = [
    {id:1,code:'KM1',name:'Đơn vị KM',complexCode:'KOUN_MOM',level:'TEAM',status:'ACTIVE',managerName:'Đơn vị KM'},
    {id:2,code:'SN1',name:'Đơn vị Snoul',complexCode:'SNOUL',level:'TEAM',status:'ACTIVE',managerName:'Đơn vị Snoul'},
  ] as any;
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue(scoped);
  const units = await fleetImportUnits('ALL');
  expect(units).toHaveLength(2);
  const { book } = await buildFleetAssetTemplate('IMPLEMENT',[],[],'THUÊ',[],units);
  const text = JSON.stringify(book.getWorksheet('Don_Vi_Su_Dung')!.getSheetValues());
  expect(text).toContain('Đơn vị KM'); expect(text).toContain('Đơn vị Snoul');
  expect(text).not.toContain('Đơn vị Nam Lào');
  expect((await fleetImportUnits('SNOUL')).map(unit=>unit.code)).toEqual(['SN1']);
  expect(driverManagementApi.getUnits).toHaveBeenLastCalledWith({status:'ACTIVE',level:'TEAM',complexCode:'SNOUL'});
});
