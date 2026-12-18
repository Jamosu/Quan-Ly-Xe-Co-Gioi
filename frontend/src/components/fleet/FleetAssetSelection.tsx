import { X } from 'lucide-react';
import { SearchableSelect } from '../common/SearchableSelect';
import { ResponsiveTable } from '../data-display/ResponsiveTable';
import { TableActionCell } from '../data-display/TableActionCell';

type SelectableAsset = { key: string; code: string; name: string };

export function FleetAssetSelection<T extends SelectableAsset>({
  inputId, label, ariaLabel, placeholder, options, selected, disabled, max, describe, onChange,
}: {
  inputId: string;
  label: string;
  ariaLabel: string;
  placeholder: string;
  options: T[];
  selected: T[];
  disabled: boolean;
  max?: number;
  describe: (asset: T) => string;
  onChange: (keys: string[]) => void;
}) {
  const keys = selected.map(asset => asset.key);
  return <div>
    <label htmlFor={inputId} className="mb-1 block text-sm font-semibold">{label}</label>
    <SearchableSelect inputId={inputId} ariaLabel={ariaLabel} dropdownSearchLabel="Tìm theo mã hoặc tên xe"
      multiple selectionInTable ignoreDiacritics value={keys} onChange={onChange} disabled={disabled}
      options={options.map(asset => ({
        value: asset.key, label: `${asset.code} · ${asset.name}`, subLabel: describe(asset),
        disabled: max !== undefined && keys.length >= max && !keys.includes(asset.key),
      }))}
      placeholder={placeholder} clearable={keys.length > 0} emptyOptionLabel="Bỏ chọn tất cả">
    {!!selected.length && <div className="mt-2 overflow-hidden rounded-xl border border-slate-200">
      <ResponsiveTable aria-label="Xe/MMTB đã chọn" showColumnTabs={false} sortable={false} paginate={false}
        className="w-full text-left text-xs [&_th]:bg-emerald-50 [&_th]:px-3 [&_th]:py-2 [&_th]:text-center [&_td]:break-words [&_td]:px-3 [&_td]:py-2">
        <thead><tr><th scope="col">Mã Xe/MMTB</th><th scope="col">Tên Xe/MMTB</th><th scope="col">Tác vụ</th></tr></thead>
        <tbody>
          {selected.map(asset => <tr key={asset.key}>
            <td className="font-semibold">{asset.code}</td>
            <td>{asset.name}</td>
            <td><TableActionCell>
              <button type="button" aria-label={`Bỏ chọn ${asset.code}`} disabled={disabled}
                onClick={() => onChange(keys.filter(key => key !== asset.key))}
                className="rounded-lg text-rose-700 hover:bg-rose-50 disabled:opacity-50">
                <X size={16} aria-hidden="true" />
              </button>
            </TableActionCell></td>
          </tr>)}
        </tbody>
      </ResponsiveTable>
    </div>}
    </SearchableSelect>
  </div>;
}
