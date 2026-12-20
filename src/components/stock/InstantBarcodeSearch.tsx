import { useMemo, useRef, useState } from 'react';
import { ScanBarcode, Search, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { FRIDGES } from '../../lib/constants';
import { daysLeftFromExpiry, expiryTier, formatDaysLeft, formatShortDate, formatZAR } from '../../lib/utils';
import { ProductVisual } from '../ui/ProductVisual';

export function InstantBarcodeSearch() {
  const { products, openProduct, setScanOpen } = useApp();
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const matchedProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          p.supplier.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [products, query]);

  const quickBarcodes = useMemo(() => {
    return products
      .filter((p) => p.barcode && p.barcode.trim())
      .slice(0, 5);
  }, [products]);

  return (
    <div className="relative w-full max-w-xl mx-auto space-y-2">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            // Delay blur to let clicks register on dropdown results
            window.setTimeout(() => setFocused(false), 220);
          }}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Instant inventory & barcode search (e.g. 6001299 or milk)..."
          aria-label="Instant inventory and barcode lookup"
          className="w-full h-11 pl-10 pr-24 rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 shadow-xs focus:border-[#0e6f4e] dark:focus:border-[#2bb584] transition-all"
        />
        <div className="absolute right-2 flex items-center gap-1.5">
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setScanOpen(true)}
            aria-label="Open barcode scanner"
            title="Open camera or handheld scanner"
            className="h-8 px-2.5 rounded-lg bg-[#0e6f4e]/10 dark:bg-[#2bb584]/15 text-[#0e6f4e] dark:text-[#2bb584] hover:bg-[#0e6f4e]/20 text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap"
          >
            <ScanBarcode className="w-3.5 h-3.5" />
            Scan
          </button>
        </div>
      </div>

      {/* Quick barcode shortcut pills */}
      {quickBarcodes.length > 0 && !query && (
        <div className="flex flex-wrap items-center gap-1.5 px-1">
          <span className="text-[11px] text-neutral-400 mr-1">Quick barcodes:</span>
          {quickBarcodes.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setQuery(p.barcode);
                openProduct(p.id, 'view');
              }}
              className="font-mono text-[11px] px-2 py-1 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] text-neutral-700 dark:text-neutral-300 hover:border-[#0e6f4e] transition-colors tabular-nums"
            >
              {p.barcode} ({p.name.slice(0, 12)}…)
            </button>
          ))}
        </div>
      )}

      {/* Instant matching drop-down results */}
      {focused && query.trim() && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-50 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] shadow-2xl overflow-hidden max-h-[70vh] overflow-y-auto animate-merchant-in">
          <div className="px-3.5 py-2.5 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
            <span>
              {matchedProducts.length} matching batch{matchedProducts.length === 1 ? '' : 'es'}
            </span>
            <span className="font-mono">Tap any item to view batch</span>
          </div>

          {matchedProducts.length === 0 ? (
            <div className="p-8 text-center space-y-1.5">
              <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                No inventory found for "{query}"
              </p>
              <p className="text-xs text-neutral-500">
                Try typing a different barcode digit, product name, or supplier.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
              {matchedProducts.map((p) => {
                const days = daysLeftFromExpiry(p.expiry_date);
                const tier = expiryTier(days);
                const fridgeObj = FRIDGES.find((f) => f.id === p.planogram_fridge);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setQuery('');
                      setFocused(false);
                      openProduct(p.id, 'view');
                    }}
                    className="w-full px-4 py-3 flex items-start gap-3 hover:bg-neutral-50 dark:hover:bg-neutral-800/60 text-left transition-colors"
                  >
                    <ProductVisual
                      name={p.name}
                      category={p.category}
                      photoUrl={p.photo_url}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 leading-snug truncate">
                          {p.name}
                        </span>
                        <span
                          className={`text-xs font-mono font-semibold whitespace-nowrap shrink-0 tabular-nums ${
                            tier === 'urgent'
                              ? 'text-red-600 dark:text-red-400'
                              : tier === 'warning'
                                ? 'text-orange-600 dark:text-orange-400'
                                : 'text-[#0e6f4e] dark:text-[#2bb584]'
                          }`}
                        >
                          {formatDaysLeft(days)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 font-mono tabular-nums">
                        <span className="text-neutral-800 dark:text-neutral-200 font-medium">
                          {p.quantity} units
                        </span>
                        <span>{formatZAR(p.marked_down ? p.markdown_price ?? p.price : p.price)}</span>
                        <span>Exp {formatShortDate(p.expiry_date)}</span>
                        {p.barcode && <span className="text-neutral-400">BC: {p.barcode}</span>}
                      </div>
                      {fridgeObj && (
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 truncate">
                          {fridgeObj.name} ({p.planogram_row} × {p.planogram_col})
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
