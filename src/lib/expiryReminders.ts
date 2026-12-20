import {
  CalendarApiError,
  MERCHANT_EXPIRY_SOURCE,
  createCalendarEvent,
  listExpiryReminderEvents,
} from './calendarApi';
import { FRIDGES } from './constants';
import { daysLeftFromExpiry, formatShortDate, formatZAR, todayISO } from './utils';
import type { Product } from '../types';

export interface ExpiryReminderSettings {
  enabled: boolean;
  thresholdDays: number; // 1, 2, 3, 5, 7
  leadDays: number; // 0, 1, 2
  reminderTime: string; // HH:mm
}

export interface HighRiskBatch {
  product: Product;
  daysLeft: number;
  batchKey: string;
  reminderDateISO: string;
  valueAtRisk: number;
}

export interface SyncExpiryResult {
  createdCount: number;
  skippedCount: number;
  failedCount: number;
  createdKeys: string[];
  errors: string[];
}

export const DEFAULT_EXPIRY_REMINDER_SETTINGS: ExpiryReminderSettings = {
  enabled: false,
  thresholdDays: 2,
  leadDays: 1,
  reminderTime: '08:00',
};

const STORAGE_PREFIX = 'merchant_cal_auto_expiry_v1:';
export const EXPIRY_REMINDER_SETTINGS_EVENT = 'merchant:expiry-reminder-settings-changed';

export function buildExpiryBatchKey(productId: string, expiryDate: string): string {
  return `${productId}__${expiryDate}`;
}

export function loadExpiryReminderSettings(userId?: string | null): ExpiryReminderSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_EXPIRY_REMINDER_SETTINGS };
  try {
    const key = `${STORAGE_PREFIX}${userId || 'default'}`;
    const raw = window.localStorage.getItem(key);
    if (!raw) return { ...DEFAULT_EXPIRY_REMINDER_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<ExpiryReminderSettings>;
    const thresholdDays = Number(parsed.thresholdDays);
    const leadDays = Number(parsed.leadDays);
    const time =
      typeof parsed.reminderTime === 'string' && /^\d{2}:\d{2}$/.test(parsed.reminderTime)
        ? parsed.reminderTime
        : DEFAULT_EXPIRY_REMINDER_SETTINGS.reminderTime;
    return {
      enabled: Boolean(parsed.enabled),
      thresholdDays:
        Number.isFinite(thresholdDays) && thresholdDays >= 1 && thresholdDays <= 14
          ? Math.round(thresholdDays)
          : DEFAULT_EXPIRY_REMINDER_SETTINGS.thresholdDays,
      leadDays:
        Number.isFinite(leadDays) && leadDays >= 0 && leadDays <= 5
          ? Math.round(leadDays)
          : DEFAULT_EXPIRY_REMINDER_SETTINGS.leadDays,
      reminderTime: time,
    };
  } catch {
    return { ...DEFAULT_EXPIRY_REMINDER_SETTINGS };
  }
}

export function saveExpiryReminderSettings(
  userId: string | null | undefined,
  settings: ExpiryReminderSettings
): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `${STORAGE_PREFIX}${userId || 'default'}`;
    window.localStorage.setItem(key, JSON.stringify(settings));
    window.dispatchEvent(new CustomEvent(EXPIRY_REMINDER_SETTINGS_EVENT, { detail: settings }));
  } catch {
    // ignore storage quota errors
  }
}

export function computeReminderDateISO(expiryDate: string, leadDays: number): string {
  const today = todayISO();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) return today;
  const parts = expiryDate.split('-').map(Number);
  const target = new Date(parts[0], parts[1] - 1, parts[2]);
  target.setDate(target.getDate() - Math.max(0, leadDays));
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  const candidate = `${y}-${m}-${d}`;
  return candidate < today ? today : candidate;
}

export function getHighRiskBatches(
  products: Product[],
  thresholdDays: number,
  leadDays = 1
): HighRiskBatch[] {
  return products
    .filter((p) => {
      if (p.quantity <= 0 || !p.expiry_date) return false;
      const d = daysLeftFromExpiry(p.expiry_date);
      return d <= thresholdDays && d >= -14;
    })
    .map((p) => {
      const daysLeft = daysLeftFromExpiry(p.expiry_date);
      const unitPrice =
        p.marked_down && p.markdown_price !== undefined ? p.markdown_price : p.price;
      return {
        product: p,
        daysLeft,
        batchKey: buildExpiryBatchKey(p.id, p.expiry_date),
        reminderDateISO: computeReminderDateISO(p.expiry_date, leadDays),
        valueAtRisk: Number((p.quantity * unitPrice).toFixed(2)),
      };
    })
    .sort((a, b) => a.daysLeft - b.daysLeft || b.valueAtRisk - a.valueAtRisk);
}

function addMinutesToDateTimeLocal(dateISO: string, timeHHMM: string, mins: number): string {
  const [h, m] = timeHHMM.split(':').map(Number);
  const [y, mo, d] = dateISO.split('-').map(Number);
  const dt = new Date(y, mo - 1, d, h || 8, m || 0, 0);
  dt.setMinutes(dt.getMinutes() + mins);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}`;
}

export async function fetchScheduledExpiryBatchKeys(
  accessToken: string,
  calendarId: string
): Promise<Set<string>> {
  const existing = await listExpiryReminderEvents(accessToken, calendarId);
  const keys = new Set<string>();
  existing.forEach((ev) => {
    const key = ev.extendedProperties?.private?.merchantBatchKey;
    if (key) keys.add(key);
  });
  return keys;
}

export async function syncExpiryRemindersToCalendar(params: {
  accessToken: string;
  calendarId: string;
  products: Product[];
  settings: ExpiryReminderSettings;
  knownKeys?: Set<string>;
}): Promise<SyncExpiryResult> {
  const { accessToken, calendarId, products, settings, knownKeys } = params;
  const batches = getHighRiskBatches(products, settings.thresholdDays, settings.leadDays);

  if (batches.length === 0) {
    return { createdCount: 0, skippedCount: 0, failedCount: 0, createdKeys: [], errors: [] };
  }

  const existingKeys = await fetchScheduledExpiryBatchKeys(accessToken, calendarId);
  if (knownKeys) {
    knownKeys.forEach((k) => existingKeys.add(k));
  }

  let createdCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  const createdKeys: string[] = [];
  const errors: string[] = [];

  for (const batch of batches) {
    if (existingKeys.has(batch.batchKey)) {
      skippedCount += 1;
      continue;
    }

    const p = batch.product;
    const fridge = FRIDGES.find((f) => f.id === p.planogram_fridge);
    const locationStr = fridge
      ? `${fridge.name} (${p.planogram_row} × ${p.planogram_col})`
      : 'SEDIBA SPAR EXPRESS';
    const statusPrefix =
      batch.daysLeft < 0
        ? 'OVERDUE'
        : batch.daysLeft === 0
          ? 'EXPIRES TODAY'
          : batch.daysLeft === 1
            ? 'EXPIRES TOMORROW'
            : `EXPIRES IN ${batch.daysLeft}D`;

    const startIso = `${batch.reminderDateISO}T${settings.reminderTime}`;
    const endIso = addMinutesToDateTimeLocal(batch.reminderDateISO, settings.reminderTime, 30);

    const descriptionLines = [
      `Stock expiry reminder generated by The Merchant.`,
      ``,
      `Product: ${p.name}${p.size ? ` (${p.size})` : ''}`,
      `Expiry date: ${formatShortDate(p.expiry_date)} (${p.expiry_date})`,
      `Quantity in stock: ${p.quantity} units`,
      `Value at risk: ${formatZAR(batch.valueAtRisk)}`,
      p.barcode ? `Barcode: ${p.barcode}` : null,
      p.category ? `Category: ${p.category}` : null,
      fridge ? `Location: ${locationStr}` : null,
      ``,
      `Recommended action: ${
        batch.daysLeft < 0
          ? 'Inspect and bin expired units, then log waste.'
          : 'Apply markdown or rotate batch to the front of the shelf.'
      }`,
    ].filter((line): line is string => line !== null);

    try {
      await createCalendarEvent(accessToken, calendarId, {
        summary: `${statusPrefix}: ${p.name} (${p.quantity})`,
        description: descriptionLines.join('\n'),
        location: locationStr,
        startIso,
        endIso,
        colorId: batch.daysLeft <= 1 ? '11' : '6',
        reminderMinutes: [0, 30],
        privateProperties: {
          merchantSource: MERCHANT_EXPIRY_SOURCE,
          merchantBatchKey: batch.batchKey,
          merchantProductId: p.id,
          merchantExpiryDate: p.expiry_date,
        },
      });
      existingKeys.add(batch.batchKey);
      createdKeys.push(batch.batchKey);
      createdCount += 1;
    } catch (err) {
      if (err instanceof CalendarApiError && err.status === 401) {
        throw err;
      }
      failedCount += 1;
      errors.push(
        err instanceof Error ? err.message : `Failed to schedule reminder for ${p.name}.`
      );
    }
  }

  return { createdCount, skippedCount, failedCount, createdKeys, errors };
}
