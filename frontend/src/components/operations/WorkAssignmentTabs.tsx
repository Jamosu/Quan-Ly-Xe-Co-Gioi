import type { ReactNode } from 'react';
import type { WorkAssignmentStatus } from '../../api/fleetWorkApi';
import { CheckCircle2, ClipboardCheck, Clock, FileText } from 'lucide-react';
import { CountNavigationCard } from '../data-display/CountNavigationCard';

export type WorkAssignmentTab = 'daily' | 'pending' | 'assigned' | 'completed';

export function WorkAssignmentTabs({ counts, activeTab, onTabChange, pending, children }: {
  counts?: Record<WorkAssignmentStatus, number>;
  activeTab: WorkAssignmentTab;
  onTabChange: (tab: WorkAssignmentTab) => void;
  pending: { count?: number; content: ReactNode };
  children: ReactNode;
}) {
  const workTabs = [
    { id: 'daily', label: 'Phân công trong kỳ', count: counts && counts.ASSIGNED + counts.COMPLETED, icon: FileText, color: 'bg-blue-600 text-white' },
    { id: 'pending', label: 'Chờ phân công', count: pending.count, icon: Clock, color: 'bg-amber-600 text-white' },
    { id: 'assigned', label: 'Đã phân công', count: counts?.ASSIGNED, icon: ClipboardCheck, color: 'bg-indigo-600 text-white' },
    { id: 'completed', label: 'Hoàn thành', count: counts?.COMPLETED, icon: CheckCircle2, color: 'bg-emerald-600 text-white' },
  ] as const;
  return <section className="min-w-0 space-y-3" aria-label="Danh sách giao việc">
    <div role="tablist" aria-label="Tình hình giao việc" className="grid min-w-0 grid-cols-2 gap-2 lg:grid-cols-4">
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
