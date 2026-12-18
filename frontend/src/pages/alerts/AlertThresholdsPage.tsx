import { canUseScreen, usePermissions } from '../../store/usePermissions';
import { SelectText } from '../../components/common/SelectText';
import React, { useCallback, useEffect, useState } from 'react';
import { apiClient } from '../../api/client';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { useAppStore } from '../../store/useAppStore';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { Modal } from '../../components/common/Modal';
import { canEditCatalog, isCatalogAdmin } from '../../config/fleetCatalogs';
import { ALERT_CATEGORY_LABELS } from '../../utils/alertNavigation';

interface AlertRuleItem {
  id: number;
  code: string;
  name: string;
  description?: string;
  category: string;
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  status: 'DRAFT' | 'ACTIVE' | 'DISABLED';
  configJson?: Record<string, unknown>;
  updatedBy?: { fullName: string };
  updatedAt: string;
}

export const AlertThresholdsPage: React.FC<{ fleetCatalog?: boolean; embedded?: boolean }> = ({ fleetCatalog = false, embedded = false }) => {
  const Heading = embedded ? 'h2' : 'h1';
  const currentUser = useAppStore((state) => state.currentUser);
  const [rules, setRules] = useState<AlertRuleItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<AlertRuleItem['status'] | 'ALL'>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedRule, setSelectedRule] = useState<AlertRuleItem | null>(null);
  const [readOnly, setReadOnly] = useState(true);
  const [saving, setSaving] = useState(false);
  const access = usePermissions(s => s.access);
  const delegated = fleetCatalog && !!access?.groupId && access.isActive;
  const canEdit = canEditCatalog(currentUser) || delegated && canUseScreen('gpsRuleCatalog','edit');
  const canCreate = canEditCatalog(currentUser) || delegated && canUseScreen('gpsRuleCatalog','create');
  const canDelete = isCatalogAdmin(currentUser) || delegated && canUseScreen('gpsRuleCatalog','delete');
  const canSave = selectedRule?.id ? canEdit : canCreate;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const response = await apiClient.get('/alerts/rules');
      const payload = response.data?.data || response.data;
      const items: AlertRuleItem[] = Array.isArray(payload) ? payload : [];
      setRules(fleetCatalog ? items.filter((rule) => ['GPS', 'MAINTENANCE', 'EQUIPMENT'].includes(rule.category) || rule.code.startsWith('VEHICLE_INSPECTION')) : items);
    } catch { setError('Không tải được quy tắc cảnh báo. Vui lòng thử lại.'); }
    finally { setLoading(false); }
  }, [fleetCatalog]);
  useEffect(() => {
    const refresh = () => { void load(); };
    refresh();
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => window.removeEventListener('thaco_refresh_current_page', refresh);
  }, [load]);

  const updateRule = async (id: number, patch: Partial<Pick<AlertRuleItem, 'status' | 'severity' | 'configJson' | 'name' | 'description'>>) => {
    if (!canSave || saving) return;
    setSaving(true);
    setError('');
    try {
      const response = await (id ? apiClient.patch(`/alerts/rules/${id}`, patch) : apiClient.post('/alerts/rules', { ...selectedRule, ...patch, id: undefined, updatedAt: undefined }));
      const updated = response.data?.data || response.data;
      setRules((current) => current.map((rule) => rule.id === id ? updated : rule));
      setSelectedRule(null);
      await load();
    } catch { setError('Không lưu được quy tắc. Kiểm tra quyền truy cập và thử lại.'); }
    finally { setSaving(false); }
  };

  const columns: Column<AlertRuleItem>[] = [
    { key: 'name', title: 'QUY TẮC', primaryRender: row => <b className="text-xs">{row.name}</b>, render: (row) => <div><b className="block text-xs">{row.name}</b><code className="text-[10px] text-slate-400">{row.code}</code><p className="mt-1 max-w-xl text-[11px] text-slate-500">{row.description}</p></div> },
    { key: 'category', title: 'PHÂN HỆ', render: (row) => <Badge variant="blue">{ALERT_CATEGORY_LABELS[row.category] || row.category}</Badge> },
    { key: 'severity', title: 'Mức độ', render: (row) => ({ CRITICAL: 'Nghiêm trọng', WARNING: 'Cảnh báo', INFO: 'Thông tin' }[row.severity]) },
    { key: 'threshold', title: 'Ngưỡng cấu hình', render: (row) => row.configJson?.thresholdValue != null ? `${row.configJson.thresholdValue} ${row.configJson.metricUnit || ''}` : row.code === 'GPS_OVERSPEED' ? 'Theo dữ liệu nguồn' : row.category === 'MAINTENANCE' ? 'Theo định mức bảo dưỡng' : 'Chưa thiết lập' },
    { key: 'status', title: 'Trạng thái', align: 'center', width: '130px', render: (row) => <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${row.status === 'ACTIVE' ? 'border-emerald-200 bg-emerald-100 text-emerald-800' : row.status === 'DRAFT' ? 'border-amber-200 bg-amber-100 text-amber-800' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>{{ ACTIVE: 'Đang bật', DRAFT: 'Nháp', DISABLED: 'Đã tắt' }[row.status]}</span> },
    { key: 'user', title: 'User', align: 'center', width: '70px', render: (row) => <AuditUserPopover createdDate="—" createdUser="—" updatedDate={row.updatedAt} updatedUser={row.updatedBy?.fullName || '—'} /> },
    { key: 'actions', title: 'Tác vụ', align: 'center', width: '110px', render: (row) => <TableRowActions requireAdminToDelete={false} onView={() => { setReadOnly(true); setSelectedRule(row); }} onEdit={() => { setReadOnly(false); setSelectedRule(row); }} onDelete={canDelete ? () => { if (window.confirm(`Xóa quy tắc "${row.name}"?`)) void apiClient.delete(`/alerts/rules/${row.id}`).then(load).catch((err) => setError(err.response?.data?.message || 'Không xóa được quy tắc.')); } : undefined} disabledEdit={!canEdit} /> },
  ];

  const statusTabs = [
    { value: 'ALL', label: 'Tổng', count: rules.length },
    { value: 'ACTIVE', label: 'Bật', count: rules.filter(rule => rule.status === 'ACTIVE').length },
    { value: 'DISABLED', label: 'Tắt', count: rules.filter(rule => rule.status === 'DISABLED').length },
    { value: 'DRAFT', label: 'Nháp', count: rules.filter(rule => rule.status === 'DRAFT').length },
  ] as const;
  const filteredRules = statusFilter === 'ALL' ? rules : rules.filter(rule => rule.status === statusFilter);
  return <div className="space-y-4">
    {!embedded && <div className="flex items-center justify-between gap-3">
      <Heading className="sr-only">{fleetCatalog && !embedded ? 'Cấu hình GPS & cảnh báo' : 'Quy tắc cảnh báo'}</Heading>
    </div>}
    {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    {!canEdit && <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-800">Bạn có quyền xem. Quản trị viên được thay đổi hoặc kích hoạt quy tắc.</div>}
    <DataTable filterCount={Number(statusFilter !== 'ALL')} onResetFilters={() => setStatusFilter('ALL')} filterSummaryContent={<div role="group" aria-label="Lọc trạng thái quy tắc" className="grid grid-cols-4 gap-2 sm:flex sm:w-fit">{statusTabs.map(tab => <button key={tab.value} type="button" aria-pressed={statusFilter === tab.value} onClick={() => setStatusFilter(tab.value)} className={`flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-xs font-semibold transition sm:px-3 ${statusFilter === tab.value ? 'border-emerald-700 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}><span>{tab.label}</span><span className={`rounded-md px-1.5 py-0.5 text-[11px] ${statusFilter === tab.value ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>{loading || (!!error && !rules.length) ? '—' : tab.count}</span></button>)}</div>} catalogFields={[
      { key: 'code', label: 'Mã quy tắc', text: true }, { key: 'name', label: 'Tên quy tắc' }, { key: 'category', label: 'Phân hệ', value: (row) => ALERT_CATEGORY_LABELS[row.category] || row.category }, { key: 'description', label: 'Mô tả', text: true },
      { key: 'severity', label: 'Mức độ', value: (row) => ({ CRITICAL: 'Nghiêm trọng', WARNING: 'Cảnh báo', INFO: 'Thông tin' }[row.severity]) }, { key: 'thresholdValue', label: 'Ngưỡng cấu hình', value: (row) => row.configJson?.thresholdValue }, { key: 'metricUnit', label: 'Đơn vị đo', value: (row) => row.configJson?.metricUnit },
      { key: 'status', label: 'Trạng thái', value: (row) => ({ ACTIVE: 'Đang bật', DRAFT: 'Nháp', DISABLED: 'Đã tắt' }[row.status]) },
    ]} actions={canCreate && <Button onClick={() => { setReadOnly(false); setError(''); setSelectedRule({ id: 0, code: '', name: '', description: '', category: 'GPS', severity: 'WARNING', status: 'DRAFT', configJson: {}, updatedAt: '' }); }}>Thêm quy tắc</Button>} title="Danh mục quy tắc cảnh báo" columns={columns} data={filteredRules} isLoading={loading} useGlobalFilters={false} />
    <Modal hideFooter isOpen={!!selectedRule} onClose={() => { if (!saving) setSelectedRule(null); }} title={selectedRule?.name || 'Quy tắc cảnh báo'}>
      {selectedRule && <div className="space-y-4 text-sm">
        <p className="text-slate-600">{selectedRule.description}</p>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <fieldset disabled={readOnly || !canSave || saving} className="space-y-4">
          <label className="block font-semibold">Mã quy tắc *<input required disabled={!!selectedRule.id} value={selectedRule.code} onChange={(event) => setSelectedRule({ ...selectedRule, code: event.target.value })} className="mt-2 w-full rounded-xl border border-slate-200 p-2" /></label>
          <label className="block font-semibold">Tên quy tắc *<input required value={selectedRule.name} onChange={(event) => setSelectedRule({ ...selectedRule, name: event.target.value })} className="mt-2 w-full rounded-xl border border-slate-200 p-2" /></label>
          <label className="block font-semibold">Mô tả<textarea value={selectedRule.description || ''} onChange={(event) => setSelectedRule({ ...selectedRule, description: event.target.value })} className="mt-2 w-full rounded-xl border border-slate-200 p-2" /></label>
          <label className="block font-semibold">Phân hệ<SelectText disabled={!!selectedRule.id} value={selectedRule.category} onChange={value => setSelectedRule({ ...selectedRule, category: value })} className="mt-2 w-full rounded-xl border border-slate-200 p-2">{[...new Set([...(fleetCatalog ? ['GPS', 'MAINTENANCE', 'EQUIPMENT'] : Object.keys(ALERT_CATEGORY_LABELS).filter(category => category !== 'COMPLIANCE')), selectedRule.category])].map((category) => <option key={category} value={category}>{ALERT_CATEGORY_LABELS[category] || category}</option>)}</SelectText></label>
          <label className="block font-semibold">Mức độ<SelectText value={selectedRule.severity} onChange={value => setSelectedRule({ ...selectedRule, severity: value as AlertRuleItem['severity'] })} className="mt-2 w-full rounded-xl border border-slate-200 p-2"><option value="CRITICAL">Nghiêm trọng</option><option value="WARNING">Cảnh báo</option><option value="INFO">Thông tin</option></SelectText></label>
          <label className="block font-semibold">Trạng thái<SelectText value={selectedRule.status} onChange={value => setSelectedRule({ ...selectedRule, status: value as AlertRuleItem['status'] })} className="mt-2 w-full rounded-xl border border-slate-200 p-2"><option value="ACTIVE">Đang bật</option><option value="DRAFT">Nháp</option><option value="DISABLED">Đã tắt</option></SelectText></label>
          {['GPS_OFFLINE', 'GPS_GEOFENCE', 'ENGINE_HIGH_TEMPERATURE', 'ENGINE_LONG_IDLE'].includes(selectedRule.code) && <>
            <label className="block font-semibold">Ngưỡng tham chiếu<input type="number" min="0.01" step="any" value={selectedRule.configJson?.thresholdValue as number ?? ''} onChange={(event) => setSelectedRule({ ...selectedRule, configJson: { ...selectedRule.configJson, thresholdValue: event.target.value ? Number(event.target.value) : null } })} className="mt-2 w-full rounded-xl border border-slate-200 p-2" /></label>
            <label className="block font-semibold">Đơn vị đo<input value={String(selectedRule.configJson?.metricUnit || '')} placeholder="Ví dụ: phút, mét, lít, °C" onChange={(event) => setSelectedRule({ ...selectedRule, configJson: { ...selectedRule.configJson, metricUnit: event.target.value } })} className="mt-2 w-full rounded-xl border border-slate-200 p-2" /></label>
            <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">Cảnh báo tự động cần quy tắc đã liên kết với nguồn đo.</p>
          </>}
        </fieldset>
        <div className="flex justify-end gap-2"><Button variant="outline" disabled={saving} onClick={() => setSelectedRule(null)}>Đóng</Button>{!readOnly && canEdit && !!selectedRule.id && selectedRule.status !== 'DISABLED' && <Button variant="outline" disabled={saving} onClick={() => void updateRule(selectedRule.id, { status: 'DISABLED' })}>Ngưng hoạt động</Button>}{!readOnly && canSave && <Button disabled={saving} onClick={() => {
          if (!selectedRule.code.trim() || !selectedRule.name.trim()) { setError('Mã và tên quy tắc là bắt buộc.'); return; }
          const threshold = selectedRule.configJson?.thresholdValue;
          if (threshold != null && (typeof threshold !== 'number' || !Number.isFinite(threshold) || threshold <= 0 || !String(selectedRule.configJson?.metricUnit || '').trim())) { setError('Ngưỡng phải là số dương và có đơn vị đo.'); return; }
          void updateRule(selectedRule.id, { name: selectedRule.name.trim(), description: selectedRule.description, severity: selectedRule.severity, status: selectedRule.status, configJson: selectedRule.configJson });
        }}>{saving ? 'Đang lưu…' : 'Lưu cấu hình'}</Button>}</div>
      </div>}
    </Modal>
  </div>;
};
