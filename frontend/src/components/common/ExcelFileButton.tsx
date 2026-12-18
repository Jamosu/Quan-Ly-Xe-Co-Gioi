import { useRef } from 'react';
import { Upload } from 'lucide-react';
import { Button } from './Button';
import { excelSelectionIssue, showExcelImportError } from '../../utils/excelImport';

export function ExcelFileButton({ label, disabled, multiple, accept = '.xlsx,.xls', onRead }: {
  label: string; disabled?: boolean; multiple?: boolean; accept?: string;
  onRead: (files: File[]) => void | Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  return <>
    <input ref={input} type="file" hidden aria-label={label} accept={accept} multiple={multiple} disabled={disabled}
      onChange={event => {
        const files = Array.from(event.currentTarget.files || []);
        event.currentTarget.value = '';
        if (!files.length) return;
        if (multiple && files.length > 5) return void showExcelImportError('Chọn tối đa 5 tệp Excel mỗi lượt.');
        for (const file of files) {
          const issue = excelSelectionIssue(file, accept);
          if (issue) return void showExcelImportError(issue);
        }
        void onRead(files);
      }} />
    <Button type="button" variant="outline" disabled={disabled} icon={<Upload size={16} />}
      title="Chọn Excel trên máy, tối đa 10 MB mỗi tệp. Chỉ nhập dữ liệu, không lưu tệp."
      onClick={() => input.current?.click()}>{label}</Button>
  </>;
}
