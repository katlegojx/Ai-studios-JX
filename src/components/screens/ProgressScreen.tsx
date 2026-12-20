import React, { useMemo, useState } from 'react';
import { Code2, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { getRoleCapabilities } from '../../lib/rbac';
import type { Milestone, MilestoneStatus } from '../../types';
import { EmptyState, ErrorState, LoadingSkeleton } from '../ui/StatePanel';

export function ProgressScreen() {
  const {
    dataStatus,
    dataError,
    reloadAllData,
    milestones,
    missions,
    updateMilestone,
    setSpecToolOpen,
    profile,
  } = useApp();
  const caps = getRoleCapabilities(profile?.role);

  const [activeMilestone, setActiveMilestone] = useState<Milestone | null>(null);
  const [editStatus, setEditStatus] = useState<MilestoneStatus>('doing');
  const [editCompleted, setEditCompleted] = useState('0');
  const [editNotes, setEditNotes] = useState('');

  const grouped = useMemo(() => {
    const map = new Map<string, Milestone[]>();
    milestones.forEach((m) => {
      const missionName = missions.find((mission) => mission.id === m.mission_id)?.name || m.mission;
      const list = map.get(missionName) || [];
      list.push(m);
      map.set(missionName, list);
    });
    return Array.from(map.entries());
  }, [milestones, missions]);

  function openNotes(m: Milestone) {
    setActiveMilestone(m);
    setEditStatus(m.status);
    setEditCompleted(String(m.completed));
    setEditNotes(m.notes);
  }

  async function saveNotes(e: React.FormEvent) {
    e.preventDefault();
    if (!activeMilestone) return;
    await updateMilestone(activeMilestone.id, {
      status: editStatus,
      completed: Number(editCompleted) || 0,
      notes: editNotes,
    });
    setActiveMilestone(null);
  }

  if (dataStatus === 'loading') return <LoadingSkeleton rows={5} />;
  if (dataStatus === 'error') {
    return <ErrorState message={dataError || 'Could not load missions.'} onRetry={reloadAllData} />;
  }

  return (
    <div className="space-y-6 animate-merchant-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Build and shop missions · tap any milestone to update progress notes
          </p>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 mt-1">
            Progress
          </h1>
        </div>

        {caps.canRunSpecAnalyzer && (
          <button
            type="button"
            onClick={() => setSpecToolOpen(true)}
            className="h-10 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Code2 className="w-4 h-4" />
            Spec analyzer
          </button>
        )}
      </div>

      {grouped.length === 0 ? (
        <EmptyState
          title="No missions saved yet"
          description="Load sample shop data from Today to seed initial launch missions."
        />
      ) : (
        <div className="space-y-5">
          {grouped.map(([mission, list]) => {
            const totalItems = list.reduce((s, m) => s + m.total, 0);
            const doneItems = list.reduce((s, m) => s + m.completed, 0);
            const pct = totalItems > 0 ? Math.min(1, doneItems / totalItems) : 0;

            return (
              <section
                key={mission}
                className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] overflow-hidden"
              >
                <div className="p-5 border-b border-neutral-100 dark:border-neutral-800">
                  <div className="flex items-center justify-between gap-3 mb-2.5">
                    <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                      {mission}
                    </h2>
                    <span className="font-mono text-xs text-neutral-600 dark:text-neutral-400 tabular-nums">
                      {doneItems} / {totalItems} ({Math.round(pct * 100)}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden">
                    <div
                      className="h-full bg-[#0e6f4e] dark:bg-[#2bb584] origin-left transition-transform duration-500 ease-out"
                      style={{ transform: `scaleX(${pct})` }}
                    />
                  </div>
                </div>

                <ul className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
                  {list.map((m) => {
                    const rowPct = Math.min(1, m.completed / Math.max(1, m.total));
                    return (
                      <li key={m.id}>
                        <button
                          type="button"
                          onClick={() => openNotes(m)}
                          className="w-full px-5 py-4 text-left hover:bg-neutral-50/70 dark:hover:bg-neutral-800/30 transition-colors flex flex-col sm:flex-row sm:items-center gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
                              <span
                                className={
                                  m.status === 'done'
                                    ? 'text-[#0e6f4e] dark:text-[#2bb584] font-semibold'
                                    : m.status === 'doing'
                                      ? 'text-orange-600 dark:text-orange-400 font-semibold'
                                      : 'text-neutral-500'
                                }
                              >
                                {m.status === 'done' ? 'Done' : m.status === 'doing' ? 'Doing' : 'Waiting'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {m.completed} / {m.total}
                              </span>
                            </div>
                            <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 mt-0.5">
                              {m.title}
                            </div>
                          </div>
                          <div className="w-full sm:w-32 h-1.5 rounded-full bg-neutral-100 dark:bg-neutral-800 overflow-hidden shrink-0">
                            <div
                              className="h-full bg-[#0e6f4e] dark:bg-[#2bb584] origin-left transition-transform duration-500 ease-out"
                              style={{ transform: `scaleX(${rowPct})` }}
                            />
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {activeMilestone && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <form
            onSubmit={saveNotes}
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#151b19] border border-neutral-200 dark:border-neutral-800 overflow-hidden animate-merchant-in"
          >
            <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 pr-4">
                {activeMilestone.title}
              </h3>
              <button
                type="button"
                onClick={() => setActiveMilestone(null)}
                aria-label="Close milestone notes"
                className="p-2 text-neutral-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                    Status
                  </label>
                  <select
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as MilestoneStatus)}
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm"
                  >
                    <option value="done">Done</option>
                    <option value="doing">Doing</option>
                    <option value="waiting">Waiting</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                    Completed (of {activeMilestone.total})
                  </label>
                  <input
                    type="number"
                    min="0"
                    max={activeMilestone.total}
                    value={editCompleted}
                    onChange={(e) => setEditCompleted(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm tabular-nums"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                  Notes
                </label>
                <textarea
                  rows={4}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setActiveMilestone(null)}
                  className="h-10 px-4 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="h-10 px-4 rounded-lg bg-[#0e6f4e] text-white text-sm font-medium hover:bg-[#0b5a3f]"
                >
                  Save note
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
