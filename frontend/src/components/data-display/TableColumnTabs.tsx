import React from 'react';

export function TableColumnTabs({ all, onChange }: { all: boolean; onChange: (all: boolean) => void }) {
  return (
    <div
      role="tablist"
      aria-label="Cột hiển thị"
      className="inline-flex h-8 items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] font-semibold shrink-0"
    >
      {[false, true].map((value) => (
        <button
          key={String(value)}
          type="button"
          role="tab"
          aria-selected={all === value}
          tabIndex={all === value ? 0 : -1}
          onClick={() => onChange(value)}
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const next = event.key === 'Home' ? false : event.key === 'End' ? true : !value;
            onChange(next);
            (event.currentTarget.parentElement?.children[next ? 1 : 0] as HTMLButtonElement)?.focus();
          }}
          className={`h-6.5 rounded-md px-2.5 flex items-center transition-colors ${
            all === value ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-500 hover:text-slate-800'
          }`}
        >
          {value ? 'Hiện tất cả' : 'Cột chính'}
        </button>
      ))}
    </div>
  );
}
