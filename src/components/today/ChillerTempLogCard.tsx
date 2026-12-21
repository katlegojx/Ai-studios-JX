import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight, ThermometerSnowflake, Trash2 } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { getRoleCapabilities } from '../../lib/rbac';
import { evaluateChillerTempStatus, formatShortDate, todayISO } from '../../lib/utils';
import type { ChillerTempLog } from '../../types';

function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function formatReadingTime(iso: string): string {
  if (!iso) return 'Just now';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' });
}

function formatReadingDate(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const today = new Date();
  if (d.toDateString() === today.toDateString()) {
    return `Today ${formatReadingTime(iso)}`;
  }
  return `${d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' })} ${formatReadingTime(iso)}`;
}

function statusLabel(status: 'nominal' | 'warning' | 'critical'): string {
  if (status === 'critical') return 'Out of range';
  if (status === 'warning') return 'Drift';
  return 'In range';
}

function statusClass(status: 'nominal' | 'warning' | 'critical'): string {
  if (status === 'critical') return 'text-red-700 dark:text-red-400 font-semibold';
  if (status === 'warning') return 'text-orange-700 dark:text-orange-400 font-semibold';
  return 'text-[#0e6f4e] dark:text-[#2bb584] font-medium';
}

export function ChillerTempLogCard() {
  const { fridges, chillerLogs, addChillerLog, deleteChillerLog, loadChillerLogsForDate, profile } = useApp();
  const caps = getRoleCapabilities(profile?.role);

  const today = todayISO();
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [archiveLogs, setArchiveLogs] = useState<ChillerTempLog[]>([]);
  const [loadingArchive, setLoadingArchive] = useState(false);

  const [selectedFridgeId, setSelectedFridgeId] = useState<string>(fridges[0]?.id || 'dairy-chiller');
  const [tempInput, setTempInput] = useState<string>('');
  const [noteInput, setNoteInput] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);

  const isToday = selectedDate === today;

  useEffect(() => {
    if (isToday) {
      setArchiveLogs([]);
      setLoadingArchive(false);
      return;
    }
    let cancelled = false;
    setLoadingArchive(true);
    void loadChillerLogsForDate(selectedDate)
      .then((rows) => {
        if (!cancelled) setArchiveLogs(rows);
      })
      .finally(() => {
        if (!cancelled) setLoadingArchive(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isToday, loadChillerLogsForDate, selectedDate]);

  useEffect(() => {
    if (fridges.length > 0 && !fridges.some((f) => f.id === selectedFridgeId)) {
      setSelectedFridgeId(fridges[0].id);
    }
  }, [fridges, selectedFridgeId]);

  const activeLogs = isToday ? chillerLogs : archiveLogs;
  const activeFridge = fridges.find((f) => f.id === selectedFridgeId) || fridges[0];

  const latestByFridge = useMemo(() => {
    const map = new Map<string, (typeof chillerLogs)[number]>();
    for (const log of activeLogs) {
      if (!map.has(log.fridge_id)) {
        map.set(log.fridge_id, log);
      }
    }
    return map;
  }, [activeLogs]);

  const outOfRangeUnits = useMemo(() => {
    return fridges.filter((f) => {
      const latest = latestByFridge.get(f.id);
      return latest && latest.status !== 'nominal';
    });
  }, [fridges, latestByFridge]);

  const previewStatus = useMemo(() => {
    if (!activeFridge || tempInput.trim() === '') return null;
    const parsed = Number(tempInput);
    if (!Number.isFinite(parsed)) return null;
    return evaluateChillerTempStatus(parsed, activeFridge.temperature);
  }, [activeFridge, tempInput]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeFridge || tempInput.trim() === '' || submitting) return;
    const parsed = Number(tempInput);
    if (!Number.isFinite(parsed)) return;
    setSubmitting(true);
    try {
      await addChillerLog(activeFridge.id, parsed, noteInput);
      setTempInput('');
      setNoteInput('');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section
      className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] overflow-hidden"
      aria-label="Cold-room temperature logbook"
    >
      <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <ThermometerSnowflake className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584] shrink-0" />
            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              Chiller temperature log
            </h2>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
            {fridges.length} cold units · {loadingArchive ? 'Loading archive...' : `${activeLogs.length} reading${activeLogs.length === 1 ? '' : 's'}${isToday ? ' logged' : ` on ${formatShortDate(selectedDate)}`}`}
          </p>
        </div>

        {outOfRangeUnits.length > 0 && (
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>
              {outOfRangeUnits.length} unit{outOfRangeUnits.length === 1 ? '' : 's'} out of target range
            </span>
          </div>
        )}
      </div>

      {/* Date switcher strip */}
      <div className="px-5 py-2 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/40 dark:bg-[#0d1110]/30 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSelectedDate(shiftIsoDate(selectedDate, -1))}
            aria-label="Previous day chiller logs"
            className="h-8 w-8 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 inline-flex items-center justify-center"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <input
            type="date"
            max={today}
            value={selectedDate}
            onChange={(e) => {
              if (e.target.value) setSelectedDate(e.target.value > today ? today : e.target.value);
            }}
            aria-label="Chiller log date"
            className="h-8 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#151b19] font-mono text-xs tabular-nums text-neutral-800 dark:text-neutral-200"
          />
          <button
            type="button"
            disabled={isToday}
            onClick={() => setSelectedDate(shiftIsoDate(selectedDate, 1))}
            aria-label="Next day chiller logs"
            className="h-8 w-8 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 inline-flex items-center justify-center disabled:opacity-40"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        {!isToday && (
          <div className="flex items-center gap-3 text-xs">
            <span className="text-neutral-500 dark:text-neutral-400">Viewing archive</span>
            <button
              type="button"
              onClick={() => setSelectedDate(today)}
              className="font-medium text-[#0e6f4e] dark:text-[#2bb584] hover:underline whitespace-nowrap"
            >
              Back to today
            </button>
          </div>
        )}
      </div>

      {/* Latest reading per real store fridge */}
      <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80 border-b border-neutral-200 dark:border-neutral-800">
        {fridges.map((fridge) => {
          const latest = latestByFridge.get(fridge.id);
          return (
            <div
              key={fridge.id}
              className="px-5 py-3 flex items-center justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                  {fridge.name}
                </div>
                <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate tabular-nums">
                  Target {fridge.temperature}
                  {latest ? ` · ${formatReadingDate(latest.when)} · ${latest.who}` : ' · Not logged yet'}
                </div>
              </div>
              <div className="text-right shrink-0">
                {latest ? (
                  <>
                    <div className="text-sm font-bold font-mono tabular-nums text-neutral-900 dark:text-neutral-100">
                      {latest.temp_c.toFixed(1)}°C
                    </div>
                    <div className={`text-xs ${statusClass(latest.status)}`}>
                      {statusLabel(latest.status)}
                    </div>
                  </>
                ) : isToday ? (
                  <button
                    type="button"
                    onClick={() => setSelectedFridgeId(fridge.id)}
                    className="text-xs font-medium text-[#0e6f4e] dark:text-[#2bb584] hover:underline whitespace-nowrap"
                  >
                    Log now
                  </button>
                ) : (
                  <span className="text-xs text-neutral-400">No reading</span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Quick floor temperature entry form (only when viewing today) */}
      {isToday && (
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="px-5 py-4 bg-neutral-50/50 dark:bg-[#0d1110]/40 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <select
            value={selectedFridgeId}
            onChange={(e) => setSelectedFridgeId(e.target.value)}
            aria-label="Select fridge unit"
            className="sm:col-span-4 h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm"
          >
            {fridges.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} ({f.temperature})
              </option>
            ))}
          </select>

          <input
            type="number"
            step="0.1"
            min="-40"
            max="40"
            required
            value={tempInput}
            onChange={(e) => setTempInput(e.target.value)}
            placeholder="Temp (°C)"
            aria-label="Temperature in Celsius"
            className="sm:col-span-2 h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] font-mono text-sm tabular-nums"
          />

          <input
            type="text"
            maxLength={240}
            value={noteInput}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder="Optional note (e.g. door seal checked)"
            aria-label="Temperature check note"
            className="sm:col-span-4 h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm"
          />

          <button
            type="submit"
            disabled={submitting || tempInput.trim() === ''}
            className="sm:col-span-2 h-10 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            {submitting ? 'Saving...' : 'Log temp'}
          </button>
        </div>

        {previewStatus && previewStatus !== 'nominal' && activeFridge && (
          <p className={`text-xs ${statusClass(previewStatus)}`}>
            {previewStatus === 'critical'
              ? `Out of range warning: target for ${activeFridge.name} is ${activeFridge.temperature}.`
              : `Slight drift: target for ${activeFridge.name} is ${activeFridge.temperature}.`}
          </p>
        )}
      </form>
      )}

      {/* Owner/Manager history log */}
      {caps.isPrivileged && activeLogs.length > 0 && (
        <div className="border-t border-neutral-200 dark:border-neutral-800 px-5 py-3">
          <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400 mb-2">
            {isToday ? 'Recent entries' : `Entries for ${formatShortDate(selectedDate)}`}
          </p>
          <ul className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
            {(isToday ? activeLogs.slice(0, 6) : activeLogs).map((log) => (
              <li key={log.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0 flex-1">
                  <span className="font-medium text-neutral-900 dark:text-neutral-100">
                    {log.fridge_name}
                  </span>
                  <span className="text-neutral-400 mx-1.5" aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-neutral-700 dark:text-neutral-300">
                    {log.temp_c.toFixed(1)}°C
                  </span>
                  <span className="text-neutral-400 mx-1.5" aria-hidden="true">·</span>
                  <span className={statusClass(log.status)}>{statusLabel(log.status)}</span>
                  <span className="text-neutral-400 mx-1.5" aria-hidden="true">·</span>
                  <span className="text-neutral-500 dark:text-neutral-400">
                    {formatReadingDate(log.when)} ({log.who})
                  </span>
                  {log.note && (
                    <span className="text-neutral-500 dark:text-neutral-400"> — {log.note}</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void deleteChillerLog(log.id);
                    if (!isToday) {
                      setArchiveLogs((prev) => prev.filter((item) => item.id !== log.id));
                    }
                  }}
                  aria-label={`Delete ${log.fridge_name} log from ${formatReadingDate(log.when)}`}
                  className="p-1.5 text-neutral-400 hover:text-red-600 dark:hover:text-red-400 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
