import { act, cleanup, render, waitFor, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Topbar } from './Topbar';
import { apiClient } from '../api/client';
import { useAppStore } from '../store/useAppStore';
import { usePermissions } from '../store/usePermissions';

vi.mock('../api/client', () => ({ apiClient: { get: vi.fn() } }));
vi.mock('../components/filters/KlhHeaderFilter', () => ({ KlhHeaderFilter: () => null }));
vi.mock('../components/filters/RegionHeaderFilter', () => ({ RegionHeaderFilter: () => null }));
beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ currentUser: { id: 207, username: 'demo.a01', fullName: 'Demo', role: 'FARM_MANAGER', permissionGroupId: 13 }, systemAlerts: [] });
  usePermissions.setState({ userId: '207', access: { groupId: 13, isActive: true, permissions: { fleet: ['view'] }, screens: [], actions: {} } });
  vi.mocked(apiClient.get).mockResolvedValue({ data: { data: { items: [] } } });
});
afterEach(cleanup);
it('shows Admin for the administrator even when the cached profile still has an old personal name',()=>{
  useAppStore.setState({currentUser:{id:1,username:'admin',fullName:'Tên cá nhân cũ',role:'SUPER_ADMIN',permissionGroupId:null}});
  usePermissions.setState({userId:'1',access:{groupId:null,isActive:true,permissions:null,screens:[],actions:{}}});
  render(<MemoryRouter><Topbar /></MemoryRouter>);
  expect(screen.queryByText('Tên cá nhân cũ')).not.toBeInTheDocument();
  expect(screen.getByRole('button',{name:'Tài khoản Admin'})).toBeVisible();
});
it('shows the saved group name and loads scoped handover notices without alert-center access',async()=>{
  const access=usePermissions.getState().access!;
  usePermissions.setState({access:{...access,groupName:'A04 TCG XN',permissions:{allocation:['view'],menuAllocationHistory:['view']}}});
  render(<MemoryRouter><Topbar /></MemoryRouter>);
  await waitFor(()=>expect(apiClient.get).toHaveBeenCalledWith('/allocation-workflow/notifications',expect.anything()));
  expect(screen.getByText('A04 TCG XN')).toBeVisible();
  expect(vi.mocked(apiClient.get).mock.calls.every(([url])=>url==='/allocation-workflow/notifications')).toBe(true);
});
it('loads borrowing reminders without alert-center access and stops after revocation', async () => {
  const access = usePermissions.getState().access!;
  usePermissions.setState({ access: { ...access, permissions: { borrowing: ['view'] } } });
  render(<MemoryRouter><Topbar /></MemoryRouter>);
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledWith('/fleet-borrowings/reminders', expect.anything()));
  expect(vi.mocked(apiClient.get).mock.calls.every(([url]) => url === '/fleet-borrowings/reminders')).toBe(true);
  const count = vi.mocked(apiClient.get).mock.calls.length;
  act(() => usePermissions.setState({ access }));
  act(() => { window.dispatchEvent(new Event('thaco_alerts_refresh')); });
  expect(apiClient.get).toHaveBeenCalledTimes(count);
});
it('does not request alerts for a group without alert access, including refresh events', () => {
  render(<MemoryRouter><Topbar /></MemoryRouter>);
  act(() => { window.dispatchEvent(new Event('thaco_alerts_refresh')); });
  expect(apiClient.get).not.toHaveBeenCalled();
});
it('starts alert loading on grant and stops it when access is revoked', async () => {
  render(<MemoryRouter><Topbar /></MemoryRouter>);
  const access = usePermissions.getState().access!;
  act(() => usePermissions.setState({ access: { ...access, permissions: { alerts: ['view'], menuAlertsOpen: ['view'] } } }));
  await waitFor(() => expect(apiClient.get).toHaveBeenCalledTimes(1));
  act(() => usePermissions.setState({ access }));
  act(() => { window.dispatchEvent(new Event('thaco_alerts_refresh')); });
  expect(apiClient.get).toHaveBeenCalledTimes(1);
  expect(useAppStore.getState().systemAlerts).toEqual([]);
});
