import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PERMISSION_SCREENS } from '../../../backend/src/permissions/permission-catalog';
import { Sidebar } from './Sidebar';
import { useAppStore } from '../store/useAppStore';
import { canUsePath, usePermissions } from '../store/usePermissions';

const previousApp = useAppStore.getState(), previousPermissions = usePermissions.getState();
const screens = PERMISSION_SCREENS.map(screen => ({ ...screen, paths: [...screen.paths], actions: [...screen.actions] }));
function grant(permissions: Record<string, string[]>) {
  useAppStore.setState({ isSidebarCollapsed: false, currentUser: { id: 17, username: 'a04.test', fullName: 'TCG XN', role: 'FARM_MANAGER', permissionGroupId: 4 } });
  usePermissions.setState({ userId: '17', access: { groupId: 4, groupCode: 'A04', isActive: true, permissions, screens, actions: {} } });
}
afterEach(() => { cleanup(); useAppStore.setState(previousApp); usePermissions.setState(previousPermissions); });

it('puts all daily-work destinations in one sidebar and keeps assignment entry under the single diary menu', () => {
  grant({ workPlans: ['view'], workAssignments: ['view'], dailyReports: ['view'], workExceptions: ['view'], fieldInspections: ['view'] });
  render(<MemoryRouter initialEntries={['/nhap-bao-cao-ngay?view=assignments&date=2026-11-16']}><Sidebar /></MemoryRouter>);
  for (const label of ['Kế hoạch xí nghiệp', 'Giao công việc', 'Đợt & Lũy kế', 'Nhập báo cáo ngày', 'Ngoại lệ vận hành', 'Kiểm tra hiện trường'])
    expect(screen.getByRole('link', { name: label })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Việc đã giao / Đôn đốc' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Nhập báo cáo ngày' })).toHaveAttribute('aria-current', 'page');
});

it.each(['workAssignments', 'workPlans'])('keeps batch access for the existing %s view permission without granting writes', permission => {
  grant({ [permission]: ['view'] });
  expect(canUsePath('/giao-cong-viec/dot-cong-viec')).toBe(true);
  render(<MemoryRouter initialEntries={['/giao-cong-viec/dot-cong-viec']}><Sidebar /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Đợt & Lũy kế' })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByRole('link', { name: 'Việc đã giao / Đôn đốc' })).toBeNull();
});

it('hides ungranted daily-work destinations and keeps the month menu active on entry forms', () => {
  grant({ dailyReports: ['view', 'create'] });
  render(<MemoryRouter initialEntries={['/nhap-bao-cao-ngay/tao-moi']}><Sidebar /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Nhập báo cáo ngày' })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByRole('link', { name: 'Giao công việc' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Đợt & Lũy kế' })).toBeNull();
  expect(canUsePath('/giao-cong-viec/dot-cong-viec')).toBe(false);
});

it('has one report menu and no separate compliance destination while keeping existing compliance access', () => {
  grant({ diaryCompliance: ['view'] });
  render(<MemoryRouter initialEntries={['/bao-cao/hieu-qua-van-hanh?report=tuan-thu']}><Sidebar /></MemoryRouter>);
  expect(screen.queryByRole('link', { name: 'Tuân thủ nhập liệu & đầu mối' })).toBeNull();
  expect(screen.getByRole('link', { name: /Hiệu quả, năng suất/ })).toHaveAttribute('href', '/bao-cao/hieu-qua-van-hanh');
});

it('opens Workplace as a separate link and preserves the daily-work accordion', () => {
  grant({ dashboard: ['view'], workplace: ['view'], workAssignments: ['view'] });
  render(<MemoryRouter initialEntries={['/workplace']}><Sidebar /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Workplace' })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByRole('button', { name: 'Mở menu Workplace' })).toBeNull();
  expect(screen.queryByRole('link', { name: 'Giao công việc' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Mở menu Công việc hằng ngày' }));
  expect(screen.getByRole('link', { name: 'Giao công việc' })).toHaveAttribute('href', '/giao-cong-viec');
});

