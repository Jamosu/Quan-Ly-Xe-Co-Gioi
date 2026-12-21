import { EquipmentUsageMode, VehicleCategory } from '@prisma/client';
import {
  compatibleCategories,
  deduplicateImplements,
  ExcelImplementRow,
  inferUsageMode,
  initialImplementStatus,
} from './import-implements-from-excel';

const row = (code: string, name: string): ExcelImplementRow => ({
  code,
  name,
  subType: 'Thiết bị cơ giới',
  unit: 'Ban Cơ Giới',
  condition: '',
  notes: '',
  brand: '',
  model: '',
  origin: '',
  year: null,
  specs: '',
  serial: '',
  fuelQuota: null,
  purchaseCondition: '',
});

describe('workbook implement classification', () => {
  it('maps new implements to the fleet lifecycle and prioritizes liquidation', () => {
    const machine = row('TB-01', 'Bơm nước');
    expect(initialImplementStatus(machine, false)).toBe('CHO_PHAN_CONG');
    expect(initialImplementStatus({ ...machine, condition: 'Hư hỏng'.normalize('NFD') }, false)).toBe('SUA_CHUA');
    expect(initialImplementStatus({ ...machine, notes: 'XSC' }, true)).toBe('TAM_DUNG');
  });
  it('maps construction attachments to the correct vehicle type', () => {
    const input = row('CHT-CNA-001', 'Bộ bánh xích gắn máy ủi');
    const mode = inferUsageMode(input);
    expect(mode).toBe(EquipmentUsageMode.ATTACHABLE);
    expect(compatibleCategories(input, mode)).toEqual([VehicleCategory.MAY_UI]);
  });

  it('keeps standalone machinery out of attachment selectors', () => {
    const input = row('TB-001', 'Máy nổ diesel cố định');
    const mode = inferUsageMode(input);
    expect(mode).toBe(EquipmentUsageMode.STANDALONE);
    expect(compatibleCategories(input, mode)).toEqual([]);
  });

  it('blocks unknown equipment until configured', () => {
    const input = row('TB-UNKNOWN', 'Cụm phụ trợ chưa xác định');
    expect(inferUsageMode(input)).toBe(EquipmentUsageMode.UNCLASSIFIED);
  });

  it('merges identical duplicate source codes without inventing suffixes', () => {
    const input = row('CHT-GĐH-084', 'Gầu định hình đào mương');
    expect(deduplicateImplements([input, { ...input }])).toEqual([input]);
    expect(() => deduplicateImplements([input, { ...input, name: 'Tên khác' }])).toThrow(/nội dung khác nhau/);
  });
});
