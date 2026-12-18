import { ArrowLeft, Save } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../common/Button';

export function RecordActions({ back, backLabel = 'Quay lại', save }: {
  back: string | (() => void);
  backLabel?: string;
  save?: { label: string; disabled?: boolean; form?: string; onClick?: () => void };
}) {
  const icon = <ArrowLeft size={21} aria-hidden="true" />;
  return <div className="flex shrink-0 items-center gap-1.5">
    {typeof back === 'string'
      ? <Link to={back} aria-label={backLabel} title={backLabel}
          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-800 hover:bg-slate-50 focus-visible:outline-primary">{icon}</Link>
      : <Button type="button" variant="outline" className="h-11 w-11 p-0" aria-label={backLabel} title={backLabel} icon={icon} onClick={back} />}
    {save && <Button type={save.form ? 'submit' : 'button'} form={save.form} variant="outline" className="mobile-record-save h-11 w-11 p-0"
      aria-label={save.label} title={save.label} disabled={save.disabled} onClick={save.onClick} icon={<Save size={20} aria-hidden="true" />} />}
  </div>;
}

