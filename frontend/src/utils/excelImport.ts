export const excelMaxBytes = 10 * 1024 * 1024;
export const excelImportErrorEvent = 'fleet-excel-import-error';

export function showExcelImportError(message: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(excelImportErrorEvent, { detail: message }));
  }
  return message;
}

export function excelFileIssue(file: File): string {
  if (file.size > excelMaxBytes) {
    const size = file.size.toLocaleString('vi-VN');
    return 'Tệp “' + file.name + '” có dung lượng ' + size + ' byte, vượt mức tối đa 10 MB (10.485.760 byte). '
      + 'Hãy xóa ảnh hoặc các sheet không cần thiết, hoặc chia dữ liệu thành nhiều tệp rồi nhập lại.';
  }
  if (file.size === 0) return 'Tệp “' + file.name + '” đang trống (0 byte). Hãy kiểm tra tệp có bị hỏng và lưu lại bảng tính có dữ liệu.';
  return '';
}

export function checkExcelFile(file: File) {
  const issue = excelFileIssue(file);
  if (issue) throw new Error(showExcelImportError(issue));
}

export function excelSelectionIssue(file: File, accept: string) {
  const issue = excelFileIssue(file);
  if (issue) return issue;
  const extensions = accept.split(',');
  return extensions.some(ext => file.name.toLowerCase().endsWith(ext))
    ? '' : 'Tệp “' + file.name + '” sai định dạng. Hãy chọn tệp Excel ' + extensions.join(' hoặc ') + '.';
}
