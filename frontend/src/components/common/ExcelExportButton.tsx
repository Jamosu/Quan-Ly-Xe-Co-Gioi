import { useEffect, useRef, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { Button, ButtonProps } from './Button';

const labels = {
  fetch: 'Đang lấy dữ liệu',
  build: 'Đang tạo tệp Excel',
  download: 'Đang chuẩn bị tải xuống',
} as const;
export type ExcelExportPhase = keyof typeof labels;
export type AdvanceExcelExport = (phase: ExcelExportPhase) => Promise<void>;

// Allow the browser to paint the status before a workbook is generated synchronously.
export const paintExcelExportProgress = () => new Promise<void>(resolve => window.setTimeout(resolve, 40));

type ProgressButtonProps = ButtonProps & { phase: ExcelExportPhase | null; hasDataStep?: boolean; hasDownloadStep?: boolean };

export function ExcelExportElapsedTime() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((performance.now() - start) / 1000)), 250);
    return () => window.clearInterval(timer);
  }, []);
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
  const remainder = String(seconds % 60).padStart(2, '0');
  return <span role="timer" aria-label="Thời gian đã chờ" className="ml-2 whitespace-nowrap tabular-nums">{minutes}:{remainder}</span>;
}

export function ExcelExportProgressButton({ phase, hasDataStep = true, hasDownloadStep = true, children = 'Xuất Excel', disabled, icon, className, ...props }: ProgressButtonProps) {
  const running = phase !== null;
  const step = phase === 'fetch' ? 1 : (phase === 'build' ? 2 : 3) - (hasDataStep ? 0 : 1);
  const steps = hasDataStep ? 3 : hasDownloadStep ? 2 : 1;
  return <div className="inline-flex min-w-0 flex-col items-end gap-1 text-right">
    <Button {...props} type="button" disabled={disabled || running} aria-busy={running} className={`${className ?? ''} ${running ? 'disabled:opacity-100' : ''}`} icon={running
      ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
      : icon ?? <Download className="h-4 w-4" aria-hidden="true" />}>
      {running ? 'Đang xuất Excel…' : children}
    </Button>
    {phase && <div className="w-full text-xs text-slate-600">
      {steps > 1 && <div className="mb-1 flex gap-1" aria-hidden="true">
        {[1, 2, 3].slice(0, steps).map(index => <span key={index} className={`h-1 flex-1 rounded-full ${index <= step ? 'bg-emerald-600' : 'bg-slate-200'}`} />)}
      </div>}
      <span role="status">{steps > 1 && `Bước ${step}/${steps} · `}{labels[phase]}</span><ExcelExportElapsedTime />
    </div>}
  </div>;
}

type ExportButtonProps = Omit<ProgressButtonProps, 'phase' | 'onClick'> & {
  onExport: (advance: AdvanceExcelExport) => void | Promise<void>;
};

export function ExcelExportButton({ onExport, hasDataStep = false, hasDownloadStep = false, ...props }: ExportButtonProps) {
  const [phase, setPhase] = useState<ExcelExportPhase | null>(null);
  const [error, setError] = useState(false);
  const running = useRef(false);
  const advance: AdvanceExcelExport = async next => {
    setPhase(next);
    await paintExcelExportProgress();
  };
  async function run() {
    if (running.current) return;
    running.current = true;
    setError(false);
    try {
      await advance(hasDataStep ? 'fetch' : 'build');
      await onExport(advance);
    } catch {
      setError(true);
    } finally {
      running.current = false;
      setPhase(null);
    }
  }
  return <div className="inline-flex min-w-0 flex-col items-end">
    <ExcelExportProgressButton {...props} hasDataStep={hasDataStep} hasDownloadStep={hasDownloadStep} phase={phase} onClick={() => void run()} />
    {error && <p role="alert" className="mt-1 text-right text-xs text-rose-700">Chưa xuất được Excel. Vui lòng thử lại.</p>}
  </div>;
}
