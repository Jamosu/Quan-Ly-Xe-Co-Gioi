import { useState } from 'react';
import { fleetOperationsApi } from '../../api/fleetOperationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../common/Button';
import { DataTable } from '../data-display/DataTable';
import { reportToday } from '../../utils/dailyReportForm';

type Source = Awaited<ReturnType<typeof fleetOperationsApi.sources>>[number];
export function FleetSourceSuggestions({ allowedKeys, onChoose, request }: { allowedKeys?: string[]; onChoose?: (key: string) => void; request?: { id: number; startAt: string; endAt: string; vehicleType: { name: string } } }) {
  const [rows, setRows] = useState<Source[] | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(false);
  const end = reportToday();
  const start = `${end.slice(0, 7)}-01`;
  const load = async () => { setLoading(true); setError(''); try { setRows(await fleetOperationsApi.sources(request ? { requestId: request.id } : { from: start, to: end })); } catch (e) { setError(apiErrorMessage(e)); } finally { setLoading(false); } };
  return <section className="space-y-2 rounded-xl border bg-slate-50 p-3"><Button type="button" variant="outline" disabled={loading} onClick={() => void load()}>Gợi ý nguồn theo BC02 / BC03</Button>{request && <p className="text-sm text-slate-700">{request.vehicleType.name} · Cần xe {request.startAt.slice(0, 10)} – {request.endAt.slice(0, 10)} · Kỳ số liệu {start} – {end}</p>}<p className="text-sm text-slate-600">Ưu tiên xe chưa phân bổ hoặc đã xác nhận rảnh. Kiểm tra lịch trước khi quyết định.</p>{error && <p role="alert" className="text-red-700">{error}</p>}{rows && <DataTable data={rows.filter(row => !allowedKeys || allowedKeys.includes(row.assetKey))} columns={[{ key: 'code', title: 'Mã xe' }, { key: 'name', title: 'Tên xe' }, { key: 'reason', title: 'Căn cứ gợi ý' }, { key: 'hours', title: 'Giờ đã duyệt', render: row => row.hours ?? '—' }, { key: 'productivity', title: 'Năng suất đã duyệt', render: row => row.productivity?.length ? row.productivity.map(item => `${item.jobName}: ${item.actual?.toLocaleString('vi-VN', { maximumFractionDigits: 3 }) ?? '—'} ${item.outputUnit}/giờ · ĐM ${item.norm ?? '—'}`).join('; ') : '—' }, { key: 'holds', title: 'Phân công còn giữ lịch', render: row => row.holds?.join(', ') || '—' }, { key: 'action', title: 'Thao tác', render: row => onChoose && <Button type="button" size="sm" variant="outline" onClick={() => onChoose(row.assetKey)}>Chọn nguồn này</Button> }]} pageSize={5} showExport={false} useGlobalFilters={false} />}</section>;
}
