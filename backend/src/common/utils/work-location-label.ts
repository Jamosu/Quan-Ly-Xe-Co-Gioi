export function workLocationLabel(row: { label: string; farmName: string; id?: string }) {
  const farm = row.farmName.trim();
  if (!farm || /^(?:SITE:|PROPOSAL:)/.test(row.id || '') || ['Khu vực làm việc', 'Vị trí làm việc', 'Đề xuất chờ duyệt'].includes(farm)) return row.label;
  const name = farm.replace(/^(?:Nông trường|Trang trại)\s+/iu, '').trim();
  return `${row.label} ${name}`.trim();
}
