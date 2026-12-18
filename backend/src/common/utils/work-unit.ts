// Work-unit labels use an initial capital, as requested by the owner.
export function canonicalWorkUnit(value?: unknown): string {
  const unit = typeof value === 'string' ? value.normalize('NFC').trim() : '';
  const lower = unit.toLocaleLowerCase('vi-VN');
  const label = ['ống', 'ha', 'km', 'trụ'].includes(lower) ? lower : unit;
  return label.charAt(0).toLocaleUpperCase('vi-VN') + label.slice(1);
}
