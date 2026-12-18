import type { ComponentProps, ReactNode } from 'react';
import { ChevronDown, RotateCcw } from 'lucide-react';
import { Button } from '../common/Button';
import { SearchableSelect, type SelectOption } from '../common/SearchableSelect';
import { ListToolbar } from '../filters/ListToolbar';
import { WorkDateFields } from '../filters/WorkDateFields';

const workFilterLabel = 'grid min-w-0 gap-1.5 text-xs font-semibold text-slate-700';
const input = 'block h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base font-normal text-slate-900 placeholder:text-slate-400 focus-visible:outline-emerald-700 sm:text-sm';
const selectField = 'h-10 w-full rounded-xl border border-slate-200 bg-white pl-3 pr-8 text-base font-normal text-slate-900 sm:text-sm';

export function WorkFilterText({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className={workFilterLabel}>{label}
    <input type="search" className={input} placeholder={`Nhập ${label.toLowerCase()}...`} value={value} maxLength={191} onChange={event => onChange(event.target.value)} />
  </label>;
}

export function WorkFilterStatus({ value, options, onChange }: { value: string; options: Record<string, string>; onChange: (value: string) => void }) {
  return <WorkFilterSelect label="Trạng thái" value={value} options={Object.entries(options).map(([id, label]) => ({ value: id, label }))}
    onChange={onChange} allowCustomInput={false} />;
}

export function WorkFilterSelect({ label, ariaLabel = label, value, options, onChange, allowCustomInput = true }: {
  label: string; ariaLabel?: string; value: string; options: SelectOption[]; onChange: (value: string) => void; allowCustomInput?: boolean;
}) {
  const choices = allowCustomInput && value && !options.some(option => option.value === value) ? [{ value, label: value }, ...options] : options;
  return <label className={workFilterLabel}>{label}
    <span className="relative flex min-w-0">
      <SearchableSelect ariaLabel={ariaLabel} appearance="form" className={selectField} value={value} onChange={text => onChange(text.slice(0, 191))} options={choices}
        emptyValue="" emptyOptionLabel="Tất cả" placeholder="Tất cả" allowCustomInput={allowCustomInput} />
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" aria-hidden="true" />
    </span>
  </label>;
}

export function WorkListToolbar({ dates, fields, search, actions, onReset }: {
  dates: ComponentProps<typeof WorkDateFields>;
  fields: ReactNode;
  search?: ReactNode;
  actions?: ReactNode;
  onReset?: () => void;
}) {
  return <ListToolbar className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xs sm:p-4"
    search={search}
    defaultExpanded={dates.invalid}
    filters={<section aria-label="Tìm kiếm và bộ lọc" className="col-span-full grid min-w-0 grid-cols-2 items-end gap-3 lg:grid-cols-4">
      <WorkDateFields {...dates} stackedLabels />{fields}
    </section>}>
    {(actions || onReset) && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
      {onReset && <Button type="button" variant="ghost" size="sm" className="h-10" icon={<RotateCcw className="size-4" aria-hidden="true" />} onClick={onReset}>Đặt lại bộ lọc</Button>}
      {actions && <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">{actions}</div>}
    </div>}
  </ListToolbar>;
}
