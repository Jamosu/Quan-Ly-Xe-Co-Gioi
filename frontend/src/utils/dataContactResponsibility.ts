import { DataContact } from '../api/fleetOperationsApi';
export function contactsForDay(contacts: DataContact[], unitId: number, date: string, source = 'XN') {
  const start = +new Date(`${date}T00:00:00+07:00`), end = start + 86400000;
  const relevant = contacts.filter(row => row.managementUnitId === unitId && (row.sourceCode || 'XN') === source);
  const boundaries = new Set([start, ...relevant.flatMap(row => [row.effectiveFrom, row.effectiveTo, row.revokedAt].filter(Boolean).map(value => +new Date(value!)).filter(value => value > start && value < end))]);
  const result = new Map<number, DataContact>();
  for (const at of boundaries) {
    const active = relevant.filter(row => +new Date(row.effectiveFrom) <= at && (!row.effectiveTo || +new Date(row.effectiveTo) > at) && (!row.revokedAt || +new Date(row.revokedAt) > at));
    const delegated = new Set(active.filter(row => row.contactRole === 'DELEGATE').map(row => row.delegatesContactId));
    for (const row of active) if (!delegated.has(row.id) && (row.contactRole !== 'DELEGATE' || active.some(parent => parent.id === row.delegatesContactId))) result.set(row.id, row);
  }
  return [...result.values()];
}

export const sourceNames: Record<string, string> = { XN: 'Nhật ký cơ giới', GNVC: 'GNVC', COMPANY_CAR: 'Xe công vụ' };
export const contactRoleNames: Record<string, string> = { PRIMARY: 'Chính', BACKUP: 'Dự phòng', DELEGATE: 'Ủy quyền tạm thời' };
