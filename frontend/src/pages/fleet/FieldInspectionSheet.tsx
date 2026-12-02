import { type ReactNode } from 'react';
import { ResponsiveTable } from '../../components/data-display/ResponsiveTable';
import { TableActionCell } from '../../components/data-display/TableActionCell';

export interface InspectionSheetRow {
  key: string; number: number; assetCode: string; assetName: string; unitName: string;
  inspectedAt: string; classification: string; description: string;
  directResponsible?: string; indirectResponsible1?: string; indirectResponsible2?: string;
  operationsManager?: string; documents: ReactNode; notes?: string;
  status: ReactNode; user?: ReactNode; actions?: ReactNode;
}

const chip = 'inline-block rounded-full px-2 py-1 font-medium';
const classificationClass: Record<string, string> = {
  'Vận hành': chip + ' bg-rose-50 text-rose-800',
  BDC1: chip + ' bg-amber-50 text-amber-900',
  Khác: chip + ' bg-sky-50 text-sky-800',
};

export function FieldInspectionSheet({ rows, loading = false, preview = false }: { rows: InspectionSheetRow[]; loading?: boolean; preview?: boolean }) {
  const date = (value: string) => value && Number.isFinite(+new Date(value)) ? new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Bangkok' }) : value || '—';
  return <div className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
    <ResponsiveTable aria-label={preview ? 'Xem trước biên bản Excel' : 'Lịch sử ghi nhận sự việc'} primaryColumns={preview ? [0, 1, 2, 3, 4, 5, 6, 11, 13] : [0, 1, 2, 3, 4, 5, 6, 11, 13, 14, 15]} className="w-full text-left text-xs [&_th]:bg-emerald-50 [&_th]:p-2 [&_th]:text-center [&_th]:font-semibold [&_td]:p-2 [&_td]:align-top [&_td]:whitespace-pre-wrap [&_td]:break-words">
      <thead>
        <tr>
          {[
            [preview ? 'Dòng Excel' : 'STT', 36], ['Mã MMTB', 76], ['Tên MMTB', 84],
            ['Đơn vị', 70], ['Thời gian', 66], ['Phân loại', 62], ['Tóm tắt nội dung', 134],
          ].map(([label, width]) => <th key={label} scope="col" rowSpan={2} style={{ width, minWidth: width }}>{label}</th>)}
          <th scope="colgroup" colSpan={4}>Trách nhiệm</th>
          {[
            ['Tệp biên bản (BB ghi nhận + hình ảnh)', 76], ['Ghi chú', 60],
            [preview ? 'Kết quả kiểm tra' : 'Trạng thái', 64],
          ].map(([label, width]) => <th key={label} scope="col" rowSpan={2} style={{ width, minWidth: width }}>{label}</th>)}
          {!preview && <>
            <th scope="col" rowSpan={2} style={{ width: 44, minWidth: 44 }}>User</th>
            <th scope="col" rowSpan={2} style={{ width: 70, minWidth: 70 }}>Tác vụ</th>
          </>}
        </tr>
        <tr>{['Trực tiếp', 'Gián tiếp 1', 'Gián tiếp 2', 'P.QLVH'].map(label =>
          <th key={label} scope="col" style={{ width: 66, minWidth: 66 }}>{label}</th>)}</tr>
      </thead>
      <tbody>{loading ? <tr><td colSpan={preview ? 14 : 16} role="status">Đang tải biên bản…</td></tr> : rows.length ? rows.map(row => <tr key={row.key}>
        <td>{row.number}</td><td className="font-semibold text-emerald-900">{row.assetCode}</td><td>{row.assetName}</td><td>{row.unitName}</td>
        <td>{date(row.inspectedAt)}</td><td><span className={classificationClass[row.classification] ?? classificationClass.Khác}>{row.classification || "—"}</span></td><td>{row.description}</td>
        <td>{row.directResponsible || '—'}</td><td>{row.indirectResponsible1 || '—'}</td><td>{row.indirectResponsible2 || '—'}</td><td>{row.operationsManager || '—'}</td>
        <td>{row.documents}</td><td>{row.notes || '—'}</td><td>{row.status}</td>
        {!preview && <><td>{row.user}</td><td><TableActionCell>{row.actions}</TableActionCell></td></>}
      </tr>) : <tr><td colSpan={preview ? 14 : 16}>Chưa có biên bản trong phạm vi đang chọn.</td></tr>}</tbody>
    </ResponsiveTable>
  </div>;
}
