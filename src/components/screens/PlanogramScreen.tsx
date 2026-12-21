import { useMemo, useState } from 'react';
import { ArrowLeft, GripVertical, LayoutGrid, Map as MapIcon, Plus, Search, Trash2, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { daysLeftFromExpiry, expiryTier, formatDaysLeft } from '../../lib/utils';
import type { FridgeDefinition, Product } from '../../types';
import { StoreFloorPlan } from '../planogram/StoreFloorPlan';
import { ProductVisual } from '../ui/ProductVisual';
import { EmptyState, ErrorState, LoadingSkeleton } from '../ui/StatePanel';

export function PlanogramScreen() {
  const {
    dataStatus,
    dataError,
    reloadAllData,
    products,
    fridges,
    assignPlanogramCell,
    removePlanogramCell,
    openProduct,
    navigate,
  } = useApp();

  const [selectedFridgeId, setSelectedFridgeId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'floor' | 'cards'>('floor');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [pickerCell, setPickerCell] = useState<{ row: string; col: string } | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerScope, setPickerScope] = useState<'unplaced' | 'all'>('unplaced');

  const selectedFridge: FridgeDefinition | null = useMemo(
    () => fridges.find((f) => f.id === selectedFridgeId) || null,
    [fridges, selectedFridgeId]
  );

  const unplacedProducts = useMemo(
    () => products.filter((p) => !p.planogram_fridge),
    [products]
  );

  const pickerProducts = useMemo(() => {
    const base = pickerScope === 'unplaced' ? unplacedProducts : products;
    const q = pickerQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.supplier.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q)
    );
  }, [pickerQuery, pickerScope, products, unplacedProducts]);

  if (dataStatus === 'loading') return <LoadingSkeleton rows={4} />;
  if (dataStatus === 'error') {
    return <ErrorState message={dataError || 'Could not load planogram.'} onRetry={reloadAllData} />;
  }

  function productAt(fridgeId: string, row: string, col: string): Product | undefined {
    return products.find(
      (p) =>
        p.planogram_fridge === fridgeId &&
        p.planogram_row === row &&
        p.planogram_col === col
    );
  }

  async function handleDropOnCell(row: string, col: string) {
    if (!selectedFridge || !draggingId) return;
    await assignPlanogramCell(draggingId, selectedFridge.id, row, col);
    setDraggingId(null);
  }

  if (selectedFridge) {
    return (
      <div className="space-y-5 animate-merchant-in">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <button
              type="button"
              onClick={() => setSelectedFridgeId(null)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 mb-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              All fridges
            </button>
            <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
              {selectedFridge.name}
            </h1>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              {selectedFridge.zone} · {selectedFridge.temperature} · Drag a product into any cell or tap an empty slot
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('add')}
            className="h-10 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add product
          </button>
        </div>

        {/* Size x Type interactive grid */}
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] overflow-x-auto">
          <table className="w-full border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#0d1110]/70">
                <th className="py-3 px-4 text-left text-xs font-medium text-neutral-500 dark:text-neutral-400 w-24">
                  Size
                </th>
                {selectedFridge.types.map((col) => (
                  <th
                    key={col}
                    className="py-3 px-3 text-left text-xs font-semibold text-neutral-700 dark:text-neutral-300"
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {selectedFridge.sizes.map((row) => (
                <tr key={row}>
                  <td className="py-3 px-4 font-mono text-xs font-semibold text-neutral-600 dark:text-neutral-400 align-top bg-neutral-50/40 dark:bg-[#0d1110]/40 whitespace-nowrap">
                    {row}
                  </td>
                  {selectedFridge.types.map((col) => {
                    const item = productAt(selectedFridge.id, row, col);
                    const days = item ? daysLeftFromExpiry(item.expiry_date) : 999;
                    const tier = expiryTier(days);
                    return (
                      <td
                        key={`${row}-${col}`}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => void handleDropOnCell(row, col)}
                        className="p-2 align-top border-l border-neutral-100 dark:border-neutral-800/80 min-w-[140px]"
                      >
                        {item ? (
                          <div
                            draggable
                            onDragStart={() => setDraggingId(item.id)}
                            onDragEnd={() => setDraggingId(null)}
                            className={`rounded-lg border p-2.5 h-full min-h-[82px] flex flex-col justify-between gap-2 cursor-grab active:cursor-grabbing transition-colors ${
                              tier === 'urgent'
                                ? 'border-red-300 dark:border-red-800/80 bg-red-50/60 dark:bg-red-950/30'
                                : tier === 'warning'
                                  ? 'border-orange-300 dark:border-orange-800/70 bg-orange-50/60 dark:bg-orange-950/25'
                                  : 'border-neutral-200 dark:border-neutral-700 bg-neutral-50/70 dark:bg-[#0d1110]/70'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => openProduct(item.id, 'view')}
                              className="text-left min-w-0"
                            >
                              <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 leading-snug line-clamp-2">
                                {item.name}
                              </div>
                            </button>
                            <div className="flex items-center justify-between gap-1 text-[11px] font-mono tabular-nums">
                              <span
                                className={
                                  tier === 'urgent'
                                    ? 'text-red-700 dark:text-red-400 font-semibold'
                                    : tier === 'warning'
                                      ? 'text-orange-700 dark:text-orange-400 font-semibold'
                                      : 'text-neutral-600 dark:text-neutral-400'
                                }
                              >
                                {item.quantity}u · {formatDaysLeft(days)}
                              </span>
                              <button
                                type="button"
                                onClick={() => void removePlanogramCell(item.id)}
                                aria-label={`Remove ${item.name} from slot`}
                                className="text-neutral-400 hover:text-red-600 dark:hover:text-red-400 p-0.5"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setPickerQuery('');
                              setPickerScope(unplacedProducts.length > 0 ? 'unplaced' : 'all');
                              setPickerCell({ row, col });
                            }}
                            className="w-full min-h-[82px] rounded-lg border border-dashed border-neutral-200 dark:border-neutral-700/80 hover:border-[#0e6f4e] dark:hover:border-[#2bb584] hover:bg-[#e7f3ee]/40 dark:hover:bg-[#132b23]/40 flex flex-col items-center justify-center text-xs text-neutral-400 dark:text-neutral-500 transition-colors"
                          >
                            <span>Empty</span>
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Unplaced products tray for drag-and-drop */}
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Unplaced stock ({unplacedProducts.length})
          </h2>
          {unplacedProducts.length === 0 ? (
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              Every product line is assigned to a fridge slot.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {unplacedProducts.map((p) => (
                <div
                  key={p.id}
                  draggable
                  onDragStart={() => setDraggingId(p.id)}
                  onDragEnd={() => setDraggingId(null)}
                  className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-3 flex items-center gap-3 cursor-grab active:cursor-grabbing"
                >
                  <GripVertical className="w-4 h-4 text-neutral-400 shrink-0" />
                  <ProductVisual name={p.name} category={p.category} photoUrl={p.photo_url} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                      {p.name}
                    </div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono tabular-nums">
                      {p.size || 'Unit'} · {p.quantity} units
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Searchable product picker modal */}
        {pickerCell && (
          <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
            <div className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#151b19] border border-neutral-200 dark:border-neutral-800 max-h-[80vh] flex flex-col overflow-hidden animate-merchant-in">
              <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                    Place product in {pickerCell.row} × {pickerCell.col}
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    Search by name, barcode, or supplier
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="Close slot picker"
                  onClick={() => setPickerCell(null)}
                  className="p-2 text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="px-4 py-3 border-b border-neutral-100 dark:border-neutral-800 space-y-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    autoFocus
                    value={pickerQuery}
                    onChange={(e) => setPickerQuery(e.target.value)}
                    placeholder="Search products..."
                    aria-label="Search products for slot"
                    className="w-full h-10 pl-9 pr-3 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm"
                  />
                </div>
                <div className="inline-flex p-0.5 rounded-lg bg-neutral-100 dark:bg-neutral-900 w-full">
                  <button
                    type="button"
                    onClick={() => setPickerScope('unplaced')}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors tabular-nums ${
                      pickerScope === 'unplaced'
                        ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-2xs'
                        : 'text-neutral-600 dark:text-neutral-400'
                    }`}
                  >
                    Unplaced ({unplacedProducts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerScope('all')}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors tabular-nums ${
                      pickerScope === 'all'
                        ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-2xs'
                        : 'text-neutral-600 dark:text-neutral-400'
                    }`}
                  >
                    All stock ({products.length})
                  </button>
                </div>
              </div>

              <div className="overflow-y-auto divide-y divide-neutral-100 dark:divide-neutral-800 p-2">
                {pickerProducts.length === 0 ? (
                  <p className="p-4 text-sm text-center text-neutral-500 dark:text-neutral-400">
                    {pickerScope === 'unplaced' && !pickerQuery
                      ? 'All products are already placed. Switch to All stock to move an item.'
                      : 'No products match that search.'}
                  </p>
                ) : (
                  pickerProducts.map((p) => {
                    const currentFridgeName = p.planogram_fridge
                      ? fridges.find((f) => f.id === p.planogram_fridge)?.name || p.planogram_fridge
                      : '';
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          void assignPlanogramCell(p.id, selectedFridge.id, pickerCell.row, pickerCell.col);
                          setPickerCell(null);
                        }}
                        className="w-full flex items-center gap-3 p-3 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800 text-left"
                      >
                        <ProductVisual name={p.name} category={p.category} photoUrl={p.photo_url} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                            {p.name}
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 font-mono tabular-nums truncate">
                            {p.size || 'Unit'} · {p.quantity} units
                            {currentFridgeName ? ` · in ${currentFridgeName}` : ''}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5 animate-merchant-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {viewMode === 'floor'
              ? 'Select a fixture bay on the floor map to inspect expiring stock or open its shelf grid'
              : 'Tap any fridge card to inspect and edit its size × type shelf grid'}
          </p>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 mt-1">
            Planogram
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="inline-flex p-1 rounded-lg bg-neutral-200/70 dark:bg-neutral-900">
            <button
              type="button"
              onClick={() => setViewMode('floor')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                viewMode === 'floor'
                  ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              Floor plan
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                viewMode === 'cards'
                  ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              Fridge cards
            </button>
          </div>
          <button
            type="button"
            onClick={() => navigate('add')}
            className="h-10 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Add product
          </button>
        </div>
      </div>

      {products.length === 0 ? (
        <EmptyState
          title="No shelf stock to place yet"
          description="Add products first — empty slots stay empty until you place real stock."
          actionLabel="Add first product"
          onAction={() => navigate('add')}
        />
      ) : viewMode === 'floor' ? (
        <StoreFloorPlan
          products={products}
          fridges={fridges}
          onOpenFridgeGrid={(fridgeId) => setSelectedFridgeId(fridgeId)}
          onOpenProduct={(productId) => openProduct(productId, 'view')}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {fridges.map((fridge) => {
            const totalSlots = fridge.sizes.length * fridge.types.length;
            const placed = products.filter((p) => p.planogram_fridge === fridge.id);
            const urgentCount = placed.filter(
              (p) => p.quantity > 0 && daysLeftFromExpiry(p.expiry_date) <= 2
            ).length;

            return (
              <button
                key={fridge.id}
                type="button"
                onClick={() => setSelectedFridgeId(fridge.id)}
                className="text-left rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-5 hover:border-[#0e6f4e]/50 dark:hover:border-[#2bb584]/50 transition-colors"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                      {fridge.name}
                    </h2>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                      {fridge.zone} · {fridge.temperature}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-neutral-600 dark:text-neutral-400 tabular-nums whitespace-nowrap">
                    {placed.length}/{totalSlots} filled
                  </span>
                </div>

                {/* Mini preview with sizes down the side */}
                <div className="mt-4 space-y-1.5">
                  {fridge.sizes.map((size) => (
                    <div key={size} className="flex items-center gap-2">
                      <span className="w-11 text-[10px] font-mono text-neutral-400 shrink-0 tabular-nums">
                        {size}
                      </span>
                      <div
                        className="flex-1 grid gap-1.5"
                        style={{ gridTemplateColumns: `repeat(${fridge.types.length}, minmax(0, 1fr))` }}
                      >
                        {fridge.types.map((col) => {
                          const occ = productAt(fridge.id, size, col);
                          const d = occ ? daysLeftFromExpiry(occ.expiry_date) : 999;
                          const tier = expiryTier(d);
                          return (
                            <div
                              key={col}
                              className={`h-4 rounded-sm ${
                                !occ
                                  ? 'border border-dashed border-neutral-200 dark:border-neutral-700'
                                  : tier === 'urgent'
                                    ? 'bg-red-500/80 dark:bg-red-400/80'
                                    : tier === 'warning'
                                      ? 'bg-orange-400/85 dark:bg-orange-400/80'
                                      : 'bg-[#0e6f4e]/75 dark:bg-[#2bb584]/75'
                              }`}
                              title={occ ? `${occ.name} (${formatDaysLeft(d)})` : `Empty: ${size} × ${col}`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-4 pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400 tabular-nums">
                  <span>{fridge.types.join(' · ')}</span>
                  {urgentCount > 0 && (
                    <span className="text-red-600 dark:text-red-400 font-medium">
                      {urgentCount} urgent
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
