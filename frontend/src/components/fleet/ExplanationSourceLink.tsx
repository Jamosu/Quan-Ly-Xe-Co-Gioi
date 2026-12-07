import { MessageSquare } from 'lucide-react';
import { Link } from 'react-router-dom';
import { canUseScreen } from '../../store/usePermissions';

export function explanationSourceLink(source: 'UC19' | 'UC20', sourceId: number) {
  if (!canUseScreen('exceptionExplanations')) return null;
  return <Link className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-emerald-200 px-3 py-2 text-sm font-semibold text-emerald-800" to={`/giai-trinh-ngoai-le?source=${source}&sourceId=${sourceId}`} onClick={event => event.stopPropagation()}><MessageSquare size={16} aria-hidden="true" />Giải trình UC21</Link>;
}

export function ExplanationSourceLink({ source, sourceId }: { source: 'UC19' | 'UC20'; sourceId: number }) {
  return explanationSourceLink(source, sourceId);
}
