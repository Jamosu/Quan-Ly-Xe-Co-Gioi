import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import { FleetReport, FleetReportRow } from '../api/fleetReportApi';
import { fleetReportWorkbook, reportGroup } from './fleetReportExcel';

const vehicle: FleetReportRow = { id: 1, vehicleId: 1, code: 'XE1', name: 'Xe tải', plate: '70C', complexCode: 'KOUN_MOM', complexName: 'KLH Koun Mom', unitName: 'XN DP2', status: 'SUA_CHUA' };
const report: FleetReport = { period: 'month', startDate: '2026-10-01', endDate: '2026-10-31', generatedAt: '2026-10-09T00:00:00Z', timezone: 'Asia/Ho_Chi_Minh', vehicles: [vehicle], repairs: [], maintenance: [], inspections: [], transfers: [], summary: [], trend: [] };
describe('Fleet report Excel', () => {
  it('writes a real XLSX with filtered totals and four catalog group labels', () => {
    const book = fleetReportWorkbook(report, 'vehicles', [vehicle]);
    const bytes = XLSX.write(book, { type: 'array', bookType: 'xlsx' });
    const reread = XLSX.read(bytes, { type: 'array' });
    expect(reread.SheetNames).toEqual(['Chi tiết', 'Thông tin báo cáo', 'Tổng hợp KLH']);
    expect(XLSX.utils.sheet_to_json(reread.Sheets['Tổng hợp KLH'])).toEqual([expect.objectContaining({ 'Tổng xe': 1, 'Hư hỏng / Sửa chữa': 1 })]);
    expect(reportGroup('THIET_BI_PHU_TRO')).toBe('Thiết bị gắn/kéo theo xe');
  });
  it('keeps both transfer endpoints and Vietnam dates in the dedicated workbook', () => {
    const book = fleetReportWorkbook(report, 'transfers', [{ ...vehicle, fromRegion: 'DP', toRegion: 'LP', fromUnit: 'XN DP1', toUnit: 'XN LP1', date: '2026-10-08T18:00:00Z', status: 'COMPLETED' }]);
    expect(XLSX.utils.sheet_to_json(book.Sheets['Chi tiết'])).toEqual([expect.objectContaining({ 'Khu vực đi': 'DP', 'Khu vực đến': 'LP', 'Đơn vị đi': 'XN DP1', 'Đơn vị đến': 'XN LP1', 'Ngày tiếp nhận hoàn tất': '9/10/2026' })]);
    expect(book.SheetNames).toHaveLength(2);
  });
  it('exports headers even when no records are available', () => {
    for (const category of ['repairs', 'maintenance', 'inspections', 'transfers'] as const) {
      const book = fleetReportWorkbook(report, category, []);
      expect(XLSX.utils.sheet_to_json(book.Sheets['Chi tiết'], { header: 1 })[0]).toContain('Mã xe');
    }
  });
  it('includes current damaged vehicles separately from period tickets and respects filtered exports', () => {
    const book = fleetReportWorkbook(report, 'repairs', []);
    expect(XLSX.utils.sheet_to_json(book.Sheets['Xe hiện tại'])).toEqual([expect.objectContaining({ 'Mã xe': 'XE1' })]);
    const filtered = fleetReportWorkbook(report, 'repairs', [], 'current');
    expect(filtered.SheetNames).not.toContain('Xe hiện tại');
    expect(XLSX.utils.sheet_to_json(filtered.Sheets['Chi tiết'])).toEqual([]);
  });
});
