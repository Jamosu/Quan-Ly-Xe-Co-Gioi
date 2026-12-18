import { GpsFilter, GpsStatusCards } from '../../components/fleet/GpsStatusSummary';
import { useGpsManagementAccess } from '../../store/usePermissions';
import { GpsConnectionHistory } from '../../components/fleet/GpsConnectionHistory';
import React, { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { gpsVietnamTime, gpsTrackMotion as gpsMotion, gpsMotionStyles, gpsWarning, gpsWarnings, GpsMotion } from '../../utils/gpsPresentation';
import { gpsApi, GpsVehicle } from '../../api/gpsApi';
import { useAppStore } from '../../store/useAppStore';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { writeExcelRows } from '../../utils/excelFile';
import { GpsSourceDetails } from '../../components/fleet/GpsSourceDetails';
import { AlertTriangle, Link2, MapPin } from 'lucide-react';

interface GPSSensorItem {
  id: string;
  vehicleId: number;
  imei: string;
  model: string;
  vehicleCode: string;
  vehicleDesc: string;
  complexCode: string;
  sensorFeatures: string;
  simNumber: string;
  telecomProvider: string;
  gpsSignal: string;
  satellites: number | null;
  lastGpsUpdate: string;
  heartbeatTime: string;
  status: GpsMotion;
  vehicle: GpsVehicle;
  offlineOver7Days: boolean;
  tracksolidDevice?: Record<string, unknown> | null;
  tracksolidLocation?: Record<string, unknown> | null;
}

function sensorTime(value: string) {
  const formatted = gpsVietnamTime(value);
  if (formatted === 'Chưa có dữ liệu') return <span className="text-slate-500">{formatted}</span>;
  const [date, time] = formatted.split(' ');
  return <time dateTime={value} className="tabular-nums">
    <span className="block font-semibold text-slate-800">{date}</span>
    <span className="text-slate-600">{time}</span>
  </time>;
}

export const GPSSensorsPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const linkedVehicleId = Number(searchParams.get('vehicleId'));
  const openedVehicleId = useRef<number>();
  const selectedKLH = useAppStore(state => state.selectedKLH);
  const selectedRegion = useAppStore(state => state.selectedRegion);
  const [status, setStatus] = useState<GpsFilter>('ALL');
  const filterSensor = React.useCallback((row: GPSSensorItem) => status === 'ALL' || row.status === status, [status]);
  const canConnect = useGpsManagementAccess();
  const [openedSensor, setSelectedSensor] = useState<GPSSensorItem | null>(null);
  const [sensorList, setSensorList] = useState<GPSSensorItem[]>([]);
  const selectedSensor = openedSensor && sensorList.find(row => row.id === openedSensor.id && row.imei === openedSensor.imei);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true, pending = false, intervalMs = 60000;
    let timer: number | undefined;
    setLoading(true);
    const fetchSensors = async () => {
      if (pending) return;
      pending = true;
      try {
        const payload = await gpsApi.live(selectedKLH, selectedRegion, true);
        if (!active) return;
        intervalMs = payload.pollIntervalMs || 60000;
        const items = payload.vehicles;
        setError(payload.error || '');
        if (items.length > 0) {
          const gpsVehicles = items.filter((v: any) => Boolean(v.gpsImei));
          setSensorList(
            gpsVehicles.map(v => ({
              id: `G${v.id}`,
              vehicleId: v.id,
              imei: v.gpsImei || '—',
              model: v.deviceModel || 'Chưa nhận model',
              vehicleCode: v.code,
              vehicleDesc: `${v.name} (${v.plate || 'Chưa biển'})`,
              complexCode: v.complexCode,
              sensorFeatures: 'GPS',
              simNumber: v.sim || 'Chưa nhận dữ liệu',
              telecomProvider: 'Chưa nhận dữ liệu',
              gpsSignal: gpsMotionStyles[gpsMotion(v)].label,
              vehicle: v,
              offlineOver7Days: gpsWarning(v) === 'LONG_OFFLINE',
              tracksolidDevice: v.tracksolidDevice,
              tracksolidLocation: v.tracksolidLocation,
              satellites: v.satellites,
              lastGpsUpdate: v.lastGpsUpdate || '',
              heartbeatTime: v.heartbeatTime || '',
              status: gpsMotion(v),
            }))
          );
        } else {
          setSensorList([]);
        }
      } catch (err) {
        if (active) setError('Không tải được thiết bị GPS. Dùng Làm mới trên header để thử lại.');
      } finally {
        pending = false;
        if (active) { setLoading(false); window.clearTimeout(timer); timer = window.setTimeout(() => { void fetchSensors(); }, intervalMs); }
      }
    };
    void fetchSensors();
    const refresh = () => { void fetchSensors(); };
    window.addEventListener('thaco_refresh_current_page', refresh);
    return () => { active = false; window.clearTimeout(timer); window.removeEventListener('thaco_refresh_current_page', refresh); };
  }, [selectedKLH, selectedRegion]);

  useEffect(() => {
    const sensor = sensorList.find(item => item.vehicleId === linkedVehicleId);
    if (sensor && openedVehicleId.current !== linkedVehicleId) { openedVehicleId.current = linkedVehicleId; setSelectedSensor(sensor); }
  }, [sensorList, linkedVehicleId]);

  const columns: Column<GPSSensorItem>[] = [
    {
      key: 'imei',
      title: 'MÃ THIẾT BỊ / IMEI',
      sortable: true,
      render: (row) => (
        <div>
          <strong className="text-primary font-mono font-bold block">IMEI: {row.imei}</strong>
          <span className="text-[10px] text-slate-500">Model: {row.model}</span>
        </div>
      ),
    },
    {
      key: 'vehicleCode',
      title: 'XE GẮN KÈM',
      sortable: true,
      render: (row) => (
        <div>
          <span className="font-bold text-slate-900 block">{row.vehicleCode}</span>
          <span className="text-[10px] text-slate-500">{row.vehicleDesc}</span>
        </div>
      ),
    },
    { key: 'sensorFeatures', title: 'LOẠI THIẾT BỊ & CẢM BIẾN', render: (row) => <span className="font-medium text-xs text-slate-700">{row.sensorFeatures}</span> },
    {
      key: 'simNumber',
      title: 'SỐ SIM / NHÀ MẠNG',
      render: (row) => (
        <div>
          <span className="font-semibold text-slate-800 block">{row.simNumber}</span>
          {row.telecomProvider !== row.simNumber && <span className="text-[10px] text-slate-500">{row.telecomProvider}</span>}
        </div>
      ),
    },
    {
      key: 'gpsSignal',
      title: 'TÍN HIỆU GPS',
      render: (row) => row.offlineOver7Days ? (
        <span className="inline-flex items-center gap-1 font-semibold text-rose-700"><AlertTriangle className="h-3.5 w-3.5 shrink-0" />Mất kết nối GPS quá 7 ngày</span>
      ) : <span className="font-semibold" style={{ color: gpsMotionStyles[row.status].color }}>{row.gpsSignal}</span>,
    },
    { key: 'lastGpsUpdate', title: 'Định vị cuối cùng', sortable: true, render: row => sensorTime(row.lastGpsUpdate) },
    { key: 'heartbeatTime', title: 'Kết nối cuối cùng', sortable: true, render: row => sensorTime(row.heartbeatTime) },
    {
      key: 'status',
      title: 'TRẠNG THÁI',
      render: (row) => <Badge variant={gpsMotionStyles[row.status].variant} dot>{row.gpsSignal}</Badge>,
    },
    {
      key: 'user',
      title: 'User',
      width: '70px',
      align: 'center',
      render: (row) => (
        <AuditUserPopover
          createdDate="—"
          createdUser="—"
          updatedDate="—"
          updatedUser="—"
          title={`Xem thông tin thiết bị IMEI: ${row.imei}`}
        />
      ),
    },
    {
      key: 'actions',
      title: 'Tác vụ',
      width: '90px',
      align: 'center',
      render: (row) => (
        <TableRowActions
          onView={() => setSelectedSensor(row)}
          viewTitle="Xem chi tiết thông số GPS"
        />
      ),
    },
  ];

  return (
    <div className="gps-table space-y-3">
      <h1 className="sr-only">Thiết bị GPS & Cảm biến</h1>

      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}

      <GpsStatusCards active={status} onSelect={setStatus} vehicles={sensorList.map(row => row.vehicle)} loading={loading || (!!error && !sensorList.length)} />

      <DataTable<GPSSensorItem>
        compact
        title="Thiết bị GPS & Cảm biến"
        searchPlaceholder="Tìm IMEI, mã xe, biển số, model hoặc trạng thái"
        filterSearchLabel="Tìm thiết bị GPS"
        filterCount={status === 'ALL' ? 0 : 1}
        onResetFilters={() => setStatus('ALL')}
        actions={canConnect && (
          <Link to="/gps/realtime?connect=1" className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800">
            <Link2 className="h-4 w-4" />Quản lý kết nối xe
          </Link>
        )}
        primaryColumns={['imei', 'vehicleCode', 'gpsSignal', 'lastGpsUpdate', 'heartbeatTime', 'status', 'user', 'actions']}
        columns={columns}
        data={sensorList.filter(filterSensor)}
        useGlobalFilters={false}
        catalogFields={[
          { key: 'vehicleCode', label: 'Xe / MMTB', value: row => `${row.vehicleCode} · ${row.vehicleDesc}` },
          { key: 'model', label: 'Model GPS' },
          { key: 'gpsSignal', label: 'Trạng thái kết nối' },
          { key: 'imei', label: 'IMEI', text: true },
        ]}
        onExport={rows => writeExcelRows(rows.map(row => ({ 'Mã xe': row.vehicleCode, 'Xe / biển số': row.vehicleDesc, IMEI: row.imei, Model: row.model, SIM: row.simNumber, 'Nhà mạng': row.telecomProvider, 'Tính năng': row.sensorFeatures, 'Trạng thái': row.gpsSignal, 'Quá 7 ngày': row.offlineOver7Days ? 'Có' : '', 'Vệ tinh': row.satellites, 'Định vị cuối cùng': gpsVietnamTime(row.lastGpsUpdate), 'Kết nối cuối cùng': gpsVietnamTime(row.heartbeatTime), 'Thiết bị Tracksolid (JSON)': JSON.stringify(row.tracksolidDevice ?? null), 'Vị trí Tracksolid (JSON)': JSON.stringify(row.tracksolidLocation ?? null) })), 'thiet-bi-gps.xlsx')}
        isLoading={loading}
        onRowClick={(row) => setSelectedSensor(row)}
      />

      {/* Detail Modal */}
      {selectedSensor && (
        <Modal
          isOpen={!!selectedSensor}
          onClose={() => setSelectedSensor(null)}
          title={`Chi Tiết Thiết Bị: IMEI ${selectedSensor.imei}`}
          subtitle={`Xe gắn kèm: ${selectedSensor.vehicleCode} (${selectedSensor.vehicleDesc})`}
          size="lg"
        >
          <div className="space-y-3.5 text-xs text-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge variant={gpsMotionStyles[selectedSensor.status].variant} dot>{selectedSensor.gpsSignal}</Badge>
              <Link to={`/gps/realtime?vehicleId=${selectedSensor.vehicleId}`} className="inline-flex items-center gap-1.5 font-semibold text-primary"><MapPin className="h-4 w-4" />Xem xe trên bản đồ vệ tinh →</Link>
            </div>
            {selectedSensor.offlineOver7Days && <p className="font-semibold text-rose-700">{gpsWarnings.LONG_OFFLINE}</p>}
            <dl className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
              {[
                ['Model thiết bị', selectedSensor.model],
                ['Số SIM Data', selectedSensor.simNumber],
                ['Nhà mạng', selectedSensor.telecomProvider],
                ['Tính năng cảm biến', selectedSensor.sensorFeatures],
                ['Số vệ tinh', selectedSensor.satellites ?? '—'],
                ['Định vị cuối cùng', gpsVietnamTime(selectedSensor.lastGpsUpdate)],
                ['Kết nối cuối cùng', gpsVietnamTime(selectedSensor.heartbeatTime)],
              ].map(([label, value]) => <div key={label} className="min-w-0">
                <dt className="mb-0.5 text-slate-500">{label}</dt>
                <dd className="break-words font-semibold text-slate-900">{value}</dd>
              </div>)}
            </dl>
            <GpsConnectionHistory vehicleId={selectedSensor.vehicleId} />
            <GpsSourceDetails device={selectedSensor.tracksolidDevice} location={selectedSensor.tracksolidLocation} />
            <div className="flex justify-end pt-2">
              <Button variant="primary" size="sm" onClick={() => setSelectedSensor(null)}>
                Đóng
              </Button>
            </div>
          </div>
        </Modal>
      )}

    </div>
  );
};
