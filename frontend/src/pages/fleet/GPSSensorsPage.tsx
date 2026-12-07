import { useGpsManagementAccess } from '../../store/usePermissions';
import { GpsConnectionHistory } from '../../components/fleet/GpsConnectionHistory';
import React, { useState, useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DataTable, Column } from '../../components/data-display/DataTable';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { Modal } from '../../components/common/Modal';
import { StatCard } from '../../components/data-display/StatCard';
import { KPIGrid } from '../../components/data-display/KPIGrid';
import { gpsApi, gpsStateLabels } from '../../api/gpsApi';
import { useAppStore } from '../../store/useAppStore';
import { AuditUserPopover } from '../../components/common/AuditUserPopover';
import { TableRowActions } from '../../components/common/TableRowActions';
import { writeExcelRows } from '../../utils/excelFile';
import { GpsSourceDetails } from '../../components/fleet/GpsSourceDetails';
import {
  Radio,
  Download,
  Wifi,
  WifiOff,
  Activity,
  CheckCircle2,
} from 'lucide-react';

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
  lastUpdate: string;
  status: 'online' | 'offline' | 'unknown';
  offlineOver7Days: boolean;
  tracksolidDevice?: Record<string, unknown> | null;
  tracksolidLocation?: Record<string, unknown> | null;
}

export const GPSSensorsPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const linkedVehicleId = Number(searchParams.get('vehicleId'));
  const openedVehicleId = useRef<number>();
  const selectedKLH = useAppStore(state => state.selectedKLH);
  const selectedRegion = useAppStore(state => state.selectedRegion);
  const role = useAppStore(state => state.currentUser?.role);
  const canConnect = useGpsManagementAccess();
  const [selectedSensor, setSelectedSensor] = useState<GPSSensorItem | null>(null);
  const [sensorList, setSensorList] = useState<GPSSensorItem[]>([]);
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
              gpsSignal: v.offlineOver7Days ? 'Mất kết nối hoàn toàn' : v.connectionState === 'OFFLINE' ? 'Mất kết nối tạm thời' : gpsStateLabels[v.connectionState],
              offlineOver7Days: v.offlineOver7Days === true,
              tracksolidDevice: v.tracksolidDevice,
              tracksolidLocation: v.tracksolidLocation,
              satellites: v.satellites,
              lastUpdate: v.lastGpsUpdate ? new Date(v.lastGpsUpdate).toLocaleString('vi-VN') : 'Chưa nhận dữ liệu',
              status: v.connectionState === 'ONLINE' ? 'online' : v.connectionState === 'OFFLINE' || v.offlineOver7Days ? 'offline' : 'unknown',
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
          <span className="text-[10px] text-slate-500">{row.telecomProvider}</span>
        </div>
      ),
    },
    {
      key: 'gpsSignal',
      title: 'TÍN HIỆU GPS',
      render: (row) => row.offlineOver7Days ? (
        <span className="font-bold text-rose-700 text-xs">⚠ Mất kết nối GPS quá 7 ngày</span>
      ) : row.status === 'online' ? (
        <span className="font-bold text-emerald-700 text-xs">● {row.gpsSignal}</span>
      ) : (
        <span className="font-bold text-slate-500 text-xs">● {row.gpsSignal}</span>
      ),
    },
    { key: 'lastUpdate', title: 'CẬP NHẬT CUỐI' },
    {
      key: 'status',
      title: 'TRẠNG THÁI',
      render: (row) => <Badge variant={row.offlineOver7Days ? 'red' : row.status === 'online' ? 'green' : 'gray'} dot>{row.gpsSignal}</Badge>,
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
    <div className="space-y-4">
      {/* Header */}
      <h1 className="sr-only">Thiết bị GPS & Cảm biến</h1>

      {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs text-rose-800">{error}</p>}

      <KPIGrid cols={5}>
        <StatCard
          label="GPS đang Online"
          value={`${sensorList.filter((s) => s.status === 'online').length} thiết bị`}
          subValue="Đang truyền tín hiệu"
          icon={<Wifi className="w-5 h-5" />}
          iconBgColor="bg-emerald-50"
          iconColor="text-primary"
        />
        <StatCard
          label="Mất kết nối tạm thời"
          value={`${sensorList.filter((s) => s.status === 'offline' && !s.offlineOver7Days).length} thiết bị`}
          subValue="Cần kiểm tra nguồn/SIM"
          icon={<WifiOff className="w-5 h-5" />}
          iconBgColor="bg-rose-50"
          iconColor="text-rose-600"
        />
        <StatCard
          label="Mất kết nối hoàn toàn"
          value={`${sensorList.filter((s) => s.offlineOver7Days).length} thiết bị`}
          subValue="Mất kết nối quá 7 ngày"
          icon={<WifiOff className="w-5 h-5" />}
          iconBgColor="bg-rose-50"
          iconColor="text-rose-600"
        />
        <StatCard
          label="Chưa xác minh kết nối"
          value={`${sensorList.filter((s) => s.status === 'unknown').length} thiết bị`}
          subValue="Kiểm tra thiết bị hoặc kết nối API"
          icon={<Radio className="w-5 h-5" />}
          iconBgColor="bg-sky-50"
          iconColor="text-sky-600"
        />
        <StatCard
          label="Tổng thiết bị GPS đã gán"
          value={`${sensorList.length} thiết bị`}
          subValue="Gắn trên xe cơ giới"
          icon={<Activity className="w-5 h-5" />}
          iconBgColor="bg-amber-50"
          iconColor="text-amber-600"
        />
      </KPIGrid>

      {/* DataTable */}
      <DataTable actions={<><div className="flex items-center gap-2">
          {canConnect && <Link to="/gps/realtime?connect=1" className="rounded-xl bg-emerald-700 px-4 py-2 text-xs font-semibold text-white">Quản lý kết nối xe</Link>}
        </div></>}
        title="Danh Sách Thiết Bị Viễn Thông GPS & Cảm Biến Telemetry"
        subtitle="Dữ liệu từ thiết bị"
        columns={columns}
        data={sensorList}
        useGlobalFilters={false}
        catalogFields={[
          { key: 'vehicleCode', label: 'Xe / MMTB', value: row => `${row.vehicleCode} · ${row.vehicleDesc}` },
          { key: 'model', label: 'Model GPS' },
          { key: 'gpsSignal', label: 'Trạng thái kết nối' },
          { key: 'imei', label: 'IMEI', text: true },
        ]}
        onExport={rows => writeExcelRows(rows.map(row => ({ 'Mã xe': row.vehicleCode, 'Xe / biển số': row.vehicleDesc, IMEI: row.imei, Model: row.model, SIM: row.simNumber, 'Nhà mạng': row.telecomProvider, 'Tính năng': row.sensorFeatures, 'Trạng thái': row.gpsSignal, 'Vệ tinh': row.satellites, 'Thời gian GPS': row.lastUpdate, 'Thiết bị Tracksolid (JSON)': JSON.stringify(row.tracksolidDevice ?? null), 'Vị trí Tracksolid (JSON)': JSON.stringify(row.tracksolidLocation ?? null) })), 'thiet-bi-gps.xlsx')}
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
            <Link to={`/gps/realtime?vehicleId=${selectedSensor.vehicleId}`} className="block font-semibold text-primary">Xem xe trên bản đồ vệ tinh →</Link>
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-2">
              <div className="flex justify-between"><span>Model thiết bị:</span> <b>{selectedSensor.model}</b></div>
              <div className="flex justify-between"><span>Số SIM Data:</span> <b>{selectedSensor.simNumber} ({selectedSensor.telecomProvider})</b></div>
              <div className="flex justify-between"><span>Tính năng cảm biến:</span> <span>{selectedSensor.sensorFeatures}</span></div>
              <div className="flex justify-between"><span>Tín hiệu vệ tinh:</span> <b className="text-emerald-700">{selectedSensor.gpsSignal}</b></div>
              <div className="flex justify-between"><span>Cập nhật gần nhất:</span> <span>{selectedSensor.lastUpdate}</span></div>
            </div>
            <GpsConnectionHistory vehicleId={selectedSensor.vehicleId} />
            <GpsSourceDetails device={(sensorList.find(sensor => sensor.id === selectedSensor.id) || selectedSensor).tracksolidDevice} location={(sensorList.find(sensor => sensor.id === selectedSensor.id) || selectedSensor).tracksolidLocation} />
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
