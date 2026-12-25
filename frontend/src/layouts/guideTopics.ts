import { admin } from './guide/admin';
import { borrowing } from './guide/borrowing';
import { catalogs } from './guide/catalogs';
import { diary } from './guide/diary';
import { fleet } from './guide/fleet';
import { gps } from './guide/gps';
import { reports } from './guide/reports';
import { work } from './guide/work';
import type { Topics } from './guide/task';

export const guideTopics: Topics = { ...admin, ...borrowing, ...catalogs, ...diary, ...fleet, ...gps, ...reports, ...work };

export const relatedPages: Record<string, string[]> = {
  '/ke-hoach-xi-nghiep': ['/giao-cong-viec', '/giao-cong-viec/dot-cong-viec'],
  '/giao-cong-viec': ['/nhap-bao-cao-ngay', '/giao-cong-viec/dot-cong-viec'],
  '/giao-cong-viec/dot-cong-viec': ['/ke-hoach-xi-nghiep', '/giao-cong-viec'],
  '/nhap-bao-cao-ngay': ['/ngoai-le-van-hanh', '/bao-cao/xe-ngay'],
  '/ngoai-le-van-hanh': ['/kiem-tra-hien-truong', '/giai-trinh-ngoai-le'],
  '/kiem-tra-hien-truong': ['/giai-trinh-ngoai-le'],
  '/doi-xe/phan-xe': ['/doi-xe/lich-su'],
  '/doi-xe/nhu-cau-bo-sung': ['/doi-xe/phan-xe', '/doi-xe/tiep-nhan'],
  '/gps/realtime': ['/gps/playback', '/doi-xe/gps-cam-bien'],
  '/bao-cao/xe-ngay': ['/bao-cao/nhien-lieu-theo-xe'],
  '/bao-cao/nhien-lieu-theo-xe': ['/bao-cao/xe-ngay'],
  '/phan-quyen/nhom-quyen': ['/phan-quyen/nguoi-dung'],
};

const pictures = new Set([
  'bao-cao-danh-sach-lenh-dieu-xe',
  'bao-cao-lich-su-xe',
  'bao-cao-nhien-lieu-theo-xe',
  'canh-bao-lich-su',
  'danh-muc-cau-hinh-gps',
  'danh-muc-co-cau-cong-ty',
  'danh-muc-co-cau-don-vi',
  'danh-muc-de-xuat-vi-tri',
  'danh-muc-loai-dang-kiem',
  'danh-muc-loai-xe',
  'danh-muc-trang-thai',
  'dashboard',
  'doi-xe',
  'doi-xe-gps-cam-bien',
  'doi-xe-nhu-cau-bo-sung',
  'doi-xe-phan-xe',
  'doi-xe-tiep-nhan',
  'doi-xe-xe-thue',
  'giai-trinh-ngoai-le',
  'giao-cong-viec-dot-cong-viec',
  'gps-playback',
  'ke-hoach-xi-nghiep',
  'nhap-bao-cao-ngay',
  'phan-quyen-audit',
  'phan-quyen-nguoi-dung',
  'phan-quyen-nhom-quyen',
  'xuong-btsc-theo-doi',
  'xuong-btsc-dang-kiem'
]);
export function guideImage(path: string) {
  if (path.includes('?') && !path.endsWith('?tab=complexes')) return;
  const name = path.slice(1).split('?')[0].split('/').join('-');
  if (pictures.has(name)) return name;
}
