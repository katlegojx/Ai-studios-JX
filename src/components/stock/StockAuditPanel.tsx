import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CloudOff,
  Download,
  ExternalLink,
  MessageSquarePlus,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  UploadCloud,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { getRoleCapabilities } from '../../lib/rbac';
import {
  clearStockAuditSession,
  computeAuditSummary,
  loadStockAuditSession,
  saveStockAuditSession,
  type AuditEntry,
  type AuditItemStatus,
  type StockAuditSession,
} from '../../lib/stockAuditStorage';
import {
  daysLeftFromExpiry,
  exportCSV,
  formatDaysLeft,
  formatRelativeTime,
  formatShortDate,
  playTone,
  todayISO,
} from '../../lib/utils';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { ProductVisual } from '../ui/ProductVisual';
import { EmptyState } from '../ui/StatePanel';

type AuditFilter = 'all' | 'pending' | 'verified' | 'variance' | 'missing';

interface StockAuditPanelProps {
  onBackToStock: () => void;
}

export function StockAuditPanel({ onBackToStock }: StockAuditPanelProps) {
  const { products, store, effectiveSettings, profile, updateProduct, notify } = useApp();
  const caps = getRoleCapabilities(profile?.role);
  const storeId = store?.id || 'sediba-spar-express';

  const [session, setSession] = useState<StockAuditSession>(() =>
    loadStockAuditSession(storeId, profile?.id)
  );
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<AuditFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [expandedNoteId, setExpandedNoteId] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [syncing, setSyncing] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [confirmApplyOpen, setConfirmApplyOpen] = useState(false);

  // Reload session if store/user switches
  useEffect(() => {
    setSession(loadStockAuditSession(storeId, profile?.id));
  }, [storeId, profile?.id]);

  // Persist locally on every change (offline-first)
  useEffect(() => {
    saveStockAuditSession(storeId, profile?.id, session);
  }, [session, storeId, profile?.id]);

  // Track connectivity quietly for live stock sync button
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const categories = useMemo(() => {
    const fromProducts = products.map((p) => p.category).filter(Boolean);
    return Array.from(new Set([...(store?.categories || []), ...fromProducts])).sort();
  }, [products, store?.categories]);

  const summary = useMemo(() => computeAuditSummary(products, session), [products, session]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
        if (q) {
          const hit =
            p.name.toLowerCase().includes(q) ||
            p.barcode.toLowerCase().includes(q) ||
            p.supplier.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q);
          if (!hit) return false;
        }
        const status: AuditItemStatus = session.entries[p.id]?.status || 'pending';
        if (filter !== 'all' && status !== filter) return false;
        return true;
      })
      .sort((a, b) => {
        const order: Record<AuditItemStatus, number> = {
          pending: 0,
          missing: 1,
          variance: 2,
          verified: 3,
        };
        const sa = session.entries[a.id]?.status || 'pending';
        const sb = session.entries[b.id]?.status || 'pending';
        if (order[sa] !== order[sb]) return order[sa] - order[sb];
        return daysLeftFromExpiry(a.expiry_date) - daysLeftFromExpiry(b.expiry_date);
      });
  }, [categoryFilter, filter, products, search, session.entries]);

  function updateEntry(productId: string, expectedQty: number, patch: Partial<AuditEntry>) {
    const now = new Date().toISOString();
    setSession((prev) => {
      const existing = prev.entries[productId] || {
        productId,
        status: 'pending' as AuditItemStatus,
        expectedQty,
        countedQty: expectedQty,
        note: '',
        verifiedAt: '',
        syncedToStock: false,
      };
      const next: AuditEntry = {
        ...existing,
        ...patch,
        expectedQty,
        verifiedAt: patch.status === 'pending' ? '' : patch.verifiedAt || now,
      };
      return {
        ...prev,
        lastUpdatedAt: now,
        entries: {
          ...prev.entries,
          [productId]: next,
        },
      };
    });
  }

  function handleStepCount(productId: string, expectedQty: number, delta: number) {
    const current = session.entries[productId]?.countedQty ?? expectedQty;
    const nextCount = Math.max(0, current + delta);
    const nextStatus: AuditItemStatus =
      nextCount === 0 && expectedQty > 0
        ? 'missing'
        : nextCount === expectedQty
          ? 'verified'
          : 'variance';
    updateEntry(productId, expectedQty, {
      countedQty: nextCount,
      status: nextStatus,
      syncedToStock: false,
    });
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(20);
      } catch {
        // ignore
      }
    }
  }

  function handleSetExactCount(productId: string, expectedQty: number, value: string) {
    const num = Math.max(0, Math.round(Number(value) || 0));
    const nextStatus: AuditItemStatus =
      num === 0 && expectedQty > 0
        ? 'missing'
        : num === expectedQty
          ? 'verified'
          : 'variance';
    updateEntry(productId, expectedQty, {
      countedQty: num,
      status: nextStatus,
      syncedToStock: false,
    });
  }

  function handleVerifyMatch(productId: string, expectedQty: number) {
    const current = session.entries[productId];
    if (current?.status === 'verified' && current.countedQty === expectedQty) {
      updateEntry(productId, expectedQty, { status: 'pending', syncedToStock: false });
      return;
    }
    const counted = current?.countedQty ?? expectedQty;
    const nextStatus: AuditItemStatus =
      counted === 0 && expectedQty > 0
        ? 'missing'
        : counted === expectedQty
          ? 'verified'
          : 'variance';
    updateEntry(productId, expectedQty, {
      countedQty: counted,
      status: nextStatus,
      syncedToStock: counted === expectedQty,
    });
    playTone('success', effectiveSettings.sound);
  }

  function handleMarkMissing(productId: string, expectedQty: number) {
    updateEntry(productId, expectedQty, {
      countedQty: 0,
      status: 'missing',
      syncedToStock: false,
    });
    playTone('warn', effectiveSettings.sound);
  }

  async function applyAllVariances() {
    if (!isOnline || summary.unsyncedChanges.length === 0) return;
    setSyncing(true);
    try {
      const updates = summary.unsyncedChanges;
      const syncedIds: string[] = [];
      for (const entry of updates) {
        const product = products.find((p) => p.id === entry.productId);
        if (!product) continue;
        const delta = entry.countedQty - product.quantity;
        const sign = delta > 0 ? `+${delta}` : String(delta);
        const noteSuffix = entry.note ? ` · ${entry.note}` : '';
        await updateProduct(
          product.id,
          { quantity: entry.countedQty },
          `Stock audit adjustment (${sign} units)${noteSuffix}`
        );
        syncedIds.push(product.id);
      }
      if (syncedIds.length > 0) {
        const now = new Date().toISOString();
        setSession((prev) => {
          const nextEntries = { ...prev.entries };
          syncedIds.forEach((id) => {
            if (nextEntries[id]) {
              nextEntries[id] = {
                ...nextEntries[id],
                expectedQty: nextEntries[id].countedQty,
                syncedToStock: true,
                verifiedAt: now,
              };
            }
          });
          return { ...prev, lastUpdatedAt: now, entries: nextEntries };
        });
        notify(
          `Applied ${syncedIds.length} stock audit count${syncedIds.length === 1 ? '' : 's'} to live inventory.`,
          'success'
        );
      }
    } finally {
      setSyncing(false);
    }
  }

  function handleExportCSV() {
    const rows = products.map((p) => {
      const e = session.entries[p.id];
      const counted = e ? e.countedQty : p.quantity;
      const status = e ? e.status : 'pending';
      const variance = e && status !== 'pending' ? counted - p.quantity : 0;
      return [
        p.name,
        p.barcode || '',
        p.category || '',
        p.expiry_date || '',
        p.quantity,
        status === 'pending' ? '' : counted,
        status === 'pending' ? '' : variance,
        status,
        e?.note || '',
        e?.verifiedAt ? e.verifiedAt.slice(0, 16).replace('T', ' ') : '',
      ];
    });
    exportCSV(
      `stock-audit-${todayISO()}.csv`,
      [
        'Product',
        'Barcode',
        'Category',
        'Expiry date',
        'Expected qty',
        'Counted qty',
        'Variance',
        'Status',
        'Note',
        'Checked at',
      ],
      rows
    );
    notify('Exported stock audit checklist CSV.', 'success');
  }

  function handlePushToKeep() {
    const highPriorityItems = products.filter((p) => {
      const e = session.entries[p.id];
      const isUrgent = daysLeftFromExpiry(p.expiry_date) <= 2 && p.quantity > 0;
      const isVarianceOrMissing = e && (e.status === 'variance' || e.status === 'missing');
      return isUrgent || isVarianceOrMissing;
    });

    const lines = [
      `SEDIBA SPAR — High-Priority Audit Checklist (${todayISO()})`,
      '',
      ...highPriorityItems.map((p) => {
        const e = session.entries[p.id];
        const status = e ? e.status : 'urgent';
        return `[ ] ${p.name} (${p.quantity} in stock) — ${
          status === 'missing'
            ? 'MISSING / 0 stock'
            : status === 'variance'
              ? `Variance: counted ${e.countedQty}`
              : `Urgent expiry: ${formatShortDate(p.expiry_date)}`
        }${e?.note ? ` [Note: ${e.note}]` : ''}`;
      }),
      '',
      `Total items requiring attention: ${highPriorityItems.length}`,
      '— Generated via The Merchant',
    ];

    const noteContent = lines.join('\n');
    try {
      void navigator.clipboard.writeText(noteContent);
      notify('Copied audit checklist note. Opening Google Keep...', 'success');
      window.setTimeout(() => {
        window.open('https://keep.google.com/#home', '_blank', 'noopener,noreferrer');
      }, 400);
    } catch {
      notify('Could not access clipboard. Please allow clipboard permissions.', 'error');
    }
  }

  return (
    <div className="space-y-5 animate-merchant-in">
      {/* Audit header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 flex items-center gap-1.5 tabular-nums">
            {!isOnline && <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />}
            <span>
              {isOnline
                ? `Saved locally on this device · updated ${formatRelativeTime(session.lastUpdatedAt)}`
                : 'Offline — all counts stay saved on this device'}
            </span>
          </p>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 mt-1">
            Stock audit
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onBackToStock}
            className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 whitespace-nowrap"
          >
            Back to stock
          </button>
          {caps.canExportData && (
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={products.length === 0}
              className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              CSV
            </button>
          )}
          <button
            type="button"
            onClick={handlePushToKeep}
            disabled={products.length === 0}
            className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
          >
            <ExternalLink className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            Push to Keep
          </button>
          <button
            type="button"
            onClick={() => setConfirmResetOpen(true)}
            className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2 whitespace-nowrap"
          >
            <RotateCcw className="w-4 h-4" />
            New audit
          </button>
          <button
            type="button"
            disabled={!isOnline || syncing || summary.unsyncedChanges.length === 0}
            onClick={() => setConfirmApplyOpen(true)}
            className="h-10 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
          >
            {syncing ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <UploadCloud className="w-4 h-4" />
            )}
            {summary.unsyncedChanges.length > 0
              ? `Apply ${summary.unsyncedChanges.length} change${summary.unsyncedChanges.length === 1 ? '' : 's'}`
              : 'All synced'}
          </button>
        </div>
      </div>

      {/* Quick verification counters + progress bar */}
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-4 space-y-3.5">
        <div className="flex items-center justify-between text-xs tabular-nums">
          <span className="font-medium text-neutral-700 dark:text-neutral-300">
            Audit progress
          </span>
          <span className="font-mono font-semibold text-neutral-900 dark:text-neutral-100">
            {summary.total - summary.pending} / {summary.total} checked ({summary.completionPct}%)
          </span>
        </div>
        <div className="h-2 w-full rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-[#0e6f4e] dark:bg-[#2bb584] transition-all duration-300"
            style={{ width: `${summary.completionPct}%` }}
          />
        </div>
        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1 tabular-nums">
          <div>
            <dt className="text-xs text-neutral-500 dark:text-neutral-400">Verified</dt>
            <dd className="text-xl font-bold font-mono text-[#0e6f4e] dark:text-[#2bb584] mt-0.5">
              {summary.verified}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-neutral-500 dark:text-neutral-400">Pending</dt>
            <dd className="text-xl font-bold font-mono text-neutral-900 dark:text-neutral-100 mt-0.5">
              {summary.pending}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-neutral-500 dark:text-neutral-400">Variances</dt>
            <dd className="text-xl font-bold font-mono text-amber-700 dark:text-amber-400 mt-0.5">
              {summary.variance}
              {summary.netVarianceUnits !== 0 && (
                <span className="text-xs font-medium ml-1.5 text-neutral-500 dark:text-neutral-400">
                  ({summary.netVarianceUnits > 0 ? `+${summary.netVarianceUnits}` : summary.netVarianceUnits} u)
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-neutral-500 dark:text-neutral-400">Missing (0)</dt>
            <dd className="text-xl font-bold font-mono text-red-600 dark:text-red-400 mt-0.5">
              {summary.missing}
            </dd>
          </div>
        </dl>
      </section>

      {/* Search & filter controls */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search item, barcode, or supplier..."
              aria-label="Search audit items"
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] text-sm"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter audit by category"
            className="h-10 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] text-sm"
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(
            [
              ['all', `All (${summary.total})`],
              ['pending', `Pending (${summary.pending})`],
              ['verified', `Verified (${summary.verified})`],
              ['variance', `Variances (${summary.variance})`],
              ['missing', `Missing (${summary.missing})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`h-9 px-3.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors border tabular-nums ${
                filter === id
                  ? 'bg-[#e7f3ee] dark:bg-[#132b23] border-[#0e6f4e]/30 dark:border-[#2bb584]/40 text-[#0e6f4e] dark:text-[#2bb584]'
                  : 'bg-white dark:bg-[#151b19] border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Checklist rows */}
      {filteredProducts.length === 0 ? (
        <EmptyState
          title={products.length === 0 ? 'No stock lines to audit' : 'No items match this filter'}
          description={
            products.length === 0
              ? 'Add products on the Stock screen before starting a shelf audit.'
              : 'Try another filter or clear your search query.'
          }
          actionLabel={products.length === 0 ? 'Back to stock' : 'Reset filters'}
          onAction={() => {
            if (products.length === 0) onBackToStock();
            else {
              setSearch('');
              setFilter('all');
              setCategoryFilter('all');
            }
          }}
        />
      ) : (
        <ul className="space-y-2.5">
          {filteredProducts.map((p) => {
            const entry = session.entries[p.id];
            const status: AuditItemStatus = entry?.status || 'pending';
            const counted = entry?.countedQty ?? p.quantity;
            const delta = counted - p.quantity;
            const days = daysLeftFromExpiry(p.expiry_date);
            const noteOpen = expandedNoteId === p.id;

            const borderTone =
              status === 'verified'
                ? 'border-[#0e6f4e]/35 dark:border-[#2bb584]/35'
                : status === 'missing'
                  ? 'border-red-300 dark:border-red-900/70'
                  : status === 'variance'
                    ? 'border-amber-300 dark:border-amber-900/70'
                    : 'border-neutral-200 dark:border-neutral-800';

            return (
              <li
                key={p.id}
                className={`rounded-xl border ${borderTone} bg-white dark:bg-[#151b19] p-3.5 sm:p-4 space-y-3 transition-colors`}
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  {/* Product info */}
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <ProductVisual
                      name={p.name}
                      category={p.category}
                      photoUrl={p.photo_url}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                          {p.name}
                        </span>
                        <span
                          className={`text-[11px] font-medium capitalize ${
                            status === 'verified'
                              ? 'text-[#0e6f4e] dark:text-[#2bb584]'
                              : status === 'missing'
                                ? 'text-red-600 dark:text-red-400'
                                : status === 'variance'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-neutral-400'
                          }`}
                        >
                          {status === 'pending'
                            ? 'Unchecked'
                            : status === 'verified'
                              ? 'Verified'
                              : status === 'missing'
                                ? 'Missing'
                                : `Variance ${delta > 0 ? `+${delta}` : delta}`}
                          {entry?.syncedToStock && (status === 'variance' || status === 'missing') && ' · synced'}
                        </span>
                      </div>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums truncate">
                        Exp {formatShortDate(p.expiry_date)} ({formatDaysLeft(days)}) · Expected{' '}
                        <span className="font-mono font-semibold text-neutral-700 dark:text-neutral-300">
                          {p.quantity}
                        </span>
                        {p.barcode ? ` · ${p.barcode}` : ''}
                      </p>
                    </div>
                  </div>

                  {/* Quick verification counters & action buttons */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <div className="inline-flex items-center rounded-lg border border-neutral-300 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0d1110] overflow-hidden">
                      <button
                        type="button"
                        aria-label={`Decrease count for ${p.name}`}
                        onClick={() => handleStepCount(p.id, p.quantity, -1)}
                        className="h-9 w-9 flex items-center justify-center text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-800 transition-colors"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        min="0"
                        value={counted}
                        aria-label={`Counted quantity for ${p.name}`}
                        onChange={(e) => handleSetExactCount(p.id, p.quantity, e.target.value)}
                        className="w-12 h-9 text-center bg-transparent font-mono text-sm font-semibold text-neutral-900 dark:text-neutral-100 tabular-nums focus:outline-none"
                      />
                      <button
                        type="button"
                        aria-label={`Increase count for ${p.name}`}
                        onClick={() => handleStepCount(p.id, p.quantity, 1)}
                        className="h-9 w-9 flex items-center justify-center text-neutral-700 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-800 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleVerifyMatch(p.id, p.quantity)}
                      aria-label={`Verify ${p.name}`}
                      className={`h-9 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors ${
                        status === 'verified'
                          ? 'bg-[#0e6f4e] dark:bg-[#2bb584] border-[#0e6f4e] dark:border-[#2bb584] text-white dark:text-[#081511]'
                          : 'border-neutral-300 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                      }`}
                    >
                      <Check className="w-3.5 h-3.5" />
                      {status === 'verified' ? 'Done' : 'Verify'}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleMarkMissing(p.id, p.quantity)}
                      aria-label={`Mark ${p.name} missing`}
                      className={`h-9 px-2.5 rounded-lg text-xs font-medium border transition-colors ${
                        status === 'missing'
                          ? 'bg-red-600 border-red-600 text-white'
                          : 'border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400 hover:text-red-600 dark:hover:text-red-400 hover:border-red-300 dark:hover:border-red-900'
                      }`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setExpandedNoteId(noteOpen ? null : p.id)}
                      aria-label={`Add note for ${p.name}`}
                      className={`h-9 w-9 inline-flex items-center justify-center rounded-lg border transition-colors ${
                        entry?.note
                          ? 'border-[#0e6f4e]/40 text-[#0e6f4e] dark:text-[#2bb584]'
                          : 'border-neutral-200 dark:border-neutral-700 text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100'
                      }`}
                    >
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {(noteOpen || entry?.note) && (
                  <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800/80">
                    {noteOpen ? (
                      <input
                        type="text"
                        value={entry?.note || ''}
                        onChange={(e) =>
                          updateEntry(p.id, p.quantity, { note: e.target.value })
                        }
                        placeholder="Add audit note (e.g. 2 crushed cartons removed from shelf)..."
                        className="w-full h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0d1110] text-xs text-neutral-900 dark:text-neutral-100"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setExpandedNoteId(p.id)}
                        className="text-xs text-neutral-600 dark:text-neutral-400 hover:underline text-left"
                      >
                        Note: {entry?.note}
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={confirmResetOpen}
        title="Start a new stock audit?"
        description="This clears your locally saved verification checkmarks, counts, and audit notes on this device."
        confirmLabel="Clear & start fresh"
        tone="danger"
        onCancel={() => setConfirmResetOpen(false)}
        onConfirm={() => {
          setSession(clearStockAuditSession(storeId, profile?.id));
          setConfirmResetOpen(false);
          notify('Started a fresh stock audit checklist.', 'neutral');
        }}
      />

      <ConfirmDialog
        open={confirmApplyOpen}
        title={`Apply ${summary.unsyncedChanges.length} audit count${summary.unsyncedChanges.length === 1 ? '' : 's'} to live stock?`}
        description="This updates the live stock quantity for every variance and missing item listed in this audit and logs an edit event for each adjustment."
        confirmLabel={`Apply ${summary.unsyncedChanges.length} update${summary.unsyncedChanges.length === 1 ? '' : 's'}`}
        tone="primary"
        busy={syncing}
        onCancel={() => setConfirmApplyOpen(false)}
        onConfirm={async () => {
          setConfirmApplyOpen(false);
          await applyAllVariances();
        }}
      />
    </div>
  );
}
