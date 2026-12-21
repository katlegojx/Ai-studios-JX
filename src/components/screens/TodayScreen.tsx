import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  CalendarPlus,
  CheckCircle2,
  ClipboardCheck,
  Mail,
  Printer,
  ScanBarcode,
  ShoppingCart,
  Sparkles,
  Trash2,
  Truck,
} from 'lucide-react';
import { HandoverEmailModal } from '../modals/HandoverEmailModal';
import { MorningBriefingModal } from '../modals/MorningBriefingModal';
import { ChillerTempLogCard } from '../today/ChillerTempLogCard';
import { OrderDraftsCard } from '../today/OrderDraftsCard';
import { ShiftChecklistCard } from '../today/ShiftChecklistCard';
import { useApp } from '../../contexts/AppContext';
import { STORE_NAME } from '../../lib/constants';
import { getRoleCapabilities } from '../../lib/rbac';
import {
  addDaysISO,
  daysLeftFromExpiry,
  formatDaysLeft,
  formatShortDate,
  formatZAR,
} from '../../lib/utils';
import { EmptyState, ErrorState, LoadingSkeleton } from '../ui/StatePanel';

interface TaskItem {
  id: string;
  kind: 'markdown' | 'bin' | 'reorder' | 'delivery';
  title: string;
  meta: string;
  actionLabel: string;
  onOpen: () => void;
}

export function TodayScreen() {
  const {
    dataStatus,
    dataError,
    reloadAllData,
    products,
    wasteEvents,
    deliveries,
    orderDrafts,
    store,
    openScanner,
    openReducedTags,
    openProduct,
    markDeliveryChecked,
    sendOrderDraft,
    navigate,
    seedSampleShopData,
    profile,
    openWorkspace,
  } = useApp();

  const [handoverOpen, setHandoverOpen] = useState(false);
  const [briefingOpen, setBriefingOpen] = useState(false);
  const caps = getRoleCapabilities(profile?.role);

  const isDark =
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark');

  const stats = useMemo(() => {
    let exp2 = 0;
    let exp7 = 0;
    let outOfStock = 0;
    products.forEach((p) => {
      if (p.quantity === 0) outOfStock += 1;
      if (p.quantity > 0) {
        const d = daysLeftFromExpiry(p.expiry_date);
        if (d <= 2) exp2 += p.quantity;
        if (d <= 7) exp7 += p.quantity;
      }
    });
    const weekAgo = Date.now() - 7 * 86400000;
    const wasteWeek = wasteEvents
      .filter((w) => new Date(w.when).getTime() >= weekAgo)
      .reduce((acc, w) => acc + w.value, 0);
    return { exp2, exp7, outOfStock, wasteWeek };
  }, [products, wasteEvents]);

  const chart14Days = useMemo(() => {
    const days = Array.from({ length: 14 }, (_, idx) => {
      const iso = addDaysISO(idx);
      const count = products
        .filter((p) => p.quantity > 0 && p.expiry_date === iso)
        .reduce((sum, p) => sum + p.quantity, 0);
      const tier = idx <= 2 ? 'urgent' : idx <= 7 ? 'warning' : 'normal';
      return {
        dayOffset: idx,
        iso,
        label: idx === 0 ? 'Today' : idx === 1 ? 'Tmrrw' : formatShortDate(iso).split(' ')[0],
        fullLabel: `${formatShortDate(iso)} (${idx === 0 ? 'today' : `in ${idx}d`})`,
        count,
        tier,
      };
    });
    const hasRisk = days.some((d) => d.count > 0);
    return { days, hasRisk };
  }, [products]);

  const tasks = useMemo<TaskItem[]>(() => {
    const list: TaskItem[] = [];

    // Bin overdue items
    products
      .filter((p) => p.quantity > 0 && daysLeftFromExpiry(p.expiry_date) < 0)
      .forEach((p) => {
        list.push({
          id: `bin-${p.id}`,
          kind: 'bin',
          title: `Bin overdue: ${p.name}`,
          meta: `${p.quantity} units · ${formatDaysLeft(daysLeftFromExpiry(p.expiry_date))}`,
          actionLabel: 'Open bin',
          onOpen: () => openProduct(p.id, 'view'),
        });
      });

    // Mark down items expiring in 0..2 days not yet marked down
    products
      .filter((p) => {
        const d = daysLeftFromExpiry(p.expiry_date);
        return p.quantity > 0 && d >= 0 && d <= 2 && !p.marked_down;
      })
      .sort((a, b) => daysLeftFromExpiry(a.expiry_date) - daysLeftFromExpiry(b.expiry_date))
      .slice(0, 5)
      .forEach((p) => {
        const d = daysLeftFromExpiry(p.expiry_date);
        list.push({
          id: `md-${p.id}`,
          kind: 'markdown',
          title: `Mark down ${p.name}`,
          meta: `${p.quantity} units · ${formatDaysLeft(d)} left · ${formatZAR(p.price)}`,
          actionLabel: 'Review',
          onOpen: () => openProduct(p.id, 'view'),
        });
      });

    // Reorder out-of-stock or draft orders
    orderDrafts
      .filter((o) => o.status === 'draft')
      .forEach((o) => {
        list.push({
          id: `ord-${o.id}`,
          kind: 'reorder',
          title: `Reorder draft: ${o.supplier}`,
          meta: `${o.lines.length} line(s) · ${formatShortDate(o.date)}`,
          actionLabel: 'Mark sent',
          onOpen: () => void sendOrderDraft(o.id),
        });
      });

    products
      .filter((p) => p.quantity === 0)
      .slice(0, 3)
      .forEach((p) => {
        list.push({
          id: `oos-${p.id}`,
          kind: 'reorder',
          title: `Restock ${p.name}`,
          meta: `Out of stock · ${p.supplier || 'No supplier'}`,
          actionLabel: 'Open stock',
          onOpen: () => openProduct(p.id, 'merge'),
        });
      });

    // Check pending deliveries
    deliveries
      .filter((d) => d.status === 'pending')
      .forEach((d) => {
        list.push({
          id: `del-${d.id}`,
          kind: 'delivery',
          title: `Receive delivery: ${d.supplier}`,
          meta: `${d.lines.length} line(s) scheduled ${formatShortDate(d.date)}`,
          actionLabel: 'Scan receive',
          onOpen: () => openScanner('receive', d.id),
        });
      });

    return list;
  }, [deliveries, openProduct, openScanner, orderDrafts, products, sendOrderDraft]);

  const expiring48h = useMemo(() => {
    return products.filter((p) => {
      const d = daysLeftFromExpiry(p.expiry_date);
      return p.quantity > 0 && d >= 0 && d <= 2;
    });
  }, [products]);

  const expiring48hUnits = useMemo(() => {
    return expiring48h.reduce((sum, p) => sum + p.quantity, 0);
  }, [expiring48h]);

  if (dataStatus === 'loading') {
    return <LoadingSkeleton rows={5} />;
  }

  if (dataStatus === 'error') {
    return <ErrorState message={dataError || 'Could not load today’s overview.'} onRetry={reloadAllData} />;
  }

  const todayDisplay = new Date().toLocaleDateString('en-ZA', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });

  return (
    <div className="space-y-6 animate-merchant-in">
      {/* Header Row — single primary CTA */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {STORE_NAME} · {todayDisplay}
          </p>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 mt-1">
            Today
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {products.length === 0 && caps.canSeedSampleData && (
            <button
              type="button"
              onClick={() => void seedSampleShopData()}
              className="h-10 px-4 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0"
            >
              Load sample data
            </button>
          )}
          {caps.canGenerateMorningBriefing && (
            <button
              type="button"
              onClick={() => setBriefingOpen(true)}
              className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584]" />
              Briefing
            </button>
          )}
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
            className="h-10 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <ScanBarcode className="w-4 h-4" />
            Scan barcode
          </button>
        </div>
      </div>

      {/* Automated Expiry Notification Banner (within 48 hours) */}
      {expiring48h.length > 0 && (
        <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/90 dark:bg-red-950/40 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 animate-merchant-in">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-red-100 dark:bg-red-900/50 text-red-700 dark:text-red-300 shrink-0 mt-0.5 sm:mt-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-red-900 dark:text-red-200">
                Action Required: {expiring48hUnits} unit{expiring48hUnits === 1 ? '' : 's'} expiring within 48 hours
              </h2>
              <p className="text-xs text-red-700 dark:text-red-300 mt-0.5">
                {expiring48h.length} product batch{expiring48h.length === 1 ? '' : 'es'} require immediate markdown or rotation to prevent waste.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openReducedTags(expiring48h.map((p) => p.id))}
              className="h-9 px-3.5 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-[#151b19] text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/60 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Print tags
            </button>
            <button
              type="button"
              onClick={() => {
                if (expiring48h[0]) {
                  openProduct(expiring48h[0].id, 'view');
                } else {
                  navigate('stock');
                }
              }}
              className="h-9 px-4 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors shadow-xs"
            >
              Review batches ({expiring48h.length})
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* KPI Row */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4" aria-label="Today metrics">
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-4">
          <p className="text-xs text-neutral-500 dark:text-neutral-400">Expiring in 2 days</p>
          <p className="text-2xl lg:text-3xl font-bold font-mono tabular-nums mt-2 text-red-600 dark:text-red-400">
            {stats.exp2}
          </p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">units · urgent</p>
        </div>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-4">
          <p className="text-xs text-neutral-500 dark:text-neutral-400">Expiring in 7 days</p>
          <p className="text-2xl lg:text-3xl font-bold font-mono tabular-nums mt-2 text-orange-600 dark:text-orange-400">
            {stats.exp7}
          </p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">units · watch list</p>
        </div>

        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-4">
          <p className="text-xs text-neutral-500 dark:text-neutral-400">Out of stock</p>
          <p className="text-2xl lg:text-3xl font-bold font-mono tabular-nums mt-2 text-neutral-900 dark:text-neutral-100">
            {stats.outOfStock}
          </p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">product lines</p>
        </div>

        {caps.canViewStoreFinancialKPIs ? (
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-4">
            <p className="text-xs text-neutral-500 dark:text-neutral-400">Waste this week</p>
            <p className="text-2xl lg:text-3xl font-bold font-mono tabular-nums mt-2 text-neutral-900 dark:text-neutral-100">
              {formatZAR(stats.wasteWeek)}
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">last 7 days</p>
          </div>
        ) : (
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-4">
            <p className="text-xs text-neutral-500 dark:text-neutral-400">Floor tasks</p>
            <p className="text-2xl lg:text-3xl font-bold font-mono tabular-nums mt-2 text-neutral-900 dark:text-neutral-100">
              {tasks.length}
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">queued for shift</p>
          </div>
        )}
      </section>

      {/* 14-day Expiry Graph */}
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              14-day expiry outlook
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Units expiring per day · Red ≤ 2 days · Orange ≤ 7 days
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('stock')}
            className="text-xs font-medium text-[#0e6f4e] dark:text-[#2bb584] hover:underline inline-flex items-center gap-1"
          >
            View all stock
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {!chart14Days.hasRisk ? (
          <EmptyState
            title="No expiry risk in the next 14 days"
            description="Every stocked item expires more than two weeks from today."
            actionLabel="Add stock"
            onAction={() => navigate('add')}
          />
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart14Days.days} margin={{ top: 6, right: 6, left: -24, bottom: 0 }}>
                <XAxis
                  dataKey="label"
                  tick={{ fill: isDark ? '#8fa09a' : '#54605b', fontSize: 11 }}
                  axisLine={{ stroke: isDark ? '#242e2b' : '#e3e6e2' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: isDark ? '#8fa09a' : '#54605b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)' }}
                  contentStyle={{
                    backgroundColor: isDark ? '#151b19' : '#ffffff',
                    borderColor: isDark ? '#242e2b' : '#e3e6e2',
                    borderRadius: 10,
                    fontSize: 12,
                    color: isDark ? '#eff3f1' : '#141917',
                  }}
                  formatter={(value: unknown) => [`${Number(value)} units`, 'Expiring']}
                  labelFormatter={(_, payload) => payload?.[0]?.payload?.fullLabel || ''}
                />
                <Bar dataKey="count" radius={[5, 5, 0, 0]} maxBarSize={36}>
                  {chart14Days.days.map((entry) => (
                    <Cell
                      key={entry.iso}
                      fill={
                        entry.tier === 'urgent'
                          ? isDark ? '#f87171' : '#c81e1e'
                          : entry.tier === 'warning'
                            ? isDark ? '#fb923c' : '#c2410c'
                            : isDark ? '#2bb584' : '#0e6f4e'
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Daily Opening & Closing Shift Checklist */}
      <ShiftChecklistCard />

      {/* Real Cold-Room Temperature Logbook */}
      <ChillerTempLogCard />

      {/* Owner/Manager Supplier Reorder Drafts (hidden from Staff) */}
      {caps.isPrivileged && <OrderDraftsCard />}

      {/* Task list */}
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] overflow-hidden">
        <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              Floor tasks
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
              {tasks.length} action{tasks.length === 1 ? '' : 's'} queued
            </p>
          </div>
          <div className="flex items-center gap-2">
            {store?.seeded === false && products.length === 0 && (
              <span className="text-xs text-neutral-400">New store</span>
            )}
            {caps.canUseWorkspace && (
              <button
                type="button"
                onClick={() => openWorkspace('calendar')}
                className="h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                Calendar
              </button>
            )}
            {caps.canSendHandoverEmail && (
              <button
                type="button"
                onClick={() => setHandoverOpen(true)}
                className="h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <Mail className="w-3.5 h-3.5 text-[#0e6f4e] dark:text-[#2bb584]" />
                Send handover
              </button>
            )}
          </div>
        </div>

        {tasks.length === 0 ? (
          <div className="p-8 text-center">
            <CheckCircle2 className="w-7 h-7 text-[#0e6f4e] dark:text-[#2bb584] mx-auto mb-2" />
            <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
              All clear for today
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              No overdue bins, urgent markdowns, or pending deliveries.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
            {tasks.map((task) => {
              const Icon =
                task.kind === 'bin'
                  ? Trash2
                  : task.kind === 'markdown'
                    ? ArrowDownRight
                    : task.kind === 'reorder'
                      ? ShoppingCart
                      : ClipboardCheck;
              const iconTone =
                task.kind === 'bin'
                  ? 'text-red-600 dark:text-red-400'
                  : task.kind === 'markdown'
                    ? 'text-orange-600 dark:text-orange-400'
                    : 'text-[#0e6f4e] dark:text-[#2bb584]';

              return (
                <li
                  key={task.id}
                  className="px-5 py-3.5 flex items-center gap-3.5 hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30 transition-colors"
                >
                  <Icon className={`w-4 h-4 shrink-0 ${iconTone}`} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                      {task.title}
                    </div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate tabular-nums">
                      {task.meta}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {caps.canUseWorkspace && (
                      <button
                        type="button"
                        aria-label={`Schedule "${task.title}" on Google Calendar`}
                        title="Schedule on Google Calendar"
                        onClick={() =>
                          openWorkspace('calendar', {
                            title: task.title,
                            description: task.meta,
                            date: addDaysISO(0),
                          })
                        }
                        className="h-9 w-9 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center justify-center transition-colors"
                      >
                        <CalendarPlus className="w-4 h-4" />
                      </button>
                    )}
                    {task.kind === 'delivery' && (
                      <button
                        type="button"
                        onClick={() => void markDeliveryChecked(task.id.replace(/^del-/, ''))}
                        className="h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0"
                      >
                        Mark checked
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={task.onOpen}
                      className="h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors whitespace-nowrap shrink-0"
                    >
                      {task.actionLabel}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {caps.canSendHandoverEmail && (
        <HandoverEmailModal open={handoverOpen} onClose={() => setHandoverOpen(false)} />
      )}
      {caps.canGenerateMorningBriefing && (
        <MorningBriefingModal open={briefingOpen} onClose={() => setBriefingOpen(false)} />
      )}
    </div>
  );
}
