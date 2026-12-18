import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { apiClient } from '../../api/client';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';

type Unit = { id: number | string; code: string; name: string; regionId: string | null; regionName: string; locked: boolean; granted: boolean };
type Scope = {
  person: { fullName: string } | null;
  account: { id: number; username: string } | null;
  units: Unit[];
  unlinked?: Unit[];
  selectedIds: number[];
  message: string;
};

export function UnitRegionScope({ unitId, editable = false }: { unitId: number; editable?: boolean }) {
  const route = `/permission-groups/units/${unitId}/region-scope`;
  const [scope, setScope] = useState<Scope>();
  const [selected, setSelected] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    apiClient.get<{ data: Scope }>(route, { signal: controller.signal })
      .then(({ data }) => { setScope(data.data); setSelected(data.data.selectedIds); })
      .catch(failure => { if (!controller.signal.aborted) setError(apiErrorMessage(failure)); });
    return () => controller.abort();
  }, [route]);

  const dirty = !!scope && (selected.length !== scope.selectedIds.length || selected.some(id => !scope.selectedIds.includes(id)));
  const save = async () => {
    if (!editable || !scope?.account || !dirty || saving) return;
    setSaving(true);
    setSaved(false);
    setError('');
    try {
      await apiClient.patch(route, { accountId: scope.account.id, expectedUnitIds: scope.selectedIds, managementUnitIds: selected });
      const { data } = await apiClient.get<{ data: Scope }>(route);
      setScope(data.data);
      setSelected(data.data.selectedIds);
      setSaved(true);
    } catch (failure) {
      setError(apiErrorMessage(failure));
    } finally {
      setSaving(false);
    }
  };
  const regions = new Map<string | null, Unit[]>();
  const visibleUnits = !scope ? [] : editable
    ? [...scope.units, ...(scope.unlinked ?? [])]
    : scope.units.filter(unit => unit.granted || typeof unit.id === 'number' && scope.selectedIds.includes(unit.id));
  for (const unit of visibleUnits) {
    if (!regions.has(unit.regionId)) regions.set(unit.regionId, []);
    regions.get(unit.regionId)!.push(unit);
  }
  const check = (ids: number[], checked: boolean) => {
    setSaved(false);
    setSelected(previous => checked ? [...new Set([...previous, ...ids])] : previous.filter(id => !ids.includes(id)));
  };

  return <section aria-label="Phạm vi dữ liệu người phụ trách" className="mt-4 space-y-3 rounded-xl border border-slate-200 p-3">
    <h3 className="font-semibold text-slate-900">Phạm vi dữ liệu theo Cơ cấu công ty</h3>
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    {!scope && !error && <p role="status" className="text-sm text-slate-500">Đang tải phạm vi…</p>}
    {scope?.person && <p className="break-words text-sm">{scope.person.fullName}{scope.account && <> · {scope.account.username}</>}</p>}
    {scope?.message && <p className="text-sm text-slate-600">{scope.message}</p>}
    {scope?.account && <>
      <div className="max-h-72 space-y-1 overflow-y-auto">
        {[...regions.entries()].sort(([, a], [, b]) => a[0].regionName.localeCompare(b[0].regionName, 'vi')).map(([regionId, units]) => {
          const ids = units.flatMap(unit => !unit.locked && typeof unit.id === 'number' ? [unit.id] : []);
          const name = units[0].regionName;
          return <div key={regionId ?? ''} className="rounded-lg border border-slate-200 p-2">
            <div className="flex items-start gap-2 px-1 py-1">
              {editable && <input type="checkbox" aria-label={`Chọn xí nghiệp trong ${name}`}
                className="mt-2.5 h-4 w-4 shrink-0 accent-emerald-700"
                checked={ids.length ? ids.every(id => selected.includes(id)) : units.every(unit => unit.granted)}
                ref={input => { if (input) input.indeterminate = ids.some(id => selected.includes(id)) && !ids.every(id => selected.includes(id)); }}
                disabled={saving || !ids.length} onChange={event => check(ids, event.target.checked)} />}
              <details open={!editable} className="group min-w-0 flex-1">
                <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1 text-sm font-semibold text-emerald-900 [&::-webkit-details-marker]:hidden">
                  <ChevronRight size={15} className="shrink-0 group-open:rotate-90" />
                  <span className="break-words">{name}</span>
                </summary>
                <ul className="ml-2 border-l border-dashed border-slate-300 pl-3">
                  {units.sort((a, b) => a.name.localeCompare(b.name, 'vi')).map(unit => <li key={unit.id}>
                    <div className="flex min-h-10 items-center gap-2 py-1 text-sm">
                      {editable && <input type="checkbox" className="h-4 w-4 shrink-0 accent-emerald-700" aria-label={`${unit.name} ${unit.code}`}
                        checked={typeof unit.id !== 'number' || unit.locked ? unit.granted : selected.includes(unit.id)} disabled={unit.locked || saving}
                        onChange={event => typeof unit.id === 'number' && check([unit.id], event.target.checked)} />}
                      <span className="min-w-0 break-words">{unit.name}<span className="block text-xs text-slate-500">{unit.code}{typeof unit.id === 'string' && ' · Chưa liên kết đơn vị quản lý'}</span></span>
                    </div>
                  </li>)}
                </ul>
              </details>
            </div>
          </div>;
        })}
        {!regions.size && <p className="text-sm text-slate-600">{editable ? 'Chưa có xí nghiệp phù hợp trong KLH.' : 'Chưa có phạm vi xí nghiệp được cấp.'}</p>}
      </div>
      {editable && <div className="flex flex-wrap items-center justify-end gap-2">
        {saved && <p role="status" className="text-sm text-emerald-700">Đã lưu phạm vi dữ liệu.</p>}
        <Button type="button" size="sm" disabled={saving || !dirty} onClick={() => void save()}>
          {saving ? 'Đang lưu…' : 'Lưu phạm vi dữ liệu'}
        </Button>
      </div>}
    </>}
  </section>;
}
