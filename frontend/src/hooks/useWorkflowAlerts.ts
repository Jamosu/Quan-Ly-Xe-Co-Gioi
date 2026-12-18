import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../api/client';
import { AlertItem, useAppStore } from '../store/useAppStore';
import { notificationAccess, usePermissions } from '../store/usePermissions';
import { dailyReportsApi } from '../api/dailyReportsApi';
import { reportToday } from '../utils/dailyReportForm';
import { workflowItemKey as itemKey } from '../utils/alertNavigation';

const reminderDelay = 15 * 60_000;
const receiptKey = (key: string) => 'fleet.seen.' + key;
function readReceipts(key: string): Set<string> {
  try { return new Set(JSON.parse(sessionStorage.getItem(receiptKey(key)) || '[]')); }
  catch { return new Set(); }
}

// Only hide explicitly marked training records. Ordinary alerts may mention a sample or a test.
function isOperationalNotice(item: AlertItem) {
  return ![item.title, item.message, item.unit, item.vehicle?.code, item.overdueDiary?.unitName]
    .some(text => /\[(?:mẫu|demo|mock(?:up)?)(?:\s+uc\d+)?\]|^DEMO[-_]/iu.test(String(text || '').normalize('NFC').trim()));
}

export function useWorkflowAlerts() {
  const user = useAppStore(state => state.currentUser);
  const complex = useAppStore(state => state.selectedKLH);
  const scope = useAppStore(state => `${state.selectedKLH}:${state.selectedRegion}:${state.selectedManagementUnit}`);
  const access = usePermissions(state => state.access);
  const { borrowing, allocation, compliance, explanations, pendingDiary, review, locations, workflow } = notificationAccess();
  const key = JSON.stringify([user?.id, access?.groupId, access?.groupCode, scope, borrowing, allocation, compliance, explanations, review, locations, pendingDiary]);
  const [state, setState] = useState<{ key: string; items: AlertItem[]; errors: string[] }>();
  const active = state?.key === key ? state : undefined;
  const [deferred, setDeferred] = useState(new Map<string, number>());
  useEffect(() => setDeferred(new Map()), [key]);
  useEffect(() => {
    if (!deferred.size) return;
    const next = Math.min(...deferred.values());
    const timer = window.setTimeout(() => {
      setDeferred(previous => new Map([...previous].filter(([, until]) => until > Date.now())));
    }, Math.max(0, next - Date.now()));
    return () => window.clearTimeout(timer);
  }, [deferred]);
  const defer = useCallback((items: AlertItem[]) => {
    setDeferred(previous => {
      const now = Date.now();
      const next = new Map([...previous].filter(([, until]) => until > now));
      items.forEach(item => next.set(itemKey(item), now + reminderDelay));
      return next;
    });
  }, []);

  useEffect(() => {
    const sources = [
      ...(locations ? [['Vị trí chờ duyệt', '/work-location-proposals/notifications']] : []),
      ...(borrowing ? [['Mượn–trả', '/fleet-borrowings/reminders']] : []),
      ...(allocation ? [['Bàn giao', '/allocation-workflow/notifications']] : []),
      ...(compliance ? [['Nhắc nhật ký', '/fleet-insights/reminders']] : []),
      ...(explanations ? [['Giải trình', '/exception-explanations/reminders']] : []),
      ...(review ? [['Nhật ký chờ duyệt', '/daily-reports/pending-review']] : []),
    ];
    let controller: AbortController | undefined;
    const load = async () => {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      const params = { complexCode: complex === 'ALL' ? undefined : complex };
      const today = reportToday();
      const [results, pending] = await Promise.all([
        Promise.allSettled(sources.map(([, path]) => apiClient.get(path, { params, signal: request.signal }))),
        pendingDiary ? dailyReportsApi.scheduledBatch({
          fromDate: `${today.slice(0, 4)}-01-01`, toDate: today, includeUnfinished: '1', page: 1, limit: 1,
        }, request.signal).then(result => ({ total: result.total })).catch(() => ({ total: 0, error: true })) : null,
      ]);
      if (request.signal.aborted) return;
      const items: AlertItem[] = results.flatMap(result => result.status === 'fulfilled' ? (result.value.data?.data || result.value.data)?.items || [] : []);
      if (pending && pending.total > 0) items.push({
        id: `pending-diary:${user?.id}:${scope}`, sourceType: 'FLEET_DIARY_PENDING', severity: 'CRITICAL',
        title: 'Nhật ký còn thiếu', message: `${pending.total} dòng đang chờ nhập hoàn thành`,
        targetUrl: '/nhap-bao-cao-ngay/nhap-hang-loat', pendingDiary: { count: pending.total }, createdAt: today,
      });
      const errors = sources.flatMap(([name], index) => results[index].status === 'rejected' ? [name] : []);
      if (pending && 'error' in pending) errors.push('Nhật ký còn thiếu');
      setState(previous => {
        const seen = readReceipts(key);
        if (previous?.key === key) previous.items.filter(item => item.isRead).forEach(item => seen.add(itemKey(item)));
        return { key, errors, items: Array.from(new Map(items.filter(isOperationalNotice).map(item => [itemKey(item), item])).values()).map(item => ({ ...item, isRead: item.isRead || seen.has(itemKey(item)) })) };
      });
    };
    void load();
    const timer = window.setInterval(load, 60_000);
    if (sources.length || pendingDiary) window.addEventListener('focus', load);
    if (pendingDiary) window.addEventListener('operational-data-updated', load);
    window.addEventListener('thaco_alerts_refresh', load);
    window.addEventListener('thaco_refresh_current_page', load);
    return () => {
      controller?.abort(); window.clearInterval(timer);
      window.removeEventListener('focus', load);
      window.removeEventListener('operational-data-updated', load);
      window.removeEventListener('thaco_alerts_refresh', load);
      window.removeEventListener('thaco_refresh_current_page', load);
    };
  }, [key, borrowing, allocation, compliance, explanations, review, locations, complex, pendingDiary, scope, user?.id]);

  const saveReceipt = useCallback(async (alert: AlertItem) => {
    const path = alert.sourceType === 'FLEET_COMPLIANCE' ? 'fleet-insights' : alert.sourceType === 'FLEET_UC21_NOTICE' ? 'exception-explanations' : '';
    if (alert.sourceType === 'WORK_LOCATION_PROPOSAL') await apiClient.put(`/work-location-proposals/notifications/${alert.id}/read`);
    if (path) await apiClient.patch(`/${path}/reminders/${alert.id}/read`);
  }, []);

  const markItemsSeen = useCallback(async (items: AlertItem[]) => {
    const pending = items.filter(item => !item.isRead);
    const saved = new Set<string>();
    const local: AlertItem[] = [], remote: AlertItem[] = [];
    for (const item of pending) {
      const serverReceipt = ['FLEET_COMPLIANCE', 'FLEET_UC21_NOTICE', 'WORK_LOCATION_PROPOSAL'].includes(item.sourceType || '');
      (serverReceipt ? remote : local).push(item);
    }
    if (local.length) {
      const receipts = readReceipts(key);
      local.forEach(item => { receipts.add(itemKey(item)); saved.add(itemKey(item)); });
      try { sessionStorage.setItem(receiptKey(key), JSON.stringify([...receipts].slice(-500))); }
      catch { /* Retain the in-memory receipt when storage is unavailable. */ }
    }
    for (let i = 0; i < remote.length; i += 4) {
      await Promise.allSettled(remote.slice(i, i + 4).map(async item => {
        await saveReceipt(item);
        saved.add(itemKey(item));
      }));
    }
    setState(previous => previous?.key === key ? {
      ...previous, items: previous.items.map(item => saved.has(itemKey(item)) ? { ...item, isRead: true } : item),
    } : previous);
    if (saved.size !== pending.length) throw new Error('Chưa lưu được tất cả lượt xem.');
  }, [key, saveReceipt]);

  const markSeen = (item: AlertItem) => {
    defer([item]);
    return markItemsSeen([item]);
  };
  const markAllSeen = () => {
    const items = active?.items || [];
    defer(items);
    return markItemsSeen(items);
  };
  const isDeferred = (item: AlertItem) => (deferred.get(itemKey(item)) || 0) > Date.now();

  return { key, workflow, items: active?.items ?? [], errors: active?.errors ?? [], loading: !active, markSeen, markAllSeen, defer, isDeferred, compliance, explanations };
}
