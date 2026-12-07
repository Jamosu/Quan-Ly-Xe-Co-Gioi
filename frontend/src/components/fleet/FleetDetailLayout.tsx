import React from 'react';

export const DetailField: React.FC<{
  label: string;
  value?: React.ReactNode;
  mono?: boolean;
  className?: string;
  badge?: React.ReactNode;
}> = ({ label, value, mono = false, className = '', badge }) => {
  const hasValue = value !== null && value !== undefined && value !== '';
  const showValue = hasValue || !badge;
  const rendered = hasValue ? value : '—';
  const isEmpty = !hasValue;
  return (
    <div className={`min-w-0 py-1 ${className}`}>
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[10.5px] font-medium text-slate-500">{label}</span>
        {hasValue && badge}
      </div>
      {showValue ? (
        <div
          className={`mt-0.5 break-words text-xs leading-snug ${
            isEmpty ? 'font-normal text-slate-400' : 'font-semibold text-slate-900'
          } ${mono ? 'font-mono' : ''}`}
        >
          {rendered}
        </div>
      ) : (
        <div className="mt-1">{badge}</div>
      )}
    </div>
  );
};

export const DetailSection: React.FC<{
  title: string;
  children: React.ReactNode;
  columns?: 2 | 3;
}> = ({ title, children, columns = 3 }) => (
  <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
    <header className="border-b border-slate-100 bg-slate-50/80 px-3 py-1.5">
      <h4 className="text-[11px] font-bold text-slate-700">{title}</h4>
    </header>
    <div
      className={`grid grid-cols-1 gap-x-5 gap-y-1.5 p-3 sm:grid-cols-2 ${
        columns === 3 ? 'md:grid-cols-3' : ''
      }`}
    >
      {children}
    </div>
  </section>
);
