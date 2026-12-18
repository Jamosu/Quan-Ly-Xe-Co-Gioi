import React, { useState, useRef, useLayoutEffect, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink } from 'lucide-react';

export interface AuditUserPopoverProps {
  createdDate?: string | Date | null;
  createdUser?: string | null;
  updatedDate?: string | Date | null;
  updatedUser?: string | null;
  title?: string;
  align?: 'left' | 'right';
  className?: string;
}

function formatDateString(val?: string | Date | null, fallback: string = '—'): string {
  if (!val) return fallback;
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  if (!str) return fallback;
  if (str.includes('T')) {
    return str.split('T')[0];
  }
  return str;
}

export const AuditUserPopover: React.FC<AuditUserPopoverProps> = ({
  createdDate,
  createdUser,
  updatedDate,
  updatedUser,
  title = 'Xem thông tin tạo/sửa',
  align = 'right',
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const updatePosition = useCallback(() => {
    const button = buttonRef.current, popover = popoverRef.current;
    if (!button || !popover) return;
    const rect = button.getBoundingClientRect();
    const width = popover.offsetWidth, height = popover.offsetHeight;
    const desiredLeft = align === 'left' ? rect.left : rect.right - width;
    const left = Math.max(8, Math.min(desiredLeft, window.innerWidth - width - 8));
    const below = rect.bottom + 6;
    const above = rect.top - height - 6;
    const desiredTop = below + height > window.innerHeight - 8 && above >= 8 ? above : below;
    const top = Math.max(8, Math.min(desiredTop, window.innerHeight - height - 8));
    setCoords({ top, left });
  }, [align]);

  useLayoutEffect(() => {
    if (!isOpen) return;

    updatePosition();

    const handleScrollOrResize = () => {
      updatePosition();
    };

    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (buttonRef.current && buttonRef.current.contains(target)) {
        return;
      }
      if (popoverRef.current && !popoverRef.current.contains(target)) {
        setIsOpen(false);
      }
    };

    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    document.addEventListener('mousedown', handleClickOutside);

    return () => {
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen, updatePosition]);

  const displayCreatedDate = formatDateString(createdDate, '—');
  const displayCreatedUser = createdUser || '—';
  const displayUpdatedDate = formatDateString(updatedDate, '—');
  const displayUpdatedUser = updatedUser || '—';
  const fields = [
    ['Ngày tạo', displayCreatedDate], ['Người tạo', displayCreatedUser],
    ['Ngày sửa', displayUpdatedDate], ['Người sửa', displayUpdatedUser],
  ];

  return (
    <div
      className={`inline-flex items-center justify-center ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setIsOpen(open => !open)}
        title={title}
        aria-expanded={isOpen}
        aria-controls={isOpen ? popoverId : undefined}
        className={`inline-flex items-center justify-center p-1 rounded transition-colors cursor-pointer ${
          isOpen
            ? 'border border-slate-800 bg-slate-100 text-slate-900 shadow-xs'
            : 'text-slate-600 hover:text-blue-600'
        }`}
      >
        <ExternalLink className="w-4 h-4" />
      </button>

      {isOpen && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          id={popoverId}
          style={{
            position: 'fixed',
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            zIndex: 99999,
          }}
          className="w-[500px] max-w-[calc(100vw-16px)] max-h-[calc(100dvh-16px)] overflow-y-auto bg-white rounded-lg border border-slate-300 shadow-2xl p-3 text-left font-sans"
          onClick={(e) => e.stopPropagation()}
        >
          <dl className="mb-2 grid grid-cols-2 gap-2 text-center text-xs text-slate-700 sm:grid-cols-4">
            {fields.map(([label, value]) => <div key={label} className="min-w-0">
              <dt className="mb-1 font-semibold">{label}</dt>
              <dd className="select-all break-words rounded-full border border-slate-300 px-2 py-1">{value}</dd>
            </div>)}
          </dl>

          <div className="text-right pt-1 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="text-xs text-slate-800 hover:text-red-600 font-semibold cursor-pointer"
            >
              [ Đóng lại ]
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
