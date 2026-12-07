import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '../common/Button';
import { usePhoneLayout } from '../../hooks/usePhoneLayout';

type Cell = { node: HTMLTableCellElement; column: number; first: number; last: number };
function sheetCells(rows: HTMLTableRowElement[]) {
  const occupied: number[] = [];
  return rows.flatMap((row, first) => {
    let column = 0;
    return [...row.cells].map(node => {
      while (occupied[column] >= first) column++;
      const last = first + node.rowSpan - 1;
      const item = { node, column, first, last };
      for (let offset = 0; offset < node.colSpan; offset++) occupied[column++] = last;
      return item;
    });
  });
}

const isError = '[aria-invalid="true"], [data-invalid="true"]';
const editableField = 'input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [role="combobox"]:not([aria-disabled="true"])';
function focusField(cell?: Cell) {
  const control = cell?.node.querySelector<HTMLElement>(editableField);
  if (!control) return;
  control.focus({ preventScroll: true });
  control.scrollIntoView?.({ block: 'nearest' });
}

export function MobileSheet({ children, editable = false, externalRowSelection = false, groups, className = '' }: {
  children: ReactNode; editable?: boolean; externalRowSelection?: boolean; groups?: readonly string[]; className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const phone = usePhoneLayout();
  const [excel, setExcel] = useState(false);
  const [row, setRow] = useState(0);
  const [count, setCount] = useState(0);
  const compact = phone && !excel;
  useEffect(() => {
    const root = ref.current;
    if (!compact || !root) return;
    let rows: HTMLTableRowElement[] = [];
    let cells: Cell[] = [];
    let nativeValidationStarted = false;
    const update = () => {
      const table = root.querySelector('table');
      if (!table) return;
      const headings = sheetCells([...(table.tHead?.rows ?? [])].filter(row => row.getAttribute('aria-hidden') !== 'true'));
      const labels: string[] = [];
      headings.forEach(({ node, column }) => {
        for (let i = 0; i < node.colSpan; i++) labels[column + i] = node.textContent?.trim() || '';
      });
      rows = [...table.tBodies].flatMap(body => [...body.rows]);
      setCount(rows.length);
      const active = externalRowSelection ? Math.max(0, rows.findIndex(row => row.dataset.entryActive === 'true')) : Math.min(row, rows.length - 1);
      if (!externalRowSelection && active >= 0 && active !== row) setRow(active);
      rows.forEach((node, i) => { node.dataset.mobileActive = String(!editable || i === active); });
      cells = sheetCells(rows);
      cells.forEach(({ node, column, first, last }) => {
        const label = node.dataset.label ?? labels[column] ?? '';
        node.dataset.mobileLabel = label;
        node.dataset.mobileShared = String(editable && first < active && active <= last);
        const group = groups?.[column];
        if (group && groups?.[column - 1] !== group) node.dataset.mobileGroup = group;
        else delete node.dataset.mobileGroup;
      });
    };
    update();
    const observer = new MutationObserver(records => {
      update();
      if (!editable) return;
      const validation = records.some(record => record.type === 'attributes' && record.target instanceof HTMLElement && record.target.matches(isError));
      if (!validation) return;
      const invalid = cells.find(({ node }) => node.matches(isError) || node.querySelector(isError) ||
        (node.parentElement?.matches(isError) && node.querySelector(editableField)));
      if (!invalid) return;
      if (!externalRowSelection) setRow(invalid.first);
      requestAnimationFrame(() => focusField(invalid));
    });
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-invalid', 'data-invalid', 'data-entry-active'] });
    // A blocked native submission can point to a field in a row that is not open.
    const onInvalid = (event: Event) => {
      if (!editable || !(event.target instanceof HTMLElement)) return;
      const target = event.target;
      const cell = cells.find(({ node }) => node.contains(target));
      if (!cell || externalRowSelection) return;
      const hidden = rows[cell.first]?.dataset.mobileActive !== 'true' && cell.node.dataset.mobileShared !== 'true';
      if (hidden) event.preventDefault();
      if (nativeValidationStarted) return;
      nativeValidationStarted = true;
      queueMicrotask(() => { nativeValidationStarted = false; });
      if (hidden) {
        setRow(cell.first);
        requestAnimationFrame(() => focusField(cell));
      }
    };
    root.addEventListener('invalid', onInvalid, true);
    return () => { observer.disconnect(); root.removeEventListener('invalid', onInvalid, true); };
  }, [compact, editable, externalRowSelection, groups, row]);

  const canNavigate = compact && editable && !externalRowSelection && count > 1;
  const moveFromEnd = (offset: number) => {
    setRow(index => index + offset);
    const toolbar = ref.current?.querySelector<HTMLElement>('.mobile-sheet-toolbar');
    toolbar?.scrollIntoView({ block: 'start' });
    toolbar?.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus({ preventScroll: true });
  };
  return <div ref={ref} className={`fleet-mobile-sheet min-w-0 ${className}`} data-sheet-mode={compact ? (editable ? 'entry' : 'read') : 'excel'}>
    {phone && count > 0 && <div className="mobile-sheet-toolbar">
      <div className="mobile-sheet-modes" role="group" aria-label={editable ? "Cách nhập" : "Cách xem bảng"}>
        <button type="button" aria-pressed={!excel} onClick={() => setExcel(false)}>{editable ? "Nhập theo dòng" : "Theo dòng"}</button>
        <button type="button" aria-pressed={excel} onClick={() => setExcel(true)}>Bảng Excel</button>
      </div>
      {canNavigate && <div className="mobile-sheet-pages">
        <Button type="button" size="sm" variant="outline" disabled={row <= 0} onClick={() => setRow(i => i - 1)}>Dòng trước</Button>
        <span aria-live="polite">Dòng {Math.min(row + 1, count)}/{count}</span>
        <Button type="button" size="sm" variant="outline" disabled={row >= count - 1} onClick={() => setRow(i => i + 1)}>Dòng sau</Button>
      </div>}
    </div>}
    {children}
    {canNavigate && <div className="mobile-sheet-pages">
      <Button type="button" size="sm" variant="outline" disabled={row <= 0} onClick={() => moveFromEnd(-1)}>Về dòng trước</Button>
      <Button type="button" size="sm" variant="outline" disabled={row >= count - 1} onClick={() => moveFromEnd(1)}>Sang dòng sau</Button>
    </div>}
  </div>;
}
