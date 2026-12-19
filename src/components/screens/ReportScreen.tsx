import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  daysLeftFromExpiry,
  exportCSV,
  formatRelativeTime,
  formatZAR,
} from '../../lib/utils';
import { EmptyState, ErrorState, LoadingSkeleton } from '../ui/StatePanel';

const CHART_PALETTE_LIGHT = ['#0e6f4e', '#2563eb', '#d97706', '#dc2626', '#7c3aed'];
const CHART_PALETTE_DARK = ['#2bb584', '#60a5fa', '#fbbf24', '#f87171', '#a78bfa'];

export function ReportScreen() {
  const {
    dataStatus,
    dataError,
    reloadAllData,
    products,
    wasteEvents,
    productEvents,
    notify,
  } = useApp();

  const [period, setPeriod] = useState<7 | 30 | 90>(30);
  const isDark =
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
  const palette = isDark ? CHART_PALETTE_DARK : CHART_PALETTE_LIGHT;

  const axisColor = isDark ? '#8fa09a' : '#54605b';
  const gridColor = isDark ? '#242e2b' : '#e3e6e2';
  const tooltipStyle = {
    backgroundColor: isDark ? '#151b19' : '#ffffff',
    borderColor: isDark ? '#242e2b' : '#e3e6e2',
    borderRadius: 10,
    fontSize: 12,
    color: isDark ? '#eff3f1' : '#141917',
  };

  const metrics = useMemo(() => {
    const cutoff = Date.now() - period * 86400000;
    const periodWaste = wasteEvents.filter((w) => new Date(w.when).getTime() >= cutoff);
    const periodMarkdowns = productEvents.filter(
      (e) => e.type === 'markdown' && new Date(e.when).getTime() >= cutoff
    );

    const stockValue = products.reduce((sum, p) => {
      const unit = p.marked_down && p.markdown_price !== undefined ? p.markdown_price : p.price;
      return sum + p.quantity * unit;
    }, 0);
    const markdownSavings = periodMarkdowns.reduce((sum, e) => sum + e.value, 0);
    const wasteValue = periodWaste.reduce((sum, w) => sum + w.value, 0);
    const itemsBinned = periodWaste.reduce((sum, w) => sum + w.qty, 0);
    const expiriesThisWeek = products
      .filter((p) => p.quantity > 0 && daysLeftFromExpiry(p.expiry_date) <= 7)
      .reduce((sum, p) => sum + p.quantity, 0);

    const slowestSellers = [...products]
      .filter((p) => p.quantity > 0)
      .sort((a, b) => (a.sold_7d ?? 0) - (b.sold_7d ?? 0))
      .slice(0, 6)
      .map((p) => ({
        name: p.name.length > 20 ? `${p.name.slice(0, 20)}…` : p.name,
        sold: p.sold_7d ?? 0,
      }));

    // Stock value by category
    const catMap = new Map<string, number>();
    products.forEach((p) => {
      const k = p.category || 'Other';
      const val = p.quantity * p.price;
      catMap.set(k, (catMap.get(k) || 0) + val);
    });
    const byCategory = Array.from(catMap.entries())
      .map(([name, value]) => ({ name, value: Number(value.toFixed(2)) }))
      .sort((a, b) => b.value - a.value);

    // Bins over time (grouped by short date)
    const binMap = new Map<string, number>();
    periodWaste.forEach((w) => {
      const d = new Date(w.when).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
      binMap.set(d, (binMap.get(d) || 0) + w.qty);
    });
    const binsOverTime = Array.from(binMap.entries()).map(([date, qty]) => ({ date, qty }));

    // Expiry forecast by week (4 weeks)
    const weeks = [0, 1, 2, 3].map((w) => {
      const minD = w === 0 ? -999 : w * 7 + 1;
      const maxD = (w + 1) * 7;
      const units = products
        .filter((p) => {
          const d = daysLeftFromExpiry(p.expiry_date);
          return p.quantity > 0 && d >= minD && d <= maxD;
        })
        .reduce((sum, p) => sum + p.quantity, 0);
      return { week: w === 0 ? 'Week 1' : `Week ${w + 1}`, units };
    });

    return {
      stockValue,
      markdownSavings,
      wasteValue,
      itemsBinned,
      expiriesThisWeek,
      slowestSellersCount: products.filter((p) => p.quantity > 0 && (p.sold_7d ?? 0) <= 5).length,
      byCategory,
      binsOverTime,
      weeks,
      slowestSellers,
      periodWaste,
    };
  }, [period, productEvents, products, wasteEvents]);

  function handleExport() {
    exportCSV(
      `sediba-spar-report-${period}d.csv`,
      ['Date', 'Product', 'Qty binned', 'Reason', 'Value (ZAR)', 'Logged by'],
      metrics.periodWaste.map((w) => [
        w.when.slice(0, 10),
        w.product_name,
        w.qty,
        w.reason,
        w.value.toFixed(2),
        w.who,
      ])
    );
    notify(`Exported ${period}-day waste & report CSV.`, 'success');
  }

  if (dataStatus === 'loading') return <LoadingSkeleton rows={6} />;
  if (dataStatus === 'error') {
    return <ErrorState message={dataError || 'Could not load report data.'} onRetry={reloadAllData} />;
  }

  const useCategoryBarChart = metrics.byCategory.length > 5;

  return (
    <div className="space-y-6 animate-merchant-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Owner performance numbers · last {period} days
          </p>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 mt-1">
            Report
          </h1>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="inline-flex p-1 rounded-lg bg-neutral-200/70 dark:bg-neutral-900">
            {([7, 30, 90] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setPeriod(d)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  period === d
                    ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-xs'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                }`}
              >
                {d}d
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleExport}
            className="h-10 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            Export
          </button>
        </div>
      </div>

      {/* 6 KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-3 gap-3 lg:gap-4">
        {[
          { label: 'Stock value', value: formatZAR(metrics.stockValue) },
          { label: 'Markdown savings', value: formatZAR(metrics.markdownSavings) },
          { label: 'Waste value', value: formatZAR(metrics.wasteValue), warn: metrics.wasteValue > 0 },
          { label: 'Items binned', value: `${metrics.itemsBinned}` },
          { label: 'Slowest sellers', value: `${metrics.slowestSellersCount} lines` },
          { label: 'Expiries this week', value: `${metrics.expiriesThisWeek} units` },
        ].map((k) => (
          <div
            key={k.label}
            className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-4"
          >
            <p className="text-xs text-neutral-500 dark:text-neutral-400">{k.label}</p>
            <p
              className={`text-xl lg:text-2xl font-bold font-mono tabular-nums mt-2 ${
                k.warn ? 'text-red-600 dark:text-red-400' : 'text-neutral-900 dark:text-neutral-100'
              }`}
            >
              {k.value}
            </p>
          </div>
        ))}
      </section>

      {products.length === 0 ? (
        <EmptyState
          title="No stock data to report yet"
          description="Add stock lines or load sample data on the Today screen to populate owner charts."
        />
      ) : (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Chart 1: Stock value by category (bar when > 5 slices per spec rule) */}
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-5">
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-1">
              Stock value by category
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-4">
              {useCategoryBarChart
                ? `${metrics.byCategory.length} categories — shown as a bar chart`
                : 'Share of current retail value'}
            </p>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                {useCategoryBarChart ? (
                  <BarChart data={metrics.byCategory} margin={{ top: 4, right: 8, left: -12, bottom: 20 }}>
                    <XAxis dataKey="name" tick={{ fill: axisColor, fontSize: 10 }} angle={-18} textAnchor="end" axisLine={{ stroke: gridColor }} tickLine={false} />
                    <YAxis tick={{ fill: axisColor, fontSize: 10 }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => [formatZAR(Number(v)), 'Value']} />
                    <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                      {metrics.byCategory.map((e, idx) => (
                        <Cell key={e.name} fill={palette[idx % palette.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                ) : (
                  <PieChart>
                    <Pie
                      data={metrics.byCategory}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={52}
                      outerRadius={82}
                      paddingAngle={2}
                    >
                      {metrics.byCategory.map((e, idx) => (
                        <Cell key={e.name} fill={palette[idx % palette.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => [formatZAR(Number(v)), 'Value']} />
                  </PieChart>
                )}
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 2: Bins over time */}
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-5">
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-1">
              Bins over time
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-4">
              Units logged as waste ({period}d)
            </p>
            {metrics.binsOverTime.length === 0 ? (
              <div className="h-56 flex items-center justify-center text-xs text-neutral-500">
                No bins recorded in this period.
              </div>
            ) : (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={metrics.binsOverTime} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
                    <XAxis dataKey="date" tick={{ fill: axisColor, fontSize: 11 }} axisLine={{ stroke: gridColor }} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => [`${Number(v)} units`, 'Binned']} />
                    <Bar dataKey="qty" fill={isDark ? '#f87171' : '#c81e1e'} radius={[5, 5, 0, 0]} maxBarSize={36} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Chart 3: Expiry forecast by week */}
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-5">
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-1">
              Expiry forecast by week
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-4">
              Next 4 weeks of stocked units
            </p>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.weeks} margin={{ top: 4, right: 8, left: -24, bottom: 0 }}>
                  <XAxis dataKey="week" tick={{ fill: axisColor, fontSize: 11 }} axisLine={{ stroke: gridColor }} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => [`${Number(v)} units`, 'Expiring']} />
                  <Bar dataKey="units" radius={[5, 5, 0, 0]} maxBarSize={42}>
                    {metrics.weeks.map((w, idx) => (
                      <Cell
                        key={w.week}
                        fill={
                          idx === 0
                            ? isDark ? '#fb923c' : '#c2410c'
                            : isDark ? '#2bb584' : '#0e6f4e'
                        }
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 4: Slowest sellers */}
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-5">
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-1">
              Slowest sellers
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-4">
              Units sold in last 7 days
            </p>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={metrics.slowestSellers} layout="vertical" margin={{ top: 4, right: 16, left: 10, bottom: 0 }}>
                  <XAxis type="number" allowDecimals={false} tick={{ fill: axisColor, fontSize: 11 }} axisLine={{ stroke: gridColor }} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={120} tick={{ fill: axisColor, fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v: unknown) => [`${Number(v)} sold`, '7d sales']} />
                  <Bar dataKey="sold" fill={isDark ? '#60a5fa' : '#2563eb'} radius={[0, 4, 4, 0]} maxBarSize={20} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </section>
      )}

      {/* Waste list with reasons */}
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
          <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            Waste log ({metrics.periodWaste.length})
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
            Every binned item with recorded reason and value
          </p>
        </div>

        {metrics.periodWaste.length === 0 ? (
          <p className="p-8 text-center text-sm text-neutral-500">
            No waste events logged in the past {period} days.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse min-w-[560px]">
              <thead>
                <tr className="border-b border-neutral-100 dark:border-neutral-800 text-left text-xs text-neutral-500 dark:text-neutral-400">
                  <th className="py-2.5 px-5 font-medium">Product</th>
                  <th className="py-2.5 px-3 font-medium">Reason</th>
                  <th className="py-2.5 px-3 font-medium text-right">Qty</th>
                  <th className="py-2.5 px-3 font-medium text-right">Value</th>
                  <th className="py-2.5 px-5 font-medium text-right">Logged</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
                {metrics.periodWaste.map((w) => (
                  <tr key={w.id}>
                    <td className="py-3 px-5 font-medium text-neutral-900 dark:text-neutral-100">
                      {w.product_name}
                    </td>
                    <td className="py-3 px-3 text-xs capitalize text-neutral-600 dark:text-neutral-300">
                      {w.reason}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-neutral-900 dark:text-neutral-100">
                      {w.qty}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-red-600 dark:text-red-400">
                      {formatZAR(w.value)}
                    </td>
                    <td className="py-3 px-5 text-right text-xs text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                      {w.who} · {formatRelativeTime(w.when)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
