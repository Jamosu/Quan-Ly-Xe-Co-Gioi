import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PermissionGroupsPage } from './PermissionGroupsPage';
import { useAppStore } from '../../store/useAppStore';
import { apiClient } from '../../api/client';
import { chooseSelect } from '../../test/selectText';
vi.mock('../../api/client', () => ({ apiClient: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

it('edits the single A05 vehicle scope through the unit tree and retains the explicit unit when saved', async () => {
  vi.mocked(apiClient.get).mockImplementation(async url => ({ data: { data: url === '/permission-groups' ? [{ id: 17, code: 'A05', name: 'Kế hoạch XN', isActive: true, permissions: {}, userCount: 1 }]
    : url === '/permission-groups/accounts' ? [{ id: 227, username: 'a05.test', fullName: 'Kế hoạch thử', role: 'FARM_MANAGER', unit: 'KOUN_MOM', isActive: true, permissionGroupId: 17, permissionGroup: { code: 'A05', name: 'Kế hoạch XN' }, enterpriseId: 'BE01', driverManagementScopes: [{ complexCode: 'KOUN_MOM', managementUnitId: 138 }] }]
    : url === '/permission-groups/enterprises' ? [{ id: 'BE01', code: 'XN_CHUOI_DP1', name: 'Xí nghiệp Chuối DP1', complexCode: 'KOUN_MOM' }]
    : url === '/driver-management/units' ? [138, 139].map(id => ({ id, code: 'DP' + id, name: 'XN ' + id, complexCode: 'KOUN_MOM', status: 'ACTIVE' })) : [] } }));
  vi.mocked(apiClient.patch).mockResolvedValue({ data: { data: {} } });
  useAppStore.setState({ currentUser: { id: 1, username: 'admin', fullName: 'Admin', role: 'SUPER_ADMIN', code: 'ADMIN-001' } });
  render(<MemoryRouter><PermissionGroupsPage /></MemoryRouter>);
  fireEvent.click(screen.getByRole('tab', { name: 'Tài khoản & Nhóm quyền' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Gán nhóm' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Cấp quyền DP139' }));
  fireEvent.click(screen.getByRole('button', { name: 'Lưu phân quyền' }));
  await waitFor(() => expect(apiClient.patch).toHaveBeenCalledWith('/permission-groups/accounts/227/group', { groupId: 17, enterpriseId: 'BE01', managementUnitIds: [139] }));
});
