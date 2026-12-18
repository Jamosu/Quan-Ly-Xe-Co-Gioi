/** Đơn vị thực hiện từ Danh mục cơ giới; OWNER là cấp quản lý khu vực. */
export function mechanicalUnitOptions<T extends { level?: string }>(units: T[]): T[] {
  return units.filter(unit => unit.level === 'TEAM');
}
