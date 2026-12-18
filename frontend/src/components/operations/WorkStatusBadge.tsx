import type { WorkDisplayStatus } from '../../api/fleetWorkApi';
import { Badge } from '../common/Badge';

const statusLabels: Record<WorkDisplayStatus, string> = {
  PENDING_ASSIGNMENT: 'Chờ phân công',
  ASSIGNED: 'Đã phân công',
  COMPLETED: 'Hoàn thành',
};

export function WorkStatusBadge({ status = 'ASSIGNED', historical }: { status?: WorkDisplayStatus; historical?: boolean }) {
  return <>
    <Badge variant={status === 'COMPLETED' ? 'green' : status === 'PENDING_ASSIGNMENT' ? 'amber' : 'blue'}>{statusLabels[status]}</Badge>
    {historical && <p className="mt-1 text-xs text-slate-500">Lịch sử</p>}
  </>;
}
