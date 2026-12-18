import { SelectText } from '../common/SelectText';
export const DEFAULT_PAGE_SIZE = 30;
export const PAGE_SIZE_OPTIONS = [1, 5, 10, 15, 30, 50, 100, 200] as const;

export function PageSizeSelect({ value, onChange, disabled = false }: { value: number; onChange: (value: number) => void; disabled?: boolean }) {
  return <label className="inline-flex max-w-full items-center gap-2 text-xs text-slate-600">Số dòng/trang
    <SelectText aria-label="Số dòng/trang" value={value} disabled={disabled} onChange={value => onChange(Number(value))} className="w-20 rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-semibold text-slate-700">
      {PAGE_SIZE_OPTIONS.map(size => <option key={size} value={size}>{size}</option>)}
    </SelectText>
  </label>;
}
