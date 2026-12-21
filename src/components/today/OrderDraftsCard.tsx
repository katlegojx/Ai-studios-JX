import { useMemo, useState } from 'react';
import { Check, Plus, Send, ShoppingBag, Trash2, Truck } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { formatShortDate } from '../../lib/utils';

export function OrderDraftsCard() {
  const {
    products,
    orderDrafts,
    deliveries,
    createOrderDraft,
    updateOrderDraftStatus,
    convertOrderDraftToDelivery,
    deleteOrderDraft,
  } = useApp();

  const [creating, setCreating] = useState(false);
  const [supplier, setSupplier] = useState('');
  const [linesText, setLinesText] = useState('');
  const [saving, setSaving] = useState(false);

  const lowStockBySupplier = useMemo(() => {
    const groups = new Map<string, string[]>();
    products.forEach((p) => {
      const thresh = p.low_stock_threshold ?? 5;
      if (p.quantity > thresh) return;
      const key = p.supplier.trim() || 'General supplier';
      const qtyNeed = Math.max(thresh * 2 - p.quantity, 6);
      const line = `${p.name} (${p.size || 'Unit'}) × ${qtyNeed}`;
      const existing = groups.get(key) || [];
      existing.push(line);
      groups.set(key, existing);
    });
    return Array.from(groups.entries()).map(([sup, lines]) => ({ supplier: sup, lines }));
  }, [products]);

  const pendingDeliveriesCount = useMemo(
    () => deliveries.filter((d) => d.status === 'pending').length,
    [deliveries]
  );

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    const lines = linesText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (!supplier.trim() || lines.length === 0 || saving) return;
    setSaving(true);
    try {
      await createOrderDraft(supplier, lines);
      setSupplier('');
      setLinesText('');
      setCreating(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] overflow-hidden"
      aria-label="Supplier reorder drafts"
    >
      <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584] shrink-0" />
            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              Supplier reorder drafts
            </h2>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
            {orderDrafts.length} draft{orderDrafts.length === 1 ? '' : 's'} · {pendingDeliveriesCount} pending deliver{pendingDeliveriesCount === 1 ? 'y' : 'ies'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setCreating((v) => !v)}
          className="h-9 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          {creating ? 'Close form' : 'New draft'}
        </button>
      </div>

      {/* Auto-draft from real low/out-of-stock SKUs */}
      {lowStockBySupplier.length > 0 && (
        <div className="px-5 py-3 bg-neutral-50/50 dark:bg-[#0d1110]/40 border-b border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-neutral-600 dark:text-neutral-400">
            Low or out-of-stock items detected for:{' '}
            <span className="font-medium text-neutral-900 dark:text-neutral-100">
              {lowStockBySupplier.map((g) => `${g.supplier} (${g.lines.length})`).join(', ')}
            </span>
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {lowStockBySupplier.slice(0, 3).map((group) => (
              <button
                key={group.supplier}
                type="button"
                onClick={() => void createOrderDraft(group.supplier, group.lines)}
                className="h-8 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-[#0e6f4e] dark:text-[#2bb584] hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap"
              >
                Draft {group.supplier}
              </button>
            ))}
          </div>
        </div>
      )}

      {creating && (
        <form
          onSubmit={(e) => void handleCreateSubmit(e)}
          className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 space-y-3 bg-neutral-50/30 dark:bg-[#0d1110]/30"
        >
          <input
            type="text"
            required
            maxLength={120}
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
            placeholder="Supplier name (e.g. Clover SA)"
            className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm"
          />
          <textarea
            required
            rows={3}
            value={linesText}
            onChange={(e) => setLinesText(e.target.value)}
            placeholder="One line item per row (e.g. Full Cream Milk 2L × 24)"
            className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="h-9 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium text-neutral-700 dark:text-neutral-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="h-9 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium disabled:opacity-50"
            >
              {saving ? 'Saving...' : 'Save draft'}
            </button>
          </div>
        </form>
      )}

      {orderDrafts.length === 0 ? (
        <div className="px-5 py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
          No supplier reorder drafts yet. Create one above or draft straight from low stock.
        </div>
      ) : (
        <ul className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
          {orderDrafts.map((draft) => (
            <li
              key={draft.id}
              className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                  {draft.supplier}
                </div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
                  {draft.lines.length} line{draft.lines.length === 1 ? '' : 's'} · {formatShortDate(draft.date)} ·{' '}
                  <span
                    className={
                      draft.status === 'received'
                        ? 'text-[#0e6f4e] dark:text-[#2bb584] font-medium'
                        : draft.status === 'sent'
                          ? 'text-sky-700 dark:text-sky-400 font-medium'
                          : 'text-orange-700 dark:text-orange-400 font-medium'
                    }
                  >
                    {draft.status === 'received' ? 'Received' : draft.status === 'sent' ? 'Sent' : 'Draft'}
                  </span>
                </div>
                {draft.lines.length > 0 && (
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 line-clamp-1">
                    {draft.lines.join(' · ')}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {draft.status === 'draft' && (
                  <button
                    type="button"
                    onClick={() => void updateOrderDraftStatus(draft.id, 'sent')}
                    className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5 text-[#0e6f4e] dark:text-[#2bb584]" />
                    Mark sent
                  </button>
                )}
                {draft.status === 'sent' && (
                  <>
                    <button
                      type="button"
                      onClick={() => void convertOrderDraftToDelivery(draft.id)}
                      className="h-9 px-3 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      Convert to delivery
                    </button>
                    <button
                      type="button"
                      onClick={() => void updateOrderDraftStatus(draft.id, 'received')}
                      className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Check className="w-3.5 h-3.5 text-[#0e6f4e] dark:text-[#2bb584]" />
                      Mark received
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void deleteOrderDraft(draft.id)}
                  aria-label={`Delete reorder draft for ${draft.supplier}`}
                  className="h-9 w-9 rounded-lg border border-neutral-200 dark:border-neutral-800 text-neutral-400 hover:text-red-600 dark:hover:text-red-400 inline-flex items-center justify-center"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
