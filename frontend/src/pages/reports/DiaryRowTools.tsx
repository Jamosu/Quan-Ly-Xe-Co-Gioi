import { Unlock, PenSquare } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { DailyEntry } from '../../api/dailyReportsApi';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';

export function canCorrectDiary(row: DailyEntry, role?: string, group?: string) {
  return row.reportKind !== 'ACTIVITY' && ['SUBMITTED_ON_TIME', 'REVISION_REQUESTED'].includes(row.status) &&
    (role === 'SUPER_ADMIN' && !row.valuesJson.reviewedOnce || role === 'FARM_MANAGER' && group === 'A04') && canUseScreen('dailyReports', 'edit');
}

export function canReopenDiary(row: DailyEntry, role?: string, group?: string) {
  return row.reportKind !== 'ACTIVITY' && row.status === 'ACCEPTED' &&
    (role === 'SUPER_ADMIN' || role === 'FARM_MANAGER' && group === 'A03') && canUseScreen('reportWindows', 'create');
}

export const diaryRecordPath = (id: number, mode?: 'edit' | 'reopen') =>
  '/nhap-bao-cao-ngay/nhat-ky/' + id + (mode ? '?mode=' + mode : '');

export function diaryRowLinks(row: DailyEntry, role?: string, group?: string, search?: string) {
  if (row.reportKind === 'ACTIVITY' || role === 'DRIVER') return null;
  const draft = row.status === 'DRAFT' && ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(role || '') &&
    canUseScreen('dailyReports', 'edit') && (!row.assignmentId || row.valuesJson.entryMode === 'ON_BEHALF');
  const draftQuery = new URLSearchParams(search);
  if (row.assignmentId) {
    draftQuery.set('view', 'assignments'); draftQuery.set('reportId', String(row.id)); draftQuery.set('edit', '1');
  } else draftQuery.set('editId', String(row.id));
  const actions = [
    { key: 'edit', label: 'Chỉnh sửa nhật ký', visible: canCorrectDiary(row, role, group) || draft, Icon: PenSquare },
    { key: 'reopen', label: 'Mở sổ nhật ký', visible: canReopenDiary(row, role, group), Icon: Unlock },
  ] as const;
  return <>{actions.filter(action => action.visible).map(({ key, label, Icon }) =>
    <Link key={key} to={key === 'edit' && draft ? '/nhap-bao-cao-ngay?' + draftQuery : diaryRecordPath(row.id, key)} state={search === undefined ? undefined : { dailyListSearch: search }}
      onClick={event => event.stopPropagation()} aria-label={label} title={label}
      className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100">
      <Icon size={16} aria-hidden="true" />
    </Link>
  )}</>;
}


export function DiaryRowTools({ row, search }: { row: DailyEntry; search?: string }) {
  const role = useAppStore(state => state.currentUser?.role);
  const group = usePermissions(state => state.access?.groupCode);
  return diaryRowLinks(row, role, group, search);
}
