import type { ReactNode } from 'react';
import { compactTableColumn } from '../../components/data-display/tableColumns';
import { MobileSheet } from '../../components/data-display/MobileSheet';
import './work-plan-grid.css';

export function OperationSheet({ label, columns, children, widths, head, editable = false, groups }: {
  label: string; columns: readonly string[]; children: ReactNode; widths?: number[]; head?: ReactNode; editable?: boolean; groups?: readonly string[];
}) {
  return <MobileSheet editable={editable} groups={groups}><div className="work-plan-scroll" role="region" aria-label={'Cuộn ' + label.toLocaleLowerCase('vi-VN')} tabIndex={0}>
    <table aria-label={label} className="work-plan-grid operation-sheet text-sm" style={{ minWidth: (widths?.reduce((sum, width) => sum + width, 0) ?? columns.length * 7.25) + 'rem' }}>
      {(widths || columns.some(compactTableColumn)) && <colgroup>{columns.map((heading, index) =>
        <col key={index} data-compact-column={compactTableColumn(heading)} style={widths?.[index] ? { width: widths[index] + 'rem' } : undefined} />,
      )}</colgroup>}
      {head ?? <thead><tr>{columns.map((heading, index) => <th key={index} scope="col">{heading}</th>)}</tr></thead>}
      <tbody>{children}</tbody>
    </table>
  </div></MobileSheet>;
}

export function RecordSheet({ label, fields, editable = false, widths }: { label: string; fields: ReadonlyArray<readonly [string, ReactNode]>; editable?: boolean; widths?: number[] }) {
  return <OperationSheet editable={editable} label={label} columns={fields.map(([heading]) => heading)} widths={widths}>
    <tr>{fields.map(([heading, value]) => <td className={editable ? undefined : "operation-sheet-value"} key={heading}>{value ?? '—'}</td>)}</tr>
  </OperationSheet>;
}

