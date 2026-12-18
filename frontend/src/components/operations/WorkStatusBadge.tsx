import type { WorkDisplayStatus } from '../../api/fleetWorkApi';
import { Badge } from '../common/Badge';

const statusLabels: Record<WorkDisplayStatus, string> = {
  PENDING_ASSIGNMENT: 'Chưa phân công',
  ASSIGNED: 'Chờ tài xế nhận',
  IN_PROGRESS: 'Đang thực hiện',
  COMPLETED: 'Hoàn thành',
};

export function WorkStatusBadge({ status = 'ASSIGNED', historical, label, overdue }: { status?: WorkDisplayStatus; historical?: boolean; label?: string; overdue?: boolean }) {
  return <>
    <Badge variant={overdue ? 'red' : status === 'COMPLETED' ? 'green' : status === 'PENDING_ASSIGNMENT' ? 'amber' : 'blue'}>{label ?? statusLabels[status]}</Badge>
    {historical && <p className="mt-1 text-xs text-slate-500">Lịch sử</p>}
  </>;
}
