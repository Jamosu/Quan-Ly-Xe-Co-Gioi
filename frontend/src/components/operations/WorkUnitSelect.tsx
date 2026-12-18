import { SelectText } from '../common/SelectText';

type Job = { metadataJson?: { targetUnit?: string } | null };

export function WorkUnitSelect({ jobs, value, onChange, label, disabled, required, className = 'w-full', compact = false }: {
  jobs: Job[]; value: string; onChange: (value: string) => void; label: string; disabled?: boolean; required?: boolean; className?: string; compact?: boolean;
}) {
  const units = [...new Set([...jobs.map(job => job.metadataJson?.targetUnit?.trim() || ''), value].filter(Boolean))];
  return <SelectText aria-label={label} className={className} value={value} onChange={onChange} disabled={disabled} required={required} menuMinWidth={compact ? 144 : undefined}>
    <option value="">{compact ? 'Bỏ trống' : 'Chọn đơn vị tính'}</option>
    {units.map(unit => <option key={unit} value={unit}>{unit}</option>)}
  </SelectText>;
}
