import type { ChillerTempStatus, ExpiryTier, SoundMode } from '../types';

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysISO(days: number): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysLeftFromExpiry(expiryDate: string): number {
  if (!expiryDate) return 999;
  const parts = expiryDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return 999;
  const target = new Date(parts[0], parts[1] - 1, parts[2]);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

export function expiryTier(daysLeft: number): ExpiryTier {
  if (daysLeft <= 2) return 'urgent';
  if (daysLeft <= 7) return 'warning';
  return 'normal';
}

export function formatDaysLeft(daysLeft: number): string {
  if (daysLeft < 0) return `${Math.abs(daysLeft)}d overdue`;
  if (daysLeft === 0) return 'Today';
  if (daysLeft === 1) return '1 day';
  return `${daysLeft} days`;
}

export function formatZAR(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  return `R ${num.toLocaleString('en-ZA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatShortDate(iso: string): string {
  if (!iso) return '—';
  const d = iso.length === 10 ? new Date(`${iso}T00:00:00`) : new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' });
}

export function formatRelativeTime(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const diffMs = Date.now() - d.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  return `${days}d ago`;
}

export function timestampToISO(value: unknown): string {
  if (!value) return new Date().toISOString();
  if (typeof value === 'string') return value;
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? new Date().toISOString() : value.toISOString();
  }
  if (typeof value === 'object' && value !== null) {
    const maybeTs = value as {
      toDate?: () => Date;
      toMillis?: () => number;
      seconds?: number;
      _seconds?: number;
    };
    if (typeof maybeTs.toDate === 'function') {
      try {
        return maybeTs.toDate().toISOString();
      } catch {
        // fall through
      }
    }
    if (typeof maybeTs.toMillis === 'function') {
      try {
        return new Date(maybeTs.toMillis()).toISOString();
      } catch {
        // fall through
      }
    }
    const secs = typeof maybeTs.seconds === 'number' ? maybeTs.seconds : maybeTs._seconds;
    if (typeof secs === 'number' && Number.isFinite(secs)) {
      return new Date(secs * 1000).toISOString();
    }
  }
  return new Date().toISOString();
}

export function makeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function makeInviteCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part = '';
  for (let i = 0; i < 6; i += 1) {
    part += chars[Math.floor(Math.random() * chars.length)];
  }
  return `SPAR-${part}`;
}

export type ToneKind = 'success' | 'scan' | 'scan-match' | 'scan-new' | 'warn';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

export function unlockAudioContext(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Ignore autoplay/unlock failures
  }
}

function scheduleNote(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
  type: OscillatorType = 'sine'
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.015);
}

export function playTone(kind: ToneKind, sound: SoundMode): void {
  if (sound !== 'on' || typeof window === 'undefined') return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    const playNow = () => {
      if (kind === 'scan-match' || kind === 'scan') {
        // Crisp POS checkout confirmation chime: B5 -> F#6
        scheduleNote(ctx, 987.77, 0, 0.065, 0.09, 'triangle');
        scheduleNote(ctx, 1479.98, 0.072, 0.1, 0.1, 'sine');
      } else if (kind === 'scan-new') {
        // Distinct new-barcode discovery beep: E5 -> A5
        scheduleNote(ctx, 659.25, 0, 0.07, 0.085, 'sine');
        scheduleNote(ctx, 880.0, 0.078, 0.11, 0.09, 'triangle');
      } else if (kind === 'warn') {
        scheduleNote(ctx, 349.23, 0, 0.08, 0.06, 'sine');
        scheduleNote(ctx, 261.63, 0.085, 0.11, 0.055, 'sine');
      } else {
        // Subtle two-note save chime
        scheduleNote(ctx, 587.33, 0, 0.055, 0.055, 'sine');
        scheduleNote(ctx, 880.0, 0.06, 0.08, 0.06, 'sine');
      }
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(playNow).catch(() => {});
    } else {
      playNow();
    }
  } catch {
    // Ignore audio context autoplay errors
  }
}

export async function compressImageToDataUrl(
  file: File,
  maxEdge = 480,
  quality = 0.72
): Promise<{ dataUrl: string; mimeType: string; fullBase64: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const thumbUrl = canvas.toDataURL('image/jpeg', quality);

        // Also prepare a sharper version for OCR extraction
        const ocrScale = Math.min(1, 1280 / Math.max(img.width, img.height));
        const ow = Math.max(1, Math.round(img.width * ocrScale));
        const oh = Math.max(1, Math.round(img.height * ocrScale));
        const ocrCanvas = document.createElement('canvas');
        ocrCanvas.width = ow;
        ocrCanvas.height = oh;
        const octx = ocrCanvas.getContext('2d');
        if (octx) {
          octx.drawImage(img, 0, 0, ow, oh);
        }
        const ocrUrl = ocrCanvas.toDataURL('image/jpeg', 0.85);
        resolve({
          dataUrl: thumbUrl,
          mimeType: 'image/jpeg',
          fullBase64: ocrUrl.split(',')[1] || '',
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function exportCSV(filename: string, headers: string[], rows: (string | number)[][]): void {
  const escape = (v: string | number) => {
    const s = String(v ?? '');
    return s.includes(',') || s.includes('"') || s.includes('\n')
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function categoryTint(category: string): string {
  const c = category.toLowerCase();
  if (c.includes('dairy')) return 'bg-sky-100 text-sky-900 dark:bg-sky-950/60 dark:text-sky-200';
  if (c.includes('drink') || c.includes('beverage')) return 'bg-teal-100 text-teal-900 dark:bg-teal-950/60 dark:text-teal-200';
  if (c.includes('meat') || c.includes('poultry')) return 'bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-200';
  if (c.includes('bakery') || c.includes('bread')) return 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200';
  if (c.includes('produce') || c.includes('fresh') || c.includes('veg')) return 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200';
  if (c.includes('deli') || c.includes('ready')) return 'bg-orange-100 text-orange-900 dark:bg-orange-950/60 dark:text-orange-200';
  return 'bg-stone-200/70 text-stone-800 dark:bg-stone-800 dark:text-stone-200';
}

export function evaluateChillerTempStatus(tempC: number, targetRange: string): ChillerTempStatus {
  const matches = targetRange.match(/-?\d+(?:\.\d+)?/g);
  if (matches && matches.length >= 2) {
    const a = Number(matches[0]);
    const b = Number(matches[1]);
    const min = Math.min(a, b);
    const max = Math.max(a, b);
    if (tempC >= min && tempC <= max) return 'nominal';
    if (tempC >= min - 1.5 && tempC <= max + 1.5) return 'warning';
    return 'critical';
  }
  if (tempC >= 0 && tempC <= 4) return 'nominal';
  if (tempC >= -2 && tempC <= 5.5) return 'warning';
  return 'critical';
}

