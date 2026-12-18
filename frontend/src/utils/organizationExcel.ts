import { checkExcelFile } from './excelImport';
import type { CatalogItem } from '../data/catalogData';

export const organizationLevels = [
  { type: 'COMPLEX', name: 'Khu liên hợp', parent: null },
  { type: 'REGION', name: 'Khu vực', parent: 'COMPLEX' },
  { type: 'ENTERPRISE', name: 'Xí nghiệp / Đơn vị', parent: 'COMPLEX' },
  { type: 'FARM', name: 'Nông trường / Trang trại', parent: 'ENTERPRISE' },
  { type: 'PLOT', name: 'Lô', parent: 'FARM' },
  { type: 'LAND_PARCEL', name: 'Thửa', parent: 'PLOT' },
] as const;
export const organizationDisplayCode = (item: Pick<CatalogItem, 'code' | 'metadataJson'>) =>
  item.metadataJson?.displayCode || item.code;

export type OrganizationType = typeof organizationLevels[number]['type'];
export interface OrganizationImportRow {
  type: OrganizationType; code: string; name: string; parentCode?: string; targetId?: string; parentId?: string; enterpriseCode?: string; farmCode?: string;
  status?: string; cultivatedAreaHa?: number; plannedAreaHa?: number; areaHa?: number; plotStatus?: string;
  address?: string; managerName?: string; phone?: string; description?: string; vehicleRegionCode?: string; source: string; sourceRow: number; parseErrors?: string[]; fieldErrors?: Record<string, string[]>; originalValues?: Record<string, unknown>; columns?: Record<string, number>;
}
export interface OrganizationMapping { type: OrganizationType; sourceCode: string; targetId: string }
type OrganizationExcelItem = Omit<CatalogItem, 'status'> & { status?: string };
export const organizationIdMatches = (item: OrganizationExcelItem, id: string) => item.id === id || !!item.metadataJson?.organizationMergedIds?.includes(id);
export const organizationParent = <T extends OrganizationExcelItem>(item: T, items: T[]): T | undefined => {
  const type = organizationLevels.find(level => level.type === item.type)?.parent;
  const id = (item.metadataJson as Record<string, unknown>)?.organizationParentId;
  const candidates = items.filter(parent => parent.type === type && (id ? organizationIdMatches(parent, String(id)) : parent.code === item.parentCode || parent.metadataJson?.organizationSourceCodes?.includes(item.parentCode)));
  return candidates.length === 1 ? candidates[0] : undefined;
};
export function organizationPath(item: OrganizationExcelItem, items: OrganizationExcelItem[]): string {
  const path = [item.name]; let parent = organizationParent(item, items);
  for (let depth = 0; parent && depth < 4; depth++) { path.unshift(parent.name); parent = organizationParent(parent, items); }
  return path.join(' → ');
}
const normalize = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
const codeValue = (value: unknown) => String(value ?? '').split(' - ')[0].trim();
const columns = [
  ['code', 'Mã'], ['name', 'Tên'], ['parentCode', 'Mã cấp trên'], ['cultivatedAreaHa', 'DT trồng chuối (ha đông đặc)'],
  ['plannedAreaHa', 'DT quy hoạch (ha)'], ['plotStatus', 'Trạng thái canh tác'], ['status', 'Trạng thái danh mục'],
  ['address', 'Địa chỉ'], ['managerName', 'Người liên hệ'], ['phone', 'Điện thoại'], ['description', 'Ghi chú'],
  ['targetId', 'ID hồ sơ'], ['parentId', 'ID cấp trên'],
  ['areaHa', 'DT hồ sơ cũ (ha)'],
  ['vehicleRegionCode', 'Mã khu vực trên xe'],
] as const;

export function parseOrganizationSheet(values: unknown[][], type: OrganizationType, source: string) {
  const codeNames = ['Mã', 'Mã khu liên hợp', 'Mã khu vực', 'Mã xí nghiệp', 'Mã nông trường', 'Mã lô', 'Mã thửa'];
  const titleNames = ['Tên', 'Tên khu liên hợp', 'Tên khu vực', 'Tên xí nghiệp', 'Tên nông trường', 'Tên lô', 'Tên thửa'];
  const index = values.findIndex(row => row.some(value => codeNames.map(normalize).includes(normalize(value))) && row.some(value => titleNames.map(normalize).includes(normalize(value))));
  if (index < 0) throw new Error(`${source}: không tìm thấy hàng tiêu đề mã/tên.`);
  const headers = values[index].map(normalize);
  const find = (...names: string[]) => headers.findIndex(header => names.map(normalize).includes(header));
  const typeIndex = organizationLevels.findIndex(level => level.type === type);
  const code = find('Mã', codeNames[typeIndex + 1]), name = find('Tên', titleNames[typeIndex + 1]);
  if (code < 0 || name < 0) throw new Error(`${source}: cột mã/tên không đúng cấp đang nhập.`);
  const parent = find('Mã cấp trên', ...({ COMPLEX: [], REGION: ['Mã khu liên hợp', 'Thuộc khu liên hợp'], ENTERPRISE: ['Mã khu liên hợp', 'Thuộc khu liên hợp'], FARM: ['Thuộc xí nghiệp', 'Mã xí nghiệp'], PLOT: ['Thuộc nông trường', 'Mã nông trường'], LAND_PARCEL: ['Mã Lô', 'Thuộc lô'] }[type]));
  const cultivated = find('DT trồng chuối (ha đông đặc)', 'Diện tích trồng chuối (ha đông đặc)');
  const planned = find('DT quy hoạch (ha)', 'Diện tích quy hoạch(ha)', 'Diện tích quy hoạch (ha)');
  const status = find('Trạng thái danh mục'), plotStatus = find('Trạng thái canh tác', 'Trạng thái thửa');
  const number = (value: unknown, row: number): number | undefined => {
    if (value == null || value === '') return undefined;
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
    const text = String(value).trim();
    if (!/^-?\d+(?:[.,]\d+)?$/.test(text)) throw new Error(`${source}, dòng ${row}: diện tích không hợp lệ.`);
    const result = Number(text.replace(',', '.'));
    if (!Number.isFinite(result) || result < 0) throw new Error(`${source}, dòng ${row}: diện tích phải không âm.`);
    return result;
  };
  const rows: OrganizationImportRow[] = [];
  values.slice(index + 1).forEach((row, offset) => {
    if (!row.some(value => value !== null && value !== undefined && value !== '')) return;
    const sourceRow = index + offset + 2;
    if (!row[code] && !row[name] && row[0] === 'Tổng cộng') return;
    const record: OrganizationImportRow = { type, code: String(row[code] ?? '').trim(), name: String(row[name] ?? '').trim(), source, sourceRow };
    const positions: Record<string, number> = { code, name, parentCode: parent, cultivatedAreaHa: cultivated, plannedAreaHa: planned,
      status, plotStatus, areaHa: find('DT hồ sơ cũ (ha)'), enterpriseCode: type === 'PLOT' || type === 'LAND_PARCEL' ? find('Mã Xí nghiệp', 'Thuộc xí nghiệp') : -1, farmCode: type === 'LAND_PARCEL' ? find('Mã Nông trường') : -1, ...Object.fromEntries(columns.slice(7).map(([field, label]) => [field, find(label)])) };
    record.columns = Object.fromEntries(Object.entries(positions).filter(([, index]) => index >= 0).map(([field, index]) => [field, index + 1]));
    record.originalValues = Object.fromEntries(Object.entries(positions).filter(([, index]) => index >= 0).map(([field, index]) => [field, row[index] ?? '']));
    const area = (field: 'cultivatedAreaHa' | 'plannedAreaHa' | 'areaHa', position: number) => {
      try { return number(row[position], sourceRow); } catch (error) {
        const message = (error as Error).message; (record.parseErrors ||= []).push(message); (record.fieldErrors ||= {})[field] = [message]; return undefined;
      }
    };
    if (parent >= 0 && row[parent]) record.parentCode = codeValue(row[parent]);
    if (cultivated >= 0) record.cultivatedAreaHa = area('cultivatedAreaHa', cultivated);
    if (planned >= 0) record.plannedAreaHa = area('plannedAreaHa', planned);
    const historical = find('DT hồ sơ cũ (ha)');
    if (historical >= 0) record.areaHa = area('areaHa', historical);
    if (status >= 0 && row[status]) {
      const raw = String(row[status]).trim();
      record.status = ({ 'Còn hoạt động': 'HOAT_DONG', 'Hoạt động': 'HOAT_DONG', 'Ngưng hoạt động': 'TAM_DUNG', 'Tạm dừng': 'TAM_DUNG' } as Record<string,string>)[raw] || raw;
    }
    if (plotStatus >= 0 && row[plotStatus]) record.plotStatus = String(row[plotStatus]).trim();
    for (const [field, label] of columns.slice(7).filter(([field]) => field !== 'areaHa')) { const position = find(label); if (position >= 0 && row[position] != null && row[position] !== '') (record as unknown as Record<string, unknown>)[field] = String(row[position]).trim(); }
    if (type === 'PLOT' || type === 'LAND_PARCEL') { const at = find('Mã Xí nghiệp', 'Thuộc xí nghiệp'); if (at >= 0 && row[at]) record.enterpriseCode = codeValue(row[at]); }
    if (type === 'LAND_PARCEL') { const at = find('Mã Nông trường'); if (at >= 0 && row[at]) record.farmCode = codeValue(row[at]); }
    const issue = (field: string, message: string) => { (record.parseErrors ||= []).push(message); ((record.fieldErrors ||= {})[field] ||= []).push(message); };
    if (record.status && !['HOAT_DONG', 'TAM_DUNG'].includes(record.status)) issue('status', 'Trạng thái danh mục phải là HOAT_DONG hoặc TAM_DUNG.');
    for (const field of ['code', 'name', 'targetId', 'parentId', 'parentCode', 'enterpriseCode', 'farmCode', 'address', 'managerName', 'phone', 'plotStatus', 'description'] as const) {
      const max = field === 'description' ? 2000 : 191;
      if ((record[field]?.length || 0) > max) issue(field, `Nội dung tối đa ${max} ký tự.`);
    }
    rows.push(record);
  });
  if (rows.length > 5000) throw new Error('Tối đa 5.000 dòng mỗi gói nhập.');
  if (!rows.length) throw new Error(`${source}: không có dòng dữ liệu.`);
  return rows;
}

export async function readOrganizationFiles(files: File[], fallback: OrganizationType) {
  const XLSX = await import('xlsx'); const rows: OrganizationImportRow[] = []; const notices: string[] = [];
  for (const file of files) {
    checkExcelFile(file);
    if (!/\.(xlsx|xlsm)$/i.test(file.name)) throw new Error('Chọn file .xlsx/.xlsm tối đa 10 MB.');
    const book = XLSX.read(await file.arrayBuffer(), { type: 'array', sheetRows: 5010 });
    const sources = [['DLN NÔNG TRƯỜNG', 'FARM'], ['DLN LÔ', 'PLOT'], ['DLN THỬA', 'LAND_PARCEL']] as const;
    const recognized = sources.filter(([name]) => book.SheetNames.includes(name));
    const sheets: [string, OrganizationType][] = recognized.length ? recognized.map(([name, type]) => [name, type]) : organizationLevels.filter(level => book.SheetNames.includes(level.type)).map(level => [level.type, level.type]);
    if (!sheets.length) {
      const dataSheets = book.SheetNames.filter(name => !['Hướng dẫn', 'Mã cấp trên', 'Ví dụ', '_FleetImportCells'].includes(name));
      if (dataSheets.length !== 1) throw new Error(`${file.name}: chọn mẫu đúng cấp hoặc sheet DLN nguồn.`);
      sheets.push([dataSheets[0], fallback]);
    }
    for (const [sheet, type] of sheets) rows.push(...parseOrganizationSheet(XLSX.utils.sheet_to_json(book.Sheets[sheet], { header: 1, defval: null, blankrows: true }), type, `${file.name} / ${sheet}`));
    if (recognized.length) notices.push(`${file.name}: chỉ đọc sheet DLN, không chạy macro. Các cột vụ/cây trồng ngoài danh mục không nhập; giữ file nguồn để tra cứu. Phân loại đơn vị giữ theo nguồn, cần rà các Phòng/Xưởng/Đội trước xác nhận.`);
  }
  if (rows.length > 5000) throw new Error('Tối đa 5.000 dòng mỗi gói nhập.');
  return { rows, notices };
}

export async function downloadOrganizationExcel(type: OrganizationType, records: OrganizationExcelItem[], parents: OrganizationExcelItem[], template = false) {
  const XLSX = await import('xlsx'), book = XLSX.utils.book_new();
  const exportColumns = columns.filter(([field]) => field !== 'vehicleRegionCode' || type === 'REGION');
  const header = exportColumns.map(([, title]) => title);
  const data = template ? [] : records.map(item => exportColumns.map(([field]) => field === 'code' ? organizationDisplayCode(item) : field === 'targetId' ? item.id : field === 'parentId' ? item.metadataJson?.organizationParentId || '' : field === 'cultivatedAreaHa' || field === 'plannedAreaHa' || field === 'vehicleRegionCode' ? item.metadataJson?.[field] ?? '' : item[field] ?? ''));
  const sheet = XLSX.utils.aoa_to_sheet([header, ...data]);
  sheet['!cols'] = header.map((_, index) => ({ wch: index === 1 ? 38 : 26 })); sheet['!autofilter'] = { ref: sheet['!ref'] || 'A1:K1' };
  XLSX.utils.book_append_sheet(book, sheet, type);
  if (template) {
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([
      ['Hướng dẫn'], ['Nhập dữ liệu ở sheet ' + type + '. Không sửa hàng tiêu đề.'],
      ['Mã, Tên và Mã cấp trên bắt buộc (KLH không có cha). Mã để dạng văn bản.'],
      ['Trạng thái danh mục: HOAT_DONG hoặc TAM_DUNG. Trạng thái canh tác là trường khác.'],
      ['Hai diện tích là số ha không âm. Ô trống khi cập nhật giữ dữ liệu cũ; số 0 được lưu.'],
      ['Có thể chọn nhiều file: nhập theo KLH → Xí nghiệp → Nông trường → Lô → Thửa.'],
      ...(type === 'REGION' ? [['Khu vực trực thuộc Khu liên hợp, dùng chung với Cơ cấu cơ giới. Mã khu vực trên xe để trống sẽ dùng Mã.']] : []),
      ['Sheet Ví dụ chỉ minh họa, hệ thống không nhập sheet này.'],
    ]), 'Hướng dẫn');
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Mã cha', 'Tên cha', 'ID cha (dùng đối chiếu khi trùng mã)'], ...parents.map(item => [organizationDisplayCode(item), item.name, item.id])]), 'Mã cấp trên');
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([header, ['MA_VI_DU', 'Tên minh họa', parents[0] ? organizationDisplayCode(parents[0]) : '', 0, 0, '', 'HOAT_DONG']]), 'Ví dụ');
  }
  XLSX.writeFile(book, `${template ? 'Mau' : 'Danh_sach'}_${type}.xlsx`);
}
