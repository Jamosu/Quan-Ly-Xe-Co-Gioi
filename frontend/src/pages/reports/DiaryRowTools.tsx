import { Unlock, PenSquare } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { DailyEntry } from '../../api/dailyReportsApi';
import { useAppStore } from '../../store/useAppStore';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { DAILY_DIARY_WORKFLOW } from '../../utils/dailyReportForm';

export function canCorrectDiary(row: DailyEntry, role?: string, group?: string) {
  return row.reportKind !== 'ACTIVITY' && ['SUBMITTED_ON_TIME', 'REVISION_REQUESTED'].includes(row.status) &&
    (role === 'SUPER_ADMIN' && !row.valuesJson.reviewedOnce || role === 'FARM_MANAGER' && group === 'A04') && canUseScreen('dailyReports', 'edit');
}

export function canReopenDiary(row: DailyEntry, role?: string, group?: string) {
  return row.reportKind !== 'ACTIVITY' && row.status === 'ACCEPTED' && canOpenDiaryBook(role, group);
}

export function canOpenDiaryBook(role?: string, group?: string) {
  return (role === 'SUPER_ADMIN' || role === 'FARM_MANAGER' && (group === 'A03' || group === 'A04')) &&
    canUseScreen('dailyReports', 'view') && canUseScreen('reportWindows', 'create');
}

export function diaryListParams(search?: string) {
  const params = new URLSearchParams(search);
  for (const key of ['ids', 'all', 'reopenSort', 'action', 'assignmentId', 'reportId', 'edit', 'editId', 'view']) params.delete(key);
  return params;
}

export function reopenDiaryPath(ids: number[] | 'filtered', search?: string, sortDirection?: 'asc' | 'desc') {
  const params = diaryListParams(search);
  if (ids === 'filtered') {
    params.set('all', '1');
    if (sortDirection) params.set('reopenSort', sortDirection);
  } else params.set('ids', ids.join(','));
  return '/nhap-bao-cao-ngay/mo-so?' + params;
}

export const diaryRecordPath = (id: number, mode: 'edit' | 'reopen', search?: string) => {
  if (mode === 'reopen') return reopenDiaryPath([id], search);
  const params = new URLSearchParams(search);
  for (const key of ['assignmentId', 'edit', 'editId']) params.delete(key);
  params.set('reportId', String(id));
  params.set('action', mode);
  return '/nhap-bao-cao-ngay?' + params;
};

export function diaryRowLinks(row: DailyEntry, role?: string, group?: string, search?: string, allowEdit = true) {
  if (row.reportKind === 'ACTIVITY' || role === 'DRIVER') return null;
  const draft = (row.status === 'DRAFT' || group === 'A05' && row.status === 'REVISION_REQUESTED' || group !== 'A05' && DAILY_DIARY_WORKFLOW.staffDirectCompletion && row.status !== 'ACCEPTED') && ['SUPER_ADMIN', 'DISPATCHER', 'FARM_MANAGER'].includes(role || '') &&
    (!row.valuesJson.reviewedOnce || role === 'FARM_MANAGER' && group === 'A04') && canUseScreen('dailyReports', 'edit');
  const draftQuery = new URLSearchParams(search);
  if (row.assignmentId) {
    draftQuery.set('view', 'assignments'); draftQuery.set('reportId', String(row.id)); draftQuery.set('edit', '1');
  } else draftQuery.set('editId', String(row.id));
  const actions = [
    { key: 'edit', label: 'Chỉnh sửa nhật ký', visible: allowEdit && (canCorrectDiary(row, role, group) || draft), Icon: PenSquare },
    { key: 'reopen', label: 'Mở sổ nhật ký', visible: canReopenDiary(row, role, group), Icon: Unlock },
  ] as const;
  return <>{actions.filter(action => action.visible).map(({ key, label, Icon }) =>
    <Link key={key} to={key === 'edit' && draft ? '/nhap-bao-cao-ngay?' + draftQuery : diaryRecordPath(row.id, key, search)}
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
