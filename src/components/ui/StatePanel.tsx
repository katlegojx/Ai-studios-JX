import { AlertCircle, PackageOpen, RefreshCw } from 'lucide-react';

export function LoadingSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="h-24 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] animate-pulse p-4"
          >
            <div className="h-3 w-24 rounded bg-neutral-200 dark:bg-neutral-800" />
            <div className="h-7 w-16 rounded bg-neutral-200 dark:bg-neutral-800 mt-4" />
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] divide-y divide-neutral-100 dark:divide-neutral-800/80">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="h-14 px-4 flex items-center gap-4 animate-pulse">
            <div className="h-9 w-9 rounded-lg bg-neutral-200 dark:bg-neutral-800 shrink-0" />
            <div className="h-3.5 w-48 rounded bg-neutral-200 dark:bg-neutral-800" />
            <div className="ml-auto h-3.5 w-20 rounded bg-neutral-200 dark:bg-neutral-800" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-8 text-center">
      <AlertCircle className="w-8 h-8 text-red-600 dark:text-red-400 mx-auto mb-3" />
      <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
        Something went wrong
      </h3>
      <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1 max-w-md mx-auto">
        {message}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
      >
        <RefreshCw className="w-4 h-4" />
        Try again
      </button>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
}: {
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-white/60 dark:bg-[#151b19]/60 p-10 text-center">
      <PackageOpen className="w-8 h-8 text-neutral-400 dark:text-neutral-500 mx-auto mb-3" />
      <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
        {title}
      </h3>
      {description && (
        <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-1 max-w-md mx-auto">
          {description}
        </p>
      )}
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
