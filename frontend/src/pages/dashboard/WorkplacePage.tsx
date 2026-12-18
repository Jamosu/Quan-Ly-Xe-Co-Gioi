import { BrdOperationalSummary } from './BrdOperationalSummary';
import { TodayAssignmentGaps } from './TodayAssignmentGaps';
import { useAppStore } from '../../store/useAppStore';
import { Link } from 'react-router-dom';
import { ArrowUpRight, CalendarDays } from 'lucide-react';
import { canUsePath, canUseScreen, usePermissions } from '../../store/usePermissions';
import { reportToday } from '../../utils/dailyReportForm';
import './dashboard.css';

export function WorkplacePage() {
  const headerUnit = useAppStore(s => s.selectedManagementUnit);
  usePermissions(s => s.access);
  const managementUnitId = Number(headerUnit) || undefined;
  const date = reportToday();

  return (
    <div className="fleet-home workplace">
      <header className="workplace-title">
        <div>
          <h1>Công việc hôm nay</h1>
          <time dateTime={date}><CalendarDays size={15} aria-hidden="true" />{date.split('-').reverse().join('/')}</time>
        </div>
        <div>
          {canUsePath('/nhap-bao-cao-ngay') && <Link to="/nhap-bao-cao-ngay">Nhật ký ngày <ArrowUpRight size={15} /></Link>}
          {canUsePath('/giao-cong-viec') && <Link to="/giao-cong-viec" className="workplace-primary">Giao công việc <ArrowUpRight size={15} /></Link>}
        </div>
      </header>
      {canUseScreen('workAssignments') && <TodayAssignmentGaps managementUnitId={managementUnitId} />}
      <BrdOperationalSummary date={date} managementUnitId={managementUnitId} />
    </div>
  );
}

