import { httpsLinkError } from '../../utils/documentLinks';
import { Link2 } from 'lucide-react';

const mib = 1024 * 1024;

export function fleetDocumentLinkError(urls: string[]) {
  if (!urls.length) return 'Dán liên kết HTTPS của chứng từ.';
  if (urls.length > 5) return 'Chỉ được gắn tối đa 5 liên kết mỗi lượt.';
  return urls.map(httpsLinkError).find(Boolean) || '';
}

export function fleetFileSize(bytes: number) {
  return bytes >= mib ? `${(bytes / mib).toFixed(1)} MB` : `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
}

export function FleetFileInput({ label, disabled, links, onLinksChange }: {
  label: string; disabled?: boolean; links: string; onLinksChange: (value: string) => void;
}) {
  return <label className="block min-w-0 rounded-xl border border-teal-200 bg-teal-50/50 p-3 text-sm font-semibold text-teal-900">
    <span className="flex items-center gap-2"><Link2 size={16} aria-hidden />{label} · Liên kết HTTPS</span>
    <textarea aria-label={`${label} - Đường dẫn`} rows={2} disabled={disabled} value={links} onChange={event => onLinksChange(event.target.value)}
      placeholder="https://..." className="mt-2 block w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-base font-normal" />
    <span className="mt-1 block text-xs font-normal text-slate-600">Dán liên kết HTTPS từ Drive hoặc kho tài liệu công ty, mỗi dòng một liên kết. Cấp quyền xem cho người xử lý.</span>
  </label>;
}
