import { canUsePath } from './store/usePermissions';
import { WorkLocationProposalsPage } from './pages/master-data/WorkLocationProposalsPage';
import React, { lazy, Suspense, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom';
import { MainLayout } from './layouts/MainLayout';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { apiClient, getSessionToken } from './api/client';
import { connectOperationalRealtime } from './realtime/operationalRealtime';
import { WORKSHOP_ROUTES } from './config/workshopRoutes';
import { FLEET_MAINTENANCE_STANDARDS_ENABLED } from '../../backend/src/permissions/permission-catalog';
import { useAppStore } from './store/useAppStore';

function LegacyAllocationDecisionsRedirect() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: new URLSearchParams(search).has('transferId') ? '/doi-xe/lich-su' : '/doi-xe/phan-xe', search }} replace />;
}

function LegacyWorkDiaryRedirect() {
  const { search } = useLocation();
  const params = new URLSearchParams(search);
  if (params.has('assignmentId')) {
    const date = params.get('date');
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) params.set('month', date.slice(0, 7));
    params.delete('view');
    params.delete('assignmentId');
    params.delete('date');
    params.delete('reportId');
    return <Navigate replace to={`/nhap-bao-cao-ngay/nhap-hang-loat?${params}`} />;
  } else if (params.get('edit') === '1') params.set('view', 'assignments');
  if (params.get('edit') !== '1') params.delete('reportId');
  params.delete('assignmentId');
  params.delete('date');
  return <Navigate replace to={`/nhap-bao-cao-ngay?${params}`} />;
}

function LegacyUnplannedWorkRedirect() { const { search } = useLocation(); return <Navigate replace to={{ pathname: '/giao-cong-viec/ngoai-ke-hoach', search }} />; }

function LegacyPlanAssignmentsRedirect() {
  const { planId } = useParams();
  const { search, state } = useLocation();
  const params = new URLSearchParams(search);
  const assigning = params.get('mode') === 'assign' || params.has('batchId');
  params.delete('mode');
  if (assigning && planId) params.set('planId', planId);
  return <Navigate replace to={{ pathname: assigning ? '/giao-cong-viec/them-trong-ngay' : '/giao-cong-viec', search: params.toString() }}
    state={{ assignmentBack: state?.pendingWorkBack }} />;
}

const LoginPage = lazy(() => import('./pages/auth/LoginPage').then(m => ({ default: m.LoginPage })));
const SsoLoginPage = lazy(() => import('./pages/auth/SsoLoginPage').then(m => ({ default: m.SsoLoginPage })));
const DiaryCompliancePage = lazy(() => import('./pages/reports/DiaryCompliancePage').then(m => ({ default: m.DiaryCompliancePage })));
const VehicleDayPage = lazy(() => import('./pages/reports/VehicleDayPage').then(m => ({ default: m.VehicleDayPage })));
const WorkplacePage = lazy(() => import('./pages/dashboard/WorkplacePage').then(m => ({ default: m.WorkplacePage })));
const DashboardPage = lazy(() => import('./pages/dashboard/DashboardPage').then(m => ({ default: m.DashboardPage })));
const WorkRecordPage = lazy(() => import('./pages/reports/OperationalRecordPages').then(m => ({ default: m.WorkRecordPage })));
const DiaryRecordPage = lazy(() => import('./pages/reports/OperationalRecordPages').then(m => ({ default: m.DiaryRecordPage })));
const UnplannedDiaryPage = lazy(() => import('./pages/reports/UnplannedDiaryPage').then(m => ({ default: m.UnplannedDiaryPage })));
const WorkPlansPage = lazy(() => import('./pages/reports/WorkPlansPage').then(m => ({ default: m.WorkPlansPage })));
const WorkExceptionsPage = lazy(() => import('./pages/reports/WorkExceptionsPage').then(m => ({ default: m.WorkExceptionsPage })));
const ExceptionExplanationsPage = lazy(() => import('./pages/reports/ExceptionExplanationsPage').then(m => ({ default: m.ExceptionExplanationsPage })));
const OperationalInsightsPage = lazy(() => import('./pages/reports/OperationalInsightsPage').then(m => ({ default: m.OperationalInsightsPage })));
const GPSRealtimePage = lazy(() => import('./pages/gps/GPSRealtimePage').then(m => ({ default: m.GPSRealtimePage })));
const GPSPlaybackPage = lazy(() => import('./pages/gps/GPSPlaybackPage').then(m => ({ default: m.GPSPlaybackPage })));
const GeofencePage = lazy(() => import('./pages/gps/GeofencePage').then(m => ({ default: m.GeofencePage })));
const SpeedAlertPage = lazy(() => import('./pages/gps/SpeedAlertPage').then(m => ({ default: m.SpeedAlertPage })));
const OfflineLogsPage = lazy(() => import('./pages/gps/OfflineLogsPage').then(m => ({ default: m.OfflineLogsPage })));
const FleetAssetsPage = lazy(() => import('./pages/fleet/FleetAssetsPage').then(m => ({ default: m.FleetAssetsPage })));
const VehicleRequestsPage = lazy(() => import('./pages/fleet/VehicleRequestsPage').then(m => ({ default: m.VehicleRequestsPage })));
const AllocationHistoryPage = lazy(() => import('./pages/fleet/AllocationHistoryPage').then(m => ({ default: m.AllocationHistoryPage })));
const UnitAssignmentPage = lazy(() => import('./pages/fleet/UnitAssignmentPage').then(m => ({ default: m.UnitAssignmentPage })));
const FleetBorrowingPage = lazy(() => import('./pages/fleet/FleetBorrowingPage').then(m => ({ default: m.FleetBorrowingPage })));
const GPSSensorsPage = lazy(() => import('./pages/fleet/GPSSensorsPage').then(m => ({ default: m.GPSSensorsPage })));
const FleetHistoryPage = lazy(() => import('./pages/fleet/FleetHistoryPage').then(m => ({ default: m.FleetHistoryPage })));
const InspectionInsurancePage = lazy(() => import('./pages/workshop/InspectionInsurancePage').then(m => ({ default: m.InspectionInsurancePage })));
const WorkshopProgress = lazy(() => import('./pages/workshop/WorkshopProgress'));
const WorkshopRequestsPage = lazy(() => import('./pages/workshop/WorkshopRequestsPage'));
const DamagedAssetsPage = lazy(() => import('./pages/workshop/DamagedAssetsPage').then(m => ({ default: m.DamagedAssetsPage })));
const MaintenancePlanPage = lazy(() => import('./pages/workshop/MaintenancePlanPage').then(m => ({ default: m.MaintenancePlanPage })));
function LegacyAlertsRedirect() {
  const home = ['/workplace','/dashboard','/doi-xe/ho-so-xe','/nhap-bao-cao-ngay','/doi-xe/lich-su','/canh-bao/lich-su'].find(path => canUsePath(path));
  return <Navigate replace to={home || '/dashboard'} />;
}
const AlertHistoryPage = lazy(() => import('./pages/alerts/AlertHistoryPage').then(m => ({ default: m.AlertHistoryPage })));
const AlertThresholdsPage = lazy(() => import('./pages/alerts/AlertThresholdsPage').then(m => ({ default: m.AlertThresholdsPage })));
const ViolationStatsPage = lazy(() => import('./pages/alerts/ViolationStatsPage').then(m => ({ default: m.ViolationStatsPage })));
const CrossKLHReportPage = lazy(() => import('./pages/reports/CrossKLHReportPage').then(m => ({ default: m.CrossKLHReportPage })));
const DispatchOrderReportPage = lazy(() => import('./pages/reports/DispatchOrderReportPage').then(m => ({ default: m.DispatchOrderReportPage })));
const DailyReportEntryPage = lazy(() => import('./pages/reports/DailyReportEntryPage').then(m => ({ default: m.DailyReportEntryPage })));
const FleetWorkAssignmentPage = lazy(() => import('./pages/reports/FleetWorkAssignmentPage').then(m => ({ default: m.FleetWorkAssignmentPage })));
const FleetWorkBatchesPage = lazy(() => import('./pages/reports/FleetWorkBatchesPage').then(m => ({ default: m.FleetWorkBatchesPage })));
const DailyReportCreatePage = lazy(() => import('./pages/reports/DailyReportCreatePage').then(m => ({ default: m.DailyReportCreatePage })));
const DailyReportBatchPage = lazy(() => import('./pages/reports/DailyReportBatchPage').then(m => ({ default: m.DailyReportBatchPage })));
const DailyReportReopenPage = lazy(() => import('./pages/reports/DailyReportReopenPage').then(m => ({ default: m.DailyReportReopenPage })));
const FleetWorkCatalogPage = lazy(() => import('./pages/master-data/FleetWorkCatalogPage').then(m => ({ default: m.FleetWorkCatalogPage })));
const FleetCatalogsPage = lazy(() => import('./pages/master-data/FleetCatalogsPage').then(m => ({ default: m.FleetCatalogsPage })));
const GpsSettingsPage = lazy(() => import('./pages/master-data/GpsSettingsPage').then(m => ({ default: m.GpsSettingsPage })));
const FleetReferenceCatalogPage = lazy(() => import('./pages/master-data/FleetReferenceCatalogPage').then(m => ({ default: m.FleetReferenceCatalogPage })));
const MaintenanceStandardsCatalogPage = lazy(() => import('./pages/master-data/MaintenanceStandardsCatalogPage').then(m => ({ default: m.MaintenanceStandardsCatalogPage })));
const VehicleCatalogManagementPage = lazy(() => import('./pages/master-data/VehicleCatalogManagementPage').then(m => ({ default: m.VehicleCatalogManagementPage })));
const CGManagersManagementPage = lazy(() => import('./pages/master-data/CGManagersManagementPage').then(m => ({ default: m.CGManagersManagementPage })));
const OrganizationCatalogPage = lazy(() => import('./pages/master-data/OrganizationCatalogPage').then(m => ({ default: m.OrganizationCatalogPage })));
const EmployeesManagementPage = lazy(() => import('./pages/permissions/EmployeesManagementPage').then(m => ({ default: m.EmployeesManagementPage })));
const UsersManagementPage = lazy(() => import('./pages/permissions/UsersManagementPage').then(m => ({ default: m.UsersManagementPage })));
const PermissionGroupsPage = lazy(() => import('./pages/permissions/PermissionGroupsPage').then(m => ({ default: m.PermissionGroupsPage })));
const AuditLogsPage = lazy(() => import('./pages/permissions/AuditLogsPage').then(m => ({ default: m.AuditLogsPage })));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage').then(m => ({ default: m.NotFoundPage })));

const FieldInspectionsPage = lazy(() => import('./pages/fleet/FieldInspectionsPage').then(m => ({ default: m.FieldInspectionsPage })));

function DriverWorkRedirect() {
  const driverPage = '/nhat-ky-tai-xe.html';
  useEffect(() => { window.location.replace(driverPage); }, []);
  return <a className="m-4 inline-block font-semibold text-primary underline" href={driverPage}>Mở trang công việc tài xế</a>;
}

export const App: React.FC = () => {
  useEffect(() => {
    // Real-time Heartbeat: Send ping to backend every 30s when authenticated
    const sendHeartbeat = () => {
      const token = sessionStorage.getItem('thaco_agri_jwt_token') || localStorage.getItem('thaco_agri_jwt_token');
      if (token) {
        apiClient.post('/auth/heartbeat', { platform: 'WEB' }).catch(() => {});
      }
    };
    sendHeartbeat();
    const interval = setInterval(sendHeartbeat, 30000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    let disconnect: (() => void) | undefined;
    const reconnect = () => {
      disconnect?.();
      disconnect = getSessionToken() && useAppStore.getState().currentUser?.role !== 'DRIVER' ? connectOperationalRealtime() : undefined;
    };
    reconnect();
    window.addEventListener('auth-session-updated', reconnect);
    return () => {
      disconnect?.();
      window.removeEventListener('auth-session-updated', reconnect);
    };
  }, []);

  return (
    <BrowserRouter>
      <Suspense fallback={<div className="flex min-h-[40vh] items-center justify-center text-sm text-slate-500" role="status">Đang tải màn hình...</div>}>
      <Routes>
        {/* Public Login Route */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/sso" element={<SsoLoginPage />} />
        <Route path="/sso/:token" element={<SsoLoginPage />} />

        <Route path="/mobile/driver/*" element={<DriverWorkRedirect />} />
        <Route path="/doi-xe/quyet-dinh-tgd" element={<ProtectedRoute><LegacyAllocationDecisionsRedirect /></ProtectedRoute>} />

        <Route path="/gps/lop-phu-kmz" element={<Navigate replace to="/gps/geofence" />} />
        {/* Protected Application Routes */}
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <MainLayout />
            </ProtectedRoute>
          }
        >
          {/* Index Redirect */}
          <Route index element={<Navigate to="/dashboard" replace />} />

          {/* Module A: Dashboard */}
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="workplace" element={<WorkplacePage />} />
          <Route path="ngoai-le-van-hanh" element={<WorkExceptionsPage />} />
          <Route path="giai-trinh-ngoai-le" element={<ExceptionExplanationsPage />} />
          <Route path="kiem-tra-hien-truong" element={<FieldInspectionsPage />} />
          <Route path="danh-muc/dinh-muc-ky-thuat" element={<Navigate to="/doi-xe/ho-so-xe" replace />} />
          <Route path="danh-muc/tai-xe" element={<Navigate to="/danh-muc/nhan-vien" replace />} />
          <Route path="ke-hoach-xi-nghiep" element={<WorkPlansPage />} />
          <Route path="ke-hoach-xi-nghiep/tao-moi" element={<WorkPlansPage key="create-plan" creating />} />
          <Route path="ke-hoach-xi-nghiep/:id" element={<WorkPlansPage />} />
          <Route path="nhap-bao-cao-ngay/tinh-trang-xe" element={<Navigate to="/nhap-bao-cao-ngay" replace />} />
          <Route path="nhap-bao-cao-ngay/mo-lai-qua-han" element={<Navigate to="/nhap-bao-cao-ngay" replace />} />
          <Route path="nhap-bao-cao-ngay/thay-dong-ho" element={<Navigate to="/doi-xe" replace />} />
          <Route path="bao-cao/hieu-qua-van-hanh" element={<OperationalInsightsPage />} />

          {/* Module B: GPS & Realtime */}
          <Route path="gps" element={<Navigate to="/gps/realtime" replace />} />
          <Route path="gps/realtime" element={<GPSRealtimePage />} />
          <Route path="gps/playback" element={<GPSPlaybackPage />} />
          <Route path="gps/geofence" element={<GeofencePage />} />
          <Route path="gps/speed-alert" element={<SpeedAlertPage />} />
          <Route path="gps/offline-logs" element={<OfflineLogsPage />} />

          {/* Module C: Fleet */}
          <Route path="doi-xe" element={<FleetAssetsPage key="doi-xe" defaultCollapsed />} />
          <Route path="doi-xe/xe-thue" element={<FleetAssetsPage key="doi-xe/xe-thue" defaultCollapsed />} />
          <Route path="doi-xe/mau" element={<Navigate to="/doi-xe/ho-so-xe" replace />} />
          <Route path="doi-xe/ho-so-xe" element={<FleetAssetsPage />} />
          <Route path="doi-xe/mmtb" element={<FleetAssetsPage />} />
          <Route path="doi-xe/tiep-nhan" element={<FleetBorrowingPage />} />
          <Route path="doi-xe/giao-nhan" element={<Navigate to="/doi-xe/phan-xe" replace />} />
          <Route path="doi-xe/thiet-bi" element={<FleetAssetsPage />} />
          <Route path="doi-xe/nhu-cau-bo-sung" element={<VehicleRequestsPage />} />
          <Route path="doi-xe/lich-su-phan-xe" element={<AllocationHistoryPage />} />
          <Route path="doi-xe/phan-xe" element={<UnitAssignmentPage defaultCollapsed />} />
          <Route path="doi-xe/gps-cam-bien" element={<GPSSensorsPage />} />
          <Route path="doi-xe/lich-su" element={<AllocationHistoryPage />} />
          <Route path="doi-xe/ho-so-xe/bien-dong" element={<FleetHistoryPage />} />
          <Route path="doi-xe/tai-san-khac" element={<FleetAssetsPage />} />
          <Route path="doi-xe/tai-san-khac/may-thiet-bi" element={<Navigate to="/doi-xe/tai-san-khac" replace />} />
          <Route path="doi-xe/tai-san-khac/thiet-bi" element={<Navigate to="/doi-xe/tai-san-khac" replace />} />
          <Route path="tai-san-khac/*" element={<Navigate to="/doi-xe/tai-san-khac" replace />} />

          {/* Operational software is outside the mechanical-fleet navigation. */}
          <Route path="lenh-dieu-xe/*" element={<Navigate to="/danh-muc" replace />} />
          <Route path="lai-xe/*" element={<Navigate to="/danh-muc" replace />} />
          {/* Module E: Workshop & Maintenance */}
          <Route path={WORKSHOP_ROUTES.root} element={<Navigate to={WORKSHOP_ROUTES.inspection} replace />} />
          <Route path={WORKSHOP_ROUTES.inspection} element={<InspectionInsurancePage />} />
          <Route path={WORKSHOP_ROUTES.progress} element={<WorkshopProgress />} />
          <Route path={WORKSHOP_ROUTES.repairTracking} element={<Navigate to={WORKSHOP_ROUTES.progress} replace />} />
          <Route path={WORKSHOP_ROUTES.maintenanceTracking} element={<Navigate to={WORKSHOP_ROUTES.progress} replace />} />
          <Route path={WORKSHOP_ROUTES.requests} element={<WorkshopRequestsPage />} />
          <Route path={WORKSHOP_ROUTES.damagedAssets} element={<DamagedAssetsPage />} />
          <Route path={WORKSHOP_ROUTES.maintenancePlan} element={<MaintenancePlanPage />} />

          <Route path="xuong-btsc/*" element={<Navigate to="/doi-xe" replace />} />
          <Route path="nhien-lieu/*" element={<Navigate to="/doi-xe" replace />} />

          {/* Module K: Alerts & SOS */}
          <Route path="canh-bao" element={<LegacyAlertsRedirect />} />
          <Route path="canh-bao/chua-xu-ly" element={<LegacyAlertsRedirect />} />
          <Route path="thong-bao" element={<LegacyAlertsRedirect />} />
          <Route path="canh-bao/lich-su" element={<AlertHistoryPage />} />
          <Route path="canh-bao/cau-hinh" element={<AlertThresholdsPage />} />
          <Route path="canh-bao/thong-ke" element={<ViolationStatsPage />} />

          {/* Module F: Reports */}
          <Route path="bao-cao" element={<Navigate to="/bao-cao/so-sanh-klh" replace />} />
          <Route path="nhap-bao-cao-ngay" element={<DailyReportEntryPage />} />
          <Route path="nhap-bao-cao-ngay/nhap-hang-loat" element={<DailyReportBatchPage />} />
          <Route path="nhap-bao-cao-ngay/mo-so" element={<DailyReportReopenPage />} />
          <Route path="nhap-bao-cao-ngay/phat-sinh" element={<LegacyUnplannedWorkRedirect />} />
          <Route path="nhap-bao-cao-ngay/nhat-ky/:id" element={<DiaryRecordPage />} />
          <Route path="nhap-bao-cao-ngay/so-ke-hoach/:planId" element={<Navigate to="/nhap-bao-cao-ngay" replace />} />
          <Route path="nhap-bao-cao-ngay/theo-cong-viec" element={<LegacyWorkDiaryRedirect />} />
          <Route path="giao-cong-viec" element={<FleetWorkAssignmentPage />} />
          <Route path="giao-cong-viec/tu-ke-hoach/:planId" element={<LegacyPlanAssignmentsRedirect />} />
          <Route path="giao-cong-viec/ngoai-ke-hoach" element={<UnplannedDiaryPage assignOnly />} />
          <Route path="giao-cong-viec/them-trong-ngay" element={<FleetWorkAssignmentPage key="work-day" screen="day" />} />
          <Route path="giao-cong-viec/:id/chinh-sua" element={<FleetWorkAssignmentPage key="work-edit" screen="edit" />} />
          <Route path="giao-cong-viec/:id/tiep-tuc" element={<FleetWorkAssignmentPage key="work-continue" screen="continue" />} />
          <Route path="giao-cong-viec/:id/dieu-chinh-lich" element={<FleetWorkAssignmentPage key="work-edit" screen="edit" />} />
          <Route path="giao-cong-viec/:id" element={<WorkRecordPage />} />
          <Route path="giao-cong-viec/dot-cong-viec" element={<FleetWorkBatchesPage />} />
          <Route path="nhap-bao-cao-ngay/tao-moi" element={<DailyReportCreatePage />} />
          <Route path="bao-cao/danh-sach-lenh-dieu-xe" element={<DispatchOrderReportPage />} />
          <Route path="bao-cao/tuan-thu-nhap-lieu" element={<DiaryCompliancePage />} />
          <Route path="bao-cao/xe-ngay" element={<VehicleDayPage />} />
          <Route path="bao-cao/lich-su-xe" element={<FleetHistoryPage singleVehicle />} />
          <Route path="bao-cao/nhien-lieu-theo-xe" element={<VehicleDayPage fuel />} />
          <Route path="bao-cao/hanh-trinh-vi-pham" element={<Navigate to="/bao-cao/hieu-qua-van-hanh?report=gps" replace />} />
          <Route path="bao-cao/so-sanh-klh" element={<CrossKLHReportPage />} />

          {/* Shared mechanical-fleet catalogs */}
          <Route path="phan-quyen/nhom-quyen" element={<PermissionGroupsPage />} />
          <Route path="phan-quyen/dau-moi-nhap-lieu" element={<Navigate to="/phan-quyen/nguoi-dung" replace />} />
          <Route path="danh-muc/de-xuat-vi-tri" element={<WorkLocationProposalsPage />} />
          <Route path="danh-muc/cong-viec" element={<FleetWorkCatalogPage />} />
          <Route path="danh-muc" element={<FleetCatalogsPage />} />
          <Route path="danh-muc/nhom-xe" element={<Navigate to="/danh-muc/loai-xe?view=groups" replace />} />
          <Route path="danh-muc/trang-thai" element={<FleetReferenceCatalogPage key="statuses" type="ASSET_STATUS" />} />
          <Route path="danh-muc/loai-dang-kiem" element={<FleetReferenceCatalogPage key="inspection-types" type="INSPECTION_TYPE" />} />
          <Route path="danh-muc/dinh-muc-bao-duong" element={FLEET_MAINTENANCE_STANDARDS_ENABLED ? <MaintenanceStandardsCatalogPage /> : <Navigate to="/danh-muc" replace />} />
          <Route path="danh-muc/cau-hinh-gps" element={<GpsSettingsPage />} />
          <Route path="danh-muc/bieu-tuong-gps" element={<Navigate to="/danh-muc/cau-hinh-gps?tab=icons" replace />} />
          <Route path="danh-muc/ban-do-gps" element={<Navigate to="/danh-muc/cau-hinh-gps?tab=map" replace />} />
          <Route path="danh-muc/co-cau-don-vi" element={<CGManagersManagementPage />} />
          <Route path="danh-muc/co-cau-don-vi/nhan-su" element={<Navigate to="/danh-muc/nhan-vien" replace />} />
          <Route path="danh-muc/nhan-vien" element={<EmployeesManagementPage />} />
          <Route path="danh-muc/co-cau-cong-ty" element={<OrganizationCatalogPage />} />
          <Route path="danh-muc/co-cau-to-chuc" element={<OrganizationCatalogPage />} />
          <Route path="danh-muc/don-vi" element={<Navigate to="/danh-muc/co-cau-to-chuc" replace />} />
          <Route path="danh-muc/quan-ly-du-an" element={<OrganizationCatalogPage />} />
          <Route path="danh-muc/loai-xe" element={<VehicleCatalogManagementPage />} />
          <Route path="danh-muc/quan-ly-co-gioi" element={<CGManagersManagementPage />} />
          <Route path="danh-muc/quan-ly-khu-vuc" element={<Navigate to="/danh-muc/quan-ly-co-gioi?tab=areas" replace />} />
          <Route path="danh-muc/cau-hinh-canh-bao" element={<Navigate to="/danh-muc/cau-hinh-gps" replace />} />
          <Route path="danh-muc/*" element={<Navigate to="/danh-muc" replace />} />
          {/* Module G: Permissions */}
          <Route path="phan-quyen" element={<Navigate to="/danh-muc/nhan-vien" replace />} />
          <Route path="phan-quyen/nhan-vien" element={<Navigate to="/danh-muc/nhan-vien" replace />} />
          <Route path="phan-quyen/quan-ly-nhan-vien" element={<Navigate to="/danh-muc/nhan-vien" replace />} />
          <Route path="phan-quyen/nguoi-dung" element={<UsersManagementPage />} />
          <Route path="phan-quyen/vai-tro" element={<Navigate to="/phan-quyen/nguoi-dung" replace />} />
              <Route path="phan-quyen/don-vi" element={<Navigate to="/phan-quyen/nguoi-dung" replace />} />
          <Route path="phan-quyen/audit" element={<AuditLogsPage />} />

        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  );
};

export default App;
