export function ComplexScopePicker({ options, value, onChange, label = 'KLH được cấp cho A06 *' }: {
  options: { code: string; name: string }[];
  label?: string;
  value: string[];
  onChange: (codes: string[]) => void;
}) {
  return (
    <fieldset className="space-y-2 rounded-xl border p-3">
      <legend className="px-1 text-sm font-semibold">{label}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map(({ code, name }) => (
          <label key={code} className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" checked={value.includes(code)}
              onChange={event => onChange(event.target.checked ? [...value, code] : value.filter(item => item !== code))} />
            {name}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
