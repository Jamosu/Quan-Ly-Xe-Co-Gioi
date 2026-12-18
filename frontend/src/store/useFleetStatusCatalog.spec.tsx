import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { defaultVehicleStatusNames, useFleetStatusCatalog, vehicleStatusName } from './useFleetStatusCatalog';
import { mergeFleetAssets, withFleetStatusNames } from '../utils/fleetAssets';
import { fleetOperatingLabels, matchesFleetMetric, summarizeFleet } from '../utils/fleetSummary';
import { fleetAssetWorkbook } from '../utils/fleetAssetExcel';
import { reportStatus } from '../utils/fleetReportExcel';
import { FleetSummaryCards } from '../components/fleet/FleetSummaryCards';
import type { VehicleProfile } from '../types';

const base = { id: 'V1', internalCode: 'XE-01', brandModel: 'Máy kéo', plateNumber: '', vehicleCategory: 'Máy kéo', status: 'idle' } as VehicleProfile;
afterEach(() => { cleanup(); useFleetStatusCatalog.getState().setItems([]); });
it('renames every matching vehicle and report without changing codes, counts or filter results even when names collide', () => {
 const vehicles = [base, { ...base, id: 'V2', internalCode: 'XE-02' }, { ...base, id: 'V3', internalCode: 'XE-03', status: 'active' as const, dailyWorkUntil: new Date(Date.now() + 3600000).toISOString() }];
 const original = structuredClone(vehicles);
 const rows = mergeFleetAssets(vehicles, [], []);
 const summary = summarizeFleet(rows);
 useFleetStatusCatalog.getState().setItems([{ code: 'CHO_PHAN_CONG', name: 'Tên chung' }, { code: 'HOAT_DONG', name: 'Tên chung' }]);
 const renamed = withFleetStatusNames(rows);
 expect(renamed.map(row => row.status)).toEqual(['Tên chung', 'Tên chung', 'Tên chung']);
 expect(renamed.filter(row => matchesFleetMetric(row, 'idle')).map(row => row.code)).toEqual(['XE-01', 'XE-02']);
 expect(renamed.filter(row => matchesFleetMetric(row, 'active')).map(row => row.code)).toEqual(['XE-03']);
 expect(summarizeFleet(renamed)).toEqual(summary);
 expect(vehicles).toEqual(original);
 expect(reportStatus({ status: 'CHO_PHAN_CONG' } as any)).toBe('Tên chung');
 const book = fleetAssetWorkbook(rows, code => code);
 expect(XLSX.utils.sheet_to_json<any>(book.Sheets[book.SheetNames[0]]).map(row => row['TRẠNG THÁI'])).toEqual(['Tên chung', 'Tên chung', 'Tên chung']);
});
it('updates an already mounted summary and keeps defaults only for missing canonical names', () => {
 render(<FleetSummaryCards summary={summarizeFleet(mergeFleetAssets([{ ...base, status: 'repair' }], [], []))} loading={false} selected="ALL" onSelect={() => {}} />);
 act(() => useFleetStatusCatalog.getState().setItems([{ code: 'SUA_CHUA', name: 'Chờ khắc phục' }, { code: 'CUSTOM', name: 'Không phải mã xe' }, { code: 'TAM_DUNG', name: '  ' }]));
 expect(screen.getByRole('button', { name: 'Chờ khắc phục 1' })).toBeVisible();
 expect(fleetOperatingLabels.REPAIR).toBe('Chờ khắc phục');
 expect(vehicleStatusName('TAM_DUNG')).toBe(defaultVehicleStatusNames.TAM_DUNG);
 expect(vehicleStatusName('CUSTOM')).toBe('CUSTOM');
});

it('preserves the separate retirement label on vehicles and implements when paused is renamed', () => {
 const rows = mergeFleetAssets([{ ...base, isLiquidated: true }], [{ id: 1, code: 'NC-1', name: 'Nông cụ', category: 'DAN_CAY', status: 'IN_DEPOT', assignedUnitCode: 'Loại biên', unit: 'KOUN_MOM' } as any], []);
 useFleetStatusCatalog.getState().setItems([{ code: 'TAM_DUNG', name: 'Chờ hoạt động lại' }]);
 expect(withFleetStatusNames(rows).map(row => row.status)).toEqual(['Đã loại biên / Thanh lý', 'Đã loại biên / Thanh lý']);
 expect(rows.filter(row => matchesFleetMetric(row, 'idle'))).toHaveLength(0);
 expect(rows.filter(row => matchesFleetMetric(row, 'active'))).toHaveLength(0);
 const book = fleetAssetWorkbook(rows, code => code);
 expect(XLSX.utils.sheet_to_json<any>(book.Sheets[book.SheetNames[0]]).map(row => row['TRẠNG THÁI'])).toEqual(['Đã loại biên / Thanh lý', 'Đã loại biên / Thanh lý']);
});
