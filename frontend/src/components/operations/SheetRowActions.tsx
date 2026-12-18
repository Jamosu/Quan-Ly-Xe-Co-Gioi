import { Copy, Trash2 } from 'lucide-react';
import { Button } from '../common/Button';

export function SheetRowActions({ number, onCopy, onDelete, copyTitle }: {
  number: number;
  onCopy?: () => void;
  onDelete?: () => void;
  copyTitle?: string;
}) {
  const copyLabel = 'Sao chép dòng ' + number;
  const deleteLabel = 'Xóa dòng ' + number;
  const hitArea = 'h-8 w-8 rounded-md p-0 max-sm:h-10 max-sm:w-10';
  return <div className="flex items-center justify-center gap-1 px-1 py-0.5">
    <Button type="button" size="sm" variant="ghost" className={hitArea + ' text-emerald-800 hover:bg-emerald-50'}
      aria-label={copyLabel} title={copyTitle || copyLabel} disabled={!onCopy} onClick={onCopy} icon={<Copy size={16} aria-hidden="true" />} />
    <Button type="button" size="sm" variant="ghost" className={hitArea + ' text-rose-700 hover:bg-rose-50 hover:text-rose-800'}
      aria-label={deleteLabel} title={deleteLabel} disabled={!onDelete} onClick={onDelete} icon={<Trash2 size={16} aria-hidden="true" />} />
  </div>;
}
