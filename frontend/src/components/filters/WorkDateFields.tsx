import type { WorkDateRange } from '../../utils/workDateRange';

export function WorkDateFields({ range, invalid = false, clearable = false, onChange }: {
  range: WorkDateRange; invalid?: boolean; clearable?: boolean; onChange: (key: keyof WorkDateRange, value: string) => void;
}) {
  return <div data-work-date-range className="grid min-w-0 grid-cols-2 gap-2 sm:mr-auto sm:max-w-xl sm:gap-4">
    {([['fromDate', 'Từ ngày'], ['toDate', 'Đến ngày']] as const).map(([key, label]) =>
      <label key={key} className="min-w-0 text-sm font-semibold sm:flex sm:items-center sm:gap-2.5">
        <span className="shrink-0">{label}</span>
        <input aria-label={label} type="date" aria-invalid={invalid} value={range[key]}
          className="mt-1 block h-10 min-w-0 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm font-normal focus-visible:outline-emerald-700 sm:mt-0"
          onChange={event => { if (event.target.value || clearable) onChange(key, event.target.value); }} />
      </label>)}
  </div>;
}
