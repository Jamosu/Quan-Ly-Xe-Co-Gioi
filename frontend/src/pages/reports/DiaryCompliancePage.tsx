import { contactsForDay, sourceNames, contactRoleNames } from '../../utils/dataContactResponsibility';
import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { DataContact, fleetOperationsApi, OperationalReport, OperationQuery } from '../../api/fleetOperationsApi';
import { apiErrorMessage } from '../../api/apiError';
import { Button } from '../../components/common/Button';
import { ExcelExportButton } from '../../components/common/ExcelExportButton';
import { DataTable } from '../../components/data-display/DataTable';
import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { operationalWorkbook } from '../../utils/operationalReportExcel';
import { reportNumber, vehicleDayUrl } from '../dashboard/OperationalDashboard';
import { reportToday } from '../../utils/dailyReportForm';
const input = 'min-h-11 w-full rounded-xl border bg-white p-2 text-base sm:text-sm';

export const complianceLabels: Record<string, string> = { MISSING_BASIS: 'Chưa có căn cứ bàn giao', HISTORICAL_ONLY: 'Có nhật ký đã xác nhận', UNVERIFIED: 'Chưa đủ thời điểm gửi / xác nhận', ON_TIME: 'Đúng hạn', LATE: 'Đã bổ sung trễ', MISSING: 'Quá hạn chưa hoàn tất', PENDING: 'Chờ duyệt trong hạn', WITHIN_DEADLINE: 'Còn hạn chưa gửi' };
export function DiaryCompliancePage() {
  const [params] = useSearchParams();
  const next = new URLSearchParams(params);
  next.set('report', 'tuan-thu');
  return <Navigate to={`/bao-cao/hieu-qua-van-hanh?${next}`} replace />;
}

export function DiaryCompliancePanel({ data, query }: { data: OperationalReport; query: OperationQuery }) {
  const access = usePermissions(s => s.access);
  const { from = data.from, to = data.to, managementUnitId } = query;

  const [day, setDay] = useState(to);
  const [detail, setDetail] = useState<OperationalReport | null>(null), [contacts, setContacts] = useState<DataContact[]>([]);
  const [revision, setRevision] = useState(0), [error, setError] = useState(''), [notice, setNotice] = useState(''), [busy, setBusy] = useState(false), [loading, setLoading] = useState(false);
  const queryKey = JSON.stringify(query);
  useEffect(() => { setDay(to); }, [to]);
  useEffect(() => {
    const controller = new AbortController(); setDetail(null); setContacts([]); setError(''); setLoading(true);
    Promise.all([fleetOperationsApi.report({ ...query, reportCode: 'BC07', from: undefined, to: undefined, date: day }, controller.signal), fleetOperationsApi.contacts(managementUnitId, controller.signal)]).then(([daily, context]) => { if (controller.signal.aborted) return; setDetail(daily); setContacts(context.contacts); }).catch(e => { if (!controller.signal.aborted) setError(apiErrorMessage(e)); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [queryKey, day, revision, access]);
  const remind = async () => {
    if (!managementUnitId || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await fleetOperationsApi.remindCompliance(managementUnitId, day);
      const message = !result.missing ? 'Đơn vị không có xe-ngày quá hạn cần nhắc.'
        : !result.eligibleRecipients ? `${result.missing} xe-ngày quá hạn. Chưa có đầu mối đủ quyền nhận thông báo.`
        : !result.sent ? 'Đầu mối đã được nhắc hôm nay.'
        : `Đã gửi ${result.sent} thông báo mới cho ${result.missing} xe-ngày quá hạn.`;
      setNotice(result.sent && result.alreadySent ? `${message} ${result.alreadySent} đầu mối đã được nhắc hôm nay.` : message);
      setRevision(value => value + 1);
    } catch (error) { setError(apiErrorMessage(error)); }
    finally { setBusy(false); }
  };
  const responsibleOn = (unitId: number, date: string) => contactsForDay(contacts, unitId, date).map(row => `${row.user.fullName} (${contactRoleNames[row.contactRole]})`).join('; ') || 'Chưa có phân công trong ngày';
  const exportReport = () => { if (!data) return; const workbook = operationalWorkbook(data, 'BC07'); XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet((detail?.daily || []).map(row => ({ 'Ngày': row.date, 'Mã xe': row.code, 'Đơn vị cơ giới': data.units.find(unit => unit.id === row.managementUnitId)?.name, 'Kết quả': complianceLabels[row.compliance], 'Đầu mối trong ngày': responsibleOn(row.managementUnitId, row.date), 'Hết hạn D+3': row.deadline }))), 'Tuân thủ theo xe ngày'); XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(contacts.map(row => ({ 'Đơn vị cơ giới': data.units.find(unit => unit.id === row.managementUnitId)?.name, 'Đầu mối': row.user.fullName, 'Nguồn': sourceNames[row.sourceCode || 'XN'], 'Vai trò': contactRoleNames[row.contactRole], 'Ủy quyền đầu mối': row.delegatesContactId, 'Từ': row.effectiveFrom, 'Đến': row.effectiveTo, 'Kết thúc sớm': row.revokedAt, 'Lý do': row.reason, 'Người phân công': row.assignedBy.fullName }))), 'Lịch sử phân công'); XLSX.writeFile(workbook, `Tuan_thu_${from}_${to}.xlsx`); };
  return <div className="space-y-4">
    {error && <p role="alert" className="text-red-700">{error}</p>}{notice && <p role="status" className="text-emerald-800">{notice}</p>}{loading && <p role="status">Đang tải tuân thủ…</p>}
    {data && <><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[['Đúng hạn', data.compliance.onTime], ['Đã bổ sung trễ', data.compliance.late], ['Quá hạn chưa hoàn tất', data.compliance.missing], ['Tỷ lệ đúng hạn', data.compliance.onTimeRate == null ? '—' : `${reportNumber(data.compliance.onTimeRate)}%`]].map(([label, value]) => <div key={String(label)} className="rounded-xl border bg-white p-3"><p className="text-sm text-slate-600">{label}</p><b>{value}</b></div>)}</div><p className="text-sm text-slate-600">Tỷ lệ = {data.compliance.dueOnTime}/{data.compliance.dueDays} xe-ngày đã hết hạn được nhập và xác nhận đúng hạn. Xe-ngày còn hạn tách riêng. {data.compliance.unverified} xe-ngày đã duyệt nhưng thiếu thời điểm gửi/xác nhận; khi có trong mẫu số thì chưa kết luận tỷ lệ. Không tự áp dụng mức 95%, chế tài hoặc mốc nhắc D+1 chưa được ban hành.</p><DataTable title="Tuân thủ D+3 theo đơn vị cơ giới" data={data.unitSummary} useGlobalFilters={false} showExport={false} columns={[{ key: 'name', title: 'Đơn vị cơ giới' }, { key: 'onTime', title: 'Đúng hạn', render: row => row.compliance.onTime }, { key: 'late', title: 'Trễ', render: row => row.compliance.late }, { key: 'missing', title: 'Quá hạn chưa hoàn tất', render: row => row.compliance.missing }, { key: 'pending', title: 'Chờ duyệt trong hạn', render: row => row.compliance.pending }, { key: 'rate', title: 'Đúng hạn (%)', render: row => reportNumber(row.compliance.onTimeRate) }]} />
    {!!data.missingBasisDays && <p className="text-sm text-amber-800">{data.missingBasisDays} xe-ngày chưa có căn cứ bàn giao trong kỳ, cần đối soát.</p>}
    <DataTable title="Trách nhiệm dữ liệu cơ giới trong kỳ" data={data.contactCompliance} useGlobalFilters={false} showExport={false} columns={[{ key: 'name', title: 'Đầu mối' }, { key: 'contactRole', title: 'Vai trò', render: row => contactRoleNames[row.contactRole] }, { key: 'expected', title: 'Xe-ngày được giao', render: row => row.compliance.expectedDays }, { key: 'onTime', title: 'Đúng hạn', render: row => row.compliance.onTime }, { key: 'late', title: 'Trễ', render: row => row.compliance.late }, { key: 'missing', title: 'Quá hạn chưa hoàn tất', render: row => row.compliance.missing }, { key: 'rate', title: 'Đúng hạn (%)', render: row => reportNumber(row.compliance.onTimeRate) }]} /><p className="text-sm text-slate-600">{data.unassignedDays} xe-ngày chưa có phân công đầu mối trong kỳ. Không cộng dồn các dòng chính/dự phòng để tính tổng đơn vị; không gán trách nhiệm ngược thời gian trước ngày hiệu lực.</p>
    <div className="flex flex-wrap items-end gap-3"><label>Ngày xem xe<input className={input} type="date" aria-label="Ngày xe tuân thủ" max={reportToday()} value={day} onChange={e => { setDay(e.target.value); setNotice(''); }} /></label>{canUseScreen('diaryCompliance', 'create') && <Button disabled={!managementUnitId || busy || loading} onClick={() => void remind()}>Nhắc đầu mối đơn vị đã chọn</Button>}{canUseScreen('diaryCompliance', 'export') && <ExcelExportButton variant="outline" disabled={loading || !data} onExport={exportReport}>Xuất chi tiết tuân thủ</ExcelExportButton>}</div>
    <DataTable title={`Xe-ngày ${day}`} data={detail?.daily || []} useGlobalFilters={false} showExport={false} primaryColumns={['code', 'result', 'responsible', 'actions']} columns={[{ key: 'code', title: 'Mã xe' }, { key: 'name', title: 'Tên xe/MMTB' }, { key: 'result', title: 'Kết quả', render: row => complianceLabels[row.compliance] }, { key: 'responsible', title: 'Đầu mối trong ngày', render: row => responsibleOn(row.managementUnitId, row.date) }, { key: 'deadline', title: 'Hết hạn D+3', render: row => row.deadline ? new Date(row.deadline).toLocaleString('vi-VN') : '—' }, { key: 'actions', title: 'Tác vụ', render: row => canUseScreen('vehicleActivityReport') && <Link className="inline-flex min-h-11 items-center text-emerald-800 underline" to={vehicleDayUrl(row.assetKey, row.date, row.managementUnitId)}>Xem ngày</Link> }]} />
    <p className="rounded-xl bg-amber-50 p-3 text-sm">GNVC: {data.integrations.GNVC}. Xe công vụ: {data.integrations.COMPANY_CAR}. {data.sanctions}</p></>}
  </div>;
}
