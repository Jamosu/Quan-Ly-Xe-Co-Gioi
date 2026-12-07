import { describe, expect, it } from 'vitest';
import { blankPlanItem, clipboardPlanRows, pastePlanCells, planRowErrors, serializeGridRow } from './workPlanGridValues';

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
  it('dán từ ô đang chọn, giữ ô trống và từ chối vùng vượt giới hạn', () => {
    const result = pastePlanCells([blankPlanItem()], 0, 'workLocation', [['A1', '', '5']], []);
    expect(result.items?.[0]).toMatchObject({ workLocation: 'A1', outputUnit: '', targetQuantity: 5 });
    expect(pastePlanCells([], 199, 'startDate', [['A'], ['B']], []).error).toContain('200');
    expect(pastePlanCells([], 0, 'notes', [['A', 'B']], []).error).toContain('số cột');
  });
});
