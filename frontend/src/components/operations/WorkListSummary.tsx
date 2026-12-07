import { CheckCircle2, AlertCircle, ClipboardCheck, Clock, FileText } from 'lucide-react';
import { CountNavigationCard } from '../data-display/CountNavigationCard';

const tones = {
  total: { icon: FileText, color: 'bg-blue-600 text-white' },
  draft: { icon: FileText, color: 'bg-slate-600 text-white' },
  pending: { icon: Clock, color: 'bg-amber-600 text-white' },
  assigned: { icon: ClipboardCheck, color: 'bg-indigo-600 text-white' },
  completed: { icon: CheckCircle2, color: 'bg-emerald-600 text-white' },
  revision: { icon: AlertCircle, color: 'bg-rose-600 text-white' },
};

export const workListCards = 'grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))]';
export const workListCriteria = 'grid min-w-0 items-center gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] sm:gap-4';

export function WorkListSummary<T extends string>({ cards, selected, onSelect, loading }: {
  cards: { id: T; label: string; count?: number; tone: keyof typeof tones }[];
  selected: T;
  onSelect: (id: T) => void;
  loading: boolean;
}) {
  return <div className={workListCards} role="group" aria-label="Thống kê theo trạng thái" aria-busy={loading}>
    {cards.map(card => <CountNavigationCard key={card.id} compact {...tones[card.tone]}
      label={card.label} value={loading ? '—' : card.count ?? '—'} selected={selected === card.id}
      onClick={() => onSelect(card.id)} />)}
  </div>;
}
