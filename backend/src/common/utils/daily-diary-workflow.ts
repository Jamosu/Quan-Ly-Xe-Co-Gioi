// Current rollout: staff enter and complete diaries; retain the driver/review workflow for a later phase.
export const DAILY_DIARY_WORKFLOW = { driverEntry: false, staffDirectCompletion: true };
export const diaryEntryDraftOnly = (groupCode?: string) => groupCode === 'A05';
export const dailyReopenLimit = 200;
export const requiredDiaryMeasures = ['actualOutput', 'idleHours', 'receivedFuel'] as const;
export const legacyExcelNotesLabel = 'Upload ngoài hệ thống';
export function hasLegacyExcelNotes(values: Record<string, unknown>) {
  return values.notesEnteredByUser !== 1 && typeof values.notes === 'string' &&
    (values.notes === legacyExcelNotesLabel || values.notes.startsWith(legacyExcelNotesLabel + '\n'));
}
export function diaryUserNotes(values: Record<string, unknown>): string {
  const original = typeof values.notes === 'string' ? values.notes : '';
  if (values.notesEnteredByUser === 1) return original;
  const note = hasLegacyExcelNotes(values) ? original.slice(legacyExcelNotesLabel.length).trimStart() : original;
  if (values.entryMode !== 'ON_BEHALF' || typeof values.proxyEnteredByName !== 'string' || !values.proxyEnteredByName.trim()) return note;
  const prefix = `${values.proxyEnteredByName} Nhập Hộ.`;
  return note === prefix || note.startsWith(prefix + ' ') || note.startsWith(prefix + '\n')
    ? note.slice(prefix.length).trimStart()
    : note;
}
export function completeDiaryMeterPair(start: string | number | null | undefined, end: string | number | null | undefined) {
  return (start == null || start === '') === (end == null || end === '');
}
export function diaryStatusLabel(status: string) {
  return status === 'ACCEPTED' ? 'Hoàn thành' : 'Chờ nhập nhật ký';
}
export function savedDiaryStatus(submit?: boolean): 'DRAFT' | 'SUBMITTED_ON_TIME' | 'ACCEPTED' {
  return submit ? DAILY_DIARY_WORKFLOW.staffDirectCompletion ? 'ACCEPTED' : 'SUBMITTED_ON_TIME' : 'DRAFT';
}
export function matchesDiaryRequestStatus(status: string, submit?: boolean) {
  return status === savedDiaryStatus(submit) || DAILY_DIARY_WORKFLOW.staffDirectCompletion && submit && status === 'SUBMITTED_ON_TIME';
}
