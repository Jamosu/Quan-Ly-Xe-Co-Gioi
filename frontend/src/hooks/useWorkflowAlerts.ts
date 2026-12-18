import { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../api/client';
import { AlertItem, useAppStore } from '../store/useAppStore';
import { canUseScreen, usePermissions } from '../store/usePermissions';

const itemKey = (alert: AlertItem) => `${alert.sourceType}:${alert.id}`;

export function useWorkflowAlerts() {
  const user = useAppStore(state => state.currentUser);
  const complex = useAppStore(state => state.selectedKLH);
  const scope = useAppStore(state => `${state.selectedKLH}:${state.selectedRegion}:${state.selectedManagementUnit}`);
  const access = usePermissions(state => state.access);
  const permissionUserId = usePermissions(state => state.userId);
  const ready = !!access && permissionUserId === String(user?.id);
  const borrowing = ready && canUseScreen('borrowing');
  const allocation = ready && canUseScreen('allocation') && canUseScreen('menuAllocationHistory');
  const compliance = ready && canUseScreen('diaryCompliance');
  const explanations = ready && access.groupCode === 'A04' && canUseScreen('exceptionExplanations', 'edit');
  const review = ready && ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(user?.role || '') &&
    canUseScreen('dailyReports') && (canUseScreen('dailyReports', 'confirm') || canUseScreen('dailyReports', 'cancel'));
  const key = JSON.stringify([user?.id, scope, borrowing, allocation, compliance, explanations, review]);
  const [state, setState] = useState<{ key: string; items: AlertItem[]; errors: string[] }>();
  const active = state?.key === key ? state : undefined;

  useEffect(() => {
    const sources = [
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
      const results = await Promise.allSettled(sources.map(([, path]) => apiClient.get(path, { params, signal: request.signal })));
      if (request.signal.aborted) return;
      const items: AlertItem[] = results.flatMap(result => result.status === 'fulfilled' ? (result.value.data?.data || result.value.data)?.items || [] : []);
      const errors = sources.flatMap(([name], index) => results[index].status === 'rejected' ? [name] : []);
      setState(previous => {
        const seen = new Set(previous?.key === key ? previous.items.filter(item => item.isRead).map(itemKey) : []);
        return { key, errors, items: items.map(item => ({ ...item, isRead: item.isRead || seen.has(itemKey(item)) })) };
      });
    };
    void load();
    const timer = window.setInterval(load, 60_000);
    window.addEventListener('thaco_alerts_refresh', load);
    window.addEventListener('thaco_refresh_current_page', load);
    return () => {
      controller?.abort(); window.clearInterval(timer);
      window.removeEventListener('thaco_alerts_refresh', load);
      window.removeEventListener('thaco_refresh_current_page', load);
    };
  }, [key, borrowing, allocation, compliance, explanations, review, complex]);

  const markSeen = useCallback(async (alert: AlertItem) => {
    const path = alert.sourceType === 'FLEET_COMPLIANCE' ? 'fleet-insights' : alert.sourceType === 'FLEET_UC21_NOTICE' ? 'exception-explanations' : '';
    if (path) await apiClient.patch(`/${path}/reminders/${alert.id}/read`);
    setState(previous => previous?.key === key ? {
      ...previous, items: previous.items.map(item => itemKey(item) === itemKey(alert) ? { ...item, isRead: true } : item),
    } : previous);
  }, [key]);

  return { items: active?.items ?? [], errors: active?.errors ?? [], loading: !active, markSeen, compliance, explanations };
}
