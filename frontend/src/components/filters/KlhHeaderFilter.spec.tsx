import React from 'react';
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { KlhHeaderFilter } from './KlhHeaderFilter';
import { useAppStore } from '../../store/useAppStore';
import { catalogsApi } from '../../api/catalogsApi';
import { driverManagementApi } from '../../api/driverManagementApi';
vi.mock('../../api/driverManagementApi',()=>({driverManagementApi:{getUnits:vi.fn()}}));
vi.mock('../../api/catalogsApi',()=>({catalogsApi:{getScopeCatalog:vi.fn().mockResolvedValue([{ id: 'KM', code: 'KOUN_MOM', name: 'Khu liên hợp Koun Mom', status: 'HOAT_DONG' }, { id: 'SN', code: 'SNOUL', name: 'Khu liên hợp Snoul', status: 'HOAT_DONG' }])}}));
afterEach(()=>{cleanup();vi.clearAllMocks();});
it('hides the KLH picker for a Koun Mom-only manager and clears a stale Snoul region',async()=>{
  useAppStore.setState({currentUser:{id:1,username:'km',fullName:'KM',role:'FARM_MANAGER'},selectedKLH:'SNOUL',selectedRegion:'SN1'});
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([{complexCode:'KOUN_MOM'}] as any);
  render(<KlhHeaderFilter/>);
  await waitFor(()=>expect(useAppStore.getState().selectedKLH).toBe('KOUN_MOM'));
  expect(screen.queryByRole('button')).toBeNull();expect(useAppStore.getState().selectedRegion).toBe('ALL');
});
it('keeps the picker for managers with multiple complexes but excludes ungranted complexes',async()=>{
  useAppStore.setState({currentUser:{id:2,username:'multi',fullName:'Multi',role:'FARM_MANAGER'},selectedKLH:'ALL'});
  vi.mocked(driverManagementApi.getUnits).mockResolvedValue([{complexCode:'KOUN_MOM'},{complexCode:'SNOUL'}] as any);
  render(<KlhHeaderFilter/>);
  fireEvent.click(await screen.findByRole('button',{name:/Tất cả Khu liên hợp/}));
  expect(screen.getByRole('option',{name:'Khu liên hợp Koun Mom'})).toBeTruthy();
  expect(screen.queryByRole('option',{name:'Khu liên hợp Nam Lào'})).toBeNull();
});
it('preserves the global administrator picker',()=>{
  useAppStore.setState({currentUser:{id:3,username:'admin',fullName:'Admin',role:'SUPER_ADMIN'},selectedKLH:'ALL'});
  render(<KlhHeaderFilter/>);expect(screen.getByRole('button',{name:/Tất cả Khu liên hợp/})).toBeTruthy();
});
it('shows a new catalog code and clears a component-local code from a previous session', async () => {
  vi.mocked(catalogsApi.getScopeCatalog).mockResolvedValueOnce([{ id: 'new', type: 'COMPLEX', code: 'KLH_MOI', name: 'Cơ sở mới', status: 'HOAT_DONG' }]);
  useAppStore.setState({currentUser:{id:3,username:'admin',fullName:'Admin',role:'SUPER_ADMIN'},selectedKLH:'KLH_KM'});
  render(<KlhHeaderFilter />);
  await waitFor(() => expect(useAppStore.getState().selectedKLH).toBe('ALL'));
  fireEvent.click(screen.getByRole('button', { name: 'Tất cả Khu liên hợp' }));
  fireEvent.click(screen.getByRole('option', { name: 'Cơ sở mới' }));
  expect(useAppStore.getState().selectedKLH).toBe('KLH_MOI');
});
