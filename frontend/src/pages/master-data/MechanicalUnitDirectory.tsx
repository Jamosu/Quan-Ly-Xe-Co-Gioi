import { useCallback, useEffect, useState } from 'react';
import { Building2, Plus, UserCheck, UserRoundX } from 'lucide-react';
import { Column, DataTable } from '../../components/data-display/DataTable';
import { Badge } from '../../components/common/Badge';
import { Button } from '../../components/common/Button';
import { MechanicalUnitProfile, depotSummary } from './MechanicalUnitProfile';
import { SearchableSelect } from '../../components/common/SearchableSelect';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { CatalogItem } from '../../data/catalogData';
import { apiErrorMessage } from '../../api/apiError';
import { driverManagementApi, DriverManagementUnit, MechanicalDirectoryRow } from '../../api/driverManagementApi';
import { directoryRegions } from '../../../../backend/src/common/utils/mechanical-directory-region';
import { OperationalLocation } from '../../api/scheduling';
import { EmployeeRecord } from '../permissions/EmployeesManagementPage';
import { writeExcelRows } from '../../utils/excelFile';
import { KPIGrid } from '../../components/data-display/KPIGrid';
import { CountNavigationCard } from '../../components/data-display/CountNavigationCard';

const input = 'mt-1 min-h-11 w-full rounded-xl border border-slate-200 px-3 py-2 text-base sm:text-sm';
const activeStaff = (person: { status: string; softwareRole?: string | null } | null | undefined, role: 'A04' | 'A05') =>
  person?.softwareRole === role && ['Hoạt động', 'Đang làm việc'].includes(person.status);
const hasEntryStaff = ({ unit }: MechanicalDirectoryRow) => !!(activeStaff(unit?.responsibleEmployee, 'A04') &&
  unit?.planningPersonnel?.some(person => activeStaff(person, 'A05')));
const missingEntryStaff = (row: MechanicalDirectoryRow) => !hasEntryStaff(row);
export function MechanicalUnitDirectory({ units, regions, complexes, employees, depots, complex, initialRegion = '', canEdit, canDelete, canGrant = false, canCreate = false, onChanged, onCreate, onDeleteLegacy }: {
  units: DriverManagementUnit[]; regions: CatalogItem[]; complexes: CatalogItem[]; employees: EmployeeRecord[]; depots: OperationalLocation[];
  complex: string; initialRegion?: string; canEdit: boolean; canDelete: boolean; canGrant?: boolean; canCreate?: boolean; onChanged: () => Promise<void>;
  onCreate?: () => void;
  onDeleteLegacy: (row: DriverManagementUnit) => Promise<void>;
}) {
  const [rows, setRows] = useState<MechanicalDirectoryRow[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState('');
  const [regionFilter, setRegionFilter] = useState(initialRegion), [configFilter, setConfigFilter] = useState('');
  const [search, setSearch] = useState('');
  const [staffing, setStaffing] = useState<'all' | 'missing' | 'ready'>('all');
  const [profile, setProfile] = useState<{ row: MechanicalDirectoryRow; editing: boolean } | null>(null);
  const view = (row: MechanicalDirectoryRow) => setProfile({ row, editing: false });
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const latest = await driverManagementApi.unitDirectory();
      setRows(latest);
      return latest;
    } catch (failure) {
      setRows([]);
      setError(apiErrorMessage(failure));
      return [];
    }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { const refresh = () => void load(); window.addEventListener('thaco_refresh_current_page', refresh); return () => window.removeEventListener('thaco_refresh_current_page', refresh); }, [load]);
  useEffect(() => { void load(); }, [units, load]);
  useEffect(() => { setProfile(null); setRegionFilter(initialRegion); }, [complex, initialRegion]);
  const complexName = (code: string) => complexes.find(item => item.code === code)?.name || code;
  const regionName = (row: MechanicalDirectoryRow) => directoryRegions(row, regions).map(region => region.name).join(' / ') || (row.enterpriseId ? 'Phạm vi xí nghiệp' : 'Chưa gắn khu vực');
  const configurationName = (row: MechanicalDirectoryRow) => ({
    CONFIGURED: 'Phạm vi xí nghiệp',
    MATCHED: 'Dùng hồ sơ cơ giới hiện có',
    UNCONFIGURED: 'Chưa có hồ sơ cơ giới',
    UNLINKED: 'Đơn vị cơ giới riêng',
  })[row.configurationStatus];
  const status = (row: MechanicalDirectoryRow) => row.sourceStatus !== 'HOAT_DONG' || row.unit?.status === 'INACTIVE'
    ? 'Ngưng hoạt động' : 'Còn hoạt động';
  const scopedRows = rows.filter(row => (!complex || complex === 'ALL' || row.complexCode === complex));
  const matchesSearch = (values: unknown[]) => values.join(' ').normalize('NFC').toLocaleLowerCase('vi').includes(search.trim().normalize('NFC').toLocaleLowerCase('vi'));
  const filtered = scopedRows.filter(row => (!regionFilter || directoryRegions(row, regions).some(region => region.id === regionFilter))
    && (!configFilter || row.configurationStatus === configFilter)
    && matchesSearch([row.code, row.name, complexName(row.complexCode), regionName(row), row.unit?.responsibleEmployee?.fullName, row.unit?.planningPersonnel?.map(person => person.fullName).join(' ')]));
  const resetFilters = () => { setRegionFilter(initialRegion); setConfigFilter(''); setSearch(''); setStaffing('all'); };
  const columns: Column<MechanicalDirectoryRow>[] = [
    { key: 'code', title: 'Mã đơn vị', sortable: true }, { key: 'name', title: 'Xí nghiệp / Đơn vị', sortable: true },
    { key: 'complexCode', title: 'Khu liên hợp', render: row => complexName(row.complexCode) },
    { key: 'region', title: 'Khu vực cơ giới', render: regionName },
    { key: 'planners', title: 'Nhân sự kế hoạch', render: row => row.unit?.planningPersonnel?.map(person => person.fullName).join(', ')
      || <Badge variant="amber" size="sm">Chưa phân công</Badge> },
    { key: 'head', title: 'Trưởng cơ giới', render: row => row.unit?.responsibleEmployee?.fullName || row.unit?.managerName
      || <Badge variant="amber" size="sm">Chưa phân công</Badge> },
    { key: 'depots', title: 'Bãi giữ xe', render: row => depotSummary(row.unit) || 'Chưa thiết lập' },
    { key: 'equipment', title: 'Tổng Xe/MMTB', render: row => row.unit ? row.unit.totalEquipmentCount ?? 0 : '—' },
    { key: 'link', title: 'Liên kết cơ cấu', render: row => configurationName(row) },
    { key: 'status', title: 'Trạng thái', render: row => <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs ${row.sourceStatus !== 'HOAT_DONG' || row.unit?.status === 'INACTIVE' ? 'border-slate-200 bg-slate-100 text-slate-600' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>{status(row)}</span> },
    { key: 'user', title: 'User', render: row => <AuditUserPopover title={row.name} createdDate={row.unit?.createdAt} updatedDate={row.unit?.updatedAt} /> },
    { key: 'actions', title: 'Tác vụ', render: row =>
      <TableRowActions requireAdminToDelete={false} onView={() => view(row)} onEdit={canEdit ? () => setProfile({ row, editing: true }) : undefined}
        onDelete={canDelete && row.unit && !row.enterpriseId && !row.hasCompanySource
          ? async () => { await onDeleteLegacy(row.unit!); await load(); } : undefined} />
    },
  ];
  const exportValues = (row: MechanicalDirectoryRow): Record<string, string | number> => ({
    code: row.code, name: row.name, complexCode: complexName(row.complexCode), region: regionName(row),
    planners: row.unit?.planningPersonnel?.map(person => person.fullName).join(', ') || '',
    head: row.unit?.responsibleEmployee?.fullName || row.unit?.managerName || '', depots: depotSummary(row.unit) || '',
    equipment: row.unit ? row.unit.totalEquipmentCount ?? 0 : '', link: configurationName(row),
    status: status(row),
  });
  return <>
    {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <section aria-label="Danh sách phạm vi cơ giới" className="min-w-0 [&_.list-toolbar-search]:min-w-[min(100%,30rem)]">
    <DataTable<MechanicalDirectoryRow> title="Phạm vi quản lý cơ giới" columns={columns} data={filtered} isLoading={loading} useGlobalFilters={false} onRowClick={view}
      actions={canCreate && onCreate ? <Button icon={<Plus size={16} />} onClick={onCreate}>Thêm phạm vi</Button> : undefined}
      rowFilter={staffing === 'ready' ? hasEntryStaff : staffing === 'missing' ? missingEntryStaff : undefined}
      renderAfterFilters={visible => {
        const ready = visible.filter(hasEntryStaff).length;
        const pending = loading || !!error;
        return <section aria-label="Thống kê nhân sự nhập liệu" aria-busy={loading} className="border-b border-slate-200 px-3 pt-3 sm:px-4">
          <KPIGrid cols={3}>
            <CountNavigationCard label="Tổng" value={pending ? '—' : visible.length} icon={Building2} color="bg-blue-600 text-white"
              selected={staffing === 'all'} onClick={() => setStaffing('all')} compact />
            <CountNavigationCard label="Đơn vị chưa đủ người nhập liệu" value={pending ? '—' : visible.length - ready} icon={UserRoundX} color="bg-amber-600 text-white"
              selected={staffing === 'missing'} onClick={() => setStaffing('missing')} compact />
            <CountNavigationCard label="Đơn vị đủ người nhập liệu" value={pending ? '—' : ready} icon={UserCheck} color="bg-emerald-600 text-white"
              selected={staffing === 'ready'} onClick={() => setStaffing('ready')} compact />
          </KPIGrid>
        </section>;
      }}
      exportLabel="Xuất Excel" onExport={data => writeExcelRows(data.map((row, index) => ({ STT: index + 1, ...Object.fromEntries(columns.filter(column => !['user', 'actions'].includes(column.key)).map(column => [String(column.title), exportValues(row)[column.key]])) })), 'Pham_vi_co_gioi.xlsx', 'Phạm vi cơ giới')}
      catalogFields={columns.filter(column => !['user', 'actions'].includes(column.key)).map(column => ({ key: column.key, label: String(column.title), value: row => exportValues(row)[column.key] }))}
      primaryColumns={['code', 'name', 'complexCode', 'region', 'planners', 'head']}
      searchKeys={['code', 'name', 'complexCode']} filterCount={Number(regionFilter !== initialRegion) + Number(!!configFilter) + Number(staffing !== 'all')} filterSearchTerm={search}
      onResetFilters={resetFilters}
      filterSearch={<label className="min-w-0 text-xs font-semibold text-slate-600">Tìm đơn vị
        <input type="search" aria-label="Tìm đơn vị" className={input} placeholder="Mã, tên đơn vị…" value={search} onChange={event => setSearch(event.target.value)} />
      </label>}
      filterControls={<>
        <SearchableSelect ariaLabel="Lọc khu vực cơ giới" value={regionFilter} onChange={setRegionFilter} emptyValue="" emptyOptionLabel="Tất cả khu vực"
          options={regions.filter(region => !complex || complex === 'ALL' || region.parentCode === complex).map(region => ({ value: region.id, label: region.name }))} />
        <SearchableSelect ariaLabel="Lọc thiết lập cơ giới" value={configFilter} onChange={setConfigFilter} emptyValue="" emptyOptionLabel="Tất cả thiết lập"
          options={[{ value: 'CONFIGURED', label: 'Phạm vi xí nghiệp' }, { value: 'MATCHED', label: 'Dùng hồ sơ cơ giới hiện có' }, { value: 'UNCONFIGURED', label: 'Chưa có hồ sơ cơ giới' }, { value: 'UNLINKED', label: 'Đơn vị cơ giới riêng' }]} />
      </>} />
    </section>
    {profile && <MechanicalUnitProfile key={profile.row.id} row={profile.row} editing={profile.editing} canCreate={canCreate}
      canGrant={canGrant} complexName={complexName(profile.row.complexCode)} regions={regions} enterprises={rows}
      employees={employees} units={units} depots={depots} onClose={() => setProfile(null)}
      refresh={async () => { const [latest] = await Promise.all([load(), onChanged()]); return latest; }} />}
  </>;
}
