import { FleetProfileOverview } from './FleetProfileOverview';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import './dashboard.css';

export function DashboardPage() {
  usePermissions(state => state.access);
  const fleet = ['fleet', 'rental', 'reports'].some(screen => canUseScreen(screen));

  return fleet ? (
    <FleetProfileOverview compact />
  ) : (
    <p className="rounded-xl border bg-white p-3 text-sm text-slate-600">
      Tài khoản chưa được cấp quyền xem hồ sơ đội xe.
    </p>
  );
}

export default DashboardPage;
