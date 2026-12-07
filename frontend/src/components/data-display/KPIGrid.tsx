import React from 'react';
import { clsx } from 'clsx';

export interface KPIGridProps {
  children: React.ReactNode;
  cols?: 2 | 3 | 4 | 5 | 6;
  className?: string;
}

export const KPIGrid: React.FC<KPIGridProps> = ({ children, cols = 4, className }) => {
  const colClasses = {
    2: 'grid-cols-2',
    3: 'grid-cols-2 lg:grid-cols-3',
    4: 'grid-cols-2 lg:grid-cols-4',
    5: 'grid-cols-2 md:grid-cols-3 xl:grid-cols-5',
    6: 'grid-cols-2 md:grid-cols-3 xl:grid-cols-6',
  };

  return (
    <div className={clsx('mobile-summary-grid grid auto-rows-fr gap-2 sm:gap-2.5 mb-3', colClasses[cols], className)}>
      {children}
    </div>
  );
};
