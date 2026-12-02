import { apiService } from '../api/client';
import { driverManagementApi } from '../api/driverManagementApi';
import { parseOperationalImport, toIsoDate } from './operationalExcelTemplates';

export async function importVehicleProfiles(file: File, isAssignable?: boolean): Promise<string> {
  let imported = 0;
  try {
    const rows = await parseOperationalImport(file, 'VEHICLE');
    if (!rows.length) throw new Error('File không có dòng dữ liệu mới (dòng ví dụ được tự động bỏ qua).');
    const [units, types] = await Promise.all([driverManagementApi.getUnits({ status: 'ACTIVE' }), apiService.getVehicleTypes({ active: true })]);
    for (const row of rows) {
      if (!row.code || !row.name || !row.assetGroup || !row.category || !row.complexCode || !row.assignedUnitCode || !row.status) throw new Error(`Dòng ${imported + 2} thiếu một hoặc nhiều trường bắt buộc (*).`);
      const unitCode = String(row.assignedUnitCode).trim().toLocaleLowerCase('vi');
      const unit = units.find((item) => item.complexCode === row.complexCode && [item.code, item.name].some((value) => value.trim().toLocaleLowerCase('vi') === unitCode));
      if (!unit) throw new Error(`Dòng ${imported + 2}: đơn vị "${row.assignedUnitCode}" không tìm thấy trong danh mục đơn vị hoạt động.`);
      const allowedTypes = types.filter((item) => item.active && (isAssignable === undefined || item.isAssignable === isAssignable) && item.assetGroup === row.assetGroup);
      const exactType = allowedTypes.find((item) => item.code === row.category);
      const categoryMatches = allowedTypes.filter((item) => item.category === row.category);
      const type = exactType || (categoryMatches.length === 1 ? categoryMatches[0] : undefined);
      if (!type) throw new Error(`Dòng ${imported + 2}: cần mã chủng loại duy nhất trong danh mục Loại Xe/MMTB.`);
      const payload: Record<string, unknown> = {
        ...row, unit: unit.complexCode, vehicleTypeId: type.id, category: type.category, status: 'CHO_PHAN_CONG',
        notes: [row.notes, `Thông tin từ nguồn nhập (chưa xác nhận tiếp nhận): đơn vị ${row.assignedUnitCode}; trạng thái ${row.status}.`].filter(Boolean).join('\n'),
      };
      ['assignedUnitCode', 'managementUnitId', 'allocationDate', 'lastGpsUpdate', 'gpsImei', 'fuelSensorImei'].forEach((key) => delete payload[key]);
      ['manufactureYear', 'fuelQuotaRate', 'fuelTankCapacity', 'totalMachineHours', 'odoKm'].forEach((key) => {
        if (payload[key] !== undefined && payload[key] !== '') payload[key] = Number(payload[key]);
        else delete payload[key];
      });
      ['inspectionExpiryDate', 'roadFeeExpiryDate'].forEach((key) => {
        const date = toIsoDate(payload[key]);
        if (date) payload[key] = date; else delete payload[key];
      });
      await apiService.createVehicle(payload);
      imported++;
    }
    return `Đã nhập ${imported} hồ sơ chưa phân bổ. Xác nhận đơn vị tại Tiếp nhận xe/MMTB.`;
  } catch (error: any) {
    throw new Error(`Đã nhập ${imported} hồ sơ. ${error?.response?.data?.message || error?.message || 'Import hồ sơ xe thất bại.'}`);
  }
}
