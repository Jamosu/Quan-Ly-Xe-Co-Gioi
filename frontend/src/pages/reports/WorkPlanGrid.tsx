import { ClipboardEvent, useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../../components/common/Button';
import { SheetRowActions } from '../../components/operations/SheetRowActions';
import { blankPlanItem, clipboardPlanRows, gridValue, GridItem, hasPlanContent, Jobs, limit, pastePlanCells, planCalendarDate, planFields, PlanField, planRowErrors } from './workPlanGridValues';
import { MobileSheet } from '../../components/data-display/MobileSheet';
import './work-plan-grid.css';

const headers = ['Ngày bắt đầu', 'Ngày hoàn thành', 'Hạng mục công việc', 'Vị trí', 'ĐVT', 'Khối lượng', 'Ghi chú – Diễn giải'];

interface Props {
  items: GridItem[];
  jobs: Jobs;
  onChange: (items: GridItem[]) => void;
  changeCell: (index: number, key: PlanField, value: string) => void;
  disabled?: boolean;
  validation: 'hidden' | 'fields' | 'jobs';
}

export function WorkPlanGrid({ items, jobs, onChange, changeCell, disabled, validation }: Props) {
  const [pasteError, setPasteError] = useState('');
  const paste = (event: ClipboardEvent, row: number, firstField: PlanField) => {
    const text = event.clipboardData.getData('text/plain');
    const selected = clipboardPlanRows(text);
    if (selected.length === 0 || selected.length === 1 && selected[0].length < 2) return;
    event.preventDefault();
    const result = pastePlanCells(items, row, firstField, selected, jobs);
    if (result.error) setPasteError(result.error);
    else { onChange(result.items); setPasteError(''); }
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
  return <>
    <p className="text-sm text-slate-600">Có thể dán vùng ô từ Excel. Dùng Tab để chuyển ô.</p>
    <MobileSheet editable><div className="work-plan-scroll" role="region" aria-label="Vùng cuộn bảng nhập kế hoạch" tabIndex={0}>
      <table className="work-plan-grid" aria-label="Bảng nhập hạng mục kế hoạch">
        <colgroup>{[5, 11, 12, 20, 12, 6, 9, 15, 10].map((width, index) => <col key={index} data-compact-column={index === 0 ? 'rowNumber' : undefined} style={{ width: width + '%' }} />)}</colgroup>
        <thead><tr><th scope="col">STT</th>{headers.map(label => <th key={label} scope="col">{label}</th>)}<th scope="col">Tác vụ</th></tr></thead>
        <tbody>{items.map((row, index) => {
          const errors = validation === 'hidden' || !hasPlanContent(row) ? {} : planRowErrors(row, validation === 'jobs');
          return <tr key={row.key}>
            <th scope="row" title={row.sourceRow ? 'Dòng Excel ' + row.sourceRow : undefined}>{index + 1}</th>
            {planFields.map((key, col) => {
              const label = headers[col] + ' dòng ' + (index + 1);
              const errorId = row.key + '-' + key;
              const props = { 'aria-label': label, 'aria-invalid': !!errors[key], 'aria-describedby': errors[key] ? errorId : undefined,
                value: gridValue(row, key), disabled, onPaste: (event: ClipboardEvent) => paste(event, index, key),
                onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => changeCell(index, key, event.target.value),
              };
              return <td key={key} data-invalid={!!errors[key]}>
                {key === 'title' || key === 'notes' ? <textarea {...props} rows={1} /> :
                  <input {...props} inputMode={key === 'targetQuantity' ? 'decimal' : undefined} placeholder={key.endsWith('Date') ? 'dd/mm/yyyy' : undefined}
                    data-fleet-date={key.endsWith('Date') ? '' : undefined}
                    data-fleet-min-date={key === 'expectedEndDate' ? planCalendarDate(row.startDate) || undefined : undefined} />}
                {key === 'title' && row.title.trim() && <select aria-label={'Công việc danh mục dòng ' + (index + 1)} disabled={disabled} value={row.jobId}
                  onChange={event => onChange(items.map((item, i) => i === index ? { ...item, jobId: event.target.value } : item))}>
                  <option value="">Chọn công việc danh mục</option>
                  {jobs.map(job => <option key={job.id} value={job.id}>{job.code} · {job.name}</option>)}
                </select>}
                {errors[key] && <span className="block px-2 pb-1 text-xs text-red-700" id={errorId}>{errors[key]}</span>}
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
      <Button type="button" variant="outline" icon={<Plus size={16} />} disabled={disabled || items.length >= limit} onClick={() => add(1)}>Thêm dòng</Button>
      <Button type="button" variant="outline" disabled={disabled || items.length + 10 > limit} onClick={() => add(10)}>Thêm 10 dòng</Button>
      <span className="text-sm text-slate-500">{items.length}/{limit} dòng</span>
    </div>
  </>;
}
