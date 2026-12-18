import { SelectText } from '../../components/common/SelectText';
import React, { useCallback, useEffect, useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { apiClient } from '../../api/client';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { canEditCatalog, isCatalogAdmin } from '../../config/fleetCatalogs';
import { POLICY_HOURS, POLICY_KM, POLICY_DAILY_CHECKLIST, policyChecklist } from '../../data/maintenancePolicy';
import { useAppStore } from '../../store/useAppStore';

interface Standard {
  id: number; code: string; name: string; seriesCode: string;
  version: number;
  metric: 'ENGINE_HOUR' | 'ODOMETER_KM'; warningPercent: number; explanationPercent: number;
  isDefault?: boolean;
  repeatAfterMax: boolean; status: 'DRAFT' | 'ACTIVE' | 'INACTIVE';
  milestones: { meterValue: number; label?: string; checklistTemplateJson?: Record<string, unknown> }[];
  bdc1ChecklistJson?: Record<string, unknown>; createdAt?: string; createdBy?: { fullName: string }; updatedAt: string; updatedBy?: { fullName: string };
}
const emptyForm = { id: 0, code: '', name: '', metric: 'ENGINE_HOUR' as Standard['metric'], warningPercent: '80', explanationPercent: '110', repeatAfterMax: true, milestones: '', dailyChecklist: '' };
const inputClass = 'mt-1 w-full rounded-xl border border-slate-200 px-3 py-2 text-sm';
const unwrap = (response: any) => response.data?.data || response.data;

export const MaintenanceStandardsCatalogPage: React.FC = () => {
  const user = useAppStore((state) => state.currentUser);
  const canEdit = canEditCatalog(user);
  const canDelete = isCatalogAdmin(user);
  const [checklists, setChecklists] = useState<Record<string, string>>({});
  const [milestoneLabels, setMilestoneLabels] = useState<Record<string, string>>({});
  const [items, setItems] = useState<Standard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [form, setForm] = useState<typeof emptyForm | null>(null);
  const [source, setSource] = useState<Standard | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const [saving, setSaving] = useState(false);
  const [coverage, setCoverage] = useState<{ defaults: Standard[]; vehicles: number; implements: number; pendingMeters: number; hourVehicles: number; kmVehicles: number } | null>(null);
  const loadPolicy = (metric: Standard['metric'], nextForm = form) => {
    if (!nextForm) return;
    const values = metric === 'ENGINE_HOUR' ? POLICY_HOURS : POLICY_KM;
    setForm({ ...nextForm, metric, milestones: values.join(', '), explanationPercent: '110', dailyChecklist: Object.keys(POLICY_DAILY_CHECKLIST).join('\n') });
    setChecklists(Object.fromEntries(values.map((value, index) => [value, Object.keys(policyChecklist(index)).join('\n')])));
    setMilestoneLabels(Object.fromEntries(values.map((value) => [value, `BDC2 · ${value} ${metric === 'ENGINE_HOUR' ? 'giờ' : 'km'}`])));
  };
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const responses = await Promise.all([apiClient.get('/maintenance/standards'), canDelete ? apiClient.get('/maintenance/policy-coverage') : Promise.resolve(null)]);
      const standards = unwrap(responses[0]);
      if (!Array.isArray(standards)) throw new Error('Invalid response');
      setItems(standards);
      setCoverage(responses[1] ? unwrap(responses[1]) : null);
    } catch { setError('Không tải được định mức bảo dưỡng. Vui lòng thử lại.'); }
    finally { setLoading(false); }
  }, [canDelete]);
  useEffect(() => { void load(); }, [load]);
  const open = (item?: Standard, view = false) => {
    setError(''); setReadOnly(view); setSource(item || null);
    if (!item) { loadPolicy('ENGINE_HOUR', { ...emptyForm }); return; }
    setChecklists(Object.fromEntries((item?.milestones || []).map((milestone) => [milestone.meterValue, Object.keys(milestone.checklistTemplateJson || {}).join('\n')])));
    setMilestoneLabels(Object.fromEntries((item?.milestones || []).map((milestone) => [milestone.meterValue, milestone.label || ''])));
    setForm({ id: item.status === 'DRAFT' || view ? item.id : 0, code: view || item.status === 'DRAFT' ? item.code : '', name: item.name, metric: item.metric, warningPercent: String(item.warningPercent), explanationPercent: String(item.explanationPercent), repeatAfterMax: item.repeatAfterMax, milestones: item.milestones.map((milestone) => milestone.meterValue).join(', '), dailyChecklist: Object.keys(item.bdc1ChecklistJson || {}).join('\n') });
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault(); if (!form || !canEdit) return;
    const values = form.milestones.split(/[,;\s]+/).filter(Boolean).map(Number);
    if (!values.length || values.some((value) => !Number.isFinite(value) || value <= 0) || new Set(values).size !== values.length) { setError('Các mốc phải là số dương, không trùng nhau.'); return; }
    if (!form.code.trim() || !form.name.trim()) { setError('Mã và tên định mức là bắt buộc.'); return; }
    setSaving(true); setError('');
    const payload = { code: form.code.trim(), name: form.name.trim(), metric: form.metric, warningPercent: Number(form.warningPercent), explanationPercent: Number(form.explanationPercent), repeatAfterMax: form.repeatAfterMax, bdc1ChecklistJson: form.dailyChecklist === Object.keys(source?.bdc1ChecklistJson || {}).join('\n') ? source?.bdc1ChecklistJson : Object.fromEntries(form.dailyChecklist.split('\n').map((name) => name.trim()).filter(Boolean).map((name) => [name, false])), milestones: values.map((meterValue) => {
      const existing = source?.milestones.find((item) => Number(item.meterValue) === meterValue);
      return { meterValue, label: milestoneLabels[meterValue] || existing?.label, checklistTemplateJson: checklists[meterValue] === Object.keys(existing?.checklistTemplateJson || {}).join('\n') ? existing?.checklistTemplateJson : Object.fromEntries((checklists[meterValue] || '').split('\n').map((name) => name.trim()).filter(Boolean).map((name) => [name, false])) };
    }) };
    try {
      if (form.id) await apiClient.patch(`/maintenance/standards/${form.id}`, payload);
      else await apiClient.post('/maintenance/standards', { ...payload, ...(source ? { sourceStandardId: source.id } : {}) });
      setForm(null); await load();
    } catch (err: any) { setError(err.response?.data?.message || 'Không lưu được định mức. Kiểm tra mã trùng và quyền truy cập.'); }
    finally { setSaving(false); }
  };
  const deactivate = async () => {
    if (!source || !canEdit || readOnly || saving) return;
    setSaving(true); setError('');
    try { await apiClient.post(`/maintenance/standards/${source.id}/deactivate`); setForm(null); await load(); }
    catch (err: any) { setError(err.response?.data?.message || 'Không ngưng áp dụng được định mức.'); }
    finally { setSaving(false); }
  };

  const activate = async (item: Standard) => {
    if (!canEdit || saving || !window.confirm(`Kích hoạt "${item.name}" phiên bản ${item.version} để người dùng chọn cho xe? Cấu hình xe đang dùng được giữ nguyên.`)) return;
    setSaving(true); setError('');
    try { await apiClient.post(`/maintenance/standards/${item.id}/activate`); await load(); }
    catch { setError('Không kích hoạt được định mức. Vui lòng tải lại để kiểm tra trạng thái.'); }
    finally { setSaving(false); }
  };
  const columns: Column<Standard>[] = [
    { key: 'name', title: 'Định mức', render: (row) => <div><b>{row.name}</b><p className="text-xs text-slate-500">{row.code} · Phiên bản {row.version}</p></div> },
    { key: 'milestones', title: 'Bộ đo & Các mốc', render: (row) => <div className="max-w-sm whitespace-normal text-xs"><b>{row.metric === 'ENGINE_HOUR' ? 'Giờ máy' : 'Kilômét'}</b><p className="mt-1 text-slate-500">{row.milestones.map((item) => Number(item.meterValue).toLocaleString('vi-VN')).join(' · ')}</p></div> },
    { key: 'thresholds', title: 'Ngưỡng cảnh báo', render: (row) => <p className="text-xs">Cảnh báo {row.warningPercent}% · Giải trình {row.explanationPercent}%</p> },
    { key: 'repeatAfterMax', title: 'Lặp lại bộ mốc', render: (row) => row.repeatAfterMax ? 'Có' : 'Không' },
    { key: 'activation', title: 'Áp dụng', render: (row) => row.status !== 'ACTIVE' && canEdit ? <Button size="sm" variant="outline" disabled={saving} onClick={() => void activate(row)}>Kích hoạt</Button> : 'Có thể chọn cho xe' },
    { key: 'status', title: 'Trạng thái', align: 'center', width: '130px', render: (row) => <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${row.status === 'ACTIVE' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : row.status === 'DRAFT' ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>{{ ACTIVE: 'Đang áp dụng', DRAFT: 'Nháp', INACTIVE: 'Ngưng áp dụng' }[row.status]}</span> },
    { key: 'user', title: 'User', align: 'center', width: '70px', render: (row) => <AuditUserPopover createdDate={row.createdAt || "—"} createdUser={row.createdBy?.fullName || "—"} updatedDate={row.updatedAt} updatedUser={row.updatedBy?.fullName || '—'} /> },
    { key: 'actions', title: 'Tác vụ', align: 'center', width: '110px', render: (row) => <TableRowActions onView={() => open(row, true)} onEdit={() => open(row)} editTitle={row.status === 'DRAFT' ? 'Chỉnh sửa bản nháp' : 'Tạo phiên bản mới'} disabledEdit={!canEdit} onDelete={canDelete ? () => { if (window.confirm(`Xóa định mức "${row.name}"?`)) void apiClient.delete(`/maintenance/standards/${row.id}`).then(load).catch((err) => setError(err.response?.data?.message || 'Không xóa được định mức.')); } : undefined} /> },
  ];
  return <div className="space-y-5">
    <h1 className="sr-only">Định mức bảo dưỡng</h1>
    <section aria-label="Định mức mặc định từ file bảo dưỡng" className="rounded-2xl border border-slate-200 border-b-[3px] border-b-emerald-500 bg-white p-4 text-sm shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-bold text-slate-900">Mặc định theo Quy định bảo dưỡng THACO AGRI · 24/07/2023</h2><Button size="sm" variant="outline" icon={<Download className="h-4 w-4" />} onClick={() => void apiClient.get('/catalogs/reference-documents/maintenance', { responseType: 'blob' }).then((response) => {
        const url = URL.createObjectURL(response.data); const link = document.createElement('a'); link.href = url; link.download = 'Quy định bảo dưỡng.pdf'; link.click(); URL.revokeObjectURL(url);
      }).catch(() => setError('Không tải được file quy định bảo dưỡng.'))}>Tải file quy định</Button></div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div><h3 className="font-semibold">MMTB · Giờ máy (h)</h3><p className="mt-1 text-slate-600">{POLICY_HOURS.map((value) => value.toLocaleString('vi-VN')).join(' · ')}</p></div>
        <div><h3 className="font-semibold">Phương tiện vận chuyển · Kilômét (km)</h3><p className="mt-1 text-slate-600">{POLICY_KM.map((value) => value.toLocaleString('vi-VN')).join(' · ')}</p></div>
      </div>
      <p className="mt-3 text-slate-600">BDC1 mỗi ngày. BDC2 theo giờ máy hoặc km. Vượt chu kỳ 10% cần giải trình. Mốc và checklist điền theo bộ đo.</p>
      {coverage && <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-emerald-900">Đã gắn bộ giờ cho {(coverage.hourVehicles || 0).toLocaleString('vi-VN')} xe; bộ km cho {(coverage.kmVehicles || 0).toLocaleString('vi-VN')} xe. Mỗi xe tối đa một bộ của mỗi cách tính.</p>}
    </section>
    <p className="rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-900">Kích hoạt để dùng cho xe. Xe giữ bộ đã gắn đến khi bạn đổi.</p>
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}

    <DataTable catalogFields={[
      { key: 'code', label: 'Mã', text: true }, { key: 'name', label: 'Tên định mức' }, { key: 'version', label: 'Phiên bản' },
      { key: 'metric', label: 'Bộ đo', value: (row) => row.metric === 'ENGINE_HOUR' ? 'Giờ máy' : 'Kilômét' }, { key: 'milestones', label: 'Các mốc bảo dưỡng', text: true, value: (row) => row.milestones.map((item) => item.meterValue).join(', ') },
      { key: 'warningPercent', label: 'Ngưỡng cảnh báo (%)' }, { key: 'explanationPercent', label: 'Ngưỡng giải trình (%)' }, { key: 'repeatAfterMax', label: 'Lặp lại bộ mốc', value: (row) => row.repeatAfterMax ? 'Có' : 'Không' },
      { key: 'bdc1Checklist', label: 'Hạng mục BDC1', text: true, value: (row) => Object.keys(row.bdc1ChecklistJson || {}).join(', ') }, { key: 'bdc2Checklist', label: 'Hạng mục BDC2', text: true, value: (row) => row.milestones.flatMap((item) => Object.keys(item.checklistTemplateJson || {})).join(', ') },
      { key: 'status', label: 'Trạng thái', value: (row) => ({ ACTIVE: 'Đang áp dụng', DRAFT: 'Nháp', INACTIVE: 'Ngưng áp dụng' }[row.status]) },
    ]} title="Danh sách định mức" data={items} columns={columns} isLoading={loading} useGlobalFilters={false} searchKeys={['name', 'code']} actions={canEdit && <Button icon={<Plus className="h-4 w-4" />} onClick={() => open()}>Thêm định mức</Button>} />
    <Modal hideFooter isOpen={!!form} onClose={() => { if (!saving) setForm(null); }} title={readOnly ? 'Chi tiết định mức' : form?.id ? 'Chỉnh sửa bản nháp' : 'Tạo phiên bản định mức'} size="lg">
      {form && <form onSubmit={save} className="space-y-4">
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <fieldset disabled={readOnly || saving} className="grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-semibold">Mã định mức *<input required className={inputClass} value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} /></label>
          <label className="text-xs font-semibold">Tên định mức *<input required className={inputClass} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>

          <label className="text-xs font-semibold">Bộ đo<SelectText disabled={!!source || readOnly || saving} className={inputClass} value={form.metric} onChange={value => {
            const metric = value as Standard['metric'];
            if (source) setForm({ ...form, metric }); else loadPolicy(metric);
          }}><option value="ENGINE_HOUR">Giờ máy</option><option value="ODOMETER_KM">Kilômét</option></SelectText></label>
          <label className="text-xs font-semibold">Ngưỡng cảnh báo (%)<input required type="number" min="1" max="99.99" step="0.01" className={inputClass} value={form.warningPercent} onChange={(event) => setForm({ ...form, warningPercent: event.target.value })} /></label>
          <label className="text-xs font-semibold">Ngưỡng giải trình (%)<input required type="number" min="100" step="0.01" className={inputClass} value={form.explanationPercent} onChange={(event) => setForm({ ...form, explanationPercent: event.target.value })} /></label>
          <div className="sm:col-span-2"><Button type="button" variant="outline" onClick={() => loadPolicy(form.metric)}>Nạp lại mốc & hạng mục từ file</Button><p className="mt-2 text-xs font-normal text-slate-500">Mốc và hạng mục theo trang 3–4. Ngưỡng nhắc và lịch lặp theo cấu hình.</p></div>
          <label className="text-xs font-semibold sm:col-span-2">Các mốc bảo dưỡng *<textarea required placeholder="Nhập các mốc, phân cách bằng dấu phẩy" className={inputClass} value={form.milestones} onChange={(event) => setForm({ ...form, milestones: event.target.value })} /></label>
          <label className="text-xs font-semibold sm:col-span-2">Hạng mục BDC1 hằng ngày (mỗi dòng một công việc)<textarea rows={5} className={inputClass} value={form.dailyChecklist} onChange={(event) => setForm({ ...form, dailyChecklist: event.target.value })} /></label>
          {form.milestones.split(/[,;\s]+/).filter(Boolean).map(Number).filter((value, index, list) => Number.isFinite(value) && value > 0 && list.indexOf(value) === index).map((value) => <div key={value} className="sm:col-span-2 rounded-xl border border-slate-200 p-3"><label className="block text-xs font-semibold">Tên mốc {value} {form.metric === 'ENGINE_HOUR' ? 'giờ' : 'km'}<input className={inputClass} value={milestoneLabels[value] || ''} onChange={(event) => setMilestoneLabels({ ...milestoneLabels, [value]: event.target.value })} /></label><label className="mt-3 block text-xs font-semibold">Hạng mục BDC2 (mỗi dòng một công việc)<textarea rows={4} className={inputClass} value={checklists[value] || ''} onChange={(event) => setChecklists({ ...checklists, [value]: event.target.value })} /></label></div>)}
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={form.repeatAfterMax} onChange={(event) => setForm({ ...form, repeatAfterMax: event.target.checked })} />Lặp lại bộ mốc sau mốc lớn nhất</label>
        </fieldset>
        <div className="flex justify-end gap-2 border-t pt-4"><Button type="button" variant="outline" disabled={saving} onClick={() => setForm(null)}>Đóng</Button>{!readOnly && canEdit && <Button type="submit" disabled={saving}>{saving ? 'Đang lưu…' : 'Lưu bản nháp'}</Button>}{!readOnly && canEdit && source && source.status !== 'INACTIVE' && <Button type="button" variant="outline" disabled={saving} onClick={() => void deactivate()}>Ngưng hoạt động</Button>}</div>
      </form>}
    </Modal>
  </div>;
};
