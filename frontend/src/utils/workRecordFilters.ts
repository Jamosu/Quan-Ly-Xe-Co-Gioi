export const workRecordFields = [
  ['workTitle', 'Tên công việc'],
  ['asset', 'Xe/MMTB'], ['driver', 'Tài xế'], ['leader', 'Đội trưởng quản lý'],
] as const;

export type WorkRecordFilters = Partial<Record<'workCode' | (typeof workRecordFields)[number][0], string>>;

export function readWorkRecordFilters(params: URLSearchParams): WorkRecordFilters {
  return Object.fromEntries(workRecordFields.flatMap(([key]) => {
    const value = params.get(key)?.trim();
    return value ? [[key, value]] : [];
  }));
}

export function workFilterOptions(values: Array<string | [string | undefined, string | undefined] | undefined>) {
  const options = values.flatMap(entry => {
    const [code, name] = Array.isArray(entry) ? entry : [undefined, entry];
    const value = code || name;
    return value ? [{ value, label: code && name ? `${code} · ${name}` : value }] : [];
  });
  return [...new Map(options.map(option => [option.value, option])).values()].sort((a, b) => a.label.localeCompare(b.label, 'vi'));
}
