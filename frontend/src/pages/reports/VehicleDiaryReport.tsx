import { Eye } from 'lucide-react';
import { Button } from '../../components/common/Button';
import { ResponsiveTable } from '../../components/data-display/ResponsiveTable';
import { TableActionCell } from '../../components/data-display/TableActionCell';
import type { VehicleMonthDiary, VehicleMonthFuel } from '../../api/fleetOperationsApi';
import { type FormSection, diaryColumns, diaryDateLabel, diaryDisplayValue, diaryMonthLabel, diarySections, diaryTextColumn, diaryTitle, diaryTotals, vehicleDiaryRows } from '../../utils/vehicleDiarySheet';
import { fuelColumnNumbers, fuelColumns, fuelMergedKeys, fuelSections, fuelSignatures, fuelTitle, vehicleFuelRows } from '../../utils/vehicleMonthWorkbook';
import './VehicleDiaryReport.css';

const workflowColumns = [
  { key: 'unit', label: 'Đơn vị', width: 18 },
  { key: 'operator', label: 'Tài xế / vận hành', width: 15 },
  { key: 'status', label: 'Trạng thái', width: 16 },
  { key: 'actions', label: 'Tác vụ', width: 12 },
] as const;
const primaryKeys = ['index', 'date', 'location', 'job', 'outputUnit', 'output', 'hours', 'received', 'unit', 'status', 'actions'];
const primaryColumns = [...diaryColumns, ...workflowColumns].flatMap((column, index) => primaryKeys.includes(column.key) ? [index] : []);
type DiaryRow = ReturnType<typeof vehicleDiaryRows>[number];
type DiaryOpen = (row: DiaryRow) => void;

function FormHead({ sections, numbers, screen = false, workflow = false }: {
  sections: FormSection[]; numbers: string[]; screen?: boolean; workflow?: boolean;
}) {
  const width = (value: number) => screen ? { minWidth: value * 4 } : undefined;
  const label = (vi: string, en?: string) => <>{!screen && en && <span className="vehicle-form-english">{en}</span>}{vi}</>;
  return <thead>
    <tr>
      {sections.map(section => section.title
        ? <th key={section.title} colSpan={section.columns.length} scope="colgroup">{label(section.title, section.titleEnglish)}</th>
        : <th key={section.columns[0].key} rowSpan={2} scope="col" style={width(section.columns[0].width)}>{label(section.columns[0].label, section.columns[0].english)}</th>)}
      {workflow && <th colSpan={workflowColumns.length} scope="colgroup" className="vehicle-diary-workflow">Thông tin nhật ký</th>}
    </tr>
    <tr>
      {sections.flatMap(section => section.title ? section.columns.map(column => <th key={column.key} scope="col" style={width(column.width)}>{label(column.label, column.english)}{
        workflow && (column.key.startsWith('meter') || column.key.endsWith('Time')) &&
          <span className="sr-only">{column.key.startsWith('meter') ? ' đồng hồ' : ' trong ngày'}</span>
      }</th>) : [])}
      {workflow && workflowColumns.map(column => <th key={column.key} scope="col" style={width(column.width)} className="vehicle-diary-workflow">{column.label}</th>)}
    </tr>
    <tr className="vehicle-diary-index" aria-hidden="true">{numbers.map((number, index) =>
      <th key={index}>{number}</th>)}{workflow && workflowColumns.map(column => <th className="vehicle-diary-workflow" key={column.key} />)}</tr>
  </thead>;
}

const diaryNumbers = diaryColumns.map((_, index) => '(' + (index + 1) + ')');
const formatNumber = (value: string | number | null | undefined) => typeof value === 'number'
  ? value.toLocaleString('vi-VN', { maximumFractionDigits: 6 }) : value ?? '';

function Columns({ sections }: { sections: FormSection[] }) {
  const columns = sections.flatMap(section => section.columns);
  const total = columns.reduce((width, column) => width + column.width, 0);
  return <colgroup>{columns.map(column => <col key={column.key} style={{ width: (column.width * 100 / total) + '%' }} />)}</colgroup>;
}

function diaryBody(rows: DiaryRow[], onOpen?: DiaryOpen) {
  if (!rows.length) return <tr><td colSpan={diaryColumns.length + (onOpen ? workflowColumns.length : 0)}>
    {onOpen ? 'Chưa có nhật ký trong tháng đã chọn.' : 'Chưa có nhật ký đã xác nhận trong kỳ.'}
  </td></tr>;
  return rows.map(row => <tr key={row.key}>
    {diaryColumns.map(column => <td key={column.key} className={diaryTextColumn(column.key) ? 'vehicle-diary-text' : undefined}>
      {column.key === 'date' ? <time dateTime={row.date}>{row.values.date}</time> : diaryDisplayValue(row, column.key)}
    </td>)}
    {onOpen && <>
      <td className="vehicle-diary-workflow">{row.unit}</td>
      <td className="vehicle-diary-workflow">{row.operator || '—'}</td>
      <td className="vehicle-diary-workflow">{row.status}</td>
      <td className="vehicle-diary-workflow"><TableActionCell><Button size="sm" variant="outline" icon={<Eye className="h-4 w-4" />} aria-label={'Xem chi tiết ngày ' + diaryDateLabel(row.date)} onClick={() => onOpen(row)} /></TableActionCell></td>
    </>}
  </tr>);
}

export function VehicleDiaryReport({ data, onOpen }: { data: VehicleMonthDiary; onOpen: DiaryOpen }) {
  return <div className="vehicle-diary-report overflow-hidden rounded-xl border border-slate-200 bg-white">
    <ResponsiveTable className="vehicle-diary-grid" aria-label="Nhật ký hoạt động trong tháng" primaryColumns={primaryColumns}>
      <FormHead sections={diarySections} numbers={diaryNumbers} screen workflow />
      <tbody>{diaryBody(vehicleDiaryRows(data.rows), onOpen)}</tbody>
    </ResponsiveTable>
  </div>;
}

export function VehicleDiaryPrint({ data, month }: { data: VehicleMonthDiary; month: string }) {
  const asset = data.assets[0];
  const rows = vehicleDiaryRows(data.rows.filter(row => row.official));
  const totals = diaryTotals(rows);
  return <section className="vehicle-diary-print" aria-label="Bản in nhật ký hoạt động">
    <table className="vehicle-diary-paper">
      <caption>
        <p><span className="vehicle-form-number">QT.KLHK.QLNL/01-BM04</span><span className="vehicle-form-english">SUMMARY TABLE OF MECHANICAL EQUIPMENT ACTIVITIES</span>{diaryTitle} · THÁNG {diaryMonthLabel(month)}</p>
        <dl>
          <div><dt>Mã MMTB</dt><dd>{asset?.code}</dd></div>
          <div><dt>Tên MMTB</dt><dd>{asset?.name}</dd></div>
          <div><dt>Kỳ báo cáo</dt><dd>{diaryDateLabel(data.from)} – {diaryDateLabel(data.to)}</dd></div>
        </dl>
      </caption>
      <Columns sections={diarySections} />
      <FormHead sections={diarySections} numbers={diaryNumbers} />
      <tbody>{diaryBody(rows)}</tbody>
      <tfoot><tr className="vehicle-form-total"><td colSpan={5}>Tổng cộng</td>{diaryColumns.slice(5).map(column => <td key={column.key}>{formatNumber(totals[column.key])}</td>)}</tr></tfoot>
    </table>
  </section>;
}

const fuelPrimaryColumns = fuelColumns.flatMap((column, index) => ['index', 'code', 'name', 'job', 'unit', 'quantity', 'standard', 'received', 'notes'].includes(column.key) ? [index] : []);

export function VehicleFuelReport({ data, print = false }: { data: VehicleMonthFuel; print?: boolean }) {
  const { rows, totals } = vehicleFuelRows(data);
  const heading = <FormHead sections={fuelSections} numbers={fuelColumnNumbers} screen={!print} />;
  const body = <tbody>{rows.map((row, index) => <tr key={index}>
    {fuelColumns.map(column => {
      const merged = fuelMergedKeys.has(column.key);
      if (merged && index > 0) return null;
      return <td key={column.key} rowSpan={merged && rows.length > 1 ? rows.length : undefined}
        className={column.key === 'job' || column.key === 'notes' ? 'vehicle-diary-text' : undefined}>{formatNumber(row[column.key])}</td>;
    })}
  </tr>)}<tr className="vehicle-form-total"><td colSpan={8}>Tổng cộng</td>{fuelColumns.slice(8).map(column => <td key={column.key}>{column.key === 'averagePrice' ? '' : formatNumber(totals[column.key])}</td>)}</tr></tbody>;
  if (print) return <section className="vehicle-diary-print" aria-label="Bản in bảng kê nhiên liệu">
    <table className="vehicle-diary-paper">
      <caption><p><span className="vehicle-form-number">QT.KLHK.QLNL/01-BM05</span><span className="vehicle-form-english">FUEL TABLE USED FOR MACHINERY EQUIPMENT</span>
        {fuelTitle}<span className="vehicle-form-english">TỪ {diaryDateLabel(data.from)} ĐẾN {diaryDateLabel(data.to)}</span></p></caption>
      <Columns sections={fuelSections} />
      {heading}
      {body}
    </table>
    <div className="vehicle-form-signatures">{fuelSignatures.map(label => <span key={label}>{label}</span>)}</div>
  </section>;
  return <div className="vehicle-diary-report overflow-hidden rounded-xl border border-slate-200 bg-white">
    <ResponsiveTable className="vehicle-diary-grid" aria-label="Bảng kê nhiên liệu trong tháng"
      primaryColumns={fuelPrimaryColumns} sortable={false} paginate={false}>
      {heading}
      {body}
    </ResponsiveTable>
  </div>;
}
