import { useEffect, useState } from 'react';
import { workExceptionsApi, WorkException } from '../../api/workExceptionsApi';
import { apiErrorMessage } from '../../api/apiError';
import { canUseScreen } from '../../store/usePermissions';
import { ExplanationSourceLink } from './ExplanationSourceLink';

export function FuelExplanationLinks({ assetKey, month, managementUnitId }: { assetKey: string; month: string; managementUnitId?: number }) {
  const [rows, setRows] = useState<WorkException[]>([]), [error, setError] = useState(''), [loading, setLoading] = useState(true);
  const allowed = canUseScreen('exceptionExplanations');
  useEffect(() => {
    if (!allowed) return;
    let active = true; setLoading(true); setError(''); setRows([]);
    (async () => {
      const items: WorkException[] = [];
      let page = 1, total = 1;
      while (active && items.length < total) {
        const result = await workExceptionsApi.list({ assetKey, month, managementUnitId, kind: 'FUEL', limit: 100, page });
        items.push(...result.items); total = result.total; page++;
        if (!result.items.length) break;
      }
      if (active) setRows(items);
    })().catch(e => { if (active) setError(apiErrorMessage(e)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [assetKey, month, managementUnitId, allowed]);
  if (!allowed) return null;
  return <section className="space-y-2"><h3 className="font-semibold">Giải trình ngoại lệ UC21</h3>{loading ? <p role="status" className="text-sm">Đang tìm ngoại lệ nguồn…</p> : error ? <p role="alert" className="text-sm text-red-700">{error}</p> : rows.length ? rows.map(row => <div key={row.id} className="flex flex-wrap items-center gap-2 text-sm"><span>{row.unitName} · Ngoại lệ #{row.id}</span><ExplanationSourceLink source="UC19" sourceId={row.id} /></div>) : <p className="text-sm text-slate-600">Chưa có ngoại lệ nguồn được ghi nhận cho xe và tháng này.</p>}</section>;
}
