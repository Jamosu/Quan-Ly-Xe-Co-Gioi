import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react';
import { Button } from '../common/Button';

export type SortDirection = 'asc' | 'desc';

export function TableSortToggle({ direction, onChange, disabled = false }: {
  direction: SortDirection; onChange: (direction: SortDirection) => void; disabled?: boolean;
}) {
  return <Button type="button" variant="outline" size="sm" role="switch" aria-label="Sắp xếp giảm dần" aria-checked={direction === 'desc'} disabled={disabled}
    title="Đổi chiều sắp xếp bảng" onClick={() => onChange(direction === 'asc' ? 'desc' : 'asc')}
    icon={direction === 'asc' ? <ArrowUpNarrowWide className="h-4 w-4" /> : <ArrowDownWideNarrow className="h-4 w-4" />}>
    {direction === 'asc' ? 'Tăng dần' : 'Giảm dần'}
  </Button>;
}
