import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { Button } from './Button';

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode | null;
  hideFooter?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';
  closeLabel?: string;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  footer,
  hideFooter,
  size = 'md',
  closeLabel,
}) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    const focusable = () => Array.from(dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]') || []).filter(element => element.getClientRects().length);
    (focusable()[0] || dialogRef.current)?.focus({ preventScroll: true });
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
      if (e.key !== 'Tab') return;
      const items = focusable(), first = items[0], last = items.at(-1);
      if (!first) { e.preventDefault(); dialogRef.current?.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus({ preventScroll: true });
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const sizeClasses = {
    sm: 'max-w-md',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
    '2xl': 'max-w-5xl',
    '3xl': 'max-w-6xl',
  };

  return (
    <div
      className="app-modal fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto bg-slate-900/60 backdrop-blur-sm transition-opacity duration-200 cursor-pointer"
      onClick={onClose}
    >
      {/* Modal Dialog */}
      <div
        role="dialog"
        ref={dialogRef}
        tabIndex={-1}
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`relative flex max-h-[calc(100dvh-20px)] sm:max-h-[calc(100dvh-32px)] flex-col w-full ${sizeClasses[size]} bg-white rounded-2xl shadow-[0_24px_60px_-15px_rgba(15,23,42,0.28)] border border-slate-200/80 overflow-hidden transform transition-all z-10 animate-in fade-in zoom-in-95 duration-150 cursor-default`}
      >
        {/* Header - Chuẩn xanh THACO AGRI */}
        <div className="flex items-center justify-between gap-2.5 px-4 py-3 sm:px-6 sm:py-3.5 bg-gradient-to-r from-emerald-800 to-emerald-700 text-white shrink-0">
          <div className="min-w-0 break-words">
            <h3 className="text-sm sm:text-[15px] font-bold text-white font-heading">{title}</h3>
            {subtitle && <p className="text-[11px] text-emerald-100/90 mt-0.5">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className={`${closeLabel ? 'min-h-9 px-3 text-xs font-medium' : 'min-h-9 min-w-9 sm:w-9 sm:h-9'} shrink-0 flex items-center justify-center text-white/90 hover:text-white bg-white/10 hover:bg-white/20 rounded-xl transition-colors cursor-pointer`}
            title="Đóng biểu mẫu"
          >
            {closeLabel || <X className="w-4 h-4 sm:w-5 sm:h-5" />}
          </button>
        </div>

        {/* Content Body */}
        <div className="app-modal-body flex-1 min-h-0 px-4 py-3.5 sm:px-5 sm:py-4 overflow-y-auto text-[13px]">
          {children}
        </div>

        {/* Footer */}
        {!hideFooter && footer !== null && (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-4 py-3 sm:px-6 sm:py-3.5 border-t border-slate-200/80 bg-slate-50/80">
            {footer || (
              <Button variant="outline" size="sm" onClick={onClose}>
                Đóng
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

