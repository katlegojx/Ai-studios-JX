import { useMemo, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Moon,
  Plus,
  RotateCcw,
  Sun,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { CHECKLIST_AREAS } from '../../lib/constants';
import { getRoleCapabilities } from '../../lib/rbac';
import { formatShortDate, todayISO } from '../../lib/utils';
import type { ChecklistShift } from '../../types';

function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function formatClockTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function ShiftChecklistCard() {
  const {
    checklistDate,
    setChecklistDate,
    checklistItems,
    toggleChecklistItem,
    addChecklistItem,
    deleteChecklistItem,
    resetShiftChecklist,
    profile,
  } = useApp();

  const today = todayISO();
  const isToday = checklistDate === today;
  const caps = getRoleCapabilities(profile?.role);
  const [activeShift, setActiveShift] = useState<ChecklistShift>(() =>
    new Date().getHours() < 14 ? 'opening' : 'closing'
  );
  const [addingOpen, setAddingOpen] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newArea, setNewArea] = useState<string>(CHECKLIST_AREAS[0]);
  const [submitting, setSubmitting] = useState(false);

  const shiftStats = useMemo(() => {
    const opening = checklistItems.filter((i) => i.shift === 'opening');
    const closing = checklistItems.filter((i) => i.shift === 'closing');
    return {
      openingDone: opening.filter((i) => i.completed).length,
      openingTotal: opening.length,
      closingDone: closing.filter((i) => i.completed).length,
      closingTotal: closing.length,
    };
  }, [checklistItems]);

  const activeItems = useMemo(
    () => checklistItems.filter((i) => i.shift === activeShift),
    [activeShift, checklistItems]
  );

  const doneCount = activeShift === 'opening' ? shiftStats.openingDone : shiftStats.closingDone;
  const totalCount = activeShift === 'opening' ? shiftStats.openingTotal : shiftStats.closingTotal;
  const ratio = totalCount > 0 ? Math.min(1, doneCount / totalCount) : 0;
  const allComplete = totalCount > 0 && doneCount === totalCount;

  const handleAddSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim() || submitting) return;
    setSubmitting(true);
    try {
      await addChecklistItem(activeShift, newLabel, newArea);
      setNewLabel('');
      setAddingOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] overflow-hidden"
      aria-label="Daily opening and closing checklist"
    >
      {/* Header & Shift Switcher */}
      <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584] shrink-0" />
            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              Daily shift checklist
            </h2>
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
            {isToday ? (activeShift === 'opening' ? 'Opening routine' : 'Closing routine') : `Archive · ${formatShortDate(checklistDate)}`}
            {' · '}{doneCount} of {totalCount} complete
            {allComplete ? ' · Shift signed off' : ''}
            {!isToday ? ' · Read-only' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Segmented Shift Tabs */}
          <div
            role="tablist"
            aria-label="Shift checklist mode"
            className="inline-flex rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-900/60 p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeShift === 'opening'}
              onClick={() => setActiveShift('opening')}
              className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeShift === 'opening'
                  ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-2xs border border-neutral-200/80 dark:border-neutral-700'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              Opening
              <span className="font-mono tabular-nums text-[11px] opacity-80">
                {shiftStats.openingDone}/{shiftStats.openingTotal}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeShift === 'closing'}
              onClick={() => setActiveShift('closing')}
              className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                activeShift === 'closing'
                  ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-2xs border border-neutral-200/80 dark:border-neutral-700'
                  : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
              }`}
            >
              <Moon className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              Closing
              <span className="font-mono tabular-nums text-[11px] opacity-80">
                {shiftStats.closingDone}/{shiftStats.closingTotal}
              </span>
            </button>
          </div>

          {isToday && caps.canManageChecklists && doneCount > 0 && (
            <button
              type="button"
              onClick={() => void resetShiftChecklist(activeShift)}
              title={`Reset ${activeShift} checks`}
              className="h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          )}

          {isToday && caps.canManageChecklists && (
            <button
              type="button"
              onClick={() => setAddingOpen((prev) => !prev)}
              className="h-9 px-3 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-[#0e6f4e] dark:text-[#2bb584]" />
              Add check
            </button>
          )}
        </div>
      </div>

      {/* Date switcher strip */}
      <div className="px-5 py-2 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/40 dark:bg-[#0d1110]/30 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setChecklistDate(shiftIsoDate(checklistDate, -1))}
            aria-label="Previous day checklist"
            className="h-8 w-8 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 inline-flex items-center justify-center"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <input
            type="date"
            max={today}
            value={checklistDate}
            onChange={(e) => {
              if (e.target.value) setChecklistDate(e.target.value);
            }}
            aria-label="Checklist date"
            className="h-8 px-2.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#151b19] font-mono text-xs tabular-nums text-neutral-800 dark:text-neutral-200"
          />
          <button
            type="button"
            disabled={isToday}
            onClick={() => setChecklistDate(shiftIsoDate(checklistDate, 1))}
            aria-label="Next day checklist"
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
              onClick={() => setChecklistDate(today)}
              className="font-medium text-[#0e6f4e] dark:text-[#2bb584] hover:underline whitespace-nowrap"
            >
              Back to today
            </button>
          </div>
        )}
      </div>

      {/* Slim completion bar */}
      <div className="h-1 w-full bg-neutral-100 dark:bg-neutral-800/90 overflow-hidden">
        <div
          className="h-full bg-[#0e6f4e] dark:bg-[#2bb584] origin-left transition-transform duration-300"
          style={{ transform: `scaleX(${ratio})` }}
        />
      </div>

      {/* Manager/Owner custom checklist item composer */}
      {isToday && caps.canManageChecklists && addingOpen && (
        <form
          onSubmit={(e) => void handleAddSubmit(e)}
          className="px-5 py-3.5 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            maxLength={160}
            placeholder={`Add ${activeShift} check (e.g. Lock bakery side door)`}
            className="flex-1 h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-[#0e6f4e]/30 dark:focus:ring-[#2bb584]/30"
          />
          <select
            value={newArea}
            onChange={(e) => setNewArea(e.target.value)}
            aria-label="Checklist area"
            className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm text-neutral-800 dark:text-neutral-200"
          >
            {CHECKLIST_AREAS.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={!newLabel.trim() || submitting}
              className="h-10 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              Save item
            </button>
            <button
              type="button"
              onClick={() => {
                setAddingOpen(false);
                setNewLabel('');
              }}
              className="h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Checklist items */}
      {activeItems.length === 0 ? (
        <div className="p-8 text-center">
          <CheckCircle2 className="w-7 h-7 text-[#0e6f4e] dark:text-[#2bb584] mx-auto mb-2" />
          <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
            {isToday
              ? `No ${activeShift} checks configured yet`
              : `No recorded ${activeShift} checks for ${formatShortDate(checklistDate)}`}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
          {activeItems.map((item) => {
            const doneTime = formatClockTime(item.completed_at);
            return (
              <li
                key={item.id}
                className="flex items-center gap-3 px-5 py-3 hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30 transition-colors"
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={item.completed}
                  disabled={!isToday}
                  onClick={() => void toggleChecklistItem(item.id)}
                  className={`flex items-center gap-3.5 min-w-0 flex-1 text-left py-1 focus:outline-none group ${
                    !isToday ? 'cursor-default' : ''
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                      item.completed
                        ? 'bg-[#0e6f4e] border-[#0e6f4e] dark:bg-[#2bb584] dark:border-[#2bb584] text-white dark:text-[#081511]'
                        : 'border-neutral-300 dark:border-neutral-600 bg-white dark:bg-[#151b19] group-hover:border-[#0e6f4e] dark:group-hover:border-[#2bb584]'
                    }`}
                  >
                    {item.completed && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                  </span>

                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-sm font-medium transition-colors ${
                        item.completed
                          ? 'line-through text-neutral-400 dark:text-neutral-500'
                          : 'text-neutral-900 dark:text-neutral-100'
                      }`}
                    >
                      {item.label}
                    </div>
                    <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 truncate tabular-nums">
                      {item.area}
                      {item.is_custom ? ' · Custom' : ''}
                      {item.completed && item.completed_by
                        ? ` · Checked by ${item.completed_by}${doneTime ? ` at ${doneTime}` : ''}`
                        : ' · Pending'}
                    </div>
                  </div>
                </button>

                {isToday && caps.canManageChecklists && item.is_custom && (
                  <button
                    type="button"
                    aria-label={`Remove "${item.label}"`}
                    title="Remove custom check"
                    onClick={() => void deleteChecklistItem(item.id)}
                    className="h-9 w-9 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-neutral-500 hover:text-red-600 dark:text-neutral-400 dark:hover:text-red-400 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center justify-center shrink-0 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
