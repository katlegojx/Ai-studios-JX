import React, { useEffect, useState } from 'react';
import {
  ArrowDownRight,
  GitMerge,
  Plus,
  Printer,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { FRIDGES, WASTE_REASONS } from '../../lib/constants';
import { getRoleCapabilities } from '../../lib/rbac';
import {
  daysLeftFromExpiry,
  expiryTier,
  formatDaysLeft,
  formatShortDate,
  formatZAR,
} from '../../lib/utils';
import type { WasteReason } from '../../types';
import { ProductVisual } from '../ui/ProductVisual';

export function ProductSheet() {
  const {
    selectedProductId,
    selectedProductMode,
    products,
    closeProduct,
    updateProduct,
    mergeProductStock,
    markdownProduct,
    binProduct,
    deleteProduct,
    openAddWithPrefill,
    openReducedTags,
    profile,
  } = useApp();

  const product = products.find((p) => p.id === selectedProductId) || null;

  const [tab, setTab] = useState<'details' | 'markdown' | 'bin' | 'merge'>('details');
  const [editQty, setEditQty] = useState('0');
  const [editPrice, setEditPrice] = useState('0');
  const [editExpiry, setEditExpiry] = useState('');
  const [mdPrice, setMdPrice] = useState('');
  const [binQty, setBinQty] = useState('1');
  const [binReason, setBinReason] = useState<WasteReason>('expired');
  const [mergeQty, setMergeQty] = useState('6');
  const [mergeExpiry, setMergeExpiry] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!product) return;
    setTab(selectedProductMode === 'merge' ? 'merge' : 'details');
    setEditQty(String(product.quantity));
    setEditPrice(String(product.price.toFixed(2)));
    setEditExpiry(product.expiry_date);
    setMdPrice((product.markdown_price ?? product.price * 0.7).toFixed(2));
    setBinQty(String(Math.min(1, product.quantity)));
    setBinReason('expired');
    setMergeQty('6');
    setMergeExpiry(product.expiry_date);
  }, [product, selectedProductMode]);

  if (!product) return null;

  const days = daysLeftFromExpiry(product.expiry_date);
  const tier = expiryTier(days);
  const caps = getRoleCapabilities(profile?.role);
  const fridgeObj = FRIDGES.find((f) => f.id === product.planogram_fridge);

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    if (!product) return;
    setBusy(true);
    try {
      await updateProduct(
        product.id,
        {
          quantity: Math.max(0, Number(editQty) || 0),
          ...(caps.canEditProductPrice ? { price: Math.max(0, Number(editPrice) || 0) } : {}),
          expiry_date: editExpiry || product.expiry_date,
        },
        `Updated stock for "${product.name}"`
      );
      closeProduct();
    } finally {
      setBusy(false);
    }
  }

  async function applyMarkdown(e: React.FormEvent) {
    e.preventDefault();
    if (!product) return;
    setBusy(true);
    try {
      await markdownProduct(product.id, Number(mdPrice) || 0);
      closeProduct();
    } finally {
      setBusy(false);
    }
  }

  async function confirmBin(e: React.FormEvent) {
    e.preventDefault();
    if (!product) return;
    setBusy(true);
    try {
      await binProduct(product.id, Number(binQty) || 1, binReason);
      closeProduct();
    } finally {
      setBusy(false);
    }
  }

  async function confirmMerge(e: React.FormEvent) {
    e.preventDefault();
    if (!product) return;
    setBusy(true);
    try {
      await mergeProductStock(product.id, Number(mergeQty) || 0, mergeExpiry);
      closeProduct();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end bg-black/50 backdrop-blur-xs">
      <div className="hidden sm:block flex-1" onClick={closeProduct} />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={product.name}
        className="w-full sm:max-w-md max-h-[90vh] sm:max-h-full rounded-t-2xl sm:rounded-none bg-white dark:bg-[#151b19] border-t sm:border-t-0 sm:border-l border-neutral-200 dark:border-neutral-800 flex flex-col animate-merchant-in overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-start gap-3">
          <ProductVisual
            name={product.name}
            category={product.category}
            photoUrl={product.photo_url}
            size="md"
          />
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 leading-snug">
              {product.name}
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
              {product.size || 'Standard'} · {product.category} ·{' '}
              <span
                className={
                  tier === 'urgent'
                    ? 'text-red-600 dark:text-red-400 font-semibold'
                    : tier === 'warning'
                      ? 'text-orange-600 dark:text-orange-400 font-semibold'
                      : ''
                }
              >
                {formatDaysLeft(days)}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={closeProduct}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 shrink-0"
            aria-label="Close product details"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Segmented action tabs */}
        <div className="px-5 pt-3 pb-2">
          <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-neutral-100 dark:bg-neutral-900">
            {(
              [
                ['details', 'Edit'],
                ['merge', 'Merge'],
                ['markdown', 'Mark down'],
                ['bin', 'Bin'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`py-2 px-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  tab === id
                    ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-xs'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Quiet unboxed metadata grid */}
          <dl className="grid grid-cols-2 gap-y-3 gap-x-4 text-xs pb-4 border-b border-neutral-100 dark:border-neutral-800">
            <div>
              <dt className="text-neutral-500 dark:text-neutral-400">Barcode</dt>
              <dd className="font-mono text-neutral-900 dark:text-neutral-100 mt-0.5 tabular-nums">
                {product.barcode || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-neutral-500 dark:text-neutral-400">Supplier</dt>
              <dd className="text-neutral-900 dark:text-neutral-100 mt-0.5">
                {product.supplier || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-neutral-500 dark:text-neutral-400">Expiry date</dt>
              <dd className="font-mono text-neutral-900 dark:text-neutral-100 mt-0.5 tabular-nums">
                {formatShortDate(product.expiry_date)}
              </dd>
            </div>
            <div>
              <dt className="text-neutral-500 dark:text-neutral-400">Fridge location</dt>
              <dd className="text-neutral-900 dark:text-neutral-100 mt-0.5">
                {fridgeObj
                  ? `${fridgeObj.name} (${product.planogram_row} × ${product.planogram_col})`
                  : 'Unplaced'}
              </dd>
            </div>
          </dl>

          {tab === 'details' && (
            <form onSubmit={saveDetails} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                    Quantity (units)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={editQty}
                    onChange={(e) => setEditQty(e.target.value)}
                    className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                    Price (ZAR)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={editPrice}
                    disabled={!caps.canEditProductPrice}
                    onChange={(e) => setEditPrice(e.target.value)}
                    className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm tabular-nums disabled:opacity-60 disabled:cursor-not-allowed disabled:bg-neutral-50 dark:disabled:bg-neutral-900"
                  />
                  {!caps.canEditProductPrice && (
                    <p className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                      Manager or owner access required to edit price.
                    </p>
                  )}
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                  Expiry date
                </label>
                <input
                  type="date"
                  value={editExpiry}
                  onChange={(e) => setEditExpiry(e.target.value)}
                  className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm tabular-nums"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium transition-colors"
              >
                Save changes
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = product.id;
                  closeProduct();
                  openReducedTags([id]);
                }}
                className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                Print reduced-to-clear shelf tag
              </button>
              {caps.canDeleteProduct && (
                <button
                  type="button"
                  onClick={() => deleteProduct(product.id)}
                  className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete product line
                </button>
              )}
            </form>
          )}

          {tab === 'merge' && (
            <form onSubmit={confirmMerge} className="space-y-4">
              <p className="text-sm text-neutral-600 dark:text-neutral-400">
                Existing barcode matched. Merge incoming units into this row, or add a separate batch.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                    Add quantity
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={mergeQty}
                    onChange={(e) => setMergeQty(e.target.value)}
                    className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                    Batch expiry
                  </label>
                  <input
                    type="date"
                    value={mergeExpiry}
                    onChange={(e) => setMergeExpiry(e.target.value)}
                    className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm tabular-nums"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium transition-colors"
              >
                <GitMerge className="w-4 h-4" />
                Merge into existing ({product.quantity + (Number(mergeQty) || 0)} total)
              </button>
              <button
                type="button"
                onClick={() => {
                  const prefill = {
                    barcode: product.barcode,
                    name: product.name,
                    size: product.size,
                    category: product.category,
                    supplier: product.supplier,
                    price: product.price,
                  };
                  closeProduct();
                  openAddWithPrefill(prefill);
                }}
                className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
              >
                <Plus className="w-4 h-4" />
                Add as new row instead
              </button>
            </form>
          )}

          {tab === 'markdown' && (
            <form onSubmit={applyMarkdown} className="space-y-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-neutral-600 dark:text-neutral-400">Regular price</span>
                <span className="font-mono font-medium tabular-nums">
                  {formatZAR(product.price)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[20, 30, 50].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => setMdPrice((product.price * (1 - pct / 100)).toFixed(2))}
                    className="h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors tabular-nums"
                  >
                    −{pct}% off
                  </button>
                ))}
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                  Markdown price (ZAR)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  max={product.price}
                  value={mdPrice}
                  onChange={(e) => setMdPrice(e.target.value)}
                  className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm tabular-nums"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium transition-colors"
              >
                <ArrowDownRight className="w-4 h-4" />
                Apply markdown
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = product.id;
                  closeProduct();
                  openReducedTags([id]);
                }}
                className="w-full h-10 inline-flex items-center justify-center gap-2 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                Print reduced shelf tag
              </button>
            </form>
          )}

          {tab === 'bin' && (
            <form onSubmit={confirmBin} className="space-y-4">
              {product.quantity === 0 ? (
                <p className="text-sm text-neutral-500">This line is already out of stock.</p>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                      Units to bin (max {product.quantity})
                    </label>
                    <input
                      type="number"
                      min="1"
                      max={product.quantity}
                      value={binQty}
                      onChange={(e) => setBinQty(e.target.value)}
                      className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                      Waste reason
                    </label>
                    <select
                      value={binReason}
                      onChange={(e) => setBinReason(e.target.value as WasteReason)}
                      className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm"
                    >
                      {WASTE_REASONS.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center justify-between text-sm py-2 border-t border-neutral-100 dark:border-neutral-800">
                    <span className="text-neutral-600 dark:text-neutral-400">Waste value</span>
                    <span className="font-mono font-semibold text-red-700 dark:text-red-400 tabular-nums">
                      {formatZAR(
                        (Number(binQty) || 0) *
                          (product.marked_down && product.markdown_price !== undefined
                            ? product.markdown_price
                            : product.price)
                      )}
                    </span>
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full h-11 rounded-lg bg-red-600 hover:bg-red-700 text-white text-sm font-medium transition-colors"
                  >
                    Confirm bin & log waste
                  </button>
                </>
              )}
            </form>
          )}
        </div>
      </aside>
    </div>
  );
}
