import { STORE_NAME } from './constants';
import {
  daysLeftFromExpiry,
  formatDaysLeft,
  formatShortDate,
  formatZAR,
  todayISO,
} from './utils';
import type {
  DailyChecklistItem,
  Delivery,
  HandoverNote,
  OrderDraft,
  Product,
  Profile,
  Store,
  WasteEvent,
} from '../types';

export interface ShiftHandoverStats {
  urgentLines: number;
  urgentUnits: number;
  watchUnits: number;
  outOfStockCount: number;
  lowStockCount: number;
  wasteTodayUnits: number;
  wasteTodayValue: number;
  pendingDeliveries: number;
  openOrders: number;
}

export interface ShiftHandoverEmailDraft {
  subject: string;
  body: string;
  shiftLabel: string;
  stats: ShiftHandoverStats;
}

export function detectShiftLabel(date = new Date()): string {
  const hour = date.getHours();
  if (hour < 12) return 'Morning shift';
  if (hour < 17) return 'Afternoon shift';
  return 'Evening shift';
}

export function getManagerEmails(teamProfiles: Profile[], store: Store | null): string[] {
  const set = new Set<string>();
  teamProfiles.forEach((p) => {
    const email = p.email?.trim().toLowerCase();
    if (!email) return;
    if (p.role === 'owner' || p.role === 'manager') {
      set.add(email);
    }
  });
  const ownerFallback = store?.ownerEmail?.trim().toLowerCase();
  if (ownerFallback) {
    set.add(ownerFallback);
  }
  return Array.from(set);
}

export function parseRecipientEmails(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,;\n]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s))
    )
  );
}

export function buildShiftHandoverEmail(params: {
  store: Store | null;
  profile: Profile | null;
  products: Product[];
  wasteEvents: WasteEvent[];
  deliveries: Delivery[];
  orderDrafts: OrderDraft[];
  handoverNotes: HandoverNote[];
  checklistItems?: DailyChecklistItem[];
  customNote?: string;
}): ShiftHandoverEmailDraft {
  const {
    store,
    profile,
    products,
    wasteEvents,
    deliveries,
    orderDrafts,
    handoverNotes,
    checklistItems = [],
    customNote,
  } = params;

  const now = new Date();
  const shiftLabel = detectShiftLabel(now);
  const storeName = store?.name || STORE_NAME;
  const dateDisplay = now.toLocaleDateString('en-ZA', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const timeDisplay = now.toLocaleTimeString('en-ZA', {
    hour: '2-digit',
    minute: '2-digit',
  });
  const today = todayISO();

  const urgentItems = products
    .filter((p) => p.quantity > 0 && daysLeftFromExpiry(p.expiry_date) <= 2)
    .sort((a, b) => daysLeftFromExpiry(a.expiry_date) - daysLeftFromExpiry(b.expiry_date));
  const urgentUnits = urgentItems.reduce((sum, p) => sum + p.quantity, 0);

  const watchItems = products.filter((p) => {
    const d = daysLeftFromExpiry(p.expiry_date);
    return p.quantity > 0 && d > 2 && d <= 7;
  });
  const watchUnits = watchItems.reduce((sum, p) => sum + p.quantity, 0);

  const outOfStock = products.filter((p) => p.quantity <= 0);
  const lowStock = products.filter(
    (p) =>
      p.quantity > 0 &&
      p.low_stock_threshold !== undefined &&
      p.quantity <= p.low_stock_threshold
  );

  const todayWaste = wasteEvents.filter((w) => {
    if (!w.when) return false;
    if (w.when.slice(0, 10) === today) return true;
    const d = new Date(w.when);
    if (Number.isNaN(d.getTime())) return false;
    return (
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate()
    );
  });
  const wasteTodayUnits = todayWaste.reduce((sum, w) => sum + w.qty, 0);
  const wasteTodayValue = todayWaste.reduce((sum, w) => sum + w.value, 0);

  const pendingDeliveries = deliveries.filter((d) => d.status === 'pending');
  const openOrders = orderDrafts.filter((o) => o.status === 'draft');

  const lines: string[] = [
    `${storeName} — ${shiftLabel} Handover Summary`,
    `Date: ${dateDisplay} at ${timeDisplay}`,
    `Sent by: ${profile?.name || 'Team member'}${profile?.role ? ` (${profile.role})` : ''}`,
    '',
    'SNAPSHOT',
    `- Expiring within 2 days / overdue: ${urgentUnits} units (${urgentItems.length} lines)`,
    `- 7-day watch list: ${watchUnits} units (${watchItems.length} lines)`,
    `- Out of stock: ${outOfStock.length} lines`,
    `- Low stock: ${lowStock.length} lines`,
    `- Waste logged today: ${wasteTodayUnits} units (${formatZAR(wasteTodayValue)})`,
    `- Pending deliveries: ${pendingDeliveries.length}`,
    `- Draft supplier orders: ${openOrders.length}`,
  ];

  if (customNote && customNote.trim()) {
    lines.push('', 'SHIFT NOTE', customNote.trim());
  }

  if (urgentItems.length > 0) {
    lines.push('', 'URGENT EXPIRY ACTIONS (≤ 2 DAYS / OVERDUE)');
    urgentItems.slice(0, 10).forEach((p) => {
      const d = daysLeftFromExpiry(p.expiry_date);
      const unit = p.marked_down && p.markdown_price !== undefined ? p.markdown_price : p.price;
      lines.push(
        `- ${p.name} (${p.quantity} units, ${formatZAR(p.quantity * unit)}) — Exp ${formatShortDate(
          p.expiry_date
        )} (${formatDaysLeft(d)})`
      );
    });
    if (urgentItems.length > 10) {
      lines.push(`- ...and ${urgentItems.length - 10} more urgent lines`);
    }
  }

  if (outOfStock.length > 0 || lowStock.length > 0) {
    lines.push('', 'STOCK GAPS TO CHECK');
    outOfStock.slice(0, 6).forEach((p) => {
      lines.push(`- OUT: ${p.name}${p.supplier ? ` (${p.supplier})` : ''}`);
    });
    lowStock.slice(0, 6).forEach((p) => {
      lines.push(
        `- LOW: ${p.name} — ${p.quantity} left (min ${p.low_stock_threshold ?? 0})`
      );
    });
  }

  if (todayWaste.length > 0) {
    lines.push('', 'WASTE LOGGED TODAY');
    todayWaste.slice(0, 8).forEach((w) => {
      lines.push(`- ${w.product_name}: ${w.qty} units (${w.reason}, ${formatZAR(w.value)})`);
    });
  }

  if (pendingDeliveries.length > 0 || openOrders.length > 0) {
    lines.push('', 'DELIVERIES & ORDERS');
    pendingDeliveries.slice(0, 5).forEach((d) => {
      lines.push(`- Pending delivery: ${d.supplier} (${d.lines.length} lines)`);
    });
    openOrders.slice(0, 5).forEach((o) => {
      lines.push(`- Draft order: ${o.supplier} (${o.lines.length} lines)`);
    });
  }

  const latestNote = handoverNotes[0];
  if (latestNote) {
    lines.push('', `RECENT HANDOVER LOG (${latestNote.shift})`);
    lines.push(`${latestNote.who}: ${latestNote.text}`);
    if (latestNote.open_tasks.length > 0) {
      lines.push('Open tasks:');
      latestNote.open_tasks.forEach((t) => lines.push(`- ${t}`));
    }
  }

  if (checklistItems.length > 0) {
    const opening = checklistItems.filter((i) => i.shift === 'opening');
    const closing = checklistItems.filter((i) => i.shift === 'closing');
    const openDone = opening.filter((i) => i.completed).length;
    const closeDone = closing.filter((i) => i.completed).length;
    lines.push('', 'DAILY SHIFT CHECKLISTS');
    lines.push(`- Opening checklist: ${openDone}/${opening.length} completed`);
    lines.push(`- Closing checklist: ${closeDone}/${closing.length} completed`);
    const remaining = checklistItems.filter((i) => !i.completed);
    remaining.slice(0, 6).forEach((item) => {
      lines.push(`- Pending (${item.shift}): ${item.label}`);
    });
  }

  lines.push('', '— Sent via The Merchant');

  return {
    subject: `${storeName} — ${shiftLabel} handover (${formatShortDate(today)})`,
    body: lines.join('\n'),
    shiftLabel,
    stats: {
      urgentLines: urgentItems.length,
      urgentUnits,
      watchUnits,
      outOfStockCount: outOfStock.length,
      lowStockCount: lowStock.length,
      wasteTodayUnits,
      wasteTodayValue,
      pendingDeliveries: pendingDeliveries.length,
      openOrders: openOrders.length,
    },
  };
}
