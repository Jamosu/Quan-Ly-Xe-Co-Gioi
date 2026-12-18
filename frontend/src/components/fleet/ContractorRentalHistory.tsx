import React, { useEffect, useState } from 'react';
import { apiClient } from '../../api/client';

interface RentalEvent {
  id: number; action: string; createdAt: string; assetCode?: string;
  actor: { fullName: string };
  rental?: { rentalContractNumber?: string; rentalContractor?: string; rentalStartDate?: string; rentalEndDate?: string };
}
const actions: Record<string, string> = { RENTAL_CREATE: 'Tạo hồ sơ thuê', RENTAL_UPDATE: 'Cập nhật thông tin thuê', RENTAL_RENEW: 'Gia hạn thuê', RENTAL_PAUSE: 'Tạm dừng thuê' };

export const ContractorRentalHistory: React.FC<{ name: string; initiallyOpen?: boolean }> = ({ name, initiallyOpen = true }) => {
  const [events, setEvents] = useState<RentalEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    setEvents([]); setError(''); setLoading(!!name.trim());
    if (!name.trim()) return;
    let active = true;
    const timer = window.setTimeout(() => {
      apiClient.get('/vehicles/rental-contractors/history', { params: { name } }).then(response => {
        if (active) setEvents(response.data?.data ?? response.data);
      }).catch(() => { if (active) setError('Không tải được lịch sử thuê của đơn vị cho thuê xe.'); })
        .finally(() => { if (active) setLoading(false); });
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [name]);
  if (!name.trim()) return null;
  return <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs" open={initiallyOpen}>
    <summary className="cursor-pointer font-semibold text-emerald-800">Hoạt động thuê gần nhất · {name}</summary>
    {loading ? <p className="mt-2">Đang tải lịch sử…</p> : error ? <p role="alert" className="mt-2 text-rose-700">{error}</p> : !events.length ? <p className="mt-2 text-slate-500">Chưa có hoạt động thuê được ghi nhận trong phạm vi được phép xem.</p> : <ul className="mt-2 space-y-2">{events.map(event => {
      const values = event.rental;
      return <li key={event.id} className="border-t border-slate-200 pt-2">
        <p className="font-semibold">{actions[event.action] || event.action} · {event.assetCode}</p>
        <p>HĐ: {values?.rentalContractNumber || 'Chưa bổ sung'} · {values?.rentalStartDate || '—'} → {values?.rentalEndDate || '—'}</p>
        <p className="text-slate-500">{new Date(event.createdAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} · {event.actor.fullName}</p>
      </li>;
    })}</ul>}
  </details>;
};
