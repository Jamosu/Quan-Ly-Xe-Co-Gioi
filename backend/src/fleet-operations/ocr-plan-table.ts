export interface OcrPlanWord { text: string; x: number; y: number; width: number; height: number }
const key = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').replace(/[^a-z0-9]/gi, '').toLowerCase();

function distance(a: string, b: string) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const next = [i + 1];
    for (let j = 0; j < b.length; j++) next.push(Math.min(next[j] + 1, row[j + 1] + 1, row[j] + (a[i] === b[j] ? 0 : 1)));
    row = next;
  }
  return row[b.length];
}

// shortcut: fixed proposal table; review wrapped rows and extend when other layouts are supplied.
export function ocrPlanRows(words: OcrPlanWord[]): unknown[][] {
  if (!words.length) return [];
  const bands: OcrPlanWord[][] = [];
  for (const word of [...words].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const band = bands.find(row => Math.abs(row[0].y + row[0].height / 2 - word.y - word.height / 2) <= Math.max(row[0].height, word.height) * 0.65);
    if (band) band.push(word); else bands.push([word]);
  }
  const labels: Record<string, string> = { stt: 'STT', hangmuccongviec: 'Hạng mục công việc', congviec: 'Hạng mục công việc', vitri: 'Vị trí', diadiem: 'Vị trí', dvt: 'ĐVT', donvitinh: 'ĐVT', khoiluong: 'Khối lượng', hinhanh: 'Hình ảnh', thoigian: 'Thời gian', thoigianbatdau: 'Thời gian bắt đầu', thoigianhoanthanh: 'Thời gian hoàn thành', ngaybatdau: 'Thời gian bắt đầu', ngayketthuc: 'Thời gian hoàn thành', ghichu: 'Ghi chú' };
  for (let rowIndex = 0; rowIndex < bands.length; rowIndex++) {
    const row = bands[rowIndex].sort((a, b) => a.x - b.x);
    const columns: { label: string; center: number }[] = [];
    for (let i = 0; i < row.length; i++) {
      for (let length = Math.min(5, row.length - i); length > 0; length--) {
        const token = key(row.slice(i, i + length).map(word => word.text).join(' '));
        const close = token.length >= 8 ? [...new Set(Object.entries(labels).filter(([name]) => name.length >= 8 && distance(token, name) <= 2).map(([, label]) => label))] : [];
        const label = labels[token] || (close.length === 1 ? close[0] : undefined);
        if (!label) continue;
        columns.push({ label, center: (row[i].x + row[i + length - 1].x + row[i + length - 1].width) / 2 });
        i += length - 1; break;
      }
    }
    if (!['STT', 'Hạng mục công việc', 'Vị trí', 'ĐVT', 'Khối lượng'].every(label => columns.some(column => column.label === label))) continue;
    const timeColumns = columns.filter(column => column.label === 'Thời gian');
    if (timeColumns.length === 2) { timeColumns[0].label = 'Thời gian bắt đầu'; timeColumns[1].label = 'Thời gian hoàn thành'; }
    const rows: unknown[][] = [columns.map(column => column.label)];
    for (const band of bands.slice(rowIndex + 1)) {
      const cells = columns.map(() => [] as OcrPlanWord[]);
      for (const word of band) {
        const center = word.x + word.width / 2;
        const index = columns.findIndex((column, i) => i === columns.length - 1 || center < (column.center + columns[i + 1].center) / 2);
        cells[index].push(word);
      }
      const values = cells.map(cell => cell.sort((a, b) => a.x - b.x).map(word => word.text).join(' '));
      const serial = values[columns.findIndex(column => column.label === 'STT')];
      if (/^\d+$/.test(serial) || (!serial && ['Hạng mục công việc', 'Vị trí', 'Khối lượng'].every(label => values[columns.findIndex(column => column.label === label)]))) {
        values[columns.findIndex(column => column.label === 'STT')] = serial || String(rows.length);
        rows.push(values);
      }
    }
    return rows;
  }
  return [];
}
