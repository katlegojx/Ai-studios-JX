import { CheckCircle2, Info, X, AlertTriangle } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';

export function ToastStack() {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-16 lg:bottom-5 right-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)] sm:w-auto"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex items-center gap-2.5 px-4 py-3 rounded-xl border shadow-lg text-sm animate-merchant-in ${
            t.tone === 'error'
              ? 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-900 text-red-900 dark:text-red-100'
              : t.tone === 'success'
                ? 'bg-white dark:bg-[#151b19] border-[#0e6f4e]/30 dark:border-[#2bb584]/40 text-neutral-900 dark:text-neutral-100'
                : 'bg-white dark:bg-[#151b19] border-neutral-200 dark:border-neutral-800 text-neutral-900 dark:text-neutral-100'
          }`}
        >
          {t.tone === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
          ) : t.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584] shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-neutral-500 shrink-0" />
          )}
          <span className="flex-1">{t.text}</span>
          <button
            type="button"
            onClick={() => dismissToast(t.id)}
            aria-label="Dismiss notification"
            className="text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
