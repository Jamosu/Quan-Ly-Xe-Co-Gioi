import { workLocationLabel } from '../../../../backend/src/common/utils/work-location-label';
import { excelChoiceLabel } from '../../../../backend/src/common/utils/work-plan-excel-columns';
import type { PlanItem, PlanLocation } from '../../api/fleetOperationsApi';

export const limit = 200;
const templateFields = ['title', 'workLocation', 'outputUnit', 'targetQuantity', 'startDate', 'expectedEndDate', 'notes'] as const;
export const planFields = ['startDate', 'expectedEndDate', 'title', 'workLocation', 'outputUnit', 'targetQuantity', 'notes'] as const;
export type PlanField = typeof planFields[number];
export type GridItem = PlanItem & { quantityInput?: string; sourceRow?: number };
export type Jobs = { id: string; code: string; name: string; parentCode?: string | null; parentName?: string | null; metadataJson?: { targetUnit?: string } | null }[];

export const blankPlanItem = (): GridItem => ({ key: crypto.randomUUID(), title: '', jobId: '', workLocation: '', outputUnit: '', targetQuantity: null, startDate: '', expectedEndDate: '', notes: '' });
export const padPlanItems = (items: GridItem[] = []) => [...items, ...Array.from({ length: Math.max(0, 5 - items.length) }, blankPlanItem)];
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').trim().replace(/\s+/g, ' ').toLowerCase();

export function findPlanJob(title: string, jobs: Jobs) {
  const target = normalize(title);
  if (!target) return '';
  const matches = jobs.filter(job => target === normalize(job.name) || target === normalize(job.code) || target === normalize(excelChoiceLabel(job.code, job.name)));
  return matches.length === 1 ? matches[0].id : '';
}

export function planCalendarDate(value?: string) {
  const text = value?.trim() || '';
  const local = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  const normalized = local ? [local[3], local[2].padStart(2, '0'), local[1].padStart(2, '0')].join('-') : text;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) return '';
  const date = new Date(normalized);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === normalized ? normalized : '';
}

export const planDateDisplay = (value?: string) => value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value.split('-').reverse().join('/') : value || '';

export function quantityValue(text: string) {
  const raw = text.trim().replace(',', '.');
  return /^-?\d+(?:\.\d+)?$/.test(raw) && Number.isFinite(Number(raw)) ? Number(raw) : null;
}

export function gridValue(row: GridItem, key: PlanField) {
  if (key === 'targetQuantity') return row.quantityInput ?? String(row.targetQuantity ?? '');
  return row[key] ?? '';
}

export function setPlanCell(row: GridItem, key: PlanField, value: string, jobs: Jobs): GridItem {
  if (key === 'targetQuantity') return { ...row, quantityInput: value, targetQuantity: quantityValue(value) };
  if (key === 'title') return { ...row, title: value, jobId: findPlanJob(value, jobs) };
  if (key === 'startDate' || key === 'expectedEndDate') {
    const errors = { ...row.dateFormatErrors }; delete errors[key];
    return { ...row, [key]: value, dateFormatErrors: errors };
  }
  if (key === 'workLocation') return { ...row, workLocation: value, workLocationId: undefined, proposeWorkLocation: false };
  return { ...row, [key]: value };
}

export function catalogPlanRow(row: GridItem, jobs: Jobs, locations: PlanLocation[], pasted = false): GridItem {
  const job = jobs.find(item => item.id === (row.jobId || findPlanJob(row.title, jobs)));
  let place = row.workLocationId ? locations.find(item => item.id === row.workLocationId) : undefined;
  if (pasted && !row.workLocationId && row.workLocation) {
    const key = normalize(row.workLocation);
    const matches = locations.filter(item => [item.label, item.code, item.name, workLocationLabel(item)].some(value => normalize(value) === key));
    if (matches.length === 1) place = matches[0];
  }
  return { ...row, jobId: job?.id || '', title: job?.name || row.title,
    outputUnit: pasted && !row.outputUnit.trim() ? job?.metadataJson?.targetUnit?.trim() || '' : row.outputUnit,
    workLocationId: place?.id || row.workLocationId, workLocation: place ? workLocationLabel(place) : row.workLocation };
}

export function planRowErrors(row: GridItem, requireJob: boolean): Partial<Record<PlanField, string>> {
  const errors: Partial<Record<PlanField, string>> = {};
  if (!row.jobId && row.title.includes(' · ')) errors.title = 'Chọn lại công việc từ danh mục. Nếu chưa có mã, liên hệ A02/A03 để tạo mã.';
  else if (requireJob && !row.jobId) errors.title = 'Chọn công việc từ danh mục. Nếu chưa có mã, liên hệ A02/A03 để tạo mã.';
  else if (!row.title.trim() || row.title.trim().length > 191) errors.title = 'Nhập hạng mục (tối đa 191 ký tự).';
  if (!row.workLocation.trim() || row.workLocation.trim().length > 1000) errors.workLocation = 'Nhập vị trí (tối đa 1.000 ký tự).';
  if (!row.outputUnit.trim() || row.outputUnit.trim().length > 50) errors.outputUnit = 'Nhập ĐVT (tối đa 50 ký tự).';
  if (row.targetQuantity == null || row.targetQuantity < 0 || !Number.isFinite(row.targetQuantity)) errors.targetQuantity = 'Nhập số không âm.';
  const start = planCalendarDate(row.startDate);
  const end = planCalendarDate(row.expectedEndDate);
  if (!start) errors.startDate = 'Nhập ngày hợp lệ (dd/mm/yyyy).';
  if (row.expectedEndDate?.trim() && !end) errors.expectedEndDate = 'Ngày hoàn thành không hợp lệ.';
  else if (start && end && end < start) errors.expectedEndDate = 'Ngày hoàn thành phải từ ngày bắt đầu.';
  Object.assign(errors, row.dateFormatErrors);
  if ((row.notes?.length || 0) > 2000) errors.notes = 'Ghi chú tối đa 2.000 ký tự.';
  return errors;
}

export const hasPlanContent = (row: GridItem) => !!row.sourceRow || planFields.some(key => gridValue(row, key).trim());

export function serializeGridRow({ quantityInput: _quantityInput, sourceRow: _sourceRow, dateFormatErrors: _dateFormatErrors, ...item }: GridItem): PlanItem {
  return { ...item, title: item.title.trim(), workLocation: item.workLocation.trim(), outputUnit: item.outputUnit.trim(),
    startDate: planCalendarDate(item.startDate), expectedEndDate: planCalendarDate(item.expectedEndDate) || undefined, notes: item.notes?.trim() || undefined };
}

export function clipboardTableRows(text: string) {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const endRow = () => { rows.push([...row, cell]); row = []; cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"' && (!cell || quoted)) {
      if (quoted && text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (!quoted && char === '\t') { row.push(cell); cell = ''; }
    else if (!quoted && (char === '\n' || char === '\r')) {
      if (char === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else cell += char;
  }
  if (row.length || cell || !rows.length) endRow();
  return rows;
}

export function clipboardPlanRows(text: string) {
  const rows = clipboardTableRows(text);
  return normalize(rows[0]?.[0] || '') === 'stt' ? rows.slice(1) : rows;
}

export function pastePlanCells(items: GridItem[], rowIndex: number, firstField: PlanField, cells: string[][], jobs: Jobs) {
  if (rowIndex + cells.length > limit) return { error: 'Vùng dán vượt 200 dòng.' } as const;
  const startsRow = firstField === 'startDate' || firstField === 'title';
  const hasSerial = startsRow && (cells.some(row => row.length === 8) || cells.every(row => row.length === 7 && /^\d+$/.test(row[0])));
  const data = hasSerial ? cells.map(row => row.slice(1)) : cells;
  // Full rows copied from the supplied template can still be pasted after moving the date columns.
  const looksLikeDate = (cell?: string) => /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/.test(cell?.trim() || '');
  const templateDates = data.some(row => looksLikeDate(row[4]) || looksLikeDate(row[5]));
  const leadingDates = data.some(row => looksLikeDate(row[0]) || looksLikeDate(row[1]));
  const fromTemplate = startsRow && (hasSerial || data.some(row => row.length === templateFields.length))
    && (firstField === 'title' || templateDates && !leadingDates);
  const fields: readonly PlanField[] = fromTemplate ? templateFields : planFields.slice(planFields.indexOf(firstField));
  if (data.some(row => row.length > fields.length)) return { error: 'Vùng dán vượt số cột còn lại của bảng.' } as const;
  const next = [...items];
  data.forEach((row, offset) => {
    const index = rowIndex + offset;
    next[index] = row.reduce((item, cell, col) => setPlanCell(item, fields[col], cell, jobs), next[index] || blankPlanItem());
  });
  return { items: next } as const;
}
