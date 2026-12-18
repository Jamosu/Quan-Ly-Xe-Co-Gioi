import type { ComponentProps } from 'react';

export function DiaryMeterInput({ onValueChange, ...props }: Omit<ComponentProps<'input'>, 'onChange' | 'type'> & {
  onValueChange: (value: string) => void;
}) {
  return <input {...props} type="number" inputMode="decimal" min={0} step="any"
    onKeyDown={event => { if (event.key === '-') event.preventDefault(); }}
    onPaste={event => { if (event.clipboardData.getData('text').trimStart().startsWith('-')) event.preventDefault(); }}
    onChange={event => {
      const value = event.target.value;
      if (!value.startsWith('-') && !event.target.validity.rangeUnderflow) onValueChange(value);
    }} />;
}
