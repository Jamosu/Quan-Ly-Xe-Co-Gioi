import { Modal } from '../../components/common/Modal';
import { statusLabel } from '../../components/operations/OperationUi';
import { BCN_SOURCE_FIELDS, DispatchReportRow } from '../../utils/dispatchOrderReport';

const time = (value?: string | null) => value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
const metrics = [
  ['actualOutput', 'Khối lượng'], ['outputUnit', 'ĐVT'], ['meterStart', 'Đồng hồ bắt đầu'], ['meterEnd', 'Đồng hồ kết thúc'],
  ['actualHours', 'Giờ làm việc'], ['idleHours', 'Giờ nghỉ'], ['fuelRate', 'Định mức nhiên liệu'],
  ['standardFuel', 'Tiêu hao theo định mức (lít)'], ['receivedFuel', 'Nhiên liệu thực nhận (lít)'], ['notes', 'Ghi chú'],
];
export function DispatchComparisonModal({ row, onClose }: { row: DispatchReportRow; onClose: () => void }) {
  const data = row.comparison;
  if (row.fleetDiary) return <Modal isOpen onClose={onClose} title={`Nhật ký đã duyệt #${row.fleetDiary.reportId}`} size="3xl" hideFooter>
    <div className="grid gap-3 break-words text-sm sm:grid-cols-2">
      <p><b>Nguồn:</b> {row.source}</p><p><b>Đơn vị:</b> {row.unitName}</p>
      <p><b>Người nhập:</b> {row.enteredBy}</p><p><b>Nhập lần đầu:</b> {time(row.firstEnteredAt)}</p>
      <p><b>Trưởng Cơ giới XN duyệt:</b> {row.fleetDiary.approvedBy}</p><p><b>Thời điểm duyệt:</b> {time(row.fleetDiary.approvedAt)}</p>
      <p><b>Ngày làm việc:</b> {row.values.workDate}</p><p><b>Nhân sự vận hành:</b> {row.values.operatorName}</p>
      <p><b>Xe/MMTB thực hiện:</b> {row.values.equipmentCode} · {row.values.equipmentName}</p><p><b>Thiết bị gắn kéo:</b> {row.fleetDiary.implementName || '—'}</p>
      <p><b>Công việc được giao:</b> {row.fleetDiary.assignmentTitle || '—'}</p><p><b>Hạng mục:</b> {row.values.jobCode} · {row.values.jobName}</p>
      <p><b>Khu vực - Vị trí làm việc:</b> {row.values.workLocation}</p><p><b>Đội trưởng quản lý:</b> {row.values.teamLeaderName || '—'}</p>
      <p><b>Tổng giờ/km hoạt động:</b> {row.values.operatingTotal ?? '—'}</p>
      {metrics.map(([key, label]) => <p key={key} className={key === 'notes' ? 'whitespace-pre-wrap sm:col-span-2' : ''}><b>{label}:</b> {row.values[key] ?? '—'}</p>)}
    </div>
  </Modal>;
  if (!data) return <Modal isOpen onClose={onClose} title={`Chi tiết kết quả ${row.values.equipmentCode || row.orderCode || ''}`} size="3xl" hideFooter>
    <div className="grid gap-3 text-sm sm:grid-cols-2">
      <p><b>Nguồn:</b> {row.source}</p><p><b>Đơn vị:</b> {row.unitName}</p>
      <p><b>User nhập:</b> {row.enteredBy || '—'}</p><p><b>Ngày làm việc:</b> {row.values.workDate || '—'}</p>
      <p><b>Mã lệnh:</b> {row.orderCode || '—'}</p><p><b>Trạng thái hồ sơ:</b> {row.status ? statusLabel(row.status) : '—'}</p>
      {row.importSource && <>
        <p><b>File:</b> {row.importSource.fileName}</p><p><b>Sheet / dòng:</b> {row.importSource.sheetName} · Dòng {row.importSource.rowNumber ?? '—'}</p>
        {row.importSource.format === 'BCN23' && BCN_SOURCE_FIELDS.map(field => <p key={field.index}><b>{field.label}:</b> {row.importSource!.values[field.index] ?? '—'}</p>)}
      </>}
      <p className="whitespace-pre-wrap sm:col-span-2"><b>Ghi chú:</b> {row.values.notes || ''}</p>
      <p className="text-xs text-slate-500 sm:col-span-2">Dữ liệu từ tệp nhập. Xác nhận và lịch sử nhận lệnh xem tại nguồn.</p>
    </div>
  </Modal>;
  const entries = [data.planned, data.driver, data.manager];
  return <Modal isOpen onClose={onClose} title={`Đối chiếu lệnh ${row.orderCode}`} size="3xl" hideFooter>
    <div className="space-y-4">
      {data.assignmentReleased && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Đã thu hồi phân công. Xe và tài xế bên dưới thuộc lần giao trước.</p>}
      <div className="grid gap-2 text-sm sm:grid-cols-2">
        <p><b>Đơn vị:</b> {row.unitName}</p><p><b>Trạng thái lệnh:</b> {statusLabel(row.status || '')}</p>
        <p><b>Nguồn:</b> {row.source}</p><p><b>User nhập báo cáo:</b> {row.enteredBy || 'Chưa nhập báo cáo'}</p>
        <p><b>Xe:</b> {row.values.equipmentCode} · {row.values.equipmentName}</p><p><b>Tài xế:</b> {row.values.operatorName || 'Chưa phân công'}</p>
        <p><b>Công việc:</b> {row.values.jobCode} · {row.values.jobName}</p><p><b>Địa điểm:</b> {row.values.workLocation}</p>
        <p><b>Từ giờ:</b> {time(data.startAt)}</p><p><b>Đến giờ:</b> {time(data.endAt)}</p>
        <p><b>Thiết bị gắn kéo:</b> {data.implementName || '—'}</p><p><b>Trạng thái công việc:</b> {statusLabel(row.workOrderStatus || '')}</p>
      </div>
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full min-w-[620px] table-fixed text-sm" aria-label="Đối chiếu dự kiến, tài xế và nhân sự quản lý">
          <thead className="bg-emerald-50 text-emerald-950"><tr>{['Thông tin', 'Dự kiến khi lập lệnh', 'Tài xế nhập', 'Nhân sự quản lý nhập'].map(label => <th key={label} className="border-b p-3 text-center">{label}</th>)}</tr></thead>
          <tbody>
            <tr className="border-b"><th className="p-3 text-left">Người nhập</th>{entries.map((entry, index) => <td key={index} className="break-words p-3 align-top">{entry?.enteredBy || (index === 1 && data.driverHistoryMissing ? 'Báo cáo cũ chưa có bản lưu số liệu' : 'Chưa nhập')}<p className="mt-1 text-xs text-slate-500">{time(entry?.enteredAt)}</p></td>)}</tr>
            <tr className="border-b"><th className="p-3 text-left">Trạng thái bản nhập</th>{entries.map((entry, index) => <td key={index} className="p-3">{index === 0 ? 'Kế hoạch' : entry ? statusLabel(entry.status) : '—'}</td>)}</tr>
            {metrics.map(([key, label]) => <tr key={key} className="border-b last:border-0"><th className="p-3 text-left font-medium">{label}</th>{entries.map((entry, index) => <td key={index} className="break-words p-3 text-center">{entry?.values[key] ?? '—'}</td>)}</tr>)}
            <tr className="border-b"><th className="p-3 text-left font-medium">Tiêu hao báo cáo (lít)</th>{entries.map((entry, index) => <td key={index} className="p-3 text-center">{entry?.fuelLiters ?? '—'}</td>)}</tr>
            <tr><th className="p-3 text-left font-medium">Lý do quản lý nhập</th><td colSpan={3} className="p-3">{data.manager?.reason || '—'}</td></tr>
          </tbody>
        </table>
      </div>
      <p className="rounded-lg bg-slate-50 p-3 text-sm"><b>Xác nhận kết quả:</b> {data.reviewedAt ? `${data.reviewedBy || 'Không còn thông tin người xác nhận'} · ${time(data.reviewedAt)}` : 'Chưa xác nhận'}{row.reportStatus && ` · ${statusLabel(row.reportStatus)}`}</p>
      <p className="text-xs text-slate-500">Số liệu để đối chiếu. Kết quả nghiệm thu lấy từ Điều phối.</p>
    </div>
  </Modal>;
}
