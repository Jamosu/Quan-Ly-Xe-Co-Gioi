import { workLocationLabel } from '../../../../backend/src/common/utils/work-location-label';
import { useEffect, useState } from 'react';
import { SearchableSelect } from '../common/SearchableSelect';
import { apiErrorMessage } from '../../api/apiError';
import { matchingWorkLocations, WorkLocationChoice, WorkLocationInput, workLocationError, workLocationsApi } from '../../api/workLocationsApi';

export function WorkLocationField({ unitId, value, locationId, propose, autoPropose = false, onChange, disabled, readOnly, choices: supplied, loading: suppliedLoading, label = 'Vị trí làm việc' }: {
  unitId?: number; value: string; locationId?: string | null; propose?: boolean; disabled?: boolean; readOnly?: boolean;
  choices?: WorkLocationChoice[]; loading?: boolean; label?: string; autoPropose?: boolean;
  onChange: (value: string, ref: WorkLocationInput) => void;
}) {
  const [loaded, setLoaded] = useState<{ unitId: number; choices: WorkLocationChoice[] }>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (supplied || !unitId || readOnly) return;
    const controller = new AbortController(); setError('');
    workLocationsApi.locations(unitId, controller.signal).then(choices => { if (!controller.signal.aborted) setLoaded({ unitId, choices }); })
      .catch(failure => { if (!controller.signal.aborted) setError(apiErrorMessage(failure)); });
    return () => controller.abort();
  }, [unitId, supplied, readOnly]);
  if (readOnly) return <input aria-label={label} value={value} readOnly />;
  const choices = supplied || (loaded?.unitId === unitId ? loaded.choices : []);
  const ready = supplied ? !suppliedLoading : !!unitId && loaded?.unitId === unitId;
  const matches = matchingWorkLocations(value, choices);
  const isNew = ready && !!value.trim() && !matches.length && !locationId;
  const problem = workLocationError({ workLocation: value, workLocationId: locationId, proposeWorkLocation: propose || autoPropose && isNew }, choices, ready);
  const options = choices.map(row => ({ value: row.id, label: workLocationLabel(row), subLabel: row.farmName, title: row.code ? `${row.code} · ${row.name}` : row.name }));
  const selectedId = locationId || (matches.length === 1 ? matches[0].id : value);
  if (value && !options.some(option => option.value === selectedId)) options.unshift({ value: selectedId, label: value, subLabel: '', title: value });
  return <div className={`min-w-0 space-y-1 ${problem || error ? 'rounded-lg bg-rose-50 ring-1 ring-inset ring-rose-300' : ''}`} data-location-invalid={!!problem || !!error}>
    <SearchableSelect appearance="form" ariaLabel={label} allowCustomInput emptyValue="" heightClass="min-h-11" disabled={disabled || (!supplied && !unitId)}
      placeholder={ready ? 'Chọn khu vực, lô/thửa hoặc nhập vị trí' : 'Đang tải vị trí…'} value={selectedId} options={options}
      onChange={selection => { const row = choices.find(item => item.id === selection); onChange(row ? workLocationLabel(row) : selection, { workLocationId: row?.id, proposeWorkLocation: autoPropose ? undefined : false }); }} />
    {isNew && !autoPropose && <label className="flex min-h-8 cursor-pointer items-start gap-2 text-xs font-medium text-emerald-800">
      <input type="checkbox" className="mt-0.5 shrink-0" checked={!!propose} disabled={disabled} aria-label={`Đề xuất thêm mới: ${value}`}
        onChange={event => onChange(value, { workLocationId: undefined, proposeWorkLocation: event.target.checked })} />Đề xuất thêm mới vị trí này (chờ duyệt)
    </label>}
    {(problem || error) && <span role="status" className="block text-xs text-rose-700">{problem || error}</span>}
    {(propose || autoPropose && isNew) && !problem && <span className="block text-xs text-amber-800">Vị trí mới sẽ được gửi đề xuất khi lưu công việc.</span>}
  </div>;
}
