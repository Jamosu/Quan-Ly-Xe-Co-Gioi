import { render, screen, cleanup } from '@testing-library/react';
import { Outlet } from 'react-router-dom';
import { App } from './App';

vi.mock('./layouts/MainLayout', () => ({ MainLayout: () => <Outlet /> }));
vi.mock('./components/auth/ProtectedRoute', () => ({ ProtectedRoute: ({ children }: any) => children }));
vi.mock('./api/client', () => ({ apiClient: { post: vi.fn().mockResolvedValue({}) }, getSessionToken: () => null }));
vi.mock('./realtime/operationalRealtime', () => ({ connectOperationalRealtime: vi.fn() }));
vi.mock('./pages/fleet/FleetAssetsPage', () => ({ FleetAssetsPage: () => <p>Danh sách xe</p> }));
vi.mock('./pages/auth/LoginPage', () => ({ LoginPage: () => <p>Đăng nhập Xe cơ giới</p> }));
vi.mock('./pages/master-data/FleetCatalogsPage', () => ({ FleetCatalogsPage: () => <p>Danh mục Xe cơ giới</p> }));
vi.mock('./pages/reports/DispatchOrderReportPage', () => ({ DispatchOrderReportPage: () => <h1>Báo cáo ngày tổng hợp</h1> }));
vi.mock('./pages/reports/DailyReportCreatePage', () => ({ DailyReportCreatePage: () => <h1>Lập báo cáo hoạt động theo ngày</h1> }));
vi.mock('./pages/reports/DailyReportBatchPage', () => ({ DailyReportBatchPage: () => <h1>Nhập nhật ký hàng loạt</h1> }));
vi.mock('./pages/reports/DailyReportEntryPage', () => ({ DailyReportEntryPage: () => <h1>Nhập báo cáo ngày</h1> }));

afterEach(cleanup);
it('opens the separate daily-entry menu without restoring dispatch administration', async () => {
  window.history.replaceState({}, '', '/nhap-bao-cao-ngay');
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Nhập báo cáo ngày' })).toBeInTheDocument();
});
it('redirects the former plan diary route to the daily report list', async () => {
  window.history.replaceState({}, '', '/nhap-bao-cao-ngay/so-ke-hoach/8');
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Nhập báo cáo ngày' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/nhap-bao-cao-ngay');
});
it('redirects an old single-assignment journal URL to the batch entry sheet', async () => {
  window.history.replaceState({}, '', '/nhap-bao-cao-ngay/theo-cong-viec?assignmentId=8&date=2026-12-11&unit=10');
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Nhập nhật ký hàng loạt' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/nhap-bao-cao-ngay/nhap-hang-loat');
  const query = new URLSearchParams(window.location.search);
  expect(Object.fromEntries(query)).toEqual({ month: '2026-12', unit: '10' });
});
it('opens the separate multirow daily-entry route and keeps its month', async () => {
  window.history.replaceState({}, '', '/nhap-bao-cao-ngay/tao-moi?month=2026-11&unit=10');
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Lập báo cáo hoạt động theo ngày' })).toBeInTheDocument();
  expect(window.location.search).toContain('month=2026-11');
});
it('restores the daily aggregate report at its existing URL and preserves the query', async () => {
  window.history.replaceState({}, '', '/bao-cao/danh-sach-lenh-dieu-xe?source=production&fromDate=2026-10-27&toDate=2026-10-27');
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Báo cáo ngày tổng hợp' })).toBeInTheDocument();
  expect(window.location.search).toContain('source=production');
});
it.each(['/nhien-lieu', '/nhien-lieu/ton-kho', '/nhien-lieu/dinh-muc', '/nhien-lieu/doi-chieu', '/nhien-lieu/canh-bao-sut-dau'])('retires fuel route %s to the fleet list', async path => {
  window.history.replaceState({}, '', path);
  render(<App />);
  expect(await screen.findByText('Danh sách xe')).toBeInTheDocument();
  expect(window.location.pathname).toBe('/doi-xe');
});
it('points the legacy Fleet driver route to the standalone driver work page', async () => {
  window.history.replaceState({}, '', '/mobile/driver');
  render(<App />);
  expect(await screen.findByRole('link', { name: 'Mở trang công việc tài xế' })).toHaveAttribute('href', '/nhat-ky-tai-xe.html');
});
it('keeps the old driver management URLs outside Fleet', async () => {
  window.history.replaceState({}, '', '/lai-xe/ho-so');
  render(<App />);
  expect(await screen.findByText('Danh mục Xe cơ giới')).toBeInTheDocument();
});

vi.mock('./pages/permissions/EmployeesManagementPage', () => ({ EmployeesManagementPage: () => <h1>Quản lý nhân viên</h1> }));
it('redirects the duplicate driver catalog to employees', async () => {
  window.history.replaceState({}, '', '/danh-muc/tai-xe');
  render(<App />);
  expect(await screen.findByRole('heading', { name: 'Quản lý nhân viên' })).toBeInTheDocument();
  expect(window.location.pathname).toBe('/danh-muc/nhan-vien');
});
