import { ARCHIVED_SAMPLE_UNIT_PREFIX, hasExplicitSampleLabel, isArchivedSampleUnit } from './organization-sample-archive';
import { employeeIsDriver } from './unit-personnel';
it.each(['[MẪU] Xí nghiệp thử', '[MẪU UC16] Trưởng cơ giới', 'Nguyễn Văn An Demo', 'Xí nghiệp mẫu', 'Dữ liệu mẫu', 'Khu vực Test TE'])('recognizes explicit sample label %s', label => {
  expect(hasExplicitSampleLabel(label)).toBe(true);
});
it.each(['Thái Cao Lưu', 'Nguyễn Thị Kim Thiện', 'Hồ Văn Mẫu', 'XN Chuối DP1', 'CGTC DP', 'Kế hoạch XN'])('does not classify a real identity or unit as a sample: %s', label => {
  expect(hasExplicitSampleLabel(label)).toBe(false);
});
it('keeps sample drivers including Vietnamese uppercase and combined driver roles', () => {
  for (const position of ['Tài xế', 'Tài xế (dữ liệu mẫu)', 'Đội trưởng tài xế', 'Lái xe tải']) expect(employeeIsDriver(position)).toBe(true);
  expect(employeeIsDriver('Đội trưởng')).toBe(false);
});
it('requires an explicit persisted archive marker instead of hiding records only by their names', () => {
  expect(isArchivedSampleUnit({ description: 'Đơn vị mẫu' })).toBe(false);
  expect(isArchivedSampleUnit({ description: ARCHIVED_SAMPLE_UNIT_PREFIX + 'Giữ lịch sử' })).toBe(true);
});
