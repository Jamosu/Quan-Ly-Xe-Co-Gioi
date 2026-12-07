import React from 'react';
import { Link } from 'react-router-dom';
import { WORKSHOP_ROUTES } from '../../config/workshopRoutes';

type WorkshopDomain = 'repair' | 'maintenance' | 'inspection';
const domains = [
  { id: 'repair', tracking: WORKSHOP_ROUTES.repairTracking, intake: WORKSHOP_ROUTES.damagedAssets },
  { id: 'maintenance', tracking: WORKSHOP_ROUTES.maintenanceTracking, intake: WORKSHOP_ROUTES.maintenancePlan },
  { id: 'inspection', tracking: WORKSHOP_ROUTES.inspection, intake: `${WORKSHOP_ROUTES.inspection}?section=intake` },
] as const;

export const WorkshopNavigation: React.FC<{ domain: WorkshopDomain; section?: 'intake' | 'tracking' }> = ({ domain, section = 'tracking' }) => {
  const current = domains.find((item) => item.id === domain)!;
  return (
    <nav aria-label="Tiếp nhận và theo dõi" className="flex gap-1.5 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-2xs">
      {[{ id: 'intake', label: `Tiếp nhận ${domain === 'repair' ? 'báo hỏng' : domain === 'maintenance' ? 'bảo dưỡng' : 'kiểm định'}`, path: current.intake }, { id: 'tracking', label: 'Theo dõi & lịch sử', path: current.tracking }].map((item) => <Link key={item.id} to={item.path} aria-current={section === item.id ? 'page' : undefined} className={`whitespace-nowrap rounded-lg px-4 py-2 text-xs font-bold transition-colors sm:text-sm ${section === item.id ? 'bg-primary text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'}`}>{item.label}</Link>)}
    </nav>
  );
};
