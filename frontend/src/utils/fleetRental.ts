export interface RentalFields {
  rentalContractNumber?: string | null;
  rentalContractor?: string | null;
  rentalStartDate?: string | null;
  rentalEndDate?: string | null;
  rentalState?: 'ACTIVE' | 'PAUSED' | null;
}
export const rentalDay = (date?: string | null) => date?.slice(0, 10) || '';
export const newRentalError = (value: RentalFields) => !value.rentalContractNumber?.trim() || !value.rentalContractor?.trim() || !value.rentalStartDate || !value.rentalEndDate
  ? 'Hồ sơ thuê mới cần số hợp đồng, đơn vị cho thuê xe, ngày bắt đầu và ngày kết thúc thuê.'
  : rentalDay(value.rentalStartDate) > rentalDay(value.rentalEndDate) ? 'Ngày kết thúc thuê không được trước ngày bắt đầu.' : '';
export const vietnamToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
export const assetOwnership = (value?: string | null) => value?.normalize('NFC').trim().toLocaleUpperCase('vi-VN') || '';
export const RENTAL_STATUS_LABELS = { ACTIVE: 'Còn hạn', EXPIRED: 'Hết hạn', MISSING_DATES: 'Chưa có thời hạn', PAUSED: 'Tạm dừng thuê' };
export const rentalStatus = (asset: RentalFields, today = vietnamToday()): keyof typeof RENTAL_STATUS_LABELS => asset.rentalState === 'PAUSED' ? 'PAUSED' : !asset.rentalStartDate || !asset.rentalEndDate ? 'MISSING_DATES' : rentalDay(asset.rentalEndDate) < today ? 'EXPIRED' : 'ACTIVE';
export const rentalDuration = (asset: RentalFields) => asset.rentalStartDate && asset.rentalEndDate ? `${Math.round((Date.parse(rentalDay(asset.rentalEndDate)) - Date.parse(rentalDay(asset.rentalStartDate))) / 86400000) + 1} ngày` : 'Chưa có thời hạn';
