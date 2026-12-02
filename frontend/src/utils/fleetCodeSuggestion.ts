import { normalizeMasterDataKey } from './masterDataNormalization';
export interface NamedAsset { name: string; code: string }
export interface CreationIdentity { name: string; code: string; reason: string }
export function fleetCodeSuggestion(name: string, matching: NamedAsset[], all: NamedAsset[]): CreationIdentity {
 const matches = matching.filter(row => normalizeMasterDataKey(row.name) === normalizeMasterDataKey(name));
 if (!name.trim()) return { name, code: '', reason: 'Chọn hoặc nhập tên Xe/MMTB trước để nhận gợi ý mã.' };
 const prefixes = new Set(matches.map(row => row.code.match(/^(.+-)(\d+)$/)?.[1] || ''));
 if (prefixes.size !== 1 || prefixes.has('')) return { name, code: '', reason: matches.length ? 'Tên này có nhiều dãy mã hoặc mã không có số thứ tự. Chọn đúng nhóm/loại và nhập mã riêng.' : 'Tên mới chưa có dãy mã để đối chiếu. Chọn nhóm/loại và nhập mã riêng.' };
 const prefix = [...prefixes][0];
 const series = all.filter(row => row.code.match(/^(.+-)(\d+)$/)?.[1] === prefix);
 const used = new Set(series.map(row => Number(row.code.match(/(\d+)$/)![1])));
 let next = 1; while (used.has(next)) next++;
 const width = Math.max(3, ...series.map(row => row.code.match(/(\d+)$/)![1].length));
 if (width > 15) return { name, code: '', reason: 'Dãy mã quá dài để gợi ý an toàn. Vui lòng nhập mã riêng.' };
 const last = [...series].sort((a,b) => a.code.localeCompare(b.code, 'vi', { numeric: true })).slice(-1)[0];
 const code = prefix + String(next).padStart(width, '0');
 return { name, code, reason: `Mã ${last.code} đã dùng cho ${last.name}. Xét tất cả tên trong dãy ${prefix}, gợi ý ${code} là số nhỏ nhất còn trống. Có thể sửa mã; hệ thống kiểm tra trùng khi lưu.` };
}
