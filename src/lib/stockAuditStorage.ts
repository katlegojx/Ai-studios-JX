import type { Product } from '../types';

export type AuditItemStatus = 'pending' | 'verified' | 'variance' | 'missing';

export interface AuditEntry {
  productId: string;
  status: AuditItemStatus;
  expectedQty: number;
  countedQty: number;
  note: string;
  verifiedAt: string;
  syncedToStock: boolean;
}

export interface StockAuditSession {
  version: 1;
  startedAt: string;
  lastUpdatedAt: string;
  entries: Record<string, AuditEntry>;
}

const STORAGE_PREFIX = 'merchant_stock_audit_v1:';

function storageKey(storeId: string, userId?: string | null): string {
  return `${STORAGE_PREFIX}${storeId}:${userId || 'local'}`;
}

export function createEmptyAuditSession(): StockAuditSession {
  const now = new Date().toISOString();
  return {
    version: 1,
    startedAt: now,
    lastUpdatedAt: now,
    entries: {},
  };
}

export function loadStockAuditSession(
  storeId: string,
  userId?: string | null
): StockAuditSession {
  if (typeof window === 'undefined') return createEmptyAuditSession();
  try {
    const raw = window.localStorage.getItem(storageKey(storeId, userId));
    if (!raw) return createEmptyAuditSession();
    const parsed = JSON.parse(raw) as Partial<StockAuditSession>;
    if (!parsed || typeof parsed !== 'object' || !parsed.entries || typeof parsed.entries !== 'object') {
      return createEmptyAuditSession();
    }
    const cleanEntries: Record<string, AuditEntry> = {};
    for (const [id, val] of Object.entries(parsed.entries)) {
      if (!val || typeof val !== 'object') continue;
      const e = val as Partial<AuditEntry>;
      const status: AuditItemStatus =
        e.status === 'verified' || e.status === 'variance' || e.status === 'missing'
          ? e.status
          : 'pending';
      cleanEntries[id] = {
        productId: id,
        status,
        expectedQty: Number.isFinite(Number(e.expectedQty)) ? Math.max(0, Number(e.expectedQty)) : 0,
        countedQty: Number.isFinite(Number(e.countedQty)) ? Math.max(0, Number(e.countedQty)) : 0,
        note: typeof e.note === 'string' ? e.note.slice(0, 240) : '',
        verifiedAt: typeof e.verifiedAt === 'string' ? e.verifiedAt : '',
        syncedToStock: Boolean(e.syncedToStock),
      };
    }
    return {
      version: 1,
      startedAt: typeof parsed.startedAt === 'string' ? parsed.startedAt : new Date().toISOString(),
      lastUpdatedAt:
        typeof parsed.lastUpdatedAt === 'string' ? parsed.lastUpdatedAt : new Date().toISOString(),
      entries: cleanEntries,
    };
  } catch {
    return createEmptyAuditSession();
  }
}

export function saveStockAuditSession(
  storeId: string,
  userId: string | null | undefined,
  session: StockAuditSession
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey(storeId, userId), JSON.stringify(session));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearStockAuditSession(
  storeId: string,
  userId?: string | null
): StockAuditSession {
  const fresh = createEmptyAuditSession();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(storageKey(storeId, userId), JSON.stringify(fresh));
    } catch {
      // ignore
    }
  }
  return fresh;
}

export function computeAuditSummary(
  products: Product[],
  session: StockAuditSession
): {
  total: number;
  verified: number;
  variance: number;
  missing: number;
  pending: number;
  netVarianceUnits: number;
  unsyncedChanges: AuditEntry[];
  completionPct: number;
} {
  let verified = 0;
  let variance = 0;
  let missing = 0;
  let pending = 0;
  let netVarianceUnits = 0;
  const unsyncedChanges: AuditEntry[] = [];

  for (const p of products) {
    const entry = session.entries[p.id];
    if (!entry || entry.status === 'pending') {
      pending += 1;
      continue;
    }
    if (entry.status === 'verified') {
      verified += 1;
    } else if (entry.status === 'variance') {
      variance += 1;
      netVarianceUnits += entry.countedQty - p.quantity;
      if (!entry.syncedToStock && entry.countedQty !== p.quantity) {
        unsyncedChanges.push(entry);
      }
    } else if (entry.status === 'missing') {
      missing += 1;
      netVarianceUnits += 0 - p.quantity;
      if (!entry.syncedToStock && p.quantity !== 0) {
        unsyncedChanges.push(entry);
      }
    }
  }

  const total = products.length;
  const checked = verified + variance + missing;
  const completionPct = total === 0 ? 0 : Math.round((checked / total) * 100);

  return {
    total,
    verified,
    variance,
    missing,
    pending,
    netVarianceUnits,
    unsyncedChanges,
    completionPct,
  };
}
