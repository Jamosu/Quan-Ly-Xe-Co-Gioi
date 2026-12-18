import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { usePermissions } from '../../store/usePermissions';
import { useAppStore } from '../../store/useAppStore';
import { fieldInspectionsApi } from '../../api/fieldInspectionsApi';
import { FieldInspectionsPage } from './FieldInspectionsPage';

const app = useAppStore.getState(), permissions = usePermissions.getState();
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useAppStore.setState(app);
  usePermissions.setState(permissions);
});

it.each(['A02', 'A03'])('opens inspection creation after refreshing %s permissions', async groupCode => {
  vi.spyOn(fieldInspectionsApi, 'context').mockResolvedValue({ units: [], assets: [] });
  vi.spyOn(fieldInspectionsApi, 'list').mockResolvedValue([]);
  useAppStore.setState({ currentUser: { id: 17, username: 'test', fullName: 'Test', role: 'FARM_MANAGER', permissionGroupId: 4, application: 'FLEET' } });
  const access = { groupCode, groupId: 4, isActive: true, screens: [], actions: {},
    permissions: { fieldInspections: ['view'], exceptionExplanations: ['view', 'create'], workAssignments: ['view'] } };
  usePermissions.setState({ userId: '17', access });
  render(<MemoryRouter><FieldInspectionsPage /></MemoryRouter>);
  const create = { name: 'Lập biên bản kiểm tra' };
  expect(screen.queryByRole('button', create)).toBeNull();
  await act(async () => { usePermissions.setState({ access: { ...access, permissions: {
    ...access.permissions, fieldInspections: groupCode === 'A02' ? ['view', 'create', 'edit', 'approve', 'import'] : ['view', 'create'],
  } } }); });
  fireEvent.click(await screen.findByRole('button', create));
  expect(await screen.findByRole('dialog', { name: 'Lập biên bản kiểm tra hiện trường' })).toBeVisible();
});
