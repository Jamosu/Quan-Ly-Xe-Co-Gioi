import type { VehicleMonthDiary, VehicleMonthFuel } from '../api/fleetOperationsApi';
import {
  diaryColumns, diaryDateLabel, diaryDisplayValue, diaryMonthLabel, diarySections,
  diaryTextColumn, diaryTitle, diaryTotals, vehicleDiaryRows, type FormSection,
} from './vehicleDiarySheet';
import {
  fuelColumns, fuelColumnNumbers, fuelMergedKeys, fuelSections, fuelSignatures, fuelTitle, vehicleFuelRows,
} from './vehicleMonthWorkbook';

const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const wordNamespace = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const relationshipNamespace = 'http://schemas.openxmlformats.org/package/2006/relationships';
const officeRelationship = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const pageWidth = 16838, pageHeight = 11906, margin = 454, contentWidth = pageWidth - 2 * margin;

type Cell = { text: string; width: number; span?: number; merge?: 'restart' | 'continue'; left?: boolean };

const xml = (text: string) => text
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const display = (value: string | number | null | undefined) => typeof value === 'number'
  ? value.toLocaleString('vi-VN', { maximumFractionDigits: 6 }) : value ?? '';

function paragraph(text: string, { bold = false, size = 16, align = 'center', title = false } = {}) {
  const style = title ? '<w:pStyle w:val="Title"/>' : '';
  const lines = text.split(/\r?\n/).map(line => '<w:t xml:space="preserve">' + xml(line) + '</w:t>').join('<w:br/>');
  return '<w:p><w:pPr>' + style + '<w:jc w:val="' + align + '"/></w:pPr><w:r><w:rPr>' +
    (bold ? '<w:b/>' : '') + '<w:sz w:val="' + size + '"/><w:szCs w:val="' + size + '"/></w:rPr>' + lines + '</w:r></w:p>';
}

function wordRow(cells: Cell[], kind: 'header' | 'body' | 'total') {
  const header = kind === 'header';
  return '<w:tr><w:trPr>' + (header ? '<w:tblHeader/>' : '') + '<w:cantSplit/></w:trPr>' + cells.map(cell => {
    const span = cell.span && cell.span > 1 ? '<w:gridSpan w:val="' + cell.span + '"/>' : '';
    const merge = cell.merge ? '<w:vMerge w:val="' + cell.merge + '"/>' : '';
    const shading = kind === 'body' ? '' : '<w:shd w:fill="EEF1F4"/>';
    return '<w:tc><w:tcPr><w:tcW w:w="' + cell.width + '" w:type="dxa"/>' + span + merge + shading +
      '<w:vAlign w:val="center"/></w:tcPr>' + paragraph(cell.text, { bold: kind !== 'body', align: cell.left ? 'left' : 'center', size: header ? 15 : 16 }) + '</w:tc>';
  }).join('') + '</w:tr>';
}

function wordTable(widths: number[], rows: string[], bordered = true) {
  const edges = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'];
  const borders = edges.map(edge => '<w:' + edge + (bordered ? ' w:val="single" w:sz="4" w:color="AEB5BB"/>' : ' w:val="nil"/>')).join('');
  const padding = ['top', 'left', 'bottom', 'right'].map(edge => '<w:' + edge + ' w:w="30" w:type="dxa"/>').join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="' + contentWidth + '" w:type="dxa"/><w:tblBorders>' + borders +
    '</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar>' + padding + '</w:tblCellMar></w:tblPr><w:tblGrid>' +
    widths.map(width => '<w:gridCol w:w="' + width + '"/>').join('') + '</w:tblGrid>' + rows.join('') + '</w:tbl>';
}

function formHeader(sections: FormSection[], widths: number[], numbers: string[]) {
  const top: Cell[] = [], bottom: Cell[] = [];
  let index = 0;
  for (const section of sections) {
    const width = widths.slice(index, index + section.columns.length).reduce((sum, value) => sum + value, 0);
    if (section.title) {
      top.push({ text: section.titleEnglish + '\n' + section.title, span: section.columns.length, width });
      bottom.push(...section.columns.map((column, offset) => ({ text: column.english + '\n' + column.label, width: widths[index + offset] })));
    } else {
      const column = section.columns[0];
      top.push({ text: column.english + '\n' + column.label, width, merge: 'restart' });
      bottom.push({ text: '', width, merge: 'continue' });
    }
    index += section.columns.length;
  }
  return [wordRow(top, 'header'), wordRow(bottom, 'header'), wordRow(numbers.map((text, index) => ({ text, width: widths[index] })), 'header')];
}

function reportContent(data: VehicleMonthDiary | VehicleMonthFuel, month: string) {
  const diary = 'rows' in data;
  const columns = diary ? diaryColumns : fuelColumns;
  const weight = columns.reduce((sum, column) => sum + column.width, 0);
  const widths = columns.map(column => Math.floor(contentWidth * column.width / weight));
  widths[widths.length - 1] += contentWidth - widths.reduce((sum, width) => sum + width, 0);
  const numbers = diary ? columns.map((_, index) => '(' + (index + 1) + ')') : fuelColumnNumbers;
  const header = formHeader(diary ? diarySections : fuelSections, widths, numbers);
  const totalsRow = (span: number, totals: Record<string, number | null>) => wordRow([
    { text: 'Total / Tổng cộng', width: widths.slice(0, span).reduce((sum, width) => sum + width, 0), span },
    ...columns.slice(span).map((column, index) => ({
      text: column.key === 'averagePrice' ? '' : display(totals[column.key]), width: widths[index + span],
    })),
  ], 'total');
  const metadata = paragraph('QT.KLHK.QLNL/01-' + (diary ? 'BM04' : 'BM05'), { align: 'right', size: 15 }) +
    paragraph(diary ? 'SUMMARY TABLE OF MECHANICAL EQUIPMENT ACTIVITIES' : 'FUEL TABLE USED FOR MACHINERY EQUIPMENT', { bold: true, size: 19 }) +
    paragraph(diary ? diaryTitle + ' THÁNG ' + diaryMonthLabel(month) : fuelTitle, { bold: true, title: true, size: 24 });
  const period = 'Kỳ báo cáo từ ' + diaryDateLabel(data.from) + ' đến ' + diaryDateLabel(data.to);
  if (diary) {
    const rows = vehicleDiaryRows(data.rows.filter(row => row.official));
    const detail = rows.map(row => wordRow(columns.map((column, index) => ({
      text: diaryDisplayValue(row, column.key), width: widths[index], left: diaryTextColumn(column.key),
    })), 'body'));
    if (!detail.length) detail.push(wordRow([{ text: 'Chưa có nhật ký đã xác nhận trong kỳ.', width: contentWidth, span: columns.length }], 'body'));
    const asset = data.assets[0];
    return metadata + paragraph('Mã số MMTB  ' + (asset?.code ?? ''), { align: 'left' }) +
      paragraph('Tên MMTB  ' + (asset?.name ?? ''), { align: 'left' }) + paragraph(period, { align: 'left' }) +
      wordTable(widths, [...header, ...detail, totalsRow(5, diaryTotals(rows))]);
  }
  const { rows, totals } = vehicleFuelRows(data);
  const detail = rows.map((row, number) => wordRow(columns.map((column, index) => {
    const merge = rows.length > 1 && fuelMergedKeys.has(column.key) ? number === 0 ? 'restart' : 'continue' : undefined;
    return { text: merge === 'continue' ? '' : display(row[column.key]), width: widths[index], merge, left: column.key === 'job' || column.key === 'notes' };
  }), 'body'));
  const signatureWidths = fuelSignatures.map(() => contentWidth / fuelSignatures.length);
  return metadata + paragraph(period) + wordTable(widths, [...header, ...detail, totalsRow(8, totals)]) +
    paragraph('') + wordTable(signatureWidths, [wordRow(fuelSignatures.map((text, index) => ({ text, width: signatureWidths[index] })), 'total')], false);
}

export async function vehicleReportWord(data: VehicleMonthDiary | VehicleMonthFuel, month: string) {
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const types = 'http://schemas.openxmlformats.org/package/2006/content-types';
  zip.file('[Content_Types].xml', declaration + '<Types xmlns="' + types + '">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  const relationships = (type: string, target: string) => declaration + '<Relationships xmlns="' + relationshipNamespace +
    '"><Relationship Id="rId1" Type="' + officeRelationship + type + '" Target="' + target + '"/></Relationships>';
  zip.file('_rels/.rels', relationships('officeDocument', 'word/document.xml'));
  zip.file('word/_rels/document.xml.rels', relationships('styles', 'styles.xml'));
  zip.file('word/styles.xml', declaration + '<w:styles xmlns:w="' + wordNamespace +
    '"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/>' +
    '<w:color w:val="000000"/><w:lang w:val="vi-VN"/></w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:pPr><w:keepNext/><w:spacing w:after="100"/></w:pPr></w:style></w:styles>');
  zip.file('word/document.xml', declaration + '<w:document xmlns:w="' + wordNamespace + '"><w:body>' + reportContent(data, month) +
    '<w:sectPr><w:pgSz w:w="' + pageWidth + '" w:h="' + pageHeight + '" w:orient="landscape"/>' +
    '<w:pgMar w:top="' + margin + '" w:right="' + margin + '" w:bottom="' + margin + '" w:left="' + margin + '" w:header="227" w:footer="227" w:gutter="0"/>' +
    '</w:sectPr></w:body></w:document>');
  return zip.generateAsync({ type: 'blob', mimeType: mime, compression: 'DEFLATE' });
}

