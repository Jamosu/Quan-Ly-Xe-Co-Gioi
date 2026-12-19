import { act, within, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PERMISSION_SCREENS } from '../../../backend/src/permissions/permission-catalog';
import { Sidebar } from './Sidebar';
import { fleetNavigation } from '../config/fleetNavigation';
import { guideTopics } from './guideTopics';
import { visibleTask } from './guide/task';
import { useAppStore } from '../store/useAppStore';
import { canUsePath, usePermissions } from '../store/usePermissions';

const previousApp = useAppStore.getState(), previousPermissions = usePermissions.getState();
const screens = PERMISSION_SCREENS.map(screen => ({ ...screen, paths: [...screen.paths], actions: [...screen.actions] }));
function grant(permissions: Record<string, string[]>) {
  useAppStore.setState({ isSidebarCollapsed: false, currentUser: { id: 17, username: 'a04.test', fullName: 'TCG XN', role: 'FARM_MANAGER', permissionGroupId: 4 } });
  usePermissions.setState({ userId: '17', access: { groupId: 4, groupCode: 'A04', isActive: true, permissions, screens, actions: {} } });
}
afterEach(() => { cleanup(); useAppStore.setState(previousApp); usePermissions.setState(previousPermissions); });

it('keeps the two admin-only GPS pages out of the Fleet Admin sidebar', () => {
  grant({});
  useAppStore.setState({ currentUser: { ...useAppStore.getState().currentUser!, application: 'FLEET', role: 'SUPER_ADMIN' } });
  render(<MemoryRouter initialEntries={['/gps/realtime']}><Sidebar /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Bản đồ Xe/MMTB' })).toBeVisible();
  expect(screen.getByRole('link', { name: 'Vùng giám sát' })).toBeVisible();
  expect(screen.queryByText('Cảnh báo tốc độ & Vùng')).toBeNull();
  expect(screen.queryByText('Nhật ký mất kết nối')).toBeNull();
});

it('groups the vehicle diary and fuel report immediately before vehicle history', () => {
  grant({ fleet: ['view'], reports: ['view'], vehicleActivityReport: ['view'], vehicleFuelReport: ['view'], menuFleetHistory: ['view'] });
  render(<MemoryRouter initialEntries={['/bao-cao/xe-ngay']}><Sidebar /></MemoryRouter>);
  const links = screen.getAllByRole('link').map(item => item.getAttribute('href'));
  const start = links.indexOf('/bao-cao/xe-ngay');
  expect(links.slice(start, start + 3)).toEqual(['/bao-cao/xe-ngay', '/bao-cao/nhien-lieu-theo-xe', '/bao-cao/lich-su-xe']);
});

it('hides daily work for A01 while preserving reports, direct grants and other groups', () => {
  grant({ dailyReports: ['view'], workExceptions: ['view'], fieldInspections: ['view'], exceptionExplanations: ['view'],
    reports: ['view'], vehicleActivityReport: ['view'] });
  const access = { ...usePermissions.getState().access!, groupCode: 'A01' };
  usePermissions.setState({ access });
  render(<MemoryRouter initialEntries={['/bao-cao/xe-ngay']}><Sidebar /></MemoryRouter>);
  expect(screen.queryByText('Công việc hằng ngày')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Nhập báo cáo ngày' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Nhật ký hoạt động xe' })).toBeVisible();
  expect(canUsePath('/nhap-bao-cao-ngay')).toBe(true);
  act(() => usePermissions.setState({ access: { ...access, groupCode: 'A03' } }));
  expect(screen.getByText('Công việc hằng ngày')).toBeVisible();
  act(() => usePermissions.setState({ access }));
  act(() => useAppStore.setState({ isSidebarCollapsed: true }));
  expect(screen.queryByRole('button', { name: /Công việc hằng ngày/ })).toBeNull();
  act(() => useAppStore.setState({ isSidebarCollapsed: false, currentUser: { ...useAppStore.getState().currentUser!, application: 'FLEET', role: 'SUPER_ADMIN' } }));
  expect(screen.getByText('Công việc hằng ngày')).toBeVisible();
});

it('puts all daily-work destinations in one sidebar and keeps assignment entry under the single diary menu', () => {
  grant({ workPlans: ['view'], workAssignments: ['view'], dailyReports: ['view'], workExceptions: ['view'], fieldInspections: ['view'] });
  render(<MemoryRouter initialEntries={['/nhap-bao-cao-ngay?view=assignments&date=2026-11-16']}><Sidebar /></MemoryRouter>);
  for (const label of ['Kế hoạch đơn vị', 'Giao công việc', 'Đợt & Lũy kế', 'Nhập báo cáo ngày', 'Ngoại lệ vận hành', 'Kiểm tra hiện trường'])
    expect(screen.getByRole('link', { name: label })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Việc đã giao / Đôn đốc' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Nhập báo cáo ngày' })).toHaveAttribute('aria-current', 'page');
  const dailyLinks = screen.getAllByRole('link');
  const diaryIndex = dailyLinks.indexOf(screen.getByRole('link', { name: 'Nhập báo cáo ngày' }));
  expect(dailyLinks[diaryIndex + 1]).toHaveAccessibleName('Đợt & Lũy kế');
});

it.each(['A02', 'A03'])('shows all three exception links after reloading %s access', groupCode => {
  grant({ exceptionExplanations: ['view'] });
  const access = { ...usePermissions.getState().access!, groupCode };
  usePermissions.setState({ access });
  render(<MemoryRouter initialEntries={['/giai-trinh-ngoai-le']}><Sidebar /></MemoryRouter>);
  expect(screen.queryByRole('link', { name: 'Kiểm tra hiện trường' })).toBeNull();
  act(() => usePermissions.setState({ access: { ...access, permissions: {
    ...access.permissions, workExceptions: ['view'], fieldInspections: ['view'],
  } } }));
  for (const [name, path] of [
    ['Ngoại lệ vận hành', '/ngoai-le-van-hanh'],
    ['Kiểm tra hiện trường', '/kiem-tra-hien-truong'],
    ['Giải trình ngoại lệ', '/giai-trinh-ngoai-le'],
  ]) {
    const link = screen.getByRole('link', { name });
    expect(link).toBeVisible();
    expect(link).toHaveAttribute('href', path);
  }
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

it('provides distinct actionable steps and an outcome for every guide entry', () => {
  for (const [path, tasks] of Object.entries(guideTopics)) {
    expect(new Set(tasks.map(item => item.title)).size, path).toEqual(tasks.length);
    for (const item of tasks) {
      expect(item.steps.length, item.title).toBeGreaterThanOrEqual(3);
      expect(item.result.trim().length, item.title).toBeGreaterThan(0);
      for (const value of [...item.steps, item.result]) {
        expect(value.split('**').length % 2, value).toEqual(1);
      }
    }
  }
});

it('keeps direct fleet recall separate from approval of an explanation', () => {
  const visible = (path: string) => guideTopics[path].filter(item => visibleTask(path, item)).map(item => item.title);
  grant({ menuAllocation: ['view'], allocation: ['view','create'] });
  const path = '/doi-xe/phan-xe';
  const guideTitle = 'Thu hồi ngay về bãi';
  expect(visible(path)).not.toContain(guideTitle);
  usePermissions.setState({ access: { ...usePermissions.getState().access!, groupCode: 'A03' } });
  expect(visible(path)).toContain(guideTitle);
  expect(visible('/giai-trinh-ngoai-le')).not.toContain('Theo dõi thu hồi theo quyết định riêng trên phiếu GT');
  usePermissions.setState({ access: { ...usePermissions.getState().access!, permissions: {
    menuAllocation: ['view'], allocation: ['view'], exceptionExplanations: ['view','approve']
  } } });
  expect(visible(path)).not.toContain(guideTitle);
});

it('updates guide links, steps and illustrations with the same live grants as the sidebar', async () => {
  const original = [HTMLDialogElement.prototype.showModal, HTMLDialogElement.prototype.close, Element.prototype.scrollIntoView] as const;
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  Element.prototype.scrollIntoView = () => {};
  try {
    grant({ dailyReports: ['view'] });
    render(<MemoryRouter><Sidebar /></MemoryRouter>);
    const button = { name: 'Hướng dẫn sử dụng' };
    fireEvent.click(screen.getByRole('button', button));
    const guide = within(await screen.findByRole('dialog'));
    expect(guide.getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(['/nhap-bao-cao-ngay']);
    expect(guide.getByRole('img')).toHaveAttribute('src', '/user-guide/nhap-bao-cao-ngay.png');
    expect(guide.queryByText('Nhật ký hệ thống')).toBeNull();
    act(() => grant({ workPlans: ['view'] }));
    expect(guide.getAllByRole('link').map(a => a.getAttribute('href'))).toEqual(['/ke-hoach-xi-nghiep', '/giao-cong-viec/dot-cong-viec']);
    expect(guide.queryByText(/Trễ nhật ký/)).toBeNull();
    expect(guide.queryByRole('button', { name: /Lập kế hoạch bằng Excel/ })).toBeNull();
    act(() => grant({ workPlans: ['view', 'create'] }));
    const search = guide.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'nhap bang thu cong' } });
    fireEvent.click(guide.getByRole('button', { name: /Cách 2/ }));
    const popup = within(guide.getByRole('dialog', { name: /Cách 2/ }));
    expect(popup.getAllByRole('listitem')).toHaveLength(5);
    fireEvent.click(popup.getByRole('button', { name: 'Bước tiếp theo' }));
    expect(popup.getByText('Bước 2/5')).toBeVisible();
    expect(popup.getByText('Kết quả cần kiểm tra')).toBeVisible();
    fireEvent.click(popup.getByRole('button', { name: /Lập kế hoạch bằng Excel/ }));
    expect(guide.getByRole('dialog', { name: /Lập kế hoạch bằng Excel/ })).toBeVisible();
    act(() => grant({ workPlans: ['view'] }));
    expect(guide.queryByRole('dialog')).toBeNull();
    expect(guide.queryByText(/Upload Excel mẫu/)).toBeNull();
    fireEvent.change(search, { target: { value: '' } });
    act(() => {
      useAppStore.setState({ currentUser: { id: 17, role: 'SUPER_ADMIN', application: 'FLEET', username: 'admin', fullName: 'Admin' } });
      usePermissions.setState({ userId: '17', access: { groupId: null, isActive: true, permissions: null, screens, actions: {} } });
    });
    const sections = document.querySelectorAll('dialog.fleet-guide section[data-path]');
    const guidePaths = Array.from(sections, section => section.getAttribute('data-path'));
    const menuPaths = fleetNavigation(() => true).flatMap(group =>
      group.path ? [group.path] : (group.children ?? []).map(item => item.path));
    expect(guidePaths).toEqual(menuPaths);
    expect(guidePaths).not.toContain('/gps/speed-alert');
    expect(guidePaths).not.toContain('/gps/offline-logs');
    expect(document.querySelector('dialog.fleet-guide section[data-path="/canh-bao/lich-su"]')).toBeNull();
    for (const section of sections) {
      expect(section.querySelector('button[aria-haspopup="dialog"]'), section.getAttribute('data-path')!).not.toBeNull();
    }
    fireEvent.click(guide.getByRole('button', { name: /Thu hồi ngay về bãi/ }));
    expect(guide.getByRole('dialog', { name: /Thu hồi ngay về bãi/ })).toHaveTextContent('Phiếu giải trình D+3 nếu có vẫn giữ nguyên');
    act(() => usePermissions.setState({ userId: 'other' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', button)).toBeNull();
  } finally {
    cleanup();
    [HTMLDialogElement.prototype.showModal, HTMLDialogElement.prototype.close, Element.prototype.scrollIntoView] = original;
  }
});
