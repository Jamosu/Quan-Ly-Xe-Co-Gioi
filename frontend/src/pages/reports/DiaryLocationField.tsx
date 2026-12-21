import { useMemo } from 'react';
import { workLocationLabel } from '../../../../backend/src/common/utils/work-location-label';
import type { DailyContext } from '../../api/dailyReportsApi';
import { SearchableSelect } from '../../components/common/SearchableSelect';

type DiaryLocation = { workLocation: string; workLocationId: string };

export function DiaryLocationField({ label, value, locationId, choices, recent, disabled, cell, onChange }: {
  label: string; value: string; locationId?: string; choices?: DailyContext['workLocationChoices'];
  recent?: DailyContext['workLocations']; disabled?: boolean; cell?: boolean; onChange: (location: DiaryLocation) => void;
}) {
  const options = useMemo(() => {
    const catalog = (choices || []).filter(place => !place.id.startsWith('PROPOSAL:')).map(place => ({
      value: place.id, label: workLocationLabel(place), searchText: place.name,
      subLabel: [place.farmName, place.code].filter(Boolean).join(' · '),
    }));
    const labels = new Set(catalog.map(place => place.label));
    return [...catalog, ...(recent || []).filter(place => !labels.has(place.name))
      .map(place => ({ value: place.name, label: place.name, subLabel: place.address || '' }))];
  }, [choices, recent]);
  const selected = locationId && choices?.find(place => place.id === locationId && workLocationLabel(place) === value);
  return <SearchableSelect ariaLabel={label} appearance={cell ? 'cell' : 'default'} allowCustomInput ignoreDiacritics
    heightClass={cell ? 'h-7' : 'h-11'} disabled={disabled} emptyValue="" placeholder={cell ? '' : 'Chọn lô/thửa hoặc nhập vị trí'}
    options={options} value={selected ? selected.id : value} onChange={selection => {
      const place = choices?.find(item => item.id === selection);
      onChange({ workLocation: place ? workLocationLabel(place) : selection, workLocationId: place?.id || '' });
    }} />;
}
