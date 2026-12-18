import { Children, isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { SearchableSelect, type SelectOption } from './SearchableSelect';

interface SelectTextProps {
  children: ReactNode;
  value?: string | number | null;
  defaultValue?: string | number;
  onChange?: (value: string) => void;
  'aria-label'?: string;
  className: string;
  disabled?: boolean;
  required?: boolean;
  id?: string;
  name?: string;
  title?: string;
  placeholder?: string;
  menuMinWidth?: number;
}

function optionText(children: ReactNode): string {
  return Children.toArray(children).map(child => isValidElement<{ children?: ReactNode }>(child)
    ? optionText(child.props.children)
    : String(child)).join('');
}

function readOptions(children: ReactNode, group?: string, disabled = false): SelectOption[] {
  const options: SelectOption[] = [];
  Children.forEach(children, child => {
    if (!isValidElement<{ children?: ReactNode; value?: string | number; label?: string; disabled?: boolean }>(child)) return;
    const { children: content, value, label, disabled: optionDisabled } = child.props;
    if (child.type === 'option') {
      const text = optionText(content).replace(/\s+/g, ' ').trim();
      options.push({ value: String(value ?? text), label: label ?? text, subLabel: group, disabled: disabled || optionDisabled });
    } else {
      options.push(...readOptions(content, child.type === 'optgroup' ? label : group, disabled || optionDisabled));
    }
  });
  return options;
}

export function SelectText({ children, value, defaultValue, onChange, className, disabled, required, id, name, title, placeholder = 'Gõ để tìm và chọn', menuMinWidth, 'aria-label': ariaLabel }: SelectTextProps) {
  const [internalValue, setInternalValue] = useState(defaultValue == null ? undefined : String(defaultValue));
  const formField = useRef<HTMLInputElement>(null);
  const options = readOptions(children);
  const requestedValue = value == null ? internalValue : String(value);
  const selected = requestedValue === undefined
    ? options.find(option => !option.disabled)
    : options.find(option => option.value === requestedValue);
  const selectedValue = selected?.value ?? '';

  useEffect(() => {
    const form = formField.current?.form;
    if (!form || value != null) return;
    const reset = () => setInternalValue(defaultValue == null ? undefined : String(defaultValue));
    form.addEventListener('reset', reset);
    return () => form.removeEventListener('reset', reset);
  }, [defaultValue, value]);

  return <>
    <SearchableSelect
      appearance="form"
      ariaLabel={ariaLabel}
      inputId={id}
      title={title}
      className={className}
      disabled={disabled}
      required={required}
      value={selectedValue}
      options={options}
      placeholder={placeholder}
      menuMinWidth={menuMinWidth}
      clearable={false}
      onChange={next => {
        if (next === selectedValue) return;
        if (value == null) setInternalValue(next);
        onChange?.(next);
      }}
    />
    {name && <input ref={formField} type="hidden" name={name} disabled={disabled} value={selectedValue} />}
  </>;
}
