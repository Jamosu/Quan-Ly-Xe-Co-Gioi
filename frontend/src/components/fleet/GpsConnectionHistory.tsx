import { useEffect, useState } from 'react';
import { gpsApi } from '../../api/gpsApi';
import { apiErrorMessage } from '../../api/apiError';
export function GpsConnectionHistory({ vehicleId }: { vehicleId: number }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof gpsApi.connectionHistory>> | null>(null), [error, setError] = useState('');
  useEffect(() => { let active = true; setRows(null); setError(''); gpsApi.connectionHistory(vehicleId).then(result => { if (active) setRows(result); }).catch(e => { if (active) setError(apiErrorMessage(e)); }); return () => { active = false; }; }, [vehicleId]);
  return <section className="space-y-2"><h3 className="font-semibold">Lịch sử ghép / đổi IMEI</h3>{error ? <p role="alert" className="text-red-700">{error}</p> : rows === null ? <p role="status">Đang tải lịch sử…</p> : rows.length ? <ol className="space-y-2">{rows.map(row => <li key={row.id} className="break-words rounded-xl border p-3"><p>{new Date(row.at).toLocaleString('vi-VN')} · {row.actor}</p><p>{row.previousImei || 'Chưa ghép'} → {row.imei || 'Gỡ kết nối'}</p><p className="text-slate-500">{row.reason}</p></li>)}</ol> : <p>Chưa có lịch sử ghép thiết bị. Không suy đoán IMEI cho các ngày trước đây.</p>}</section>;
}
