import { BarChart3, CalendarRange, ClipboardCheck, ClipboardList, Fuel, Gauge, MapPinned, Truck, TrendingUp, AlertTriangle } from 'lucide-react';
export const operationalReportTypes = [
  { code: 'BC01', id: 'hien-trang', title: 'Hiện trạng đội xe', icon: Truck, cardBorder: 'border-sky-400', badge: 'bg-sky-50 text-sky-700' },
  { code: 'BC02', id: 'su-dung', title: 'Sử dụng xe', icon: CalendarRange, cardBorder: 'border-emerald-500', badge: 'bg-emerald-50 text-emerald-700' },
  { code: 'BC03', id: 'nang-suat', title: 'Năng suất', icon: Gauge, cardBorder: 'border-amber-400', badge: 'bg-amber-50 text-amber-700' },
  { code: 'BC04', id: 'nhien-lieu', title: 'Nhiên liệu', icon: Fuel, cardBorder: 'border-orange-400', badge: 'bg-orange-50 text-orange-700' },
  { code: 'BC05', id: 'tien-do', title: 'Tiến độ công việc', icon: TrendingUp, cardBorder: 'border-violet-400', badge: 'bg-violet-50 text-violet-700' },
  { code: 'BC06', id: 'ngoai-le', title: 'Ngoại lệ & kiểm tra', icon: AlertTriangle, cardBorder: 'border-rose-400', badge: 'bg-rose-50 text-rose-700' },
  { code: 'BC07', id: 'tuan-thu', title: 'Tuân thủ nhập liệu', icon: ClipboardCheck, cardBorder: 'border-teal-400', badge: 'bg-teal-50 text-teal-700' },
  { code: 'BC08', id: 'phan-bo-muon', title: 'Phân bổ & mượn xe', icon: ClipboardList, cardBorder: 'border-indigo-400', badge: 'bg-indigo-50 text-indigo-700' },
  { code: 'BC09', id: 'bao-cao-thang', title: 'Báo cáo tháng', icon: BarChart3, cardBorder: 'border-cyan-400', badge: 'bg-cyan-50 text-cyan-700' },
  { code: 'BC10', id: 'gps', title: 'GPS & hành trình', icon: MapPinned, cardBorder: 'border-purple-400', badge: 'bg-purple-50 text-purple-700' },
] as const;
export type OperationalReportCode = typeof operationalReportTypes[number]['code'];
export function OperationalReportCards({ selected, onSelect, reports = operationalReportTypes }: { selected: OperationalReportCode; onSelect: (code: OperationalReportCode) => void; reports?: readonly (typeof operationalReportTypes)[number][] }) {
  return <div aria-label="Chọn loại báo cáo" className="grid grid-cols-2 auto-rows-fr gap-2 sm:grid-cols-3 lg:grid-cols-5">
    {reports.map(report => {
      const Icon = report.icon;
      const isSelected = selected === report.code;
      return <button key={report.code} type="button" aria-label={report.title} aria-pressed={isSelected} onClick={() => onSelect(report.code)} className={`flex h-full min-h-14 min-w-0 items-center justify-between gap-2 rounded-xl border border-b-[3px] bg-white px-3 py-2 text-left shadow-2xs transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 ${report.cardBorder} ${isSelected ? 'ring-2 ring-emerald-600 bg-emerald-50/40' : ''}`}><span className="min-w-0 text-xs font-bold text-slate-800 sm:text-sm leading-snug">{report.title}</span><span className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${report.badge}`}><Icon aria-hidden className="h-4 w-4" /></span></button>;
    })}
  </div>;
}
