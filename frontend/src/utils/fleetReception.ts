import { normalizeMasterDataKey } from './masterDataNormalization';
import type { FleetCatalogAttributes } from '../config/fleetAttributeCatalogs';

export const RECEPTION_TITLE = 'Sở hữu & tiếp nhận';
export const ASSET_CODE_LABEL = 'Mã tài sản (Bravo)';
export const RECEPTION_CONDITION_LABEL = 'Tình trạng khi tiếp nhận';
export const RECEPTION_CONDITIONS = ['Mua mới', 'Đã qua sử dụng'] as const;
export const EQUIPMENT_ASSET_CODE_LABELS = [ASSET_CODE_LABEL, 'Mã Bravo ERP', 'Mã Bravo', 'Mã tài sản kế toán', 'Mã tài sản (Kế toán)', 'Mã tài sản'];

export function equipmentAssetCodes(purpose = '') {
  const property = (label: string) => purpose.split('·').map(part => part.trim()).find(part => part.startsWith(`${label}:`))?.slice(label.length + 1).trim() || '';
  return {
    bravoCode: property(ASSET_CODE_LABEL) || property('Mã Bravo ERP') || property('Mã Bravo'),
    assetCode: property('Mã tài sản kế toán') || property('Mã tài sản (Kế toán)') || property('Mã tài sản'),
  };
}

export function receptionConditionValid(value: string) {
  return !!receptionConditionKind(value);
}

export function receptionConditionKind(value = ''): 'NEW' | 'USED' | undefined {
  const key = normalizeMasterDataKey(value);
  if (['mới', 'mua mới', 'mua mới 100%'].includes(key)) return 'NEW';
  if (['đqsd', 'đã qua sử dụng', 'đã qua sử dụng (đqsd)'].includes(key)) return 'USED';
}

export function receptionConditionLabel(value = '') {
  const kind = receptionConditionKind(value);
  return kind === 'NEW' ? RECEPTION_CONDITIONS[0] : kind === 'USED' ? RECEPTION_CONDITIONS[1] : 'Chưa xác định';
}

export function receptionAgeError(attributes: FleetCatalogAttributes, condition = '', manufactureYear?: string | number, required = false) {
  const year = attributes.receivedYear?.trim() || '';
  const used = attributes.usedYearsAtReception?.trim() || '';
  const kind = receptionConditionKind(condition);
  const yearError = firstUseYearError(year, manufactureYear);
  if (yearError) return yearError.replace('Năm bắt đầu sử dụng', 'Năm nhập');
  if (used && !/^\d{1,4}$/.test(used)) return 'Số năm đã sử dụng khi nhập phải là số nguyên không âm.';
  if ((year || used || required) && !kind) return 'Chọn Mua mới 100% hoặc Đã qua sử dụng.';
  if ((year || used || required) && !year) return 'Nhập năm nhập xe để tính tình trạng xe.';
  if (kind === 'USED' && (year || required) && !used) return 'Nhập số năm xe đã sử dụng khi nhập.';
  return '';
}

export function receiptYearsUnchanged(value: FleetCatalogAttributes, current?: FleetCatalogAttributes) {
  return !!current?.receiptSource && (['firstUseYear', 'receivedYear', 'usedYearsAtReception'] as const).every(key => value[key] === current[key]);
}

export function vehicleCondition(condition = '', attributes: FleetCatalogAttributes = {}, reference = new Date()) {
  const kind = receptionConditionKind(condition);
  if (!kind) return 'Chưa xác định';
  if (!attributes.receivedYear?.trim()) return `${kind === 'NEW' ? 'Mua mới 100%' : 'Đã qua sử dụng'} (chưa có năm nhập)`;
  if (receptionAgeError(attributes, condition) || !Number.isFinite(reference.getTime())) return 'Chưa đủ thông tin';
  const year = Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(reference));
  const elapsed = year - Number(attributes.receivedYear);
  if (elapsed < 0) return 'Chưa đến năm nhập';
  const total = elapsed + (kind === 'USED' ? Number(attributes.usedYearsAtReception) : 0);
  return kind === 'NEW' && total === 0 ? 'Mua mới 100%' : total === 0 ? 'Đã qua sử dụng dưới 1 năm' : `Đã qua sử dụng được ${total} năm`;
}

export function assetCodeConflict(value: { bravoCode?: unknown; assetCode?: unknown }) {
  return typeof value.bravoCode === 'string' && typeof value.assetCode === 'string'
    && !!value.bravoCode.trim() && !!value.assetCode.trim() && value.bravoCode.trim() !== value.assetCode.trim();
}

export function assetCodeDisplay(value: { bravoCode?: unknown; assetCode?: unknown }) {
  const bravo = typeof value.bravoCode === 'string' ? value.bravoCode.trim() : '';
  const asset = typeof value.assetCode === 'string' ? value.assetCode.trim() : '';
  return assetCodeConflict(value) ? `${bravo} / ${asset} (cần đối chiếu)` : bravo || asset;
}

export function firstUseYearError(value: string | undefined, manufactureYear?: string | number) {
  if (!value?.trim()) return '';
  const year = Number(value);
  const currentYear = Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()));
  if (!/^\d{4}$/.test(value.trim()) || year < 1900 || year > currentYear) return `Năm bắt đầu sử dụng phải từ 1900 đến ${currentYear}.`;
  if (manufactureYear && Number(manufactureYear) > year) return 'Năm bắt đầu sử dụng không được trước năm sản xuất.';
  return '';
}

