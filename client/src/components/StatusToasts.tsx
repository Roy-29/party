import { CheckCircle2, AlertTriangle, Info, Radio } from 'lucide-react';
import type { StatusToast } from '../types/watchParty';

interface StatusToastsProps {
  toasts: StatusToast[];
}

export function StatusToasts({ toasts }: StatusToastsProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none absolute top-3 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-2 px-3">
      {toasts.map((toast) => {
        const icon =
          toast.tone === 'sync' ? (
            <Radio className="h-3.5 w-3.5 text-amber-400" />
          ) : toast.tone === 'warning' ? (
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
          ) : toast.tone === 'error' ? (
            <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
          ) : (
            <Info className="h-3.5 w-3.5 text-sky-400" />
          );

        return (
          <div
            key={toast.id}
            className="flex items-center gap-2 rounded-full border border-white/10 bg-zinc-950/85 px-3.5 py-1.5 text-xs font-medium text-zinc-100 shadow-lg backdrop-blur-md transition-all"
          >
            {icon}
            <span className="whitespace-nowrap">{toast.message}</span>
            {toast.tone === 'sync' && <CheckCircle2 className="h-3 w-3 text-emerald-400/80" />}
          </div>
        );
      })}
    </div>
  );
}
