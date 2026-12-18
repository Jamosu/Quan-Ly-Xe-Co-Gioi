import { assignmentReferenceUnits } from '../fleet-operations/work-plan-references';
jest.mock('../fleet-operations/work-plan-references', () => ({ assignmentReferenceUnits: jest.fn().mockResolvedValue([]) }));
import { Workbook } from 'exceljs';
import { validate } from 'class-validator';
import { Role, Unit } from '@prisma/client';
import { workPlanAssignmentWorkbook } from '../fleet-operations/work-plan-template';
import { planAssignmentCodes as codes, planAssignmentColumns as inputs, planAssignmentUnitHeader } from '../common/utils/work-plan-excel-columns';
import { AssignmentExcelExportDto } from './fleet-work.dto';
import { FleetWorkBatchesService } from './fleet-work-batches.service';

const base = {
  id: 17, createdAt: new Date('2026-12-10'), title: 'Hạng mục', workLocation: 'Lô E2', outputUnit: 'ha',
  targetQuantity: 100, acceptedQuantity: 70, closedAt: null, startDate: new Date('2026-12-10'),
  managementUnitId: 1, expectedEndDate: null, notes: 'Tham chiếu', managementUnit: { name: 'Đơn vị A' },
  plan: { id: 12, createdAt: new Date('2026-12-09'), extractionStatus: 'READY' },
};
const actor = { id: 1, role: Role.SUPER_ADMIN, unit: Unit.TOAN_KLH };

it('exports only remaining quantities with blank assignment fields for plans and direct batches', async () => {
  const book = new Workbook();
  await book.xlsx.load(await workPlanAssignmentWorkbook([
    base, { ...base, id: 18, plan: null, managementUnit: { name: 'Đơn vị B' } },
    { ...base, id: 19, closedAt: new Date() }, { ...base, id: 20, acceptedQuantity: 100 },
    { ...base, id: 21, plan: { ...base.plan, extractionStatus: 'SUBMITTED' } },
    { ...base, id: 22, managementUnit: { name: 'Đơn vị đã ngừng', status: 'INACTIVE' } },
  ]) as unknown as Parameters<typeof book.xlsx.load>[0]);
  const sheet = book.worksheets[0];
  const headers = sheet.getRow(1).values as string[];
  const cell = (row: number, header: string) => sheet.getCell(row, headers.indexOf(header)).value;
  expect(sheet.rowCount).toBe(3);
  for (const row of [2, 3]) {
    expect(cell(row, 'Khối lượng')).toBe(30);
    for (const header of [...Object.values(inputs), codes.workCode]) expect(cell(row, header)).toBeNull();
  }
  for (const header of [inputs.startTime, inputs.endTime]) {
    const column = headers.indexOf(header);
    expect(sheet.getCell(2, column).numFmt).toBe('hh:mm');
    expect(sheet.getCell(1, column).note).toContain('17:00');
  }
  expect(cell(2, planAssignmentUnitHeader)).toBe('Đơn vị A');
  expect(cell(3, planAssignmentUnitHeader)).toBe('Đơn vị B');
  expect(cell(2, codes.planCode)).toBe('2612090012');
  expect(cell(3, codes.planCode)).toBeNull();
  expect(cell(3, codes.batchCode)).toBe('261210018');
  expect(base.targetQuantity).toBe(100);
  expect(base.acceptedQuantity).toBe(70);
});

it('reports an empty eligible selection clearly', () => {
  expect(() => workPlanAssignmentWorkbook([{ ...base, acceptedQuantity: 105 }])).toThrow('Không có đợt đang mở');
});

it('checks every requested batch scope and preserves the selected order', async () => {
  const service = new FleetWorkBatchesService({} as never, {} as never);
  const list = jest.spyOn(service, 'list').mockResolvedValue([base] as never);
  await expect(service.assignmentWorkbook([17, 18], actor)).rejects.toThrow('ngoài phạm vi');
  expect(list).toHaveBeenCalledWith({}, actor, [17, 18]);
  list.mockResolvedValue([base, { ...base, id: 18, title: 'Đợt thứ hai' }] as never);
  const book = new Workbook();
  await book.xlsx.load(await service.assignmentWorkbook([18, 17], actor) as unknown as Parameters<typeof book.xlsx.load>[0]);
  expect(book.worksheets[0].getCell('B2').value).toBe('Đợt thứ hai');
});

it('skips inactive unit batches before loading suggestions, without blocking active units', async () => {
  const service = new FleetWorkBatchesService({} as never, {} as never);
  const archived = { ...base, id: 18, managementUnitId: 2, managementUnit: { name: 'Đơn vị đã ngừng', status: 'INACTIVE' } };
  jest.spyOn(service, 'list').mockImplementation(async (_query, _actor, ids) => [base, archived].filter(row => ids?.includes(row.id)) as never);
  const book = new Workbook();
  await book.xlsx.load(await service.assignmentWorkbook([18, 17], actor) as never);
  expect(assignmentReferenceUnits).toHaveBeenLastCalledWith({}, actor, [1]);
  expect(book.worksheets[0].rowCount).toBe(2);
  expect(book.worksheets[0].getCell('B2').value).toBe(base.title);
  await expect(service.assignmentWorkbook([18], actor)).rejects.toThrow('Không có đợt đang mở');
  expect(assignmentReferenceUnits).toHaveBeenLastCalledWith({}, actor, []);
});

it('allows exports over 200 rows but rejects empty, duplicate or invalid batch IDs', async () => {
  for (const batchIds of [[], [1, 1], [0], ['1']]) {
    expect((await validate(Object.assign(new AssignmentExcelExportDto(), { batchIds }))).length).toBeGreaterThan(0);
  }
  expect(await validate(Object.assign(new AssignmentExcelExportDto(), { batchIds: Array.from({ length: 250 }, (_, i) => i + 1) }))).toEqual([]);
});

 it('scopes each row dropdown to its unit, disambiguates names, and keeps new name cells empty until selected', async () => {
  const unit = (id: number, code: string) => ({ id, name: 'Đơn vị ' + id,
    vehicles: [{ code, name: 'Máy kéo' }], drivers: [{ code: 'NV' + id, name: 'Nguyễn Văn An' }], leaders: [],
    supplements: [{ code: 'NC' + id, name: 'Lưỡi ủi', kind: 'IMPLEMENT' as const }] });
  const book = new Workbook();
  await book.xlsx.load(await workPlanAssignmentWorkbook([base, { ...base, id: 18, managementUnitId: 2, plan: null }], [unit(1, 'XE1'), unit(2, 'XE2')]) as never);
  expect(book.worksheets.map(sheet => sheet.name)).toEqual(['Giao công việc', 'Xe MMTB', 'Tài xế', 'Đội trưởng', 'Thiết bị bổ sung']);
  const sheet = book.worksheets[0];
  const col = (header: string) => (sheet.getRow(1).values as string[]).indexOf(header);
  expect(sheet.getCell(2, col(inputs.vehicleCode)).dataValidation.formulae).toEqual(['Work_vehicles_1']);
  expect(sheet.getCell(3, col(inputs.vehicleCode)).dataValidation.formulae).toEqual(['Work_vehicles_2']);
  expect(book.getWorksheet('Tài xế')!.getCell('A2').value).toBe('NV1 · Nguyễn Văn An');
  expect(book.getWorksheet('Tài xế')!.getCell('A3').value).toBe('NV2 · Nguyễn Văn An');
  expect(book.getWorksheet('Thiết bị bổ sung')!.getCell('A2').value).toBe('NC1 · Lưỡi ủi · Nông cụ/thiết bị');
  expect(sheet.getCell(2, col('Tên xe/MMTB')).value).toMatchObject({ formula: expect.stringContaining('VLOOKUP') });
  expect(sheet.getCell(2, col(inputs.leaderName)).dataValidation).toBeUndefined();
  expect(book.definedNames.model.find(range => range.name === 'Work_vehicles_2')?.ranges).toEqual(["'Xe MMTB'!$A$3"]);
});

it('formats and validates the work day and reference plan dates without filling any new assignment value', async () => {
  const book = new Workbook(); await book.xlsx.load(await workPlanAssignmentWorkbook([base]) as never);
  const sheet = book.worksheets[0], headers = sheet.getRow(1).values as string[];
  for (const header of [inputs.date, 'Thời gian bắt đầu', 'Thời gian hoàn thành']) {
    const cell = sheet.getCell(2, headers.indexOf(header));
    expect(cell.numFmt).toBe('@');
    expect(cell.dataValidation).toMatchObject({ type: 'custom', showErrorMessage: true, errorStyle: 'stop' });
  }
  expect(sheet.getCell(2, headers.indexOf(inputs.date)).value).toBeNull();
  expect(sheet.getCell(2, headers.indexOf('Thời gian bắt đầu')).value).toBe('10/12/2026');
});
