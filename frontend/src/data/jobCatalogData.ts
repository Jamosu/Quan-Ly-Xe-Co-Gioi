// Danh mục Hạng mục Công việc Cơ giới chuẩn hóa cho toàn hệ thống THACO AGRI
// Phân theo 3 loại kế hoạch: Nông nghiệp, Công trình & Ca máy, Vận chuyển nội bộ

export type JobPlanType = 'NONG_NGHIEP' | 'CONG_TRINH' | 'VAN_CHUYEN';

export interface MasterJobItem {
  id: string;
  code: string;
  name: string;
  planType: JobPlanType;
  categoryCode: string;
  categoryName: string;
  implementGroup: string; // Nông cụ / Thiết bị máy móc / Phương tiện
  recommendedVehicle: string; // Đầu máy / Chủng loại xe
  defaultUnit: string; // Đơn vị tính: ha, km, m³, Tấn, Lít, Chuyến
  quotaPerShift: string; // Định mức ca máy
  fuelQuota: number;
  fuelUnit: string;
  routeFlowType?: 'ONE_WAY' | 'TWO_WAY';
  complexCode: string;
  description: string;
}

export interface MasterStageItem {
  id: string;
  code: string;
  name: string;
  planType: JobPlanType;
  description: string;
  sequence: number;
  status: 'active' | 'inactive';
}

export const MASTER_JOBS: MasterJobItem[] = [];

// Helper lấy danh mục công việc từ localStorage hoặc dữ liệu chuẩn
export function getStoredJobs(): MasterJobItem[] { return []; }

export const DEFAULT_MASTER_STAGES: MasterStageItem[] = [];

export function getStoredStages(): MasterStageItem[] { return []; }

// Helper tự động tính toán Mã quy trình tăng dần (Sequential Ascending Job Code)
export function getNextJobCode(
  planType: JobPlanType,
  stageCode?: string,
  existingJobs: { code: string; planType?: JobPlanType }[] = MASTER_JOBS
): string {
  let prefix = 'CV-NN-';
  if (planType === 'CONG_TRINH') {
    prefix = 'CV-CT-';
  } else if (planType === 'VAN_CHUYEN') {
    prefix = 'CV-VC-';
  } else {
    // Kế hoạch nông nghiệp: định dạng theo giai đoạn nếu có
    if (stageCode === 'LAM_DAT') prefix = 'CV-LD-';
    else if (stageCode === 'TRONG_MOI') prefix = 'CV-TM-';
    else if (stageCode === 'THU_HOACH') prefix = 'CV-TH-';
    else prefix = 'CV-NN-';
  }

  let maxNum = 0;
  const regex = new RegExp(`^${prefix}(\\d+)`, 'i');

  existingJobs.forEach((j) => {
    const match = j.code.match(regex);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) {
        maxNum = n;
      }
    }
  });

  // Nếu không tìm thấy tiền tố riêng lẻ trong nông nghiệp, tìm số lớn nhất của nông nghiệp
  if (maxNum === 0 && prefix === 'CV-NN-') {
    existingJobs.forEach((j) => {
      if (j.planType === 'NONG_NGHIEP' || !j.planType) {
        const match = j.code.match(/CV-[A-Z]+-(\d+)/i);
        if (match) {
          const n = parseInt(match[1], 10);
          if (!isNaN(n) && n > maxNum) maxNum = n;
        }
      }
    });
  }

  const nextNum = maxNum + 1;
  return `${prefix}${String(nextNum).padStart(2, '0')}`;
}
