import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  Copy,
  FileText,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { CalendarApiError } from '../../lib/calendarApi';
import { STORE_NAME } from '../../lib/constants';
import { createDocumentWithText } from '../../lib/docsApi';
import { createGoogleTask, listTaskLists } from '../../lib/tasksApi';
import { getRoleCapabilities } from '../../lib/rbac';
import { daysLeftFromExpiry, formatShortDate, formatZAR, todayISO } from '../../lib/utils';
import { GoogleMark } from '../ui/GoogleMark';

interface PriorityCheck {
  item: string;
  action: string;
  urgency: 'urgent' | 'high' | 'normal';
}

interface MorningBriefingResult {
  title: string;
  headline: string;
  summary: string;
  priorityChecks: PriorityCheck[];
  openingChecklist: string[];
  noteText: string;
}

interface MorningBriefingModalProps {
  open: boolean;
  onClose: () => void;
}

export function MorningBriefingModal({ open, onClose }: MorningBriefingModalProps) {
  const {
    firebaseUser,
    profile,
    store,
    products,
    wasteEvents,
    deliveries,
    orderDrafts,
    handoverNotes,
    googleAccessToken,
    connectGoogleWorkspace,
    clearWorkspaceToken,
    notify,
  } = useApp();
  const caps = getRoleCapabilities(profile?.role);

  const [briefing, setBriefing] = useState<MorningBriefingResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkedItems, setCheckedItems] = useState<Set<number>>(new Set());
  const [copied, setCopied] = useState(false);
  const [syncingDocs, setSyncingDocs] = useState(false);
  const [syncingTasks, setSyncingTasks] = useState(false);

  const snapshot = useMemo(() => {
    const today = todayISO();
    const urgentItems = products
      .filter((p) => p.quantity > 0 && daysLeftFromExpiry(p.expiry_date) <= 2)
      .sort((a, b) => daysLeftFromExpiry(a.expiry_date) - daysLeftFromExpiry(b.expiry_date))
      .map((p) => {
        const unit = p.marked_down && p.markdown_price !== undefined ? p.markdown_price : p.price;
        return {
          name: p.name,
          qty: p.quantity,
          expiryDate: p.expiry_date,
          daysLeft: daysLeftFromExpiry(p.expiry_date),
          valueZAR: Number((p.quantity * unit).toFixed(2)),
          category: p.category,
        };
      });

    const watchUnits = products
      .filter((p) => {
        const d = daysLeftFromExpiry(p.expiry_date);
        return p.quantity > 0 && d > 2 && d <= 7;
      })
      .reduce((sum, p) => sum + p.quantity, 0);

    const outOfStock = products.filter((p) => p.quantity <= 0);
    const lowStock = products.filter(
      (p) => p.quantity > 0 && p.low_stock_threshold !== undefined && p.quantity <= p.low_stock_threshold
    );

    const stockValue = products.reduce((sum, p) => {
      const unit = p.marked_down && p.markdown_price !== undefined ? p.markdown_price : p.price;
      return sum + p.quantity * unit;
    }, 0);

    const recentWaste = wasteEvents.slice(0, 8).map((w) => ({
      product: w.product_name,
      qty: w.qty,
      reason: w.reason,
      valueZAR: w.value,
      when: w.when.slice(0, 10),
    }));

    const wasteTotal24h = wasteEvents
      .filter((w) => Date.now() - new Date(w.when).getTime() <= 86400000)
      .reduce((sum, w) => sum + w.value, 0);

    return {
      storeName: store?.name || STORE_NAME,
      dateLabel: new Date().toLocaleDateString('en-ZA', {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      }),
      today,
      metrics: {
        totalStockLines: products.length,
        stockValueZAR: Number(stockValue.toFixed(2)),
        urgentUnits2d: urgentItems.reduce((sum, i) => sum + i.qty, 0),
        urgentLines2d: urgentItems.length,
        watchUnits7d: watchUnits,
        outOfStockLines: outOfStock.length,
        lowStockLines: lowStock.length,
        wasteLast24hZAR: Number(wasteTotal24h.toFixed(2)),
      },
      urgentItems,
      stockGaps: [
        ...outOfStock.slice(0, 6).map((p) => ({ status: 'out_of_stock', name: p.name, supplier: p.supplier })),
        ...lowStock.slice(0, 6).map((p) => ({
          status: 'low_stock',
          name: p.name,
          qty: p.quantity,
          min: p.low_stock_threshold ?? 0,
        })),
      ],
      recentWaste,
      pendingDeliveries: deliveries
        .filter((d) => d.status === 'pending')
        .map((d) => ({ supplier: d.supplier, lines: d.lines.length, date: d.date })),
      openOrders: orderDrafts
        .filter((o) => o.status === 'draft')
        .map((o) => ({ supplier: o.supplier, lines: o.lines.length, date: o.date })),
      latestHandoverNote: handoverNotes[0]
        ? {
            shift: handoverNotes[0].shift,
            who: handoverNotes[0].who,
            text: handoverNotes[0].text,
            openTasks: handoverNotes[0].open_tasks,
          }
        : null,
    };
  }, [store?.name, products, wasteEvents, deliveries, orderDrafts, handoverNotes]);

  const generateBriefing = useCallback(async () => {
    if (!caps.canGenerateMorningBriefing) {
      setError('Manager or owner access is required to generate a store-wide morning briefing.');
      return;
    }
    if (!firebaseUser) {
      setError('Sign in with your verified Google shop account to generate the AI morning briefing.');
      return;
    }
    setLoading(true);
    setError(null);
    setCheckedItems(new Set());
    try {
      const idToken = await firebaseUser.getIdToken();
      const res = await fetch('/api/morning-briefing', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(snapshot),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Could not generate morning briefing.');
      }
      setBriefing(data as MorningBriefingResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Morning briefing generation failed.');
    } finally {
      setLoading(false);
    }
  }, [caps.canGenerateMorningBriefing, firebaseUser, snapshot]);

  useEffect(() => {
    if (open && !briefing && !loading && caps.canGenerateMorningBriefing) {
      void generateBriefing();
    }
  }, [open, briefing, loading, caps.canGenerateMorningBriefing, generateBriefing]);

  async function ensureToken(): Promise<string | null> {
    if (googleAccessToken) return googleAccessToken;
    return await connectGoogleWorkspace();
  }

  async function handleCopyForKeep() {
    if (!briefing) return;
    const text = briefing.noteText || [
      briefing.title,
      '',
      briefing.headline,
      briefing.summary,
      '',
      'Priority expiry checks:',
      ...briefing.priorityChecks.map((c) => `- [${c.urgency.toUpperCase()}] ${c.item}: ${c.action}`),
      '',
      'Opening checklist:',
      ...briefing.openingChecklist.map((s) => `[ ] ${s}`),
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
      notify('Copied briefing note — paste straight into Google Keep.', 'success');
    } catch {
      notify('Could not access clipboard. Select and copy the note text manually.', 'error');
    }
  }

  async function handleSaveToDocs() {
    if (!briefing) return;
    setSyncingDocs(true);
    setError(null);
    try {
      const token = await ensureToken();
      if (!token) return;
      const created = await createDocumentWithText(token, briefing.title, briefing.noteText);
      notify(`Saved "${created.title}" to Google Docs.`, 'success');
    } catch (err) {
      if (err instanceof CalendarApiError && err.status === 401) {
        clearWorkspaceToken();
        setError('Google session expired. Sign in again to save to Google Docs.');
      } else {
        setError(err instanceof Error ? err.message : 'Failed to save briefing to Google Docs.');
      }
    } finally {
      setSyncingDocs(false);
    }
  }

  async function handleAddToTasks() {
    if (!briefing || briefing.priorityChecks.length === 0) return;
    setSyncingTasks(true);
    setError(null);
    try {
      const token = await ensureToken();
      if (!token) return;
      const lists = await listTaskLists(token);
      if (lists.length === 0) {
        throw new Error('No Google Tasks list found for this account.');
      }
      const listId = lists[0].id;
      const toCreate = briefing.priorityChecks.slice(0, 6);
      for (const check of toCreate) {
        await createGoogleTask(token, listId, {
          title: `${check.item}`,
          notes: `[${check.urgency.toUpperCase()}] ${check.action}\n(${briefing.title})`,
          dueDate: todayISO(),
        });
      }
      notify(`Added ${toCreate.length} priority checks to Google Tasks.`, 'success');
    } catch (err) {
      if (err instanceof CalendarApiError && err.status === 401) {
        clearWorkspaceToken();
        setError('Google session expired. Sign in again to add tasks.');
      } else {
        setError(err instanceof Error ? err.message : 'Failed to sync checklist to Google Tasks.');
      }
    } finally {
      setSyncingTasks(false);
    }
  }

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Opening shift morning briefing"
        className="w-full sm:max-w-2xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#151b19] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden animate-merchant-in"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-5 h-5 text-[#0e6f4e] dark:text-[#2bb584] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                {briefing?.title || 'Morning briefing'}
              </h2>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Opening-shift summary generated from live store data
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={loading}
              onClick={() => void generateBriefing()}
              aria-label="Regenerate morning briefing"
              className="h-9 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Regenerate
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close morning briefing"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Compact store snapshot metrics */}
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#0d1110]/70 p-3.5 text-xs tabular-nums">
            <div>
              <dt className="text-[11px] text-neutral-500 dark:text-neutral-400">Stock value</dt>
              <dd className="font-mono font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">
                {formatZAR(snapshot.metrics.stockValueZAR)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-neutral-500 dark:text-neutral-400">Urgent (≤2d)</dt>
              <dd className="font-mono font-semibold text-red-600 dark:text-red-400 mt-0.5">
                {snapshot.metrics.urgentUnits2d} units
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-neutral-500 dark:text-neutral-400">7d watch</dt>
              <dd className="font-mono font-semibold text-orange-600 dark:text-orange-400 mt-0.5">
                {snapshot.metrics.watchUnits7d} units
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-neutral-500 dark:text-neutral-400">Waste (24h)</dt>
              <dd className="font-mono font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">
                {formatZAR(snapshot.metrics.wasteLast24hZAR)}
              </dd>
            </div>
          </dl>

          {error && (
            <div className="rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-3">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void generateBriefing()}
                className="font-medium underline shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#0e6f4e] dark:text-[#2bb584]" />
              <p className="text-sm font-medium text-neutral-800 dark:text-neutral-200">
                Preparing opening-shift briefing...
              </p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Summarizing {snapshot.metrics.totalStockLines} stock lines for {formatShortDate(todayISO())}
              </p>
            </div>
          ) : briefing ? (
            <>
              <div className="space-y-1.5">
                <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                  {briefing.headline}
                </p>
                <p className="text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
                  {briefing.summary}
                </p>
              </div>

              {briefing.priorityChecks.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                    Priority expiry &amp; stock checks
                  </h3>
                  <ul className="divide-y divide-neutral-100 dark:divide-neutral-800 rounded-xl border border-neutral-200 dark:border-neutral-800">
                    {briefing.priorityChecks.map((check, idx) => (
                      <li key={`${check.item}-${idx}`} className="px-3.5 py-2.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                            {check.item}
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                            {check.action}
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-medium capitalize shrink-0 ${
                            check.urgency === 'urgent'
                              ? 'text-red-600 dark:text-red-400'
                              : check.urgency === 'high'
                                ? 'text-orange-600 dark:text-orange-400'
                                : 'text-[#0e6f4e] dark:text-[#2bb584]'
                          }`}
                        >
                          {check.urgency}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {briefing.openingChecklist.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                    Opening checklist
                  </h3>
                  <ul className="space-y-1.5">
                    {briefing.openingChecklist.map((step, idx) => {
                      const done = checkedItems.has(idx);
                      return (
                        <li key={idx}>
                          <button
                            type="button"
                            onClick={() =>
                              setCheckedItems((prev) => {
                                const next = new Set(prev);
                                if (next.has(idx)) next.delete(idx);
                                else next.add(idx);
                                return next;
                              })
                            }
                            className="w-full flex items-start gap-2.5 px-3 py-2 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800/40 text-left transition-colors"
                          >
                            <span
                              className={`mt-0.5 w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                                done
                                  ? 'bg-[#0e6f4e] dark:bg-[#2bb584] border-[#0e6f4e] dark:border-[#2bb584] text-white dark:text-[#081511]'
                                  : 'border-neutral-300 dark:border-neutral-600'
                              }`}
                            >
                              {done && <Check className="w-3 h-3" />}
                            </span>
                            <span
                              className={`text-xs ${
                                done
                                  ? 'line-through text-neutral-400 dark:text-neutral-500'
                                  : 'text-neutral-800 dark:text-neutral-200'
                              }`}
                            >
                              {step}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* Sync & export actions */}
              <div className="pt-3 border-t border-neutral-200 dark:border-neutral-800 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={syncingDocs}
                    onClick={() => void handleSaveToDocs()}
                    className="h-10 px-3.5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center gap-2 disabled:opacity-60"
                  >
                    {syncingDocs ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : googleAccessToken ? (
                      <FileText className="w-3.5 h-3.5" />
                    ) : (
                      <GoogleMark className="w-3.5 h-3.5" />
                    )}
                    Save to Google Docs
                  </button>
                  <button
                    type="button"
                    disabled={syncingTasks || briefing.priorityChecks.length === 0}
                    onClick={() => void handleAddToTasks()}
                    className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    {syncingTasks ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CheckSquare className="w-3.5 h-3.5" />
                    )}
                    Add to Google Tasks
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyForKeep()}
                    className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2"
                  >
                    {copied ? (
                      <Check className="w-3.5 h-3.5 text-[#0e6f4e] dark:text-[#2bb584]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copied ? 'Copied for Keep' : 'Copy for Google Keep'}
                  </button>
                </div>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Direct Google Keep API sync requires a Google Workspace Enterprise account with domain-wide delegation. Use Save to Google Docs, Add to Google Tasks, or copy directly into Google Keep.
                </p>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
