import { BrdOperationalSummary } from './BrdOperationalSummary';
import { TodayAssignmentGaps } from './TodayAssignmentGaps';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { reportToday } from '../../utils/dailyReportForm';
import './dashboard.css';

export function WorkplacePage() {
  const headerUnit = useAppStore(s => s.selectedManagementUnit);
  usePermissions(s => s.access);
  const managementUnitId = Number(headerUnit) || undefined;
  const date = reportToday();

  return (
    <div className="fleet-home workplace">
      <h1 className="sr-only">Workplace</h1>
      {canUseScreen('workAssignments') && <TodayAssignmentGaps managementUnitId={managementUnitId} />}
      <BrdOperationalSummary date={date} managementUnitId={managementUnitId} />
    </div>
  );
}

