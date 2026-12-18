// ============================================================================
// LOCATION CATALOG DATA: PHÂN TÁCH RẠCH RÒI 3 PHÂN HỆ ĐỊA BÀN HOẠT ĐỘNG
// 1. Nông nghiệp: Lô / Thửa canh tác (diện tích ha, loại cây, nông trường)
// 2. Công trình: Khu vực / Phân khu thi công (mương, đập, san nền, đường, quy mô m³/km)
// 3. Vận chuyển: Tuyến đường từ Nơi đi ➔ Nơi đến (cự ly km, tốc độ GPS, loại hàng)
// ============================================================================



export interface AgriculturalPlotItem {
  id: string;
  code: string; // VD: LO-KM-01
  name: string; // VD: Lô C1 - Nông trường 1
  complexCode: 'KOUN_MOM' | 'SNOUL' | 'NAM_LAO';
  complexName: string;
  enterpriseName: string; // XN Trồng trọt Chuối KM
  farmName: string; // Nông trường Chuối 1
  areaHa: number; // 25.5 ha
  cropType: string; // Chuối Nam Mỹ Foc TR4
  irrigationSystem: string; // Tưới nhỏ giọt bù áp tự động
  soilCondition: string; // Đất đỏ bazan giàu hữu cơ
  status: 'active' | 'preparing' | 'replanting';
  statusLabel: string;
  notes?: string;
}

export interface AgriculturalTeamItem {
  id: string;
  code: string; // VD: DCG-KM-01
  name: string; // VD: Đội Xe Cơ giới Nông trường Chuối 1
  complexCode: 'KOUN_MOM' | 'SNOUL' | 'NAM_LAO';
  complexName: string;
  enterpriseName: string; // Xí nghiệp Trồng trọt Chuối Koun Mom
  farmName: string; // Nông trường Chuối 1
  leaderName: string; // Nguyễn Văn Tuấn
  leaderPhone: string; // 0912.345.678
  machineCount: string; // 8 máy kéo 70-90HP, 4 máy bánh cao, 12 rơ-moóc
  personnelCount: string; // 14 lái xe & thợ máy
  assignedPlots: string; // Phụ trách Lô C1, C2, C3 Nông trường 1
  status: 'active' | 'busy' | 'maintenance';
  statusLabel: string;
  notes?: string;
}

export interface ConstructionSiteItem {
  id: string;
  code: string; // VD: KV-CT-01
  name: string; // VD: Khu vực Mương chính Koun Mom
  category: 'DAO_DAP' | 'SAN_LAP' | 'GIAO_THONG' | 'HO_DAP' | 'HA_TANG';
  categoryName: string;
  complexCode: 'KOUN_MOM' | 'SNOUL' | 'NAM_LAO';
  complexName: string;
  unitOwner: string; // Ban QLDA Xây dựng / Đội Thi công Cơ giới 1
  targetScope: string; // VD: 12,000 m³, 4.5 km, 8.0 ha
  targetUnit: string; // m³, km, ha, cụm
  recommendedMachines: string; // Xe đào 0.8m³, Xe ủi D6, Xe lu rung
  estimatedDays: number; // 45 ngày
  status: 'in_progress' | 'preparing' | 'completed';
  statusLabel: string;
  notes?: string;
}

export interface ConstructionTeamItem {
  id: string;
  code: string; // VD: DTC-KM-01
  name: string; // VD: Đội Xe Cơ giới Thi công Công trình 1
  complexCode: 'KOUN_MOM' | 'SNOUL' | 'NAM_LAO';
  complexName: string;
  managingUnit: string; // Ban Quản lý Xây dựng & Hạ tầng Koun Mom
  leaderName: string; // Nguyễn Văn Tuấn
  leaderPhone: string; // 0912.345.678
  machineCount: string; // 14 đầu máy (5 máy đào, 3 máy ủi, 2 máy san, 4 xe lu)
  personnelCount: string; // 18 thợ máy & lái xe
  assignedAreas: string; // Khu vực Mương chính & Cụm cống hộp Lô C1-C2
  status: 'active' | 'busy' | 'maintenance';
  statusLabel: string;
  notes?: string;
}

export interface TransportRouteItem {
  id: string;
  code: string; // VD: TD-KM-01
  name: string; // VD: Kho Tổng Vật tư ➔ Trạm sơ chế NT1
  origin: string; // Điểm xuất phát (Từ nơi...)
  destination: string; // Điểm đến (Đến nơi...)
  distanceKm: number; // 12.5 km
  complexCode: 'KOUN_MOM' | 'SNOUL' | 'NAM_LAO';
  complexName: string;
  cargoType: string; // Chuối tươi xuất khẩu
  speedLimitKmH: number; // 35 km/h
  recommendedVehicles: string; // Xe đầu kéo + Rơ-moóc cont / Xe tải thùng 8T
  routeFlowType?: 'ONE_WAY' | 'TWO_WAY';
  returnOrigin?: string;
  returnDestination?: string;
  returnCargoName?: string;
  returnTonnage?: number;
  status: 'active' | 'maintenance';
  statusLabel: string;
  notes?: string;
}

// ----------------------------------------------------------------------------
// 1. DANH MỤC LÔ THỬA NÔNG NGHIỆP (LÔ / THỬA / HÉC-TA)
// ----------------------------------------------------------------------------
export const MASTER_AGRICULTURAL_PLOTS: AgriculturalPlotItem[] = [];

// ----------------------------------------------------------------------------
// 1.2 DANH MỤC ĐỘI XE CƠ GIỚI NÔNG NGHIỆP (ĐỘI CƠ GIỚI NÔNG TRƯỜNG / XÍ NGHIỆP)
// ----------------------------------------------------------------------------
export const MASTER_AGRICULTURAL_TEAMS: AgriculturalTeamItem[] = [];

// ----------------------------------------------------------------------------
// 2. DANH MỤC KHU VỰC THI CÔNG CÔNG TRÌNH (KHU VỰC / PHÂN KHU / MƯƠNG / ĐẬP)
// ----------------------------------------------------------------------------
export const MASTER_CONSTRUCTION_SITES: ConstructionSiteItem[] = [];

// ----------------------------------------------------------------------------
// 2.1 DANH MỤC ĐỘI THI CÔNG CƠ GIỚI (THUỘC SỰ QUẢN LÝ BÊN BAN XÂY DỰNG THEO KLH)
// ----------------------------------------------------------------------------
export const MASTER_CONSTRUCTION_TEAMS: ConstructionTeamItem[] = [];

// ----------------------------------------------------------------------------
// 3. DANH MỤC TUYẾN ĐƯỜNG VẬN CHUYỂN NỘI BỘ (TỪ NƠI... ➔ ĐẾN NƠI...)
// ----------------------------------------------------------------------------
export const MASTER_TRANSPORT_ROUTES: TransportRouteItem[] = [];

// Helper lấy dữ liệu đồng bộ LocalStorage
export function getStoredPlots(): AgriculturalPlotItem[] { return []; }

export function getStoredAgriTeams(): AgriculturalTeamItem[] { return []; }

export function getStoredConstructionSites(): ConstructionSiteItem[] { return []; }

export function getStoredConstructionTeams(): ConstructionTeamItem[] { return []; }

export function getStoredTransportRoutes(): TransportRouteItem[] { return []; }

// Helper tự động tính Mã lô tăng dần theo Khu liên hợp
export function getNextPlotCode(
  complexCode: string = 'KOUN_MOM',
  existingPlots: AgriculturalPlotItem[] = getStoredPlots()
): string {
  let prefix = 'LO-KM-';
  if (complexCode === 'SNOUL') prefix = 'LO-SN-';
  else if (complexCode === 'NAM_LAO') prefix = 'LO-NL-';

  let maxNum = 0;
  const regex = new RegExp(`^${prefix}(\\d+)`, 'i');

  existingPlots.forEach((p) => {
    const match = p.code.match(regex);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  });

  return `${prefix}${String(maxNum + 1).padStart(2, '0')}`;
}

// Helper tự động tính Mã đội cơ giới nông nghiệp tăng dần theo Khu liên hợp
export function getNextAgriTeamCode(
  complexCode: string = 'KOUN_MOM',
  existingTeams: AgriculturalTeamItem[] = getStoredAgriTeams()
): string {
  let prefix = 'DCG-KM-';
  if (complexCode === 'SNOUL') prefix = 'DCG-SN-';
  else if (complexCode === 'NAM_LAO') prefix = 'DCG-NL-';

  let maxNum = 0;
  const regex = new RegExp(`^${prefix}(\\d+)`, 'i');
  existingTeams.forEach((t) => {
    const match = t.code.match(regex);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  });
  return `${prefix}${String(maxNum + 1).padStart(2, '0')}`;
}

// Helper tự động tính Mã khu vực công trình tăng dần
export function getNextSiteCode(
  existingSites: ConstructionSiteItem[] = getStoredConstructionSites()
): string {
  let maxNum = 0;
  existingSites.forEach((s) => {
    const match = s.code.match(/^KV-CT-(\d+)/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  });
  return `KV-CT-${String(maxNum + 1).padStart(2, '0')}`;
}

// Helper tự động tính Mã đội thi công tăng dần theo Khu liên hợp
export function getNextTeamCode(
  complexCode: string = 'KOUN_MOM',
  existingTeams: ConstructionTeamItem[] = getStoredConstructionTeams()
): string {
  let prefix = 'DTC-KM-';
  if (complexCode === 'SNOUL') prefix = 'DTC-SN-';
  else if (complexCode === 'NAM_LAO') prefix = 'DTC-NL-';

  let maxNum = 0;
  const regex = new RegExp(`^${prefix}(\\d+)`, 'i');
  existingTeams.forEach((t) => {
    const match = t.code.match(regex);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  });
  return `${prefix}${String(maxNum + 1).padStart(2, '0')}`;
}

// Helper tự động tính Mã tuyến đường vận chuyển tăng dần theo Khu liên hợp
export function getNextRouteCode(
  complexCode: string = 'KOUN_MOM',
  existingRoutes: TransportRouteItem[] = getStoredTransportRoutes()
): string {
  let prefix = 'TD-KM-';
  if (complexCode === 'SNOUL') prefix = 'TD-SN-';
  else if (complexCode === 'NAM_LAO') prefix = 'TD-NL-';

  let maxNum = 0;
  const regex = new RegExp(`^${prefix}(\\d+)`, 'i');
  existingRoutes.forEach((r) => {
    const match = r.code.match(regex);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  });
  return `${prefix}${String(maxNum + 1).padStart(2, '0')}`;
}
