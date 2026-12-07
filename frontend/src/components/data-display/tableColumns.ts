const normalizeTitle = (title: string) => title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/đ/g, 'd');

export function compactTableColumn(title: string) {
  const normalized = normalizeTitle(title);
  if (normalized === 'stt') return 'rowNumber';
  if (normalized === 'user' || normalized === 'user nhap') return 'user';
}

const isOrganizationalUnitColumn = (title: string) =>
  /(?:^|[/&]\s*)(?:ten )?(?:don vi(?! (?:tinh|do)\b)|xi nghiep|xn)(?:[\s/&]|$)/.test(normalizeTitle(title));

export const isTableActionColumn = (key: string, title: string) =>
  /^actions?$/i.test(key) || /^(tac vu|thao tac|hanh dong|chi tiet|actions?)$/.test(normalizeTitle(title));

export const pinnedTableColumn = (key: string, title: string) =>
  /^(status|user|actions?|audit|selection|select|checkbox)$/.test(key.toLowerCase()) ||
  /^(trang thai|tinh trang(?: xu ly)?|user(?: nhap)?|tac vu|thao tac|hanh dong|chi tiet|actions?|chon|stt)$/.test(normalizeTitle(title));

export function primaryTableColumns<T extends { key: string; title: string }>(columns: T[], primaryKeys?: string[]) {
  const main = primaryKeys || columns.filter(column => !pinnedTableColumn(column.key, column.title)).slice(0, 4).map(column => column.key);
  return columns.filter(column => main.includes(column.key) || pinnedTableColumn(column.key, column.title) || isOrganizationalUnitColumn(column.title));
}
