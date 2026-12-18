import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, useLocation } from 'react-router-dom';
import { PermissionBoundary } from './PermissionBoundary';
import { useAppStore } from '../../store/useAppStore';
import { usePermissions } from '../../store/usePermissions';
import { reportScreenVisit } from '../../api/client';
vi.mock('../../api/client', () => ({
  apiClient: { get: vi.fn() }, screenVisitPath: (path: string) => path, reportScreenVisit: vi.fn(async () => undefined),
}));
const load=vi.fn();
const setup=(groupActive=true)=>{
 useAppStore.setState({currentUser:{id:1,username:'entry',fullName:'Entry',role:'FARM_MANAGER',application:'FLEET',permissionGroupId:2}});
 usePermissions.setState({userId:'1',load,error:'',access:{groupId:2,isActive:groupActive,permissions:{fleet:['view']},screens:[{key:'fleet',name:'Fleet',group:'Fleet',paths:['^/doi-xe$'],actions:['view']}],actions:{view:'Xem'}}});
};
afterEach(()=>{cleanup();vi.clearAllMocks();});
it('mounts the permitted screen and keeps ungranted routes from mounting',()=>{
 setup();const r=render(<MemoryRouter initialEntries={['/doi-xe']}><PermissionBoundary><p>Hồ sơ</p></PermissionBoundary></MemoryRouter>);expect(screen.getByText('Hồ sơ')).toBeTruthy();r.unmount();
 render(<MemoryRouter initialEntries={['/phan-quyen/nguoi-dung']}><PermissionBoundary><p>Nội dung quản trị</p></PermissionBoundary></MemoryRouter>);expect(screen.queryByText('Nội dung quản trị')).toBeNull();expect(screen.getByRole('alert')).toBeTruthy();
});
it('denies an inactive group without mounting its page',()=>{setup(false);render(<MemoryRouter initialEntries={['/doi-xe']}><PermissionBoundary><p>Hồ sơ</p></PermissionBoundary></MemoryRouter>);expect(screen.queryByText('Hồ sơ')).toBeNull();});
it.each(['A05', 'REPAIR_STAFF'])('opens the scoped Dashboard for %s without a Dashboard grant', (groupCode) => {
  setup();
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: {
    ...access,
    groupCode,
    permissions: { workplace: ['view'] },
    screens: [{ key: 'workplace', name: 'Công việc', group: 'Fleet', paths: ['^/workplace$'], actions: ['view'] }],
  } });
  function Location() { return <p>{useLocation().pathname}</p>; }
  render(<MemoryRouter initialEntries={['/dashboard']}>
    <Location /><PermissionBoundary recordVisits><p>Tổng hợp đội xe</p></PermissionBoundary>
  </MemoryRouter>);
  expect(screen.getByText('/dashboard')).toBeInTheDocument();
  expect(screen.getByText('Tổng hợp đội xe')).toBeInTheDocument();
});
it('retains the selected vehicle in old profile history links for report users', () => {
  setup();
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, permissions: { fleet: ['view'], menuFleetHistory: ['view'] } } });
  function Location() { const { pathname, search } = useLocation(); return <p>{pathname + search}</p>; }
  render(<MemoryRouter initialEntries={['/doi-xe/ho-so-xe/bien-dong?vehicleId=1']}>
    <PermissionBoundary><Location /></PermissionBoundary>
  </MemoryRouter>);
  expect(screen.getByText('/bao-cao/lich-su-xe?vehicleId=1')).toBeInTheDocument();
});
it('does not mount protected content if loading rights fails',()=>{setup();usePermissions.setState({access:null,error:'Không tải được quyền'});render(<MemoryRouter><PermissionBoundary><p>Hồ sơ</p></PermissionBoundary></MemoryRouter>);expect(screen.queryByText('Hồ sơ')).toBeNull();expect(screen.getByRole('button',{name:'Tải lại'})).toBeTruthy();});

it('records a permitted screen once, ignores query changes and skips denied pages', async () => {
  setup();
  render(<React.StrictMode><MemoryRouter initialEntries={['/doi-xe?search=one']}>
    <Link to="/doi-xe?search=two">Filter</Link><Link to="/phan-quyen/audit">Denied</Link>
    <PermissionBoundary recordVisits><p>Hồ sơ</p></PermissionBoundary>
  </MemoryRouter></React.StrictMode>);
  await waitFor(() => expect(reportScreenVisit).toHaveBeenCalledWith('/doi-xe'));
  fireEvent.click(screen.getByText('Filter'));
  fireEvent.click(screen.getByText('Denied'));
  expect(screen.getByRole('alert')).toHaveTextContent('Chưa được cấp quyền');
  expect(reportScreenVisit).toHaveBeenCalledTimes(1);
});
