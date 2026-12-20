import { useMemo, useState } from 'react';
import {
  ArrowRight,
  MapPin,
  Package,
  Thermometer,
} from 'lucide-react';
import {
  daysLeftFromExpiry,
  expiryTier,
  formatDaysLeft,
  formatShortDate,
  formatZAR,
} from '../../lib/utils';
import type { FridgeDefinition, Product } from '../../types';
import { ProductVisual } from '../ui/ProductVisual';

type FloorFilter = 'all' | 'warning' | 'urgent';

interface StoreFloorPlanProps {
  products: Product[];
  fridges: FridgeDefinition[];
  onOpenFridgeGrid: (fridgeId: string) => void;
  onOpenProduct: (productId: string) => void;
}

interface BayStats {
  fridge: FridgeDefinition;
  totalSlots: number;
  placed: Product[];
  urgent: Product[];
  warning: Product[];
  healthy: Product[];
  valueAtRisk: number;
  fillPct: number;
}

function slotColorClass(
  occ: Product | undefined,
  floorFilter: FloorFilter
): string {
  if (!occ) {
    return 'border border-dashed border-neutral-300/80 dark:border-neutral-700/80 bg-transparent';
  }
  const tier = expiryTier(daysLeftFromExpiry(occ.expiry_date));
  if (floorFilter === 'urgent' && tier !== 'urgent') {
    return 'bg-neutral-200/70 dark:bg-neutral-800/70 opacity-45';
  }
  if (floorFilter === 'warning' && tier === 'normal') {
    return 'bg-neutral-200/70 dark:bg-neutral-800/70 opacity-45';
  }
  if (tier === 'urgent') {
    return 'bg-red-500 dark:bg-red-500/90 shadow-[0_0_0_1px_rgba(220,38,38,0.25)]';
  }
  if (tier === 'warning') {
    return 'bg-orange-400 dark:bg-orange-400/90';
  }
  return 'bg-[#0e6f4e]/75 dark:bg-[#2bb584]/75';
}

export function StoreFloorPlan({
  products,
  fridges,
  onOpenFridgeGrid,
  onOpenProduct,
}: StoreFloorPlanProps) {
  const [floorFilter, setFloorFilter] = useState<FloorFilter>('all');
  const [selectedId, setSelectedId] = useState<string>(fridges[0]?.id || 'dairy-chiller');

  const bayStatsById = useMemo(() => {
    const map = new Map<string, BayStats>();
    for (const fridge of fridges) {
      const placed = products
        .filter((p) => p.planogram_fridge === fridge.id)
        .sort((a, b) => daysLeftFromExpiry(a.expiry_date) - daysLeftFromExpiry(b.expiry_date));
      const urgent = placed.filter(
        (p) => p.quantity > 0 && expiryTier(daysLeftFromExpiry(p.expiry_date)) === 'urgent'
      );
      const warning = placed.filter(
        (p) => p.quantity > 0 && expiryTier(daysLeftFromExpiry(p.expiry_date)) === 'warning'
      );
      const healthy = placed.filter(
        (p) => p.quantity > 0 && expiryTier(daysLeftFromExpiry(p.expiry_date)) === 'normal'
      );
      const valueAtRisk = [...urgent, ...warning].reduce((sum, p) => {
        const unit = p.marked_down && p.markdown_price !== undefined ? p.markdown_price : p.price;
        return sum + p.quantity * unit;
      }, 0);
      const totalSlots = fridge.sizes.length * fridge.types.length;
      map.set(fridge.id, {
        fridge,
        totalSlots,
        placed,
        urgent,
        warning,
        healthy,
        valueAtRisk,
        fillPct: totalSlots > 0 ? Math.round((placed.length / totalSlots) * 100) : 0,
      });
    }
    return map;
  }, [fridges, products]);

  const unplaced = useMemo(
    () => products.filter((p) => !p.planogram_fridge),
    [products]
  );

  const storeTotals = useMemo(() => {
    let urgent = 0;
    let warning = 0;
    let healthy = 0;
    bayStatsById.forEach((s) => {
      urgent += s.urgent.length;
      warning += s.warning.length;
      healthy += s.healthy.length;
    });
    return { urgent, warning, healthy };
  }, [bayStatsById]);

  const activeStats = bayStatsById.get(selectedId) || bayStatsById.get(fridges[0]?.id || '');

  function renderBayCard(fridgeId: string, orientation: 'horizontal' | 'vertical') {
    const stats = bayStatsById.get(fridgeId);
    if (!stats) return null;
    const { fridge, placed, totalSlots, urgent, warning, valueAtRisk } = stats;
    const isSelected = selectedId === fridge.id;
    const hasUrgent = urgent.length > 0;
    const hasWarning = warning.length > 0;
    const dimmed =
      (floorFilter === 'urgent' && !hasUrgent) ||
      (floorFilter === 'warning' && !hasUrgent && !hasWarning);

    const productAt = (row: string, col: string) =>
      placed.find((p) => p.planogram_row === row && p.planogram_col === col);

    const borderClass = isSelected
      ? 'border-[#0e6f4e] dark:border-[#2bb584] ring-2 ring-[#0e6f4e]/20 dark:ring-[#2bb584]/25'
      : hasUrgent && floorFilter !== 'all'
        ? 'border-red-400 dark:border-red-700'
        : hasUrgent
          ? 'border-red-300/90 dark:border-red-900/70 hover:border-red-400'
          : hasWarning && floorFilter === 'warning'
            ? 'border-orange-300 dark:border-orange-700'
            : 'border-neutral-200 dark:border-neutral-700 hover:border-[#0e6f4e]/60 dark:hover:border-[#2bb584]/60';

    return (
      <button
        type="button"
        onClick={() => setSelectedId(fridge.id)}
        className={`w-full h-full text-left rounded-xl border bg-white dark:bg-[#151b19] p-3.5 transition-all flex flex-col justify-between gap-2.5 ${borderClass} ${
          dimmed ? 'opacity-50' : ''
        }`}
      >
        <div className="space-y-1">
          <div className="flex items-start justify-between gap-2">
            <span className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 leading-snug">
              {fridge.name}
            </span>
            <span className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 tabular-nums shrink-0">
              {placed.length}/{totalSlots}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
            <span className="inline-flex items-center gap-1">
              <Thermometer className="w-3 h-3" />
              {fridge.temperature}
            </span>
            <span>{fridge.zone}</span>
          </div>
        </div>

        {/* Miniature shelf heat-map grid */}
        <div className={orientation === 'vertical' ? 'space-y-1' : 'space-y-1'}>
          {fridge.sizes.map((row) => (
            <div
              key={row}
              className="grid gap-1"
              style={{ gridTemplateColumns: `repeat(${fridge.types.length}, minmax(0, 1fr))` }}
            >
              {fridge.types.map((col) => {
                const occ = productAt(row, col);
                return (
                  <span
                    key={col}
                    title={
                      occ
                        ? `${occ.name} (${formatDaysLeft(daysLeftFromExpiry(occ.expiry_date))})`
                        : `Empty: ${row} × ${col}`
                    }
                    className={`h-3 rounded-[3px] transition-opacity ${slotColorClass(occ, floorFilter)}`}
                  />
                );
              })}
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums pt-1 border-t border-neutral-100 dark:border-neutral-800/80">
          {hasUrgent ? (
            <span className="font-semibold text-red-600 dark:text-red-400">
              {urgent.length} urgent
            </span>
          ) : hasWarning ? (
            <span className="font-semibold text-orange-600 dark:text-orange-400">
              {warning.length} watch
            </span>
          ) : (
            <span className="text-[#0e6f4e] dark:text-[#2bb584] font-medium">
              {placed.length === 0 ? 'Empty bay' : 'Healthy'}
            </span>
          )}
          {valueAtRisk > 0 && (
            <span className="font-mono text-neutral-500 dark:text-neutral-400">
              {formatZAR(valueAtRisk)} risk
            </span>
          )}
        </div>
      </button>
    );
  }

  return (
    <div className="space-y-4">
      {/* Filter & Legend bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-lg bg-neutral-200/70 dark:bg-neutral-900 self-start">
          {(
            [
              ['all', 'All stock'],
              ['warning', `Expiring ≤ 7d (${storeTotals.urgent + storeTotals.warning})`],
              ['urgent', `Urgent ≤ 2d (${storeTotals.urgent})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFloorFilter(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap tabular-nums ${
                floorFilter === id
                  ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-xs'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-neutral-600 dark:text-neutral-400 tabular-nums">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-red-500" />
            Urgent ≤ 2d ({storeTotals.urgent})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-orange-400" />
            Watch 3–7d ({storeTotals.warning})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-[#0e6f4e]/75 dark:bg-[#2bb584]/75" />
            Healthy ({storeTotals.healthy})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-[2px] border border-dashed border-neutral-400 dark:border-neutral-600" />
            Empty slot
          </span>
        </div>
      </div>

      {/* Main Blueprint + Side Bay Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
        {/* Interactive Store Floor Plan Blueprint */}
        <div className="xl:col-span-2 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-100/70 dark:bg-[#0d1110] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3 h-3" />
              Back wall · Cold storage
            </span>
            <span>Top-down layout</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 min-h-[340px]">
            {/* Top-left / Back Wall: Dairy Chiller */}
            <div className="md:col-span-8">
              {renderBayCard('dairy-chiller', 'horizontal')}
            </div>

            {/* Top-right: Receiving / Cold Room utility block */}
            <div className="md:col-span-4 rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 bg-neutral-50/70 dark:bg-[#151b19]/40 p-3.5 flex flex-col justify-between text-xs text-neutral-500 dark:text-neutral-400">
              <span className="font-mono text-[10px] uppercase tracking-wider">
                Back of house
              </span>
              <div>
                <div className="font-medium text-neutral-700 dark:text-neutral-300">
                  Receiving &amp; Cold Room
                </div>
                <p className="text-[11px] mt-0.5 tabular-nums">
                  {unplaced.length} unplaced stock line{unplaced.length === 1 ? '' : 's'}
                </p>
              </div>
            </div>

            {/* Middle-left: Walkable Aisle 1 + Pantry dry shelf reference */}
            <div className="md:col-span-8 rounded-xl border border-neutral-200/70 dark:border-neutral-800/80 bg-white/40 dark:bg-[#151b19]/25 px-4 py-3 flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400">
              <div>
                <span className="font-mono text-[10px] uppercase tracking-wider block">
                  Customer walkway
                </span>
                <span className="text-neutral-700 dark:text-neutral-300 font-medium">
                  Aisle 1 · Chilled dairy &amp; dry goods cross-aisle
                </span>
              </div>
              <span className="text-[11px] font-mono hidden sm:inline">← →</span>
            </div>

            {/* Right column spanning middle-to-bottom: Meat & Poultry Cold Run */}
            <div className="md:col-span-4 md:row-span-2">
              {renderBayCard('meat-poultry', 'vertical')}
            </div>

            {/* Bottom-left: Cold Drinks Front Window */}
            <div className="md:col-span-4">
              {renderBayCard('cold-drinks', 'horizontal')}
            </div>

            {/* Bottom-center: Deli & Grab-and-Go Express Counter */}
            <div className="md:col-span-4">
              {renderBayCard('deli-grab', 'horizontal')}
            </div>
          </div>

          {/* Front entrance wall marker */}
          <div className="pt-2 border-t border-dashed border-neutral-300 dark:border-neutral-700 flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
            <span>Front window · Till points</span>
            <span className="px-2 py-0.5 rounded bg-white dark:bg-[#151b19] border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300">
              Store entrance
            </span>
          </div>
        </div>

        {/* Selected Bay Inspector */}
        {activeStats && (
          <aside className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                  {activeStats.fridge.name}
                </h2>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {activeStats.fridge.zone} · {activeStats.fridge.temperature}
                </p>
              </div>
              <span className="font-mono text-xs text-neutral-500 dark:text-neutral-400 tabular-nums shrink-0">
                {activeStats.fillPct}% full
              </span>
            </div>

            <dl className="grid grid-cols-3 gap-2 rounded-xl border border-neutral-100 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#0d1110]/70 p-3 text-xs tabular-nums">
              <div>
                <dt className="text-[11px] text-neutral-500 dark:text-neutral-400">Urgent</dt>
                <dd className="font-mono font-semibold text-red-600 dark:text-red-400 mt-0.5">
                  {activeStats.urgent.length}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-neutral-500 dark:text-neutral-400">Watch</dt>
                <dd className="font-mono font-semibold text-orange-600 dark:text-orange-400 mt-0.5">
                  {activeStats.warning.length}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-neutral-500 dark:text-neutral-400">At risk</dt>
                <dd className="font-mono font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">
                  {formatZAR(activeStats.valueAtRisk)}
                </dd>
              </div>
            </dl>

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                  Placed stock ({activeStats.placed.length})
                </span>
                <span className="text-[11px] text-neutral-400">Soonest expiry first</span>
              </div>

              {activeStats.placed.length === 0 ? (
                <div className="py-6 text-center space-y-1.5 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-xl">
                  <Package className="w-5 h-5 text-neutral-400 mx-auto" />
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    No products placed in this bay yet.
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-neutral-100 dark:divide-neutral-800/80 max-h-[260px] overflow-y-auto rounded-xl border border-neutral-200 dark:border-neutral-800">
                  {activeStats.placed.map((p) => {
                    const days = daysLeftFromExpiry(p.expiry_date);
                    const tier = expiryTier(days);
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => onOpenProduct(p.id)}
                          className="w-full px-3 py-2.5 flex items-center gap-2.5 hover:bg-neutral-50 dark:hover:bg-neutral-800/50 text-left transition-colors"
                        >
                          <ProductVisual
                            name={p.name}
                            category={p.category}
                            photoUrl={p.photo_url}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                              {p.name}
                            </div>
                            <div className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono tabular-nums truncate">
                              {p.planogram_row} × {p.planogram_col} · {p.quantity}u ·{' '}
                              {formatShortDate(p.expiry_date)}
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-mono font-semibold whitespace-nowrap shrink-0 tabular-nums ${
                              tier === 'urgent'
                                ? 'text-red-600 dark:text-red-400'
                                : tier === 'warning'
                                  ? 'text-orange-600 dark:text-orange-400'
                                  : 'text-[#0e6f4e] dark:text-[#2bb584]'
                            }`}
                          >
                            {formatDaysLeft(days)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <button
              type="button"
              onClick={() => onOpenFridgeGrid(activeStats.fridge.id)}
              className="w-full h-10 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors"
            >
              Open shelf grid
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </aside>
        )}
      </div>
    </div>
  );
}
