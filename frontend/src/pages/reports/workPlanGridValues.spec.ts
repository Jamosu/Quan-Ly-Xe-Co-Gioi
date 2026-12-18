import { describe, expect, it } from 'vitest';
import { blankPlanItem, catalogPlanRow, clipboardPlanRows, pastePlanCells, planRowErrors, serializeGridRow, setPlanCell } from './workPlanGridValues';

describe('bảng kế hoạch', () => {
  it('dán nhiều dòng Excel có STT, số lẻ, ô ghi chú nhiều dòng và ngày Việt Nam', () => {
    const text = '1\tỦi đường\t17.50\tKm\t13,75\t01/11/2026\t01/12/2026\t"Chú ý\nlối vào"\r\n2\tỦi đường\tLô 3\tKm\t0\t02/11/2026\t31/11/2026\t';
    const result = pastePlanCells([blankPlanItem()], 0, 'title', clipboardPlanRows(text), [{ id: 'job1', code: 'UI', name: 'Ủi đường' }]);
    expect(result.items).toHaveLength(2);
    expect(serializeGridRow(result.items![0])).toMatchObject({ jobId: 'job1', workLocation: '17.50', targetQuantity: 13.75, startDate: '2026-11-01', notes: 'Chú ý\nlối vào' });
    expect(result.items![1].targetQuantity).toBe(0);
    expect(planRowErrors(result.items![1], true)).toHaveProperty('expectedEndDate');
  });
  it('dán theo thứ tự ngày mới và vẫn nhận toàn dòng theo mẫu Excel hiện hành', () => {
    const inGridOrder = pastePlanCells([blankPlanItem()], 0, 'startDate',
      [['1', '01/11/2026', '02/11/2026', 'Ủi đường', 'Lô 3', 'Km', '0', 'Ghi chú']], []);
    expect(inGridOrder.items?.[0]).toMatchObject({
      startDate: '01/11/2026', expectedEndDate: '02/11/2026', title: 'Ủi đường', targetQuantity: 0, notes: 'Ghi chú',
    });
    const original = pastePlanCells([], 0, 'startDate',
      [['1', 'Ủi đường', 'Lô 3', 'Km', '0', '01/11/2026', '02/11/2026', 'Ghi chú']], []);
    expect(original.items?.[0]).toMatchObject({ startDate: '01/11/2026', title: 'Ủi đường', targetQuantity: 0 });
    const dates = pastePlanCells([], 0, 'startDate', [['01/11/2026', '02/11/2026']], []);
    expect(dates.items?.[0]).toMatchObject({ startDate: '01/11/2026', expectedEndDate: '02/11/2026', title: '' });
  });
  it('chỉ chấp nhận mã công việc và vị trí khớp danh mục khi lưu bản nhập thủ công', () => {
    const jobs = [{ id: 'job1', code: 'UI', name: 'Ủi đường' }];
    const locations = [{ id: 'plot1', code: 'LO-01', name: 'Lô 01', label: 'Lô 01', farmName: 'Nông trường DP1.3' }];
    const pasted = pastePlanCells([], 0, 'startDate', [['01/11/2026', '', 'UI', 'LO-01', 'Km', '0']], jobs);
    const row = catalogPlanRow(pasted.items![0], jobs, locations, true);
    expect(serializeGridRow(row)).toMatchObject({ title: 'Ủi đường', jobId: 'job1', workLocation: 'Lô 01 DP1.3', workLocationId: 'plot1' });
    expect(planRowErrors(row, true)).toEqual({});
    const invalid = catalogPlanRow({ ...row, title: 'Việc tự nhập', jobId: '', workLocationId: 'khac-xn' }, jobs, locations);
    expect(planRowErrors(invalid, true)).toEqual({ title: expect.stringContaining('liên hệ A02/A03') });
    expect(planRowErrors({ ...row, workLocation: 'Cổng kho vật tư', workLocationId: undefined }, true)).toEqual({});
  });
  it('dán từ ô đang chọn, giữ ô trống và từ chối vùng vượt giới hạn', () => {
    const result = pastePlanCells([blankPlanItem()], 0, 'workLocation', [['A1', '', '5']], []);
    expect(result.items?.[0]).toMatchObject({ workLocation: 'A1', outputUnit: '', targetQuantity: 5 });
    expect(pastePlanCells([], 199, 'startDate', [['A'], ['B']], []).error).toContain('200');
    expect(pastePlanCells([], 0, 'notes', [['A', 'B']], []).error).toContain('số cột');
  });
  it('điền ĐVT danh mục khi dán thiếu, giữ ĐVT đã nhập và dữ liệu bản nháp', () => {
    const jobs = [{ id: '1', code: 'CTMB01', name: 'Đào hạ cote', metadataJson: { targetUnit: 'm3' } }];
    const row = { ...blankPlanItem(), title: 'CTMB01' };
    expect(catalogPlanRow(row, jobs, [], true).outputUnit).toBe('m3');
    expect(catalogPlanRow({ ...row, outputUnit: 'ha' }, jobs, [], true).outputUnit).toBe('ha');
    expect(catalogPlanRow(row, jobs, []).outputUnit).toBe('');
  });
});

it('marks an unrecognized exported job choice at its cell even when saving a file draft', () => {
  const row = { ...blankPlanItem(), title: 'CV01 · Tên đã sửa sai', workLocation: 'Lô 01', outputUnit: 'Ha', targetQuantity: 1, startDate: '10/12/2026' };
  expect(planRowErrors(row, false)).toEqual({ title: expect.stringContaining('Chọn lại công việc') });
});

it('keeps an Excel date-format error until that cell is corrected and omits preview errors from saved data', () => {
  const row = { ...blankPlanItem(), title: 'Ủi đường', workLocation: 'Lô 1', outputUnit: 'Ha', targetQuantity: 1, startDate: '2026-02-12', dateFormatErrors: { startDate: 'Chỉ dùng dấu /' } };
  expect(planRowErrors(row, false).startDate).toBe('Chỉ dùng dấu /');
  const fixed = setPlanCell(row, 'startDate', '12/02/2026', []);
  expect(planRowErrors(fixed, false)).toEqual({});
  expect(serializeGridRow(fixed)).not.toHaveProperty('dateFormatErrors');
  expect(serializeGridRow(fixed).startDate).toBe('2026-02-12');
  expect(planRowErrors(setPlanCell(row, 'startDate', '12.2.2026', []), false)).toHaveProperty('startDate');
});
