import type { WorkDateRange } from '../../utils/workDateRange';

export function WorkDateFields({ range, invalid = false, clearable = false, stackedLabels = false, onChange }: {
  range: WorkDateRange; invalid?: boolean; clearable?: boolean; stackedLabels?: boolean; onChange: (key: keyof WorkDateRange, value: string) => void;
}) {
  return <div data-work-date-range className={stackedLabels ? 'contents' : 'grid min-w-0 grid-cols-2 gap-3 sm:mr-auto sm:max-w-xl sm:gap-4'}>
    {([['fromDate', 'Từ ngày'], ['toDate', 'Đến ngày']] as const).map(([key, label]) =>
      <label key={key} className={stackedLabels ? 'grid min-w-0 gap-1.5 text-xs font-semibold text-slate-700' : 'min-w-0 text-sm font-semibold sm:flex sm:items-center sm:gap-2.5'}>
        <span className="shrink-0">{label}</span>
        <input aria-label={label} type="date" aria-invalid={invalid} value={range[key]}
          className={`block h-10 min-w-0 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-normal text-slate-900 focus-visible:outline-emerald-700 ${stackedLabels ? '' : 'mt-1 sm:mt-0'}`}
          onChange={event => { if (event.target.value || clearable) onChange(key, event.target.value); }} />
      </label>)}
  </div>;
}
