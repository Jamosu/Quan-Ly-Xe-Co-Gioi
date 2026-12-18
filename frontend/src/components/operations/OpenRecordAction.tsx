import { ClipboardList, Eye, Truck } from 'lucide-react';
import { Link, type LinkProps } from 'react-router-dom';

type OpenRecordProps = Pick<LinkProps, 'to' | 'state'> & { kind: 'plan' | 'work' | 'diary'; label?: string };

export function openRecordLink({ kind, label, ...props }: OpenRecordProps) {
  const [Icon, title] = kind === 'plan' ? [ClipboardList, 'Xem kế hoạch'] : kind === 'work' ? [Truck, 'Xem công việc'] : [Eye, 'Xem nhật ký'];
  return <Link {...props} aria-label={label || title} title={label || title}
    className="inline-flex min-h-7 min-w-7 items-center justify-center rounded text-slate-700 hover:bg-slate-100 focus-visible:outline-emerald-700">
    <Icon size={15} aria-hidden="true" />
  </Link>;
}

export function OpenRecordAction(props: OpenRecordProps) {
  return openRecordLink(props);
}
