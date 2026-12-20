import { useEffect, useMemo, useState } from 'react';
import { Check, Printer, Search, Tag, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { STORE_NAME } from '../../lib/constants';
import { daysLeftFromExpiry, formatDaysLeft, formatShortDate, formatZAR } from '../../lib/utils';
import type { Product } from '../../types';

function BarcodeBarsSvg({ code }: { code: string }) {
  const digits = (code || '6001299000000').replace(/\s+/g, '');
  const bars: { x: number; w: number }[] = [];
  let cursor = 2;
  // Deterministic visual bar pattern from barcode characters
  for (let i = 0; i < Math.min(digits.length, 16); i += 1) {
    const val = digits.charCodeAt(i);
    const w1 = ((val % 3) + 1) * 1.4;
    const gap = (((val >> 2) % 2) + 1) * 1.4;
    bars.push({ x: cursor, w: w1 });
    cursor += w1 + gap;
    const w2 = (((val >> 4) % 2) + 1) * 1.2;
    bars.push({ x: cursor, w: w2 });
    cursor += w2 + 1.5;
  }
  const totalWidth = Math.max(cursor + 2, 60);

  return (
    <svg
      viewBox={`0 0 ${totalWidth} 24`}
      className="w-full h-6 text-neutral-900"
      aria-hidden="true"
      preserveAspectRatio="none"
    >
      {bars.map((b, idx) => (
        <rect key={idx} x={b.x} y={0} width={b.w} height={24} fill="currentColor" />
      ))}
    </svg>
  );
}

export function ReducedTagsModal() {
  const {
    reducedTagsOpen,
    setReducedTagsOpen,
    reducedTagsInitialIds,
    products,
    bulkMarkdownProducts,
    notify,
  } = useApp();

  const [layout, setLayout] = useState<'a4' | 'thermal'>('a4');
  const [discountPct, setDiscountPct] = useState<30 | 40 | 50>(30);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [customPrices, setCustomPrices] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  // Initialize selected items & suggested prices whenever modal opens
  useEffect(() => {
    if (!reducedTagsOpen) return;
    setSearch('');

    let initial: Product[] = [];
    if (reducedTagsInitialIds.length > 0) {
      initial = products.filter((p) => reducedTagsInitialIds.includes(p.id));
    } else {
      initial = products.filter((p) => {
        if (p.quantity <= 0) return false;
        const d = daysLeftFromExpiry(p.expiry_date);
        return d <= 2 || Boolean(p.marked_down);
      });
    }

    setSelectedIds(initial.map((p) => p.id));
    const map: Record<string, string> = {};
    products.forEach((p) => {
      const suggested =
        p.marked_down && p.markdown_price !== undefined
          ? p.markdown_price
          : Math.max(1, Number((p.price * (1 - discountPct / 100)).toFixed(2)));
      map[p.id] = suggested.toFixed(2);
    });
    setCustomPrices(map);
  }, [reducedTagsOpen, reducedTagsInitialIds]); // eslint-disable-line react-hooks/exhaustive-deps

  function applyGlobalDiscount(pct: 30 | 40 | 50) {
    setDiscountPct(pct);
    setCustomPrices((prev) => {
      const next = { ...prev };
      products.forEach((p) => {
        if (!p.marked_down || p.markdown_price === undefined) {
          next[p.id] = Math.max(0.5, Number((p.price * (1 - pct / 100)).toFixed(2))).toFixed(2);
        }
      });
      return next;
    });
  }

  const candidateProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => p.quantity > 0)
      .filter((p) => {
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => daysLeftFromExpiry(a.expiry_date) - daysLeftFromExpiry(b.expiry_date));
  }, [products, search]);

  const selectedProducts = useMemo(() => {
    const idSet = new Set(selectedIds);
    return products
      .filter((p) => idSet.has(p.id))
      .sort((a, b) => daysLeftFromExpiry(a.expiry_date) - daysLeftFromExpiry(b.expiry_date));
  }, [products, selectedIds]);

  function toggleProduct(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }

  function resolvedReducedPrice(p: Product): number {
    const raw = Number(customPrices[p.id]);
    if (Number.isFinite(raw) && raw >= 0) {
      return Math.min(p.price, Number(raw.toFixed(2)));
    }
    if (p.marked_down && p.markdown_price !== undefined) {
      return p.markdown_price;
    }
    return Math.max(0.5, Number((p.price * (1 - discountPct / 100)).toFixed(2)));
  }

  async function handleSaveAndPrint() {
    if (selectedProducts.length === 0) return;
    setSaving(true);
    try {
      const toSave = selectedProducts
        .map((p) => ({ id: p.id, markdownPrice: resolvedReducedPrice(p) }))
        .filter((item) => {
          const p = selectedProducts.find((prod) => prod.id === item.id);
          if (!p) return false;
          return !p.marked_down || p.markdown_price !== item.markdownPrice;
        });
      if (toSave.length > 0) {
        await bulkMarkdownProducts(toSave);
      }
      window.setTimeout(() => {
        window.print();
      }, 80);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save markdown prices.', 'error');
    } finally {
      setSaving(false);
    }
  }

  if (!reducedTagsOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Printable reduced-to-clear shelf tags"
        className="w-full sm:max-w-4xl max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#151b19] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden animate-merchant-in"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Tag className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                Printable reduced-to-clear shelf tags
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                {selectedProducts.length} label{selectedProducts.length === 1 ? '' : 's'} queued · A4 sticker sheet or 80mm thermal strip
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReducedTagsOpen(false)}
            aria-label="Close shelf tag printer"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left selector & pricing controls */}
          <div className="lg:col-span-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex p-1 rounded-lg bg-neutral-100 dark:bg-neutral-900">
                <button
                  type="button"
                  onClick={() => setLayout('a4')}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                    layout === 'a4'
                      ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-400'
                  }`}
                >
                  A4 sheet (3×N)
                </button>
                <button
                  type="button"
                  onClick={() => setLayout('thermal')}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-colors ${
                    layout === 'thermal'
                      ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-400'
                  }`}
                >
                  80mm thermal
                </button>
              </div>

              <div className="inline-flex items-center gap-1">
                {([30, 40, 50] as const).map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => applyGlobalDiscount(pct)}
                    className={`h-7 px-2 rounded-md border text-[11px] font-mono font-semibold tabular-nums transition-colors ${
                      discountPct === pct
                        ? 'border-red-500 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300'
                        : 'border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400'
                    }`}
                  >
                    -{pct}%
                  </button>
                ))}
              </div>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search stocked items to add tags..."
                aria-label="Search stocked items"
                className="w-full h-9 pl-8 pr-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0d1110] text-xs"
              />
            </div>

            <ul className="space-y-1.5 max-h-80 overflow-y-auto pr-1">
              {candidateProducts.map((p) => {
                const checked = selectedIds.includes(p.id);
                const days = daysLeftFromExpiry(p.expiry_date);
                return (
                  <li
                    key={p.id}
                    className={`rounded-lg border p-2.5 transition-colors ${
                      checked
                        ? 'border-[#0e6f4e] dark:border-[#2bb584] bg-[#e7f3ee]/40 dark:bg-[#132b23]/40'
                        : 'border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={() => toggleProduct(p.id)}
                        aria-pressed={checked}
                        className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                          checked
                            ? 'border-[#0e6f4e] dark:border-[#2bb584] bg-[#0e6f4e] dark:bg-[#2bb584] text-white dark:text-[#081511]'
                            : 'border-neutral-300 dark:border-neutral-700'
                        }`}
                      >
                        {checked && <Check className="w-3 h-3" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                            {p.name}
                          </span>
                          <span
                            className={`text-[11px] font-mono tabular-nums shrink-0 ${
                              days <= 2
                                ? 'text-red-600 dark:text-red-400 font-semibold'
                                : 'text-neutral-500 dark:text-neutral-400'
                            }`}
                          >
                            {formatDaysLeft(days)}
                          </span>
                        </div>
                        <div className="mt-1.5 flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 tabular-nums">
                            Was {formatZAR(p.price)} · {p.quantity}u
                          </span>
                          <div className="flex items-center gap-1">
                            <span className="text-[11px] text-neutral-500">Now R</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              max={p.price}
                              value={customPrices[p.id] ?? ''}
                              onChange={(e) =>
                                setCustomPrices((prev) => ({ ...prev, [p.id]: e.target.value }))
                              }
                              aria-label={`Reduced price for ${p.name}`}
                              className="w-16 h-7 px-1.5 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-xs text-right tabular-nums"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Right live print sheet preview */}
          <div className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
              <span>Live sticker print preview</span>
              <span className="font-mono tabular-nums">
                {layout === 'a4' ? 'A4 3-column sheet' : '80mm thermal roll'}
              </span>
            </div>

            {selectedProducts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                Select at least one stocked batch on the left to generate printable reduced-to-clear shelf tags.
              </div>
            ) : (
              <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-100/80 dark:bg-[#0d1110] p-4 max-h-[420px] overflow-y-auto">
                <div
                  id="printable-shelf-tags"
                  className={
                    layout === 'a4'
                      ? 'grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5'
                      : 'mx-auto max-w-[300px] space-y-3'
                  }
                >
                  {selectedProducts.map((p) => {
                    const nowPrice = resolvedReducedPrice(p);
                    const pctOff =
                      p.price > 0
                        ? Math.max(0, Math.round(((p.price - nowPrice) / p.price) * 100))
                        : 0;
                    return (
                      <article
                        key={p.id}
                        className="shelf-tag-card rounded-lg border-2 border-dashed border-neutral-900 bg-white text-neutral-950 p-3 flex flex-col justify-between gap-2"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-1 bg-red-600 text-white px-2 py-1 rounded-sm">
                            <span className="text-[10px] font-bold tracking-wider uppercase">
                              Reduced to clear
                            </span>
                            {pctOff > 0 && (
                              <span className="font-mono text-[10px] font-bold tabular-nums">
                                SAVE {pctOff}%
                              </span>
                            )}
                          </div>
                          <div className="mt-2 text-xs font-bold leading-snug line-clamp-2 text-neutral-950">
                            {p.name}
                          </div>
                          <div className="text-[10px] text-neutral-600 mt-0.5 tabular-nums">
                            {p.size || 'Unit'} · {STORE_NAME}
                          </div>
                        </div>

                        <div className="flex items-baseline justify-between gap-2 border-y border-neutral-200 py-1.5 my-0.5">
                          <div>
                            <div className="text-[10px] text-neutral-500 uppercase">Was</div>
                            <div className="font-mono text-xs line-through text-neutral-500 tabular-nums">
                              {formatZAR(p.price)}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[10px] font-bold text-red-700 uppercase">Now</div>
                            <div className="font-mono text-xl font-bold text-neutral-950 leading-none tabular-nums">
                              {formatZAR(nowPrice)}
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <BarcodeBarsSvg code={p.barcode || p.id} />
                          <div className="flex items-center justify-between text-[10px] font-mono text-neutral-700 tabular-nums">
                            <span>{p.barcode || p.id.slice(0, 10)}</span>
                            <span>BB {formatShortDate(p.expiry_date)}</span>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-5 py-3.5 border-t border-neutral-200 dark:border-neutral-800 flex flex-wrap items-center justify-end gap-2.5 shrink-0 bg-neutral-50/70 dark:bg-[#0d1110]/60">
          <button
            type="button"
            disabled={selectedProducts.length === 0}
            onClick={() => window.print()}
            className="h-10 px-4 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5" />
            Print tags only
          </button>
          <button
            type="button"
            disabled={selectedProducts.length === 0 || saving}
            onClick={() => void handleSaveAndPrint()}
            className="h-10 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5" />
            {saving
              ? 'Saving prices...'
              : `Save markdowns & print (${selectedProducts.length})`}
          </button>
        </div>
      </div>
    </div>
  );
}
