import * as XLSX from 'xlsx';
import { VehicleTypeMaster } from '../types';
import { CatalogItem } from '../data/catalogData';

export const TYPE_IMPORT_HEADERS = ['Mã loại', 'Tên loại', 'Mã nhóm', 'Loại tham chiếu', 'Mô tả', 'Trạng thái'];
export const typeCode = (value: unknown) => String(value ?? '').trim().toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
export interface TypeImportRow { id: string; row: number; code: string; name: string; assetGroup: string; referenceTypeCode?: string; description?: string; active?: boolean; expectedUpdatedAt?: string; error: string; fieldErrors?: Record<string, string[]>; originalValues?: Record<string, unknown> }

export function previewTypeImport(book: XLSX.WorkBook, types: VehicleTypeMaster[], groups: CatalogItem[]): TypeImportRow[] {
  const sheet = book.Sheets['Danh mục loại'];
  if (!sheet) throw new Error('Chọn file mẫu Danh mục loại. Excel nguồn dùng trong Đối chiếu Excel.');
  const data = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', blankrows: true });
  if (!TYPE_IMPORT_HEADERS.every((header, index) => data[0]?.[index] === header)) throw new Error('Tiêu đề không khớp file mẫu danh mục loại.');
  const seen = new Set<string>();
  const rows = data.slice(1).map((row, index) => ({ row, line: index + 2 })).filter(({ row }) => row.some(value => String(value ?? '').trim())).map(({ row, line }) => {
    const [rawCode, rawName, rawGroup, rawReference, rawDescription, rawStatus] = row;
    const code = typeCode(rawCode), name = String(rawName ?? '').trim(), assetGroup = String(rawGroup ?? '').trim();
    const current = types.find(type => type.code === code), referenceTypeCode = typeCode(rawReference) || current?.code;
    const reference = types.find(type => type.code === referenceTypeCode);
    const status = String(rawStatus ?? '').trim().toUpperCase();
    const fieldErrors: Record<string, string[]> = {};
    const invalid = (field: string, message: string) => { (fieldErrors[field] ||= []).push(message); };
    if (!code) invalid('code', 'Thiếu mã loại.');
    else if (code.startsWith('KM_TH_')) invalid('code', 'Mã dành cho bộ tham chiếu Excel.');
    else if (seen.has(code)) invalid('code', 'Trùng mã trong file.');
    if (!name) invalid('name', 'Thiếu tên loại.');
    if (!groups.some(group => group.code === assetGroup && group.status === 'HOAT_DONG')) invalid('assetGroup', 'Nhóm không hợp lệ.');
    else if (current && current.assetGroup !== assetGroup) invalid('assetGroup', 'Dùng Điều chuyển nhóm cho loại đã có.');
    if (!reference || reference.assetGroup !== assetGroup || (!current && !reference.active) || (!reference.category && !reference.implementCategory)) invalid('referenceTypeCode', 'Chọn loại tham chiếu hợp lệ cùng nhóm.');
    if (status && !['HOAT_DONG', 'TAM_DUNG'].includes(status)) invalid('active', 'Trạng thái phải là HOAT_DONG hoặc TAM_DUNG.');
    const error = Object.values(fieldErrors).flat().join(' ');
    seen.add(code);
    return { id: String(line), row: line, code, name, assetGroup, referenceTypeCode, ...(String(rawDescription ?? '').trim() ? { description: String(rawDescription).trim() } : {}), ...(status ? { active: status === 'HOAT_DONG' } : {}), ...(current?.updatedAt ? { expectedUpdatedAt: current.updatedAt } : {}), error, fieldErrors, originalValues: { code: rawCode ?? '', name: rawName ?? '', assetGroup: rawGroup ?? '', referenceTypeCode: rawReference ?? '', description: rawDescription ?? '', active: rawStatus ?? '' } };
  });
  if (!rows.length || rows.length > 1000) throw new Error('File cần có từ 1 đến 1.000 dòng danh mục.');
  return rows;
}

export function vehicleTypeTemplate(types: VehicleTypeMaster[], groups: CatalogItem[]) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([TYPE_IMPORT_HEADERS]), 'Danh mục loại');
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
    ['Hướng dẫn'], ['Mỗi dòng là một loại Xe/MMTB. Không nhập danh sách mã tài sản vào file này.'],
    ['Mã nhóm: chọn từ sheet Nhóm. Loại tham chiếu: mã loại cùng công năng và cùng nhóm trong sheet Loại tham chiếu.'],
    ['Mã đã có: cập nhật tên/mô tả/trạng thái; không đổi nhóm hoặc công năng bằng nhập file.'],
    ['Ô mô tả/trạng thái trống: giữ giá trị hiện có. Trạng thái: HOAT_DONG hoặc TAM_DUNG.'],
    ['Không dùng tên model làm loại mới. Không nhập đề mục MMTB Khác của bảng tổng hợp thành một loại chung.'],
  ]), 'Hướng dẫn');
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(groups.filter(group => group.status === 'HOAT_DONG').map(group => ({ 'Mã nhóm': group.code, 'Tên nhóm': group.name }))), 'Nhóm');
  XLSX.utils.book_append_sheet(book, XLSX.utils.json_to_sheet(types.filter(type => type.active && (type.category || type.implementCategory)).map(type => ({ 'Mã loại': type.code, 'Tên loại': type.name, 'Mã nhóm': type.assetGroup }))), 'Loại tham chiếu');
  for (const sheet of Object.values(book.Sheets)) sheet['!cols'] = [{ wch: 30 }, { wch: 45 }, { wch: 30 }, { wch: 30 }, { wch: 55 }, { wch: 20 }];
  return book;
}

export const SUMMARY_TYPE_MATCHES: Record<string, string[]> = {
  KM_TH_01:['MAY_DAO'], KM_TH_02:['MAY_UI'], KM_TH_03:['MAY_SAN'], KM_TH_04:['MAY_LU'], KM_TH_05:['MAY_XUC_LAT'],
  KM_TH_06:['XE_BEN'], KM_TH_07:['XE_TAI'], KM_TH_08:['XE_BON'], KM_TH_09:['XE_CAU'], KM_TH_10:['XE_CONTAINER'],
  KM_TH_11:['MAY_CAY'], KM_TH_12:['MAY_KEO'], KM_TH_13:['XE_PHUN_THUOC'], KM_TH_14:['XE_CHO_CAM','XE_CHO_PHAN','XE_HUNG_CO','XE_RAI_THUC_AN'],
  KM_TH_15:['XE_NANG'], KM_TH_16:['XE_TAI'], KM_TH_17:['XE_TAI'], KM_TH_18:['XE_CAP_CUU'], KM_TH_19:['XE_CHO_RAC'], KM_TH_20:['XE_DONG_LANH'], KM_TH_21:['XE_CONG_VU'], KM_TH_22:['MAY_KEO_CHUOI'],
  KM_TH_23:['MAY_PHAT_CO','MAY_CUA','MAY_KHOAN_HO_CAM_TAY','MAY_PHUN_DOC_LAP','XE_MAY_2_BANH','XE_LOI','XE_CLETHON'],
  KM_TH_24:['BUA_DUC','DAM_TALUY','GAU'], KM_TH_25:['DAN_CAY','DAN_BUA','DAN_XOI','CAY_NGAM'], KM_TH_26:['MAY_CUON_CO_GAN_KEM','MAY_BAM_CO_DINH'], KM_TH_27:['DAN_PHUN_THUOC','DAN_RAI_PHAN'], KM_TH_28:['RO_MOOC'],
};
