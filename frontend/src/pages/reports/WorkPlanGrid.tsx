import { workJobOptions } from '../../components/operations/workJobOptions';
import { WorkLocationField } from '../../components/operations/WorkLocationField';
import { workLocationError } from '../../api/workLocationsApi';
import { WorkUnitSelect } from '../../components/operations/WorkUnitSelect';
import { ClipboardEvent, useState } from 'react';
import { Plus } from 'lucide-react';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import type { PlanLocation } from '../../api/fleetOperationsApi';
import { Button } from '../../components/common/Button';
import { SheetRowActions } from '../../components/operations/SheetRowActions';
import { blankPlanItem, catalogPlanRow, clipboardPlanRows, gridValue, GridItem, hasPlanContent, Jobs, limit, pastePlanCells, planCalendarDate, planFields, PlanField, planRowErrors } from './workPlanGridValues';
import { MobileSheet } from '../../components/data-display/MobileSheet';
import './work-plan-grid.css';
import { planHeaders } from '../../../../backend/src/common/utils/work-plan-excel-columns';
import { ImportReviewDownload } from '../../components/common/ImportReview';
import { copyImportReferenceSheets, importSuggestion } from '../../utils/importFeedback';
import { apiClient } from '../../api/client';

const headers = ['Ngày bắt đầu', 'Ngày hoàn thành', 'Hạng mục công việc', 'Vị trí', 'ĐVT', 'Khối lượng', 'Ghi chú – Diễn giải'];

interface Props {
  items: GridItem[];
  jobs: Jobs;
  onChange: (items: GridItem[]) => void;
  changeCell: (index: number, key: PlanField, value: string) => void;
  disabled?: boolean;
  manual: boolean;
  locations: PlanLocation[];
  locationsLoading: boolean;
  sourceFile?: File;
  sourceSheet?: string;
  sourceUnitId?: number;
  rejectedRow?: { line: number; fieldErrors: Record<string, string[]> };
  validation: 'hidden' | 'fields' | 'jobs';
}

export function WorkPlanGrid({ items, jobs, locations, locationsLoading, manual, onChange, changeCell, disabled, validation, sourceFile, sourceSheet, sourceUnitId, rejectedRow }: Props) {
  const [pasteError, setPasteError] = useState('');
  const reviewRows = items.filter(hasPlanContent).map((item, index) => {
    const errors = planRowErrors(item, validation === 'jobs');
    const locationError = workLocationError(item, locations, !locationsLoading);
    if (locationError) errors.workLocation = locationError;
    return { line: item.sourceRow || index + 2, values: Object.fromEntries(planFields.map(key => [key, gridValue(item, key)])),
      errors: [],
      fieldErrors: { ...Object.fromEntries(Object.entries(errors).map(([key, message]) => [key, [message]])),
        ...(rejectedRow?.line === index + 1 ? rejectedRow.fieldErrors : null) },
    };
  });
  const paste = (event: ClipboardEvent, row: number, firstField: PlanField) => {
    const text = event.clipboardData.getData('text/plain');
    const selected = clipboardPlanRows(text);
    if (selected.length === 0 || selected.length === 1 && selected[0].length < 2) return;
    event.preventDefault();
    const result = pastePlanCells(items, row, firstField, selected, jobs);
    if (result.error) setPasteError(result.error);
    else {
      onChange(manual ? result.items.map(item => catalogPlanRow(item, jobs, locations, true)) : result.items);
      setPasteError('');
    }
  };
  const add = (count: number) => {
    setPasteError('');
    onChange([...items, ...Array.from({ length: Math.min(count, limit - items.length) }, blankPlanItem)]);
  };
  const copy = (index: number) => {
    const copy = { ...items[index], key: crypto.randomUUID(), sourceRow: undefined };
    setPasteError('');
    onChange([...items.slice(0, index + 1), copy, ...items.slice(index + 1)]);
  };
  const jobOptions = workJobOptions(jobs);
  const changeOption = (index: number, key: PlanField, value: string) => {
    const job = jobs.find(job => job.id === value);
    onChange(items.map((item, i) => i !== index ? item : { ...item, title: job?.name || '', jobId: job?.id || '', outputUnit: job?.metadataJson?.targetUnit?.trim() || '' }));
  };
  return <>
    <p className="text-sm text-slate-600">Có thể dán vùng ô từ Excel. Dùng Tab để chuyển ô.</p>
    <MobileSheet editable><div className="work-plan-scroll" role="region" aria-label="Vùng cuộn bảng nhập kế hoạch" tabIndex={0}>
      <table className="work-plan-grid" aria-label="Bảng nhập hạng mục kế hoạch">
        <colgroup>{[5, 11, 12, 20, 12, 6, 9, 15, 10].map((width, index) => <col key={index} data-compact-column={index === 0 ? 'rowNumber' : undefined} style={{ width: width + '%' }} />)}</colgroup>
        <thead><tr><th scope="col">STT</th>{headers.map(label => <th key={label} scope="col">{label}</th>)}<th scope="col">Tác vụ</th></tr></thead>
        <tbody>{items.map((row, index) => {
          const errors = !hasPlanContent(row) ? {} : { ...(validation === 'hidden' ? {} : planRowErrors(row, validation === 'jobs')), ...(workLocationError(row, locations, !locationsLoading) ? { workLocation: workLocationError(row, locations, !locationsLoading) } : {}) };
          return <tr key={row.key}>
            <th scope="row" title={row.sourceRow ? 'Dòng Excel ' + row.sourceRow : undefined}>{index === 0 || row.startDate?.trim() || row.expectedEndDate?.trim() ? index + 1 : ''}</th>
            {planFields.map((key, col) => {
              const label = headers[col] + ' dòng ' + (index + 1);
              const errorId = row.key + '-' + key;
              const props = { 'aria-label': label, 'aria-invalid': !!errors[key], 'aria-describedby': errors[key] ? errorId : undefined,
                value: gridValue(row, key), disabled, onPaste: (event: ClipboardEvent) => paste(event, index, key),
                onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => changeCell(index, key, event.target.value),
              };
              return <td key={key} data-invalid={!!errors[key]}>
                {key === 'workLocation' ? <div onPaste={props.onPaste}><WorkLocationField label={label} value={row.workLocation} locationId={row.workLocationId} propose={row.proposeWorkLocation} choices={locations} loading={locationsLoading} disabled={disabled} onChange={(value, ref) => onChange(items.map((item, i) => i === index ? { ...item, workLocation: value, workLocationId: ref.workLocationId || undefined, proposeWorkLocation: ref.proposeWorkLocation } : item))} /></div> : key === 'outputUnit' ? <div onPaste={props.onPaste}><WorkUnitSelect label={label} jobs={jobs} value={row.outputUnit} disabled={disabled} onChange={value => changeCell(index, key, value)} /></div> : manual && key === 'title' ?
                  <div onPaste={props.onPaste}>
                    <SearchableSelect appearance="form" ariaLabel={label} selectOnTab emptyValue="" heightClass="min-h-11"
                      disabled={disabled || !jobs.length} placeholder={row.title || 'Tìm mã hoặc tên công việc'} value={row.jobId} options={jobOptions}
                      onChange={value => changeOption(index, key, value)} />
                  </div> : key === 'title' || key === 'notes' ? <textarea {...props} rows={1} /> :
                  <input {...props} inputMode={key === 'targetQuantity' ? 'decimal' : undefined} placeholder={key.endsWith('Date') ? 'dd/mm/yyyy' : undefined}
                    data-fleet-date={key.endsWith('Date') ? '' : undefined}
                    data-fleet-min-date={key === 'expectedEndDate' ? planCalendarDate(row.startDate) || undefined : undefined} />}
                {!manual && key === 'title' && row.title.trim() && <SearchableSelect appearance="form" selectOnTab emptyValue="" ariaLabel={'Công việc danh mục dòng ' + (index + 1)}
                  placeholder="Chọn công việc danh mục" options={jobOptions} disabled={disabled} value={row.jobId}
                  onChange={value => onChange(items.map((item, i) => i === index ? { ...item, jobId: value, ...(item.title.includes(' · ') ? { title: jobs.find(job => job.id === value)?.name || item.title } : {}) } : item))} />}
                {errors[key] && <span className="block px-2 pb-1 text-xs text-red-700" id={errorId}>{errors[key]}<span className="block">Gợi ý: {importSuggestion(errors[key]!)}</span></span>}
              </td>;
            })}
            <td><SheetRowActions number={index + 1}
              onCopy={!disabled && items.length < limit && hasPlanContent(row) ? () => copy(index) : undefined}
              onDelete={!disabled && items.length > 1 ? () => onChange(items.filter(item => item.key !== row.key)) : undefined} /></td>
          </tr>;
        })}</tbody>
      </table>
    </div></MobileSheet>
    {pasteError && <p role="alert" className="text-sm text-red-700">{pasteError}</p>}
    <div className="flex flex-wrap items-center gap-2">
      <ImportReviewDownload rows={reviewRows} fields={planFields.map((key, index) => ({ key, label: index < 2 ? planHeaders[index + 5] : headers[index], aliases: [headers[index]] }))} filename="Ket_qua_kiem_tra_ke_hoach.xlsx"
        sources={sourceFile ? [{ file: sourceFile, sheet: sourceSheet, completeWorkbook: async book => {
          const names = ['Hạng mục công việc', 'Vị trí'];
          if (!sourceUnitId || names.every(name => book.getWorksheet(name))) return;
          const { data } = await apiClient.get<Blob>('/fleet-work-plans/template', { responseType: 'blob', params: { managementUnitId: sourceUnitId } });
          await copyImportReferenceSheets(book, await data.arrayBuffer(), names);
        } }] : undefined} disabled={disabled} />
      <Button type="button" variant="outline" icon={<Plus size={16} />} disabled={disabled || items.length >= limit} onClick={() => add(1)}>Thêm dòng</Button>
      <Button type="button" variant="outline" disabled={disabled || items.length + 10 > limit} onClick={() => add(10)}>Thêm 10 dòng</Button>
      <span className="text-sm text-slate-500">{items.length}/{limit} dòng</span>
    </div>
  </>;
}
