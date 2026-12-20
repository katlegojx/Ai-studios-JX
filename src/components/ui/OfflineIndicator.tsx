import { CloudOff, RefreshCw, Wifi } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

export function SyncStatusBadge() {
  const isOnline = useOnlineStatus();
  const { syncState, demoMode } = useApp();

  if (demoMode) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-400 font-medium whitespace-nowrap">
        <span className="h-2 w-2 rounded-full bg-amber-500" />
        Demo
      </span>
    );
  }

  if (!isOnline) {
    return (
      <span
        title="Offline chiller mode — scans and stock edits are cached locally in IndexedDB and will sync automatically when online."
        className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-amber-300 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[11px] font-medium whitespace-nowrap"
      >
        <CloudOff className="w-3.5 h-3.5 shrink-0" />
        <span>
          Offline chiller{syncState.hasPendingWrites ? ' · queued' : ''}
        </span>
      </span>
    );
  }

  if (syncState.hasPendingWrites) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-[#0e6f4e]/30 dark:border-[#2bb584]/40 bg-[#e7f3ee] dark:bg-[#132b23] text-[#0e6f4e] dark:text-[#2bb584] text-[11px] font-medium whitespace-nowrap">
        <RefreshCw className="w-3 h-3 animate-spin shrink-0" />
        <span>Syncing</span>
      </span>
    );
  }

  return (
    <span
      title={syncState.fromCache ? 'Showing cached data while refreshing live feed' : 'Live multi-device sync active'}
      className="inline-flex items-center gap-1.5 text-xs text-[#0e6f4e] dark:text-[#2bb584] font-medium whitespace-nowrap"
    >
      <Wifi className="w-3.5 h-3.5 shrink-0" />
      <span className="hidden md:inline">Live</span>
    </span>
  );
}

export function OfflineBanner() {
  const isOnline = useOnlineStatus();
  const { syncState, demoMode } = useApp();

  if (demoMode || (isOnline && !syncState.hasPendingWrites)) return null;

  if (!isOnline) {
    return (
      <div className="mb-4 rounded-xl border border-amber-300 dark:border-amber-800/70 bg-amber-50/90 dark:bg-amber-950/35 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200 animate-merchant-in">
        <div className="flex items-center gap-2.5 min-w-0">
          <CloudOff className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
          <span className="truncate sm:whitespace-normal">
            <span className="font-semibold">Offline chiller mode:</span> barcode scans, stock edits, and received deliveries are saved locally and will sync to all devices once signal returns.
          </span>
        </div>
        {syncState.hasPendingWrites && (
          <span className="font-mono text-[11px] font-semibold px-2 py-0.5 rounded bg-amber-200/70 dark:bg-amber-900/60 shrink-0">
            Queued
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="mb-4 rounded-xl border border-[#0e6f4e]/30 dark:border-[#2bb584]/40 bg-[#e7f3ee]/80 dark:bg-[#132b23]/70 px-4 py-2 flex items-center gap-2.5 text-xs text-[#0e6f4e] dark:text-[#2bb584] animate-merchant-in">
      <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
      <span>Syncing offline chiller changes across team devices...</span>
    </div>
  );
}
