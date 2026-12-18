export const ARCHIVED_SAMPLE_EMPLOYEE_STATUS = 'LUU_TRU_MAU';
export const ARCHIVED_SAMPLE_UNIT_PREFIX = '[LƯU TRỮ MẪU] ';
export const ARCHIVED_SAMPLE_ACCOUNT_PREFIX = '[LƯU TRỮ TÀI KHOẢN MẪU]';

export const visibleAccount = { OR: [
  { isActive: true }, { notes: null }, { NOT: { notes: { startsWith: ARCHIVED_SAMPLE_ACCOUNT_PREFIX } } },
] };

export function hasExplicitSampleLabel(value?: string | null): boolean {
  const text = (value || '').normalize('NFC').trim();
  return /\[(?:mẫu|mau|demo|test|qa)[^\]]*\]|\b(?:demo|test|qa)\b|dữ liệu mẫu|(?:xí nghiệp|đơn vị|đội|tổ|tài xế)\s+(?:[^\s]+\s+){0,2}mẫu/iu.test(text);
}

export function isArchivedSampleUnit(unit: { description?: string | null }): boolean {
  return (unit.description || '').startsWith(ARCHIVED_SAMPLE_UNIT_PREFIX);
}
