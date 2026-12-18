import type { ReactNode } from 'react';
import type { WorkAssignmentStatusCounts } from '../../api/fleetWorkApi';
import { AlertCircle, CheckCircle2, ClipboardCheck, Clock, FileText } from 'lucide-react';
import { CountNavigationCard } from '../data-display/CountNavigationCard';

export type WorkAssignmentTab = 'daily' | 'pending' | 'assigned' | 'late-receipt' | 'in-progress' | 'completed';

export function WorkAssignmentTabs({ counts, activeTab, onTabChange, pending, children }: {
  counts?: WorkAssignmentStatusCounts;
  activeTab: WorkAssignmentTab;
  onTabChange: (tab: WorkAssignmentTab) => void;
  pending: { count?: number; content: ReactNode };
  children: ReactNode;
}) {
  const workTabs = [
    { id: 'daily', label: 'Phân công trong kỳ', count: counts && counts.ASSIGNED + counts.IN_PROGRESS + counts.COMPLETED, icon: FileText, color: 'bg-blue-600 text-white' },
    { id: 'pending', label: 'Chưa phân công', count: pending.count, icon: Clock, color: 'bg-amber-600 text-white' },
    { id: 'assigned', label: 'Chờ tài xế nhận', count: counts?.ASSIGNED, icon: ClipboardCheck, color: 'bg-indigo-600 text-white' },
    { id: 'late-receipt', label: 'Trễ nhận việc', count: counts?.LATE_RECEIPT, icon: AlertCircle, color: 'bg-red-600 text-white' },
    { id: 'in-progress', label: 'Đang thực hiện', count: counts?.IN_PROGRESS, icon: ClipboardCheck, color: 'bg-indigo-600 text-white' },
    { id: 'completed', label: 'Hoàn thành', count: counts?.COMPLETED, icon: CheckCircle2, color: 'bg-emerald-600 text-white' },
  ] as const;
  return <section className="min-w-0 space-y-3" aria-label="Danh sách giao việc">
    <div role="tablist" aria-label="Tình hình giao việc" className="grid min-w-0 grid-cols-2 gap-2 lg:grid-cols-6">
      {workTabs.map(item => {
        const value = item.count ?? '—';
        return <CountNavigationCard key={item.id} compact label={item.label} value={value} icon={item.icon} color={item.color}
          ariaLabel={`${item.label} (${value})`} selected={activeTab === item.id}
          tab={{ id: 'tab-' + item.id, panel: 'work-assignments-panel' }} onClick={() => onTabChange(item.id)} />;
      })}
    </div>
    <div role="tabpanel" id="work-assignments-panel" aria-labelledby={`tab-${activeTab}`}>
      {activeTab === 'pending' ? pending.content : children}
    </div>
  </section>;
}
