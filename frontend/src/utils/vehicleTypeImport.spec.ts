import { expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { previewTypeImport, TYPE_IMPORT_HEADERS, vehicleTypeTemplate } from './vehicleTypeImport';

const groups: any[] = [{ code: 'THIET_BI_PHU_TRO', name: 'Gắn/kéo', status: 'HOAT_DONG' }, { code: 'TAI_SAN_KHAC', name: 'Khác', status: 'HOAT_DONG' }];
const types: any[] = [{ id: 7, code: 'DAN_CAY', name: 'Dàn cày', active: true, assetGroup: 'THIET_BI_PHU_TRO', implementCategory: 'DAN_CAY', updatedAt: '2026-11-05T01:00:00.000Z' }];
const book = (rows: unknown[][]) => { const value = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(value, XLSX.utils.aoa_to_sheet([TYPE_IMPORT_HEADERS, ...rows]), 'Danh mục loại'); return value; };

it('creates a shared template and imports through a same-group reference without deleting blank fields', () => {
  expect(vehicleTypeTemplate(types, groups).SheetNames).toEqual(['Danh mục loại','Hướng dẫn','Nhóm','Loại tham chiếu']);
  const rows = previewTypeImport(book([['DAN_MOI','Dàn mới','THIET_BI_PHU_TRO','DAN_CAY','',''],['DAN_CAY','Tên mới','THIET_BI_PHU_TRO','','','TAM_DUNG']]), types, groups);
  expect(rows.map(row => row.error)).toEqual(['','']);
  expect(rows[0]).not.toHaveProperty('description'); expect(rows[0]).not.toHaveProperty('active');
  expect(rows[1]).toMatchObject({ expectedUpdatedAt: types[0].updatedAt, active: false });
});
it('blocks duplicate/reference-only codes, unconfigured types, and moving existing groups from import', () => {
  const rows = previewTypeImport(book([['NEW','Dàn','THIET_BI_PHU_TRO','DAN_CAY'],['NEW','Dàn','THIET_BI_PHU_TRO','DAN_CAY'],['KM_TH_01','Tổng hợp','THIET_BI_PHU_TRO','DAN_CAY'],['OTHER','Không rõ','THIET_BI_PHU_TRO',''],['DAN_CAY','Dàn','TAI_SAN_KHAC','DAN_CAY']]), types, groups);
  expect(rows.map(row => !!row.error)).toEqual([false,true,true,true,true]);
  expect(() => previewTypeImport(XLSX.utils.book_new(), types, groups)).toThrow('file mẫu');
});
it('retains physical Excel row numbers and raw invalid status for feedback', () => {
  const rows = previewTypeImport(book([[], ['NEW', '', 'THIET_BI_PHU_TRO', 'DAN_CAY', '', 'sai']]), types, groups);
  expect(rows[0].row).toBe(3);
  expect(Object.keys(rows[0].fieldErrors!).sort()).toEqual(['active', 'name']);
  expect(rows[0].originalValues?.active).toBe('sai');
  expect(rows[0].fieldErrors?.assetGroup).toBeUndefined();
});
