import { privateDocumentPath, proposedPlanItems } from './plan-extraction';

it('extracts plan items without prescribing a quantity unit or a cultivation plot', () => {
  const items = proposedPlanItems([['Bảng kế hoạch'], ['Công việc', 'Địa điểm', 'Khối lượng', 'ĐVT'], ['Ủi đường', 'Đường vào XN', '5.5', 'km'], ['Vận chuyển', 'Kho', '100', 'kg']]);
  expect(items).toEqual([expect.objectContaining({ title: 'Ủi đường', workLocation: 'Đường vào XN', targetQuantity: 5.5, outputUnit: 'km', jobId: '' }), expect.objectContaining({ title: 'Vận chuyển', targetQuantity: 100, outputUnit: 'kg' })]);
});
it('keeps a missing or ambiguous quantity empty for human review', () => {
  expect(proposedPlanItems([['Công việc', 'Khối lượng'], ['A', ''], ['B', '1,5']]).map(item => item.targetQuantity)).toEqual([null, null]);
  expect(proposedPlanItems([['Không xác định cột'], ['Tự gán 100 ha']])).toEqual([]);
});
it('uses a separate stable key for each item and rejects arbitrary file paths', () => {
  const rows = proposedPlanItems([['Hạng mục'], ['A'], ['A']]); expect(rows[0].key).not.toEqual(rows[1].key);
  expect(() => privateDocumentPath('../secret.xlsx')).toThrow(); expect(() => privateDocumentPath('C:/secret.xlsx')).toThrow();
});


it('reads the fixed proposal form and excludes totals and signatures', () => {
  const items = proposedPlanItems([
    ['ĐỀ XUẤT THỰC HIỆN CÔNG VIỆC'],
    ['STT', 'Hạng mục công việc', 'Vị trí', 'ĐVT', 'Khối lượng', 'Hình ảnh', 'Thời gian\r\n bắt đầu', 'Thời gian\r\n hoàn thành'],
    [1, 'Ủi đường canh tác', 17.5, 'Km', 13.75, '', 46327, 46357],
    ['TỔNG', '', '', 'Km', 13.75],
    [2, 'Ủi đường canh tác', 'Lô 13 ô 3,6', 'km', 7.15, '', '25/10/2026', '31/11/2026'],
    ['', 'PHÊ DUYỆT', 'GĐ BAN XDCB'], ['', 'NGUYỄN VĂN A'],
  ]);
  expect(items).toHaveLength(2);
  expect(items[0]).toMatchObject({ title: 'Ủi đường canh tác', workLocation: '17.5', targetQuantity: 13.75, outputUnit: 'Km', startDate: '2026-11-01', expectedEndDate: '2026-12-01' });
  expect(items[1]).toMatchObject({ workLocation: 'Lô 13 ô 3,6', startDate: '2026-10-25', expectedEndDate: '' });
});

it('extracts the fixed table from OCR word coordinates', () => {
  const { ocrPlanRows } = require('./ocr-plan-table');
  const labels = ['STT', 'Hạng mục công việc', 'Vị trí', 'ĐVT', 'Khối lượng', 'Hình ảnh', 'Thời gian', 'Thời gian'];
  const values = ['1', 'Ủi đường', '17.5', 'Km', '13.75', '', '01/11/2026', '01/12/2026'];
  const words = [...labels.map((text,i)=>({text,x:i*200,y:0,width:120,height:20})), ...values.filter(Boolean).map(text=>({text,x:values.indexOf(text)*200,y:60,width:120,height:20}))];
  expect(proposedPlanItems(ocrPlanRows(words))).toEqual([expect.objectContaining({ title: 'Ủi đường', workLocation: '17.5', targetQuantity: 13.75, startDate: '2026-11-01', expectedEndDate: '2026-12-01' })]);
  expect(ocrPlanRows([{text:'Không phải bảng kế hoạch',x:0,y:0,width:200,height:20}])).toEqual([]);
});


it.each([
  ['ke-hoach.xlsx', 'ke-hoach.xlsx'],
  ['ỦI ĐƯỜNG THÁNG 10.xlsx', 'ỦI ĐƯỜNG THÁNG 10.xlsx'],
  [Buffer.from('ỦI ĐƯỜNG THÁNG 10.xlsx', 'utf8').toString('latin1'), 'ỦI ĐƯỜNG THÁNG 10.xlsx'],
  ['café.xlsx', 'café.xlsx'],
])('preserves the uploaded plan filename %s', async (originalname, expected) => {
  const filesystem = require('fs/promises');
  const mkdir = jest.spyOn(filesystem, 'mkdir').mockResolvedValue(undefined);
  const write = jest.spyOn(filesystem, 'writeFile').mockResolvedValue(undefined);
  try {
    const { storePlanDocument } = require('./plan-extraction');
    const result = await storePlanDocument({ originalname, buffer: Buffer.from('x'), size: 1 });
    expect(result.name).toBe(expected);
    expect(write).toHaveBeenCalledWith(expect.any(String), Buffer.from('x'), { flag: 'wx' });
  } finally { mkdir.mockRestore(); write.mockRestore(); }
});
