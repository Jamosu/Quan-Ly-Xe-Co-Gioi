import { Link } from 'react-router-dom';

export function OperationalRecordIds({ items }: { items: { label: string; value?: string | null; href?: string }[] }) {
  return <dl aria-label="ID hồ sơ" className="flex flex-wrap gap-x-6 gap-y-2 rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2.5 sm:w-fit">
    {items.map(({ label, value, href }) => <div key={label}>
      <dt className="text-xs font-semibold text-emerald-900">{label}</dt>
      <dd className="font-semibold tabular-nums text-emerald-950">
        {href && value ? <Link className="underline underline-offset-2" to={href}>{value}</Link> : value || '—'}
      </dd>
    </div>)}
  </dl>;
}

