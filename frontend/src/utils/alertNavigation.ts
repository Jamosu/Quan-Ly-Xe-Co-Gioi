import type { NavigateFunction } from 'react-router-dom';
import { apiClient } from '../api/client';
import type { AlertItem } from '../store/useAppStore';

export const ALERT_CATEGORY_LABELS: Record<string, string> = {
  SOS: 'Cứu hộ SOS',
  MAINTENANCE: 'Bảo dưỡng',
  EQUIPMENT: 'Thiết bị',
  DISPATCH: 'Điều xe',
  GPS: 'GPS',
  COMPLIANCE: 'Hạn thuê Xe/MMTB',
  SYSTEM: 'Hệ thống',
};

export const ALERT_PURPOSE_LABELS = {
  SOS: 'Cứu hộ SOS',
  MAINTENANCE: 'Bảo dưỡng',
  LOCATION: 'Vị trí làm việc',
  DIARY: 'Nhật ký',
  SCHEDULE: 'Chưa giao việc',
  EXPLANATION: 'Giải trình ngoại lệ',
  HANDOVER: 'Phân bổ & Bàn giao',
  BORROWING: 'Mượn & Trả xe',
  GPS: 'GPS & Hành trình',
  RENTAL: 'Hạn thuê Xe/MMTB',
  FUEL: 'Nhiên liệu',
  PURPOSE: 'Mục đích bàn giao',
  EQUIPMENT: 'Thiết bị',
  DISPATCH: 'Điều xe',
  SYSTEM: 'Hệ thống',
} as const;

export type AlertPurpose = keyof typeof ALERT_PURPOSE_LABELS;

export function alertPurpose(alert: AlertItem): AlertPurpose {
  if (alert.sourceType === 'WORK_LOCATION_PROPOSAL') return 'LOCATION';
  if (alert.sourceType === 'FLEET_UC21_NOTICE') return 'EXPLANATION';
  if (['FLEET_COMPLIANCE', 'FLEET_DIARY_REVIEW', 'FLEET_DIARY_REMINDER', 'FLEET_DIARY_PENDING'].includes(alert.sourceType || '') || alert.alertType === 'DIARY_OVERDUE') return 'DIARY';
  if (alert.sourceType === 'FLEET_UC19') {
    const evidence = alert.metadataJson?.evidence as { details?: { reportOverdue?: boolean; scheduleGap?: { active?: boolean } } } | undefined;
    if (alert.alertType === 'MISSING') return evidence?.details?.reportOverdue === false && evidence.details.scheduleGap?.active ? 'SCHEDULE' : 'DIARY';
    if (alert.alertType === 'PURPOSE' || alert.alertType === 'FUEL' || alert.alertType === 'GPS') return alert.alertType;
  }
  if (alert.sourceType === 'FLEET_ALLOCATION_NOTICE' || alert.alertType === 'ALLOCATION_WORKFLOW') return 'HANDOVER';
  if (alert.sourceType === 'FLEET_BORROWING_REMINDER') return 'BORROWING';
  if (alert.alertType === 'RENTAL_EXPIRED') return 'RENTAL';
  const category = alert.category;
  if (category === 'MAINTENANCE' || category === 'SOS' || category === 'GPS' || category === 'EQUIPMENT' || category === 'DISPATCH' || category === 'FUEL') return category;
  return 'SYSTEM';
}

export function workflowItemKey(item: AlertItem) {
  return [item.sourceType, item.id, item.occurredAt || item.createdAt].join(':');
}

export function requiresFollowUp(item: AlertItem) {
  if (item.status === 'RESOLVED' || item.status === 'DISMISSED') return false;
  if (item.sourceType === 'FLEET_ALLOCATION_NOTICE') return item.status === 'IN_PROGRESS';
  return !!item.overdueDiary || !!item.pendingDiary || ['FLEET_BORROWING_REMINDER', 'FLEET_DIARY_REVIEW',
    'FLEET_UC21_NOTICE', 'WORK_LOCATION_PROPOSAL', 'FLEET_COMPLIANCE'].includes(item.sourceType || '');
}

export function workflowActionLabel(item: AlertItem) {
  if (item.alertType === 'BORROWING_REVIEW') return 'Xem và duyệt';
  if (item.pendingDiary) return 'Nhập nhật ký';
  if (item.overdueDiary) return item.overdueDiary.canExplain ? 'Giải trình' : 'Xem vi phạm';
  if (item.sourceType === 'FLEET_DIARY_REVIEW') return 'Xem chờ duyệt';
  if (item.sourceType === 'WORK_LOCATION_PROPOSAL') return 'Xem đề xuất';
  if (item.sourceType === 'FLEET_ALLOCATION_NOTICE') return 'Xem bàn giao';
  if (item.sourceType === 'FLEET_BORROWING_REMINDER') return 'Xem phiếu';
  return 'Xem chi tiết';
}

export function groupAlertPurposes(alerts: AlertItem[]) {
  const groups = new Map<AlertPurpose, AlertItem[]>();
  for (const alert of alerts) {
    const purpose = alertPurpose(alert);
    const items = groups.get(purpose) ?? [];
    items.push(alert);
    groups.set(purpose, items);
  }
  return groups;
}

const severityRank: Record<AlertItem['severity'], number> = {
  CRITICAL: 0,
  WARNING: 1,
  INFO: 2,
};

export const compareOperationalAlerts = (a: AlertItem, b: AlertItem) => {
  const unread = Number(Boolean(a.isRead)) - Number(Boolean(b.isRead));
  if (unread) return unread;
  const sos = Number(b.category === 'SOS') - Number(a.category === 'SOS');
  if (sos) return sos;
  const severity = severityRank[a.severity] - severityRank[b.severity];
  if (severity) return severity;
  return new Date(b.occurredAt || b.createdAt).getTime() - new Date(a.occurredAt || a.createdAt).getTime();
};

const safeInternalUrl = (value?: string) => {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return undefined;
  try {
    const parsed = new URL(value, window.location.origin);
    return parsed.origin === window.location.origin ? `${parsed.pathname}${parsed.search}${parsed.hash}` : undefined;
  } catch {
    return undefined;
  }
};

export const resolveAlertTarget = (alert: AlertItem) => {
  if (alert.category === 'SOS' && alert.sourceId) return `/gps/realtime?sosId=${encodeURIComponent(String(alert.sourceId))}`;
  const target = safeInternalUrl(alert.targetUrl);
  if (alert.category === 'DISPATCH' && target && /^\/lenh-dieu-xe(?:\/|[?#]|$)/.test(target)) {
    const params = new URLSearchParams({ source: alert.alertType === 'SLA_DELAYED' ? 'internal' : 'production' });
    if (alert.vehicle?.code) params.set('equipmentCode', alert.vehicle.code);
    return `/bao-cao/danh-sach-lenh-dieu-xe?${params}`;
  }
  if (target && /^\/(?:thong-bao|canh-bao(?:\/chua-xu-ly)?)\/?(?:[?#]|$)/.test(target)) return undefined;
  return target;
};

export const navigateToAlert = async (
  alert: AlertItem,
  navigate: NavigateFunction,
  markRead: (id: string | number, readAt?: string | Date) => void,
  onRead?: (readAt?: string | Date) => void,
) => {
  if (!alert.isRead) {
    try {
      const response = await apiClient.patch(`/alerts/${alert.id}/read`);
      const payload = response.data?.data || response.data;
      markRead(alert.id, payload?.readAt);
      onRead?.(payload?.readAt);
    } catch {
      // Reading state must never block the operator from reaching the handling screen.
    }
  }
  const target = resolveAlertTarget(alert);
  if (target) navigate(target);
};
