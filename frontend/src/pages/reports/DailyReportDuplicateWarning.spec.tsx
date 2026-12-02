import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { DailyReportDuplicateWarning } from './DailyReportDuplicateWarning';
import { dailyReportsApi } from '../../api/dailyReportsApi';
import { newDailyForm } from '../../utils/dailyReportForm';

vi.mock('../../api/dailyReportsApi', () => ({ dailyReportsApi: { duplicates: vi.fn() } }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const row = () => ({ ...newDailyForm('2026-11', '63'), reportDate: '2026-11-07', assetKey: 'VEHICLE:31', operatorName: 'Nguyễn Văn A' });
it('warns about matching date/person/asset in unsaved rows while allowing different jobs', () => {
  vi.mocked(dailyReportsApi.duplicates).mockResolvedValue([]);
  render(<DailyReportDuplicateWarning rows={[{ ...row(), jobId: 'job-1' }, { ...row(), jobId: 'job-2', operatorName: '  Nguyễn  Văn A  '.normalize('NFD') }]} />);
  expect(screen.getByText(/Dòng 1:.*trùng dòng 2/)).toBeVisible();
  expect(screen.getByText(/Dòng 2:.*trùng dòng 1/)).toBeVisible();
});
it('checks existing reports and excludes the same report when editing', async () => {
  vi.mocked(dailyReportsApi.duplicates).mockResolvedValue([{ id: 7, reportDate: '2026-11-07', assetKey: 'VEHICLE:31', operatorName: 'NGUYỄN VĂN A', jobName: 'Việc khác' }]);
  const view = render(<DailyReportDuplicateWarning rows={[row()]} />);
  expect(await screen.findByText(/đã có 1 báo cáo cùng ngày/)).toBeVisible();
  expect(dailyReportsApi.duplicates).toHaveBeenCalledWith('2026-11-07', 63, expect.anything());
  view.rerender(<DailyReportDuplicateWarning rows={[row()]} excludeId={7} />);
  await waitFor(() => expect(screen.queryByText(/đã có 1 báo cáo cùng ngày/)).toBeNull());
});
it('does not warn for a different date, person, asset or unit and does not manufacture duplicates', async () => {
  vi.mocked(dailyReportsApi.duplicates).mockResolvedValue([]);
  render(<DailyReportDuplicateWarning rows={[row(), { ...row(), assetKey: 'IMPLEMENT:31' }, { ...row(), reportDate: '2026-11-06' }, { ...row(), operatorName: 'Người khác' }, { ...row(), managementUnitId: '64' }]} />);
  await waitFor(() => expect(dailyReportsApi.duplicates).toHaveBeenCalled());
  expect(screen.queryByText('Cảnh báo kiểm tra trùng báo cáo')).toBeNull();
});
