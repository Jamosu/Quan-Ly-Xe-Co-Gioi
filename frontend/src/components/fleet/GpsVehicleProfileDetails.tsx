import { gpsStatusText } from '../../utils/gpsPresentation';
import { fuelQuotaForMeter } from '../../../../backend/src/common/utils/fuel-quota-meter';
import React, { useEffect, useState } from 'react';
import { GpsSourceDetails } from './GpsSourceDetails';
import { gpsApi, GpsVehicle, gpsStateLabels } from '../../api/gpsApi';
import { FLEET_ATTRIBUTE_CATALOGS } from '../../config/fleetAttributeCatalogs';
import { gpsTime } from '../../utils/gpsPresentation';
import { ASSET_CODE_LABEL, assetCodeDisplay, RECEPTION_CONDITION_LABEL, receptionConditionLabel, vehicleCondition } from '../../utils/fleetReception';
import { fleetProfileStatus, PROFILE_STATUS_LABEL } from '../../utils/ownershipCatalog';

const sections: { title: string; fields: [string, string][] }[] = [
  { title: 'Nhận diện xe / MMTB', fields: [['code','Mã MMTB'],['name','Tên xe'],['plate','Biển số'],['oldCode','Mã cũ'],['assetIdentifier',ASSET_CODE_LABEL],['receivedYear','Năm nhập'],['vehicleCondition','Tình trạng xe'],['category','Phân loại xe'],['vehicleSubtype','Loại xe chi tiết'],['assetGroup','Nhóm tài sản'],['purchaseCondition',RECEPTION_CONDITION_LABEL],['supplier','Nhà cung cấp mua sắm'],['companyOwner','Pháp nhân sở hữu'],['ownershipStatus',PROFILE_STATUS_LABEL]] },
  { title: 'Phân bổ và quản lý', fields: [['complexName','Khu liên hợp'],['regionName','Khu vực'],['assignedUnitCode','Đơn vị sử dụng'],['allocationDate','Ngày phân bổ'],['currentLocationName','Vị trí ghi nhận'],['managerName','Nhân sự quản lý'],['managerPhone','Điện thoại quản lý'],['transferHistory','Lịch sử điều chuyển']] },
  { title: 'Thông số kỹ thuật', fields: [['manufacturer','Hãng sản xuất'],['origin','Xuất xứ'],['manufactureYear','Năm sản xuất'],['modelName','Model'],['powerHp','Công suất'],['frameNumber','Số khung'],['engineNumber','Số máy'],['technicalSpecs','Thông số kỹ thuật'],['dimensions','Kích thước'],['productivity','Năng suất'],['fuelTankCapacity','Dung tích bình (lít)'],['fuelQuotaHour','Định mức theo giờ (Lít/h)'],['fuelQuotaKm','Định mức theo km (Lít/km)'],['fuelQuotaRate','Định mức nhiên liệu cũ'],['fuelQuotaUnit','Đơn vị định mức cũ']] },
  { title: 'Tình trạng và bảo dưỡng', fields: [['status','Trạng thái vận hành'],['conditionStatus','Tình trạng xe'],['isRescueCapable','Có khả năng cứu hộ'],['totalMachineHours','Tổng giờ máy'],['odoKm','ODO (km)'],['hoursSinceLastService','Giờ từ lần bảo dưỡng gần nhất'],['alertTier','Mức cảnh báo bảo dưỡng'],['maintenanceHourStartMeter','Giờ máy bắt đầu chu kỳ'],['maintenanceKmStartMeter','Km bắt đầu chu kỳ']] },
  { title: 'Đăng kiểm và phí đường bộ', fields: [['inspectionDate','Ngày đăng kiểm'],['inspectionExpiryDate','Hạn đăng kiểm'],['nextInspectionDate','Ngày đăng kiểm tiếp theo'],['roadFeeDate','Ngày đóng phí đường bộ'],['roadFeeExpiryDate','Hạn phí đường bộ'],['nextRoadFeeDate','Ngày đóng phí tiếp theo']] },
  { title: 'Thuê xe / MMTB', fields: [['rentalContractNumber','Số hợp đồng thuê'],['rentalContractor','Đơn vị cho thuê'],['rentalStartDate','Ngày bắt đầu thuê'],['rentalEndDate','Ngày kết thúc thuê'],['rentalState','Tình trạng thuê']] },
  { title: 'Thiết bị GPS và tín hiệu', fields: [['gpsImei','IMEI GPS'],['fuelSensorImei','IMEI cảm biến nhiên liệu'],['deviceModel','Model thiết bị'],['sim','Số SIM'],['connectionState','Trạng thái kết nối'],['currentLat','Vĩ độ'],['currentLng','Kinh độ'],['currentSpeedKmH','Tốc độ mẫu (km/h)'],['accOn','Khóa điện ACC'],['satellites','Số vệ tinh'],['lastGpsUpdate','GPS gần nhất'],['heartbeatTime','Heartbeat gần nhất']] },
  { title: 'Thông tin khác', fields: [['notes','Ghi chú'],['imageUrl','Đường dẫn hình ảnh MMTB'],['createdAt','Ngày tạo'],['updatedAt','Ngày cập nhật']] },
];
const display = (key: string, value: unknown) => {
  if (value == null || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Có / Bật' : 'Không / Tắt';
  if (typeof value === 'number') return key === 'manufactureYear' ? String(value) : value.toLocaleString('vi-VN', { maximumFractionDigits: 20 });
  if (typeof value !== 'string') return '—';
  if (key === 'status') return ({ HOAT_DONG:'Hoạt động', TAM_DUNG:'Tạm dừng', BAO_DUONG:'Bảo dưỡng', SUA_CHUA:'Sửa chữa', CHO_PHAN_CONG:'Chờ phân công' } as Record<string,string>)[value] || value;
  if (key === 'connectionState') return gpsStateLabels[value as keyof typeof gpsStateLabels] || value;
  if (key === 'fuelQuotaUnit') return value === 'L_PER_HOUR' ? 'L/h' : value === 'L_PER_KM' ? 'L/100km' : value === 'L_PER_HA' ? 'L/ha' : value;
  if (/(Date|At|Update|Time)$/.test(key) && /^\d{4}-\d{2}-\d{2}/.test(value)) return gpsTime(value);
  return value;
};

export const GpsVehicleProfileDetails: React.FC<{ vehicle: GpsVehicle }> = ({ vehicle }) => {
  const [profile, setProfile] = useState<Record<string, unknown>>({});
  const [loading, setLoading] = useState(true), [error, setError] = useState('');
  useEffect(() => {
    let active = true, version = 0;
    const load = () => {
      const request = ++version;
      setLoading(true); setError('');
      gpsApi.vehicleProfile(vehicle.id).then(result => { if (active && request === version) setProfile(result); }).catch(() => { if (active && request === version) setError('Không tải được hồ sơ đầy đủ. Dùng liên kết Hồ sơ xe để xem lại.'); }).finally(() => { if (active && request === version) setLoading(false); });
    };
    setProfile({}); load();
    const events = ['operational-data-updated', 'thaco_refresh_current_page', 'gps-vehicle-icons-updated'];
    events.forEach(event => window.addEventListener(event, load));
    return () => { active = false; events.forEach(event => window.removeEventListener(event, load)); };
  }, [vehicle.id]);
  const info: Record<string, unknown> = { ...profile, ...vehicle,
    assignedUnitCode: vehicle.managementUnit?.name || vehicle.assignedUnitCode,
    category: vehicle.vehicleType?.name || vehicle.category,
  };
  info.fuelQuotaHour=fuelQuotaForMeter(info,'HOURS');
  info.fuelQuotaKm=fuelQuotaForMeter(info,'KM');
  info.fuelQuotaRate = info.effectiveFuelQuotaRate ?? info.fuelQuotaRate;
  info.fuelQuotaUnit = info.effectiveFuelQuotaUnit ?? info.fuelQuotaUnit;
  const manager = vehicle.managerName ? vehicle : vehicle.managementUnit;
  info.managerName = manager?.managerName;
  info.managerPhone = manager?.managerPhone;
  const attributes = profile.catalogAttributes as Record<string, unknown> | undefined;
  info.ownershipStatus = fleetProfileStatus(attributes, info.contractStatus);
  info.assetIdentifier = assetCodeDisplay(info);
  info.receivedYear = attributes?.receivedYear;
  info.vehicleCondition = vehicleCondition(typeof info.purchaseCondition === 'string' ? info.purchaseCondition : '', attributes);
  info.purchaseCondition = receptionConditionLabel(typeof info.purchaseCondition === 'string' ? info.purchaseCondition : '');
  return <div className="space-y-4">
    {loading && <p role="status" className="text-xs text-slate-500">Đang tải hồ sơ đầy đủ…</p>}
    {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">Thông tin hồ sơ chỉ đọc. Thay đổi tại trang Hồ sơ xe hoặc Danh sách GPS.</p>
    <dl className="grid gap-3 sm:grid-cols-2 text-xs"><div><dt className="text-slate-500">Đơn vị cấp trên</dt><dd className="mt-1 break-words font-semibold">{vehicle.managementUnit?.parent?.name || '—'}</dd></div><div><dt className="text-slate-500">Tài xế phụ trách</dt><dd className="mt-1 break-words font-semibold">{vehicle.defaultDriver ? `${vehicle.defaultDriver.fullName}${vehicle.defaultDriver.phone ? ` (${vehicle.defaultDriver.phone})` : ''}` : '—'}</dd></div></dl>
    {sections.map(section => <section key={section.title} className="rounded-xl border p-3"><h4 className="mb-3 text-sm font-bold text-emerald-800">{section.title}</h4><dl className="grid gap-3 sm:grid-cols-2">{section.fields.filter(([key]) => key !== 'supplier' || attributes?.ownership !== 'THUÊ').map(([key,label]) => <div key={key} className="min-w-0 text-xs"><dt className="text-slate-500">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words font-semibold text-slate-800">{display(key,info[key])}</dd></div>)}</dl></section>)}
    <p className="text-xs font-semibold">Trạng thái GPS hiện tại · {gpsStatusText(vehicle)}</p>
    <GpsSourceDetails device={vehicle.tracksolidDevice} location={vehicle.tracksolidLocation} />
    <section className="rounded-xl border p-3"><h4 className="mb-3 text-sm font-bold text-emerald-800">Thuộc tính danh mục</h4><dl className="grid gap-3 sm:grid-cols-2">{FLEET_ATTRIBUTE_CATALOGS.filter(field => !['ownership', 'contractStatus'].includes(field.key)).map(field => <div key={field.key} className="min-w-0 text-xs"><dt className="text-slate-500">{field.title}</dt><dd className="mt-1 break-words font-semibold">{display(field.key,attributes?.[field.key])}</dd></div>)}</dl></section>
  </div>;
};
