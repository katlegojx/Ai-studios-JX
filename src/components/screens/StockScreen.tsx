import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  ClipboardCheck,
  MoreHorizontal,
  Plus,
  Printer,
  RotateCcw,
  ScanBarcode,
  Search,
  Sheet,
  ShoppingBag,
  Square,
  Tag,
  Truck,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { getRoleCapabilities } from '../../lib/rbac';
import { computeAuditSummary, loadStockAuditSession } from '../../lib/stockAuditStorage';
import { StockAuditPanel } from '../stock/StockAuditPanel';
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
    bulkMarkdownProducts,
    bulkClearMarkdownProducts,
    createOrderDraft,
    notify,
    hasMoreProducts,
    loadingMoreProducts,
    loadMoreProducts,
  } = useApp();

  const [viewMode, setViewMode] = useState<'list' | 'audit'>('list');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<StockFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [sort, setSort] = useState<StockSort>('expiry');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [moreOpen, setMoreOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const moreRef = useRef<HTMLDivElement | null>(null);
  const caps = getRoleCapabilities(profile?.role);

  useEffect(() => {
    if (!moreOpen) return;
    function handleOutside(e: MouseEvent) {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMoreOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [moreOpen]);

  // Drop deleted product IDs from selection automatically
  useEffect(() => {
    if (selectedIds.length === 0) return;
    const validSet = new Set(products.map((p) => p.id));
    const cleaned = selectedIds.filter((id) => validSet.has(id));
    if (cleaned.length !== selectedIds.length) {
      setSelectedIds(cleaned);
    }
  }, [products, selectedIds]);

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

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedProducts = useMemo(
    () => products.filter((p) => selectedSet.has(p.id)),
    [products, selectedSet]
  );
  const allVisibleSelected =
    filtered.length > 0 && filtered.every((p) => selectedSet.has(p.id));
  const anySelectedMarkedDown = selectedProducts.some((p) => p.marked_down);

  function toggleOne(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }

  function toggleAllVisible() {
    if (allVisibleSelected) {
      const visibleIds = new Set(filtered.map((p) => p.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...filtered.map((p) => p.id)]);
      setSelectedIds(Array.from(merged));
    }
  }

  async function applyBulkDiscount(pct: 30 | 40 | 50) {
    if (bulkBusy || selectedProducts.length === 0) return;
    const eligible = selectedProducts
      .filter((p) => p.price > 0)
      .map((p) => ({
        id: p.id,
        markdownPrice: Math.max(0.5, Number((p.price * (1 - pct / 100)).toFixed(2))),
      }));
    if (eligible.length === 0) {
      notify('Selected items have no retail price set for markdown.', 'error');
      return;
    }
    setBulkBusy(true);
    try {
      await bulkMarkdownProducts(eligible);
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkClearMarkdown() {
    if (bulkBusy || selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      await bulkClearMarkdownProducts(selectedIds);
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleBulkDraftReorder() {
    if (bulkBusy || selectedProducts.length === 0) return;
    const groups = new Map<string, string[]>();
    selectedProducts.forEach((p) => {
      const sup = p.supplier.trim() || 'General supplier';
      const thresh = p.low_stock_threshold ?? 5;
      const qtyNeed = Math.max(thresh * 2 - p.quantity, 6);
      const list = groups.get(sup) || [];
      list.push(`${p.name} (${p.size || 'Unit'}) × ${qtyNeed}`);
      groups.set(sup, list);
    });
    setBulkBusy(true);
    try {
      for (const [sup, lines] of groups.entries()) {
        await createOrderDraft(sup, lines);
      }
      setSelectedIds([]);
    } finally {
      setBulkBusy(false);
    }
  }

  if (dataStatus === 'loading') return <LoadingSkeleton rows={7} />;
  if (dataStatus === 'error') {
    return <ErrorState message={dataError || 'Could not load stock list.'} onRetry={reloadAllData} />;
  }

  if (viewMode === 'audit') {
    return <StockAuditPanel onBackToStock={() => setViewMode('list')} />;
  }

  return (
    <div className="space-y-5 pb-14 md:pb-0 animate-merchant-in">
      {/* Header — decluttered for fast phone use (More menu + Scan + Add product) */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
            {filtered.length} of {products.length} product lines · sorted by {sort === 'expiry' ? 'days left' : sort}
          </p>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 mt-1">
            Stock
          </h1>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative" ref={moreRef}>
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              aria-haspopup="menu"
              className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <MoreHorizontal className="w-4 h-4" />
              <span className="hidden sm:inline">More</span>
            </button>
            {moreOpen && (
              <div
                role="menu"
                className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-52 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] shadow-lg z-30 py-1 overflow-hidden"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    setViewMode('audit');
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-sm text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 flex items-center gap-2.5 tabular-nums"
                >
                  <ClipboardCheck className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584]" />
                  {auditCheckedCount > 0 ? `Audit (${auditCheckedCount}/${products.length})` : 'Stock audit'}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    openReducedTags(selectedIds.length > 0 ? selectedIds : undefined);
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-sm text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 flex items-center gap-2.5"
                >
                  <Printer className="w-4 h-4 text-red-600 dark:text-red-400" />
                  Reduced tags
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMoreOpen(false);
                    openScanner('receive');
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-sm text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 flex items-center gap-2.5"
                >
                  <Truck className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584]" />
                  Rapid receive
                </button>
                {caps.canUseWorkspace && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMoreOpen(false);
                      openWorkspace('sheets');
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-sm text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 flex items-center gap-2.5"
                  >
                    <Sheet className="w-4 h-4" />
                    Google Sheets
                  </button>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => openScanner('lookup')}
            className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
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

      {/* Controls: search, filter buttons, category, sort */}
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

        {/* Interactive segmented filter controls + phone Select all */}
        <div className="flex items-center justify-between gap-2">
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

          {filtered.length > 0 && (
            <button
              type="button"
              onClick={toggleAllVisible}
              className="md:hidden h-9 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-700 dark:text-neutral-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {allVisibleSelected ? <CheckSquare className="w-3.5 h-3.5 text-[#0e6f4e] dark:text-[#2bb584]" /> : <Square className="w-3.5 h-3.5" />}
              {allVisibleSelected ? 'Deselect' : 'Select all'}
            </button>
          )}
        </div>
      </div>

      {/* Bulk actions bar (appears when 1+ rows selected) */}
      {selectedIds.length > 0 && (
        <div
          role="region"
          aria-label="Bulk stock actions"
          className="rounded-xl border border-[#0e6f4e]/30 dark:border-[#2bb584]/35 bg-[#e7f3ee]/70 dark:bg-[#132b23]/80 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-merchant-in"
        >
          <div className="flex items-center justify-between sm:justify-start gap-3">
            <span className="text-sm font-semibold text-[#0b5a3f] dark:text-[#5dd3a8] tabular-nums">
              {selectedIds.length} selected
            </span>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {([30, 40, 50] as const).map((pct) => (
              <button
                key={pct}
                type="button"
                disabled={bulkBusy}
                onClick={() => void applyBulkDiscount(pct)}
                className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-800 dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1 disabled:opacity-50 whitespace-nowrap"
              >
                <Tag className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" />
                −{pct}%
              </button>
            ))}

            {anySelectedMarkedDown && (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkClearMarkdown()}
                className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1 disabled:opacity-50 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Clear md
              </button>
            )}

            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => openReducedTags(selectedIds)}
              className="h-9 px-3.5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Print tags
            </button>

            {caps.isPrivileged && (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkDraftReorder()}
                className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-800 dark:text-neutral-100 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
              >
                <ShoppingBag className="w-3.5 h-3.5 text-[#0e6f4e] dark:text-[#2bb584]" />
                Draft reorder
              </button>
            )}
          </div>
        </div>
      )}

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
          {/* Phone card list with multi-select checkbox */}
          <div className="md:hidden space-y-2.5">
            {filtered.map((p) => {
              const days = daysLeftFromExpiry(p.expiry_date);
              const tier = expiryTier(days);
              const checked = selectedSet.has(p.id);
              return (
                <div
                  key={p.id}
                  className={`rounded-xl border bg-white dark:bg-[#151b19] p-3 flex items-start gap-2 transition-colors ${
                    checked
                      ? 'border-[#0e6f4e]/60 dark:border-[#2bb584]/60 bg-[#e7f3ee]/30 dark:bg-[#132b23]/40'
                      : 'border-neutral-200 dark:border-neutral-800'
                  }`}
                >
                  <button
                    type="button"
                    aria-label={checked ? `Deselect ${p.name}` : `Select ${p.name}`}
                    onClick={() => toggleOne(p.id)}
                    className="min-h-[40px] min-w-[36px] flex items-center justify-center text-neutral-500 dark:text-neutral-400 shrink-0 -ml-1"
                  >
                    {checked ? (
                      <CheckSquare className="w-5 h-5 text-[#0e6f4e] dark:text-[#2bb584]" />
                    ) : (
                      <Square className="w-5 h-5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openProduct(p.id, 'view')}
                    className="flex-1 min-w-0 text-left flex items-start gap-3"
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
                        {p.marked_down ? ' · Marked down' : ''}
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
                </div>
              );
            })}
          </div>

          {/* Wide screen compact table */}
          <div className="hidden md:block rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] overflow-x-auto">
            <table className="w-full text-sm border-collapse min-w-[860px]">
              <thead>
                <tr className="border-b border-neutral-200 dark:border-neutral-800 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400">
                  <th className="py-3 pl-4 pr-2 w-10">
                    <button
                      type="button"
                      onClick={toggleAllVisible}
                      aria-label={allVisibleSelected ? 'Deselect all visible products' : 'Select all visible products'}
                      className="flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
                    >
                      {allVisibleSelected ? (
                        <CheckSquare className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  </th>
                  <th className="py-3 px-2">Product</th>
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
                  const checked = selectedSet.has(p.id);
                  return (
                    <tr
                      key={p.id}
                      onClick={() => openProduct(p.id, 'view')}
                      className={`cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#e7f3ee]/40 dark:bg-[#132b23]/40'
                          : 'hover:bg-neutral-50/80 dark:hover:bg-neutral-800/40'
                      }`}
                    >
                      <td
                        className="py-2.5 pl-4 pr-2"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleOne(p.id);
                        }}
                      >
                        <button
                          type="button"
                          aria-label={checked ? `Deselect ${p.name}` : `Select ${p.name}`}
                          className="flex items-center justify-center text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
                        >
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584]" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                      <td className="py-2.5 px-2">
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

      {/* Mobile sticky quick-scan bar positioned right above AppShell 56px bottom nav */}
      <div
        role="region"
        aria-label="Quick stock actions"
        className="md:hidden fixed bottom-14 inset-x-0 z-30 h-11 px-3 bg-white/95 dark:bg-[#121816]/95 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-800 grid grid-cols-3 gap-2 items-center"
      >
        <button
          type="button"
          onClick={() => openScanner('lookup')}
          className="h-8 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <ScanBarcode className="w-3.5 h-3.5 shrink-0" />
          Scan
        </button>
        <button
          type="button"
          onClick={() => openScanner('receive')}
          className="h-8 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-neutral-800 dark:text-neutral-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <Truck className="w-3.5 h-3.5 shrink-0 text-[#0e6f4e] dark:text-[#2bb584]" />
          Receive
        </button>
        <button
          type="button"
          onClick={() => openAddWithPrefill(null)}
          className="h-8 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-neutral-800 dark:text-neutral-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5 shrink-0" />
          Add
        </button>
      </div>
    </div>
  );
}
