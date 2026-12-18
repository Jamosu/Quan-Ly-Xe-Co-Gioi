import type { Worksheet } from 'exceljs';
import { excelChoiceLabel } from './work-plan-excel-columns';

export type ExcelJob = { code: string; name: string; parentCode?: string | null; parentName?: string | null };
export const jobHeaderRow = 3;
const allGroups = 'Tất cả nhóm';
const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd').replace(/\s+/g, ' ').trim();
const vowels = ['aàáảãạăằắẳẵặâầấẩẫậ','eèéẻẽẹêềếểễệ','iìíỉĩị','oòóỏõọôồốổỗộơờớởỡợ','uùúủũụưừứửữự','yỳýỷỹỵ','dđ'];

// One filter per sheet. The original catalog stays intact for lookups on previously entered rows.
export function addJobSearch(main: Worksheet, catalog: Worksheet, jobs: ExcelJob[], input: string, source: 'A' | 'B', last: number) {
  if (!jobs.length) return;
  const ref = (sheet: Worksheet) => "'" + sheet.name.replace(/'/g, "''") + "'!";
  const src = ref(catalog), entry = ref(main);
  const plan = input === 'B';
  const groupColumn = input === 'H' ? 'D' : 'E';
  const groups = jobs.map(job => job.parentName?.trim() || job.parentCode || 'Chưa phân nhóm');
  const choices = [allGroups, ...new Set(groups)];
  const end = jobs.length + 1;
  const instruction = plan ? 'Chọn hạng mục ở cột B' : 'Chọn mã công việc ở cột ' + input;

  const bar = (range: string, value: string, fill: string, color: string) => {
    if (range.includes(':') && !main.getCell(range.split(':')[0]).isMerged) main.mergeCells(range);
    const cell = main.getCell(range.split(':')[0]);
    if (!cell.value || !['C1:D1', 'F1:G1'].includes(range)) cell.value = value;
    cell.numFmt = 'General';
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: color } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    return cell;
  };
  main.getRow(1).height = 32;
  main.getRow(2).height = 36;
  bar('A1:B1', 'Nhóm công việc', 'FF134E4A', 'FFFFFFFF');
  const group = bar('C1:D1', allGroups, 'FFFFF2CA', 'FF144E45');
  group.dataValidation = { type: 'list', allowBlank: true, formulae: [`INDIRECT("${src}$K$1:$K$${choices.length}")`] };
  bar('E1', 'Tìm công việc', 'FF134E4A', 'FFFFFFFF');
  bar('F1:G1', '', 'FFFFF2CA', 'FF144E45').numFmt = '@';
  const count = bar('H1', '', 'FF134E4A', 'FFFFFFFF');
  count.value = { formula: `${src}$M$1&" kết quả"`, result: jobs.length + ' kết quả' };
  const hints = ['Gõ tên hoặc mã vào ô vàng, ví dụ chon, rồi nhấn Enter.', instruction + '. Xóa từ khóa để bỏ lọc.'];
  const preview = ['A2:D2', 'E2:H2'];
  preview.forEach((range, index) => {
    const cell = bar(range, '', 'FFE0F2EC', 'FF16594D');
    const empty = index ? instruction : 'Không tìm thấy. Thử từ khóa hoặc nhóm khác.';
    const result = index && jobs.length === 1 ? '""' : `${src}J${index + 2}`;
    cell.value = { formula: `IF(AND(OR(C1="",C1="${allGroups}"),F1=""),"${hints[index]}",IF(${src}$M$1=0,"${empty}",${result}))`, result: hints[index] };
  });

  const heading = catalog.getCell(groupColumn + '1');
  heading.value = 'Nhóm công việc';
  heading.style = { ...catalog.getCell('A1').style };
  catalog.getColumn(groupColumn).width = 34;
  catalog.autoFilter = 'A1:' + groupColumn + end;
  for (const col of ['F','G','H','I','J','K','L','M']) catalog.getColumn(col).hidden = true;
  choices.forEach((name, i) => { catalog.getCell('K' + (i + 1)).value = name; });
  // Short SUBSTITUTE chains work without macros or dynamic-array functions.
  catalog.getCell('L1').value = { formula: `LOWER(TRIM(${entry}$F$1))`, result: '' };
  vowels.forEach(([plain, ...letters], i) => {
    const formula = letters.reduce((expr, ch) => `SUBSTITUTE(${expr},"${ch}","${plain}")`, 'L' + (i + 1));
    catalog.getCell('L' + (i + 2)).value = { formula, result: '' };
  });
  const term = '$L$' + (vowels.length + 1);
  const groupCell = entry + '$C$1';
  const ranks = '$G$2:$G$' + end;
  catalog.getCell('M1').value = { formula: `COUNT(${ranks})`, result: jobs.length };
  jobs.forEach((job, index) => {
    const r = index + 2;
    const groupCellValue = catalog.getCell(groupColumn + r);
    groupCellValue.value = groups[index];
    groupCellValue.style = { ...catalog.getCell('A' + r).style };
    catalog.getCell('F' + r).value = ' ' + fold([job.code, job.name, job.parentCode, groups[index]].join(' ')) + ' ';
    const matchGroup = `OR(${groupCell}="",${groupCell}="${allGroups}",${groupCell}=${groupColumn}${r})`;
    const rank = `IF(OR(${term}="",ISNUMBER(FIND(" "&${term}&" ",F${r}))),0,${jobs.length})+ROW()-1`;
    catalog.getCell('G' + r).value = { formula: `IF(AND(${matchGroup},ISNUMBER(FIND(${term},F${r}))),${rank},"")`, result: index + 1 };
    catalog.getCell('H' + r).value = { formula: `IF(ROW()-1>$M$1,"",MOD(SMALL(${ranks},ROW()-1)-1,${jobs.length})+1)`, result: index + 1 };
    const lookup = (col: string) => `INDEX($${col}$2:$${col}$${end},H${r})`;
    const label = excelChoiceLabel(job.code, job.name);
    catalog.getCell('I' + r).value = { formula: `IF(H${r}="","",${lookup(source)})`, result: plan ? label : job.code };
    const title = input === 'H' ? `${lookup('A')}&" · "&${lookup('B')}` : lookup('A');
    catalog.getCell('J' + r).value = { formula: `IF(H${r}="","",${title})`, result: label };
  });
  const list = `INDIRECT("${src}$I$2:$I$"&MAX(2,1+INDIRECT("${src}$M$1")))`;
  for (let row = jobHeaderRow + 1; row <= last; row++) {
    main.getCell(input + row).dataValidation = { type: 'list', allowBlank: true, formulae: [list], showInputMessage: true,
      promptTitle: 'Chọn công việc', prompt: 'Lọc theo nhóm ở C1 hoặc gõ từ khóa không dấu ở F1. Nhấn Alt + ↓ để mở danh sách.' };
  }
}
