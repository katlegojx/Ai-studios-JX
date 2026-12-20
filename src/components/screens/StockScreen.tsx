import { useMemo, useState } from 'react';
import { ClipboardCheck, Plus, Printer, ScanBarcode, Search, Sheet, Truck } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { getRoleCapabilities } from '../../lib/rbac';
import { computeAuditSummary, loadStockAuditSession } from '../../lib/stockAuditStorage';
import { StockAuditPanel } from '../stock/StockAuditPanel';
import { InstantBarcodeSearch } from '../stock/InstantBarcodeSearch';
import {
  daysLeftFromExpiry,
  expiryTier,
  formatDaysLeft,
  formatShortDate,
  formatZAR,
} from '../../lib/utils';
import { ProductVisual } from '../ui/ProductVisual';
import { EmptyState, ErrorState, LoadingSkeleton } from '../ui/StatePanel';

type StockFilter = 'all' | 'expiring' | 'out' | 'low';
type StockSort = 'expiry' | 'name' | 'quantity' | 'price';

export function StockScreen() {
  const {
    dataStatus,
    dataError,
    reloadAllData,
    products,
    store,
    profile,
    openProduct,
    openAddWithPrefill,
    openScanner,
    openReducedTags,
    openWorkspace,
    hasMoreProducts,
    loadingMoreProducts,
    loadMoreProducts,
  } = useApp();

  const [viewMode, setViewMode] = useState<'list' | 'audit'>('list');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [sort, setSort] = useState<StockSort>('expiry');
  const caps = getRoleCapabilities(profile?.role);

  const auditCheckedCount = useMemo(() => {
    const sess = loadStockAuditSession(store?.id || 'sediba-spar-express', profile?.id);
    const s = computeAuditSummary(products, sess);
    return s.total - s.pending;
  }, [products, store?.id, profile?.id, viewMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const categories = useMemo(() => {
    const fromProducts = products.map((p) => p.category).filter(Boolean);
    return Array.from(new Set([...(store?.categories || []), ...fromProducts])).sort();
  }, [products, store?.categories]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .filter((p) => {
        if (q) {
          const hit =
            p.name.toLowerCase().includes(q) ||
            p.barcode.toLowerCase().includes(q) ||
            p.supplier.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q);
          if (!hit) return false;
        }
        if (categoryFilter !== 'all' && p.category !== categoryFilter) return false;
        const d = daysLeftFromExpiry(p.expiry_date);
        const lowThresh = p.low_stock_threshold ?? 5;
        if (filter === 'expiring' && (d > 7 || p.quantity === 0)) return false;
        if (filter === 'out' && p.quantity !== 0) return false;
        if (filter === 'low' && (p.quantity === 0 || p.quantity > lowThresh)) return false;
        return true;
      })
      .sort((a, b) => {
        if (sort === 'expiry') {
          return daysLeftFromExpiry(a.expiry_date) - daysLeftFromExpiry(b.expiry_date);
        }
        if (sort === 'name') return a.name.localeCompare(b.name);
        if (sort === 'quantity') return a.quantity - b.quantity;
        return b.price - a.price;
      });
  }, [categoryFilter, filter, products, search, sort]);

  if (dataStatus === 'loading') return <LoadingSkeleton rows={7} />;
  if (dataStatus === 'error') {
    return <ErrorState message={dataError || 'Could not load stock list.'} onRetry={reloadAllData} />;
  }

  if (viewMode === 'audit') {
    return <StockAuditPanel onBackToStock={() => setViewMode('list')} />;
  }

  return (
    <div className="space-y-5 animate-merchant-in">
      {/* Header — ONE primary button (Add product) */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
            {filtered.length} of {products.length} product lines · sorted by {sort === 'expiry' ? 'days left' : sort}
          </p>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 mt-1">
            Stock
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setViewMode('audit')}
            className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 tabular-nums"
          >
            <ClipboardCheck className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584]" />
            {auditCheckedCount > 0 ? `Audit (${auditCheckedCount}/${products.length})` : 'Audit'}
          </button>
          {caps.canUseWorkspace && (
            <button
              type="button"
              onClick={() => openWorkspace('sheets')}
              className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Sheet className="w-4 h-4" />
              Sheets
            </button>
          )}
          <button
            type="button"
            onClick={() => openReducedTags()}
            className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4 text-red-600 dark:text-red-400" />
            Reduced tags
          </button>
          <button
            type="button"
            onClick={() => openScanner('receive')}
            className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <Truck className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584]" />
            Rapid receive
          </button>
          <button
            type="button"
            onClick={() => openScanner('lookup')}
            className="h-10 px-4 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <ScanBarcode className="w-4 h-4" />
            Scan
          </button>
          <button
            type="button"
            onClick={() => openAddWithPrefill(null)}
            className="h-10 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add product
          </button>
        </div>
      </div>

      {/* Controls: search, filter chips, category, sort */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter stock by name, barcode, or supplier..."
              aria-label="Filter stock"
              className="w-full h-10 pl-9 pr-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] text-sm"
            />
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="h-10 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] text-sm"
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as StockSort)}
            aria-label="Sort stock"
            className="h-10 px-3 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] text-sm"
          >
            <option value="expiry">Sort: Days left</option>
            <option value="name">Sort: Name</option>
            <option value="quantity">Sort: Quantity</option>
            <option value="price">Sort: Price</option>
          </select>
        </div>

        {/* Interactive segmented filter controls */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(
            [
              ['all', 'All'],
              ['expiring', 'Expiring ≤ 7d'],
              ['out', 'Out of stock'],
              ['low', 'Low stock'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`h-9 px-3.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors border ${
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

      {/* Empty state */}
      {filtered.length === 0 ? (
        <EmptyState
          title={products.length === 0 ? 'No stock lines yet' : 'No products match these filters'}
          description={
            products.length === 0
              ? 'Add your first shelf product or scan a barcode to start tracking expiry dates.'
              : 'Clear a filter chip or try a different search term.'
          }
          actionLabel={products.length === 0 ? 'Add first product' : 'Reset filters'}
          onAction={() => {
            if (products.length === 0) {
              openAddWithPrefill(null);
            } else {
              setSearch('');
              setFilter('all');
              setCategoryFilter('all');
            }
          }}
        />
      ) : (
        <>
          {/* Phone card list */}
          <div className="md:hidden space-y-2.5">
            {filtered.map((p) => {
              const days = daysLeftFromExpiry(p.expiry_date);
              const tier = expiryTier(days);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openProduct(p.id, 'view')}
                  className="w-full text-left rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-3.5 flex items-start gap-3 active:scale-[0.99] transition-transform"
                >
                  <ProductVisual name={p.name} category={p.category} photoUrl={p.photo_url} size="md" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 leading-snug">
                        {p.name}
                      </span>
                      <span
                        className={`text-xs font-mono font-semibold whitespace-nowrap shrink-0 tabular-nums ${
                          tier === 'urgent'
                            ? 'text-red-600 dark:text-red-400'
                            : tier === 'warning'
                              ? 'text-orange-600 dark:text-orange-400'
                              : 'text-neutral-600 dark:text-neutral-400'
                        }`}
                      >
                        {formatDaysLeft(days)}
                      </span>
                    </div>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 truncate">
                      {p.size || 'Unit'} · {p.category} · {p.supplier || '—'}
                    </p>
                    <div className="mt-2 flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className={p.quantity === 0 ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-neutral-700 dark:text-neutral-300'}>
                        {p.quantity} units
                      </span>
                      <span className="text-neutral-500 dark:text-neutral-400">
                        {formatShortDate(p.expiry_date)}
                      </span>
                      <span className="text-neutral-900 dark:text-neutral-100 font-medium">
                        {p.marked_down && p.markdown_price !== undefined
                          ? formatZAR(p.markdown_price)
                          : formatZAR(p.price)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Wide screen compact table */}
          <div className="hidden md:block rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] overflow-x-auto">
            <table className="w-full text-sm border-collapse min-w-[820px]">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  <th className="py-3 pl-4 pr-3">Product</th>
                  <th className="py-3 px-3">Barcode</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">Supplier</th>
                  <th className="py-3 px-3 text-right">Qty</th>
                  <th className="py-3 px-3 text-right">Price</th>
                  <th className="py-3 px-3">Expiry</th>
                  <th className="py-3 pl-3 pr-4 text-right">Days left</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
                {filtered.map((p) => {
                  const days = daysLeftFromExpiry(p.expiry_date);
                  const tier = expiryTier(days);
                  return (
                    <tr
                      key={p.id}
                      onClick={() => openProduct(p.id, 'view')}
                      className="cursor-pointer hover:bg-neutral-50/80 dark:hover:bg-neutral-800/40 transition-colors"
                    >
                      <td className="py-2.5 pl-4 pr-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <ProductVisual name={p.name} category={p.category} photoUrl={p.photo_url} size="sm" />
                          <div className="min-w-0">
                            <div className="font-medium text-neutral-900 dark:text-neutral-100 truncate max-w-[230px]">
                              {p.name}
                            </div>
                            <div className="text-xs text-neutral-500 dark:text-neutral-400">
                              {p.size || 'Unit'}
                              {p.marked_down && ' · Marked down'}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                        {p.barcode || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-neutral-600 dark:text-neutral-300">
                        {p.category || '—'}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-neutral-600 dark:text-neutral-300">
                        {p.supplier || '—'}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                          p.quantity === 0
                            ? 'text-red-600 dark:text-red-400 font-semibold'
                            : 'text-neutral-900 dark:text-neutral-100'
                        }`}
                      >
                        {p.quantity}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-neutral-900 dark:text-neutral-100 whitespace-nowrap">
                        {p.marked_down && p.markdown_price !== undefined ? (
                          <span>
                            {formatZAR(p.markdown_price)}
                            <span className="text-xs text-neutral-400 line-through ml-1.5">
                              {p.price.toFixed(2)}
                            </span>
                          </span>
                        ) : (
                          formatZAR(p.price)
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-neutral-600 dark:text-neutral-300 tabular-nums whitespace-nowrap">
                        {formatShortDate(p.expiry_date)}
                      </td>
                      <td
                        className={`py-2.5 pl-3 pr-4 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                          tier === 'urgent'
                            ? 'text-red-600 dark:text-red-400'
                            : tier === 'warning'
                              ? 'text-orange-600 dark:text-orange-400'
                              : 'text-neutral-600 dark:text-neutral-400'
                        }`}
                      >
                        {formatDaysLeft(days)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {hasMoreProducts && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={loadingMoreProducts}
                onClick={() => void loadMoreProducts()}
                className="h-10 px-5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 disabled:opacity-50"
              >
                {loadingMoreProducts ? 'Loading more products...' : 'Load more products'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
