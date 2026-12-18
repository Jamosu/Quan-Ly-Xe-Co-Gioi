import React from 'react';
import { clsx } from 'clsx';
import { TrendingUp, TrendingDown } from 'lucide-react';

export interface StatCardProps {
  label: string;
  value: string | number;
  subValue?: string;
  trend?: {
    value: string;
    isUp?: boolean;
    label?: string;
    type?: 'success' | 'danger' | 'neutral' | 'warning';
  };
  pillText?: string;
  pillVariant?: 'success' | 'danger' | 'neutral' | 'warning' | 'gray';
  icon?: React.ReactNode;
  iconBgColor?: string;
  iconColor?: string;
  onClick?: () => void;
  className?: string;
}

const resolveAccentBorder = (iconColor?: string, pillVariant?: StatCardProps['pillVariant'], isUp?: boolean, isDown?: boolean) => {
  const token = iconColor || '';
  if (token.includes('rose') || token.includes('red') || pillVariant === 'danger' || isDown) return 'border-rose-400 hover:border-rose-500';
  if (token.includes('amber') || token.includes('orange') || pillVariant === 'warning') return 'border-amber-400 hover:border-amber-500';
  if (token.includes('sky') || token.includes('blue') || token.includes('indigo')) return 'border-sky-400 hover:border-sky-500';
  if (token.includes('purple') || token.includes('violet')) return 'border-violet-400 hover:border-violet-500';
  if (token.includes('emerald') || token.includes('primary') || token.includes('teal') || pillVariant === 'success' || isUp) return 'border-emerald-500 hover:border-emerald-600';
  return 'border-slate-300 hover:border-slate-400';
};

export const StatCard: React.FC<StatCardProps> = ({
  label,
  value,
  subValue,
  trend,
  pillText,
  pillVariant,
  icon,
  iconBgColor,
  iconColor,
  onClick,
  className,
}) => {
  const displayPill = pillText || (trend ? trend.value : null);
  const isUp = trend?.isUp;
  const isDown = trend && trend.isUp === false;
  const accentBorder = resolveAccentBorder(iconColor, pillVariant, isUp, isDown);

  return (
    <div
      onClick={onClick}
      className={clsx(
        'stat-card h-full bg-white rounded-xl px-3 py-2.5 border border-b-[3px] shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm flex flex-col justify-between gap-1',
        accentBorder,
        onClick && 'cursor-pointer hover:border-emerald-600',
        className
      )}
    >
      <div className="flex items-start justify-between gap-1.5 min-h-[1.35em]">
        {displayPill ? (
          <span
            className={clsx(
              'inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold tracking-tight',
              pillVariant === 'success' || (trend && isUp && !pillVariant)
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
                : pillVariant === 'danger' || (trend && isDown && !pillVariant)
                ? 'bg-rose-50 text-rose-700 border border-rose-200/60'
                : pillVariant === 'warning'
                ? 'bg-amber-50 text-amber-700 border border-amber-200/60'
                : 'bg-slate-100 text-slate-600 border border-slate-200/60'
            )}
          >
            {trend && isUp !== undefined && (
              isUp ? <TrendingUp className="w-2.5 h-2.5 mr-1" /> : <TrendingDown className="w-2.5 h-2.5 mr-1" />
            )}
            {displayPill}
          </span>
        ) : (
          <span className="text-[11px] font-semibold text-slate-600 leading-snug line-clamp-2">{label}</span>
        )}

        {icon && (
          <div className={clsx('w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center shrink-0 border border-black/5', iconBgColor || 'bg-slate-50', iconColor || 'text-slate-500')}>
            {icon}
          </div>
        )}
      </div>

      <div>
        <div className="text-lg sm:text-xl font-extrabold text-slate-900 font-heading tabular-nums tracking-tight leading-tight">{value}</div>
        <div className="text-[10.5px] sm:text-[11px] text-slate-500 font-medium mt-0.5 line-clamp-1 leading-snug">
          {subValue || label}
        </div>
      </div>
    </div>
  );
};

