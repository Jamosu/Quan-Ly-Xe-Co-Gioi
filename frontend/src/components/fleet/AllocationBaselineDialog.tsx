import { useState } from 'react';
import { allocationWorkflowApi, type AllocationBaselineCandidate, type AllocationDiaryReviewRow } from '../../api/allocationWorkflowApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';

const assetKey = (asset: AllocationBaselineCandidate) => `${asset.assetType}:${asset.id}`;

export function AllocationBaselineDialog({ complex }: { complex: string }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<AllocationDiaryReviewRow[]>([]);
  const [selected, setSelected] = useState(new Set<string>());
  const [search, setSearch] = useState('');
  const [unit, setUnit] = useState('');
  const [state, setState] = useState<AllocationDiaryReviewRow['state'] | 'ALL'>('ISSUABLE');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const units = [...new Map(rows.map(row => [row.managementUnitId, row.unitName])).entries()];
  const displayed = rows.filter(asset => (!unit || String(asset.managementUnitId) === unit) && (state === 'ALL' || asset.state === state) && `${asset.code} ${asset.name} ${asset.unitName ?? ''}`.toLocaleLowerCase('vi-VN').includes(search.trim().toLocaleLowerCase('vi-VN')));

  const show = async () => {
    setOpen(true); setBusy(true); setNotice(''); setError(''); setSearch(''); setUnit(''); setState('ISSUABLE'); setRows([]); setSelected(new Set());
    try { setRows(await allocationWorkflowApi.diaryAllocationReview(complex)); }
    catch (error) { setError(apiErrorMessage(error)); }
    finally { setBusy(false); }
  };

  const issue = async () => {
    setBusy(true); setError(''); setNotice('');
    try {
      const records = await allocationWorkflowApi.issueBaselines(rows.filter(asset => selected.has(assetKey(asset))));
      setSelected(new Set());
      setNotice(`Đã có biên bản làm căn cứ cho ${records.length} hồ sơ đã chọn.`);
      window.dispatchEvent(new Event('operational-data-updated'));
      setRows(await allocationWorkflowApi.diaryAllocationReview(complex));
    } catch (error) { setError(apiErrorMessage(error)); }
    finally { setBusy(false); }
  };

  return <>
    <Button size="sm" variant="outline" onClick={() => void show()}>Cấp biên bản mặc định</Button>
    <Modal isOpen={open} onClose={() => { if (!busy) setOpen(false); }} title="Cấp biên bản mặc định" size="xl"
      footer={<div className="flex justify-end gap-2">
        <Button disabled={busy} variant="outline" onClick={() => setOpen(false)}>Đóng</Button>
        <Button disabled={busy || !selected.size} onClick={() => void issue()}>Cấp cho {selected.size} hồ sơ</Button>
      </div>}>
      <p className="text-sm text-slate-700">Dùng đơn vị hiện tại làm căn cứ tạm. Tối đa 100 hồ sơ/lượt.</p>
      <input aria-label="Tìm xe cần cấp biên bản mặc định" value={search} onChange={event => setSearch(event.target.value)}
        className="my-2 w-full rounded-lg border px-3 py-2" placeholder="Tìm mã xe, tên xe hoặc đơn vị…" />
      <div className="mb-2 grid gap-2 sm:grid-cols-2">
        <select aria-label="Xí nghiệp đối soát" value={unit} onChange={event => setUnit(event.target.value)} className="min-h-11 min-w-0 rounded-lg border bg-white p-2 text-sm">
          <option value="">Tất cả xí nghiệp</option>
          {units.map(([id, name]) => <option key={id} value={id}>{name || id}</option>)}
        </select>
        <select aria-label="Kết quả đối soát" value={state} onChange={event => setState(event.target.value as typeof state)} className="min-h-11 rounded-lg border bg-white p-2 text-sm">
          <option value="ISSUABLE">Có thể cấp mặc định</option><option value="READY">Đã có căn cứ</option><option value="REVIEW">Cần đối chiếu</option><option value="ALL">Tất cả hồ sơ</option>
        </select>
      </div>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}
      {busy && <p role="status" className="text-sm text-slate-600">Đang xử lý…</p>}
      {!busy && !displayed.length && !error && <p className="text-sm text-slate-600">Không có hồ sơ phù hợp.</p>}
      {!!displayed.length && <div className="max-h-80 overflow-auto divide-y rounded-lg border" aria-label="Hồ sơ thiếu biên bản">
        {displayed.map(asset => {
          const key = assetKey(asset);
          return <div key={key} className="flex items-center gap-2 p-2 text-sm">
            {asset.state === 'ISSUABLE' && <input type="checkbox" aria-label={`Chọn ${asset.code}`} checked={selected.has(key)} disabled={busy || selected.size >= 100 && !selected.has(key)}
              onChange={event => setSelected(previous => {
                const next = new Set(previous);
                if (event.target.checked) next.add(key); else next.delete(key);
                return next;
              })} />}
            <div><strong>{asset.code}</strong> · {asset.name}<small className="block text-slate-600">{asset.complexCode} · {asset.unitName} · {{ ISSUABLE: 'Có thể cấp mặc định', READY: 'Đã có căn cứ', REVIEW: 'Cần đối chiếu' }[asset.state]}</small>
              {asset.loans.map(loan => <small key={loan.code} className="block text-slate-600">{loan.code} · {loan.toUnitName} đang mượn</small>)}
              {!!asset.pending.length && <details className="mt-1 text-amber-800"><summary>{asset.pending.length} nhật ký trước ngày cấp cần xử lý</summary>{asset.pending.map(row => <p key={`${row.kind}:${row.id}`}>{row.date} · {row.kind === 'WORK' ? 'Nhật ký' : 'Tình trạng xe'} #{row.id}</p>)}</details>}</div>
          </div>;
        })}
      </div>}
    </Modal>
  </>;
}
