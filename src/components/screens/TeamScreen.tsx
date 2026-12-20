import React, { useState } from 'react';
import { Check, Copy, Mail, Plus, Trash2, X } from 'lucide-react';
import { HandoverEmailModal } from '../modals/HandoverEmailModal';
import { useApp } from '../../contexts/AppContext';
import { formatRelativeTime } from '../../lib/utils';
import type { UserRole } from '../../types';
import { EmptyState, ErrorState, LoadingSkeleton } from '../ui/StatePanel';

export function TeamScreen() {
  const {
    dataStatus,
    dataError,
    reloadAllData,
    profile,
    teamProfiles,
    teamInvites,
    createInvite,
    changeMemberRole,
    removeMember,
    notify,
    hasMoreTeamInvites,
    loadingMoreTeamInvites,
    loadMoreTeamInvites,
  } = useApp();

  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'manager' | 'staff'>('staff');
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [handoverOpen, setHandoverOpen] = useState(false);

  if (dataStatus === 'loading') return <LoadingSkeleton rows={4} />;
  if (dataStatus === 'error') {
    return <ErrorState message={dataError || 'Could not load team list.'} onRetry={reloadAllData} />;
  }

  const isOwner = profile?.role === 'owner';
  const isManager = profile?.role === 'manager';
  const visibleProfiles =
    isOwner || isManager
      ? teamProfiles
      : teamProfiles.filter((m) => m.id === profile?.id);

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviteError(null);
    setCreating(true);
    try {
      await createInvite(inviteEmail, inviteRole);
      setInviteEmail('');
      setInviteOpen(false);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Failed to create invite.');
    } finally {
      setCreating(false);
    }
  }

  async function copyCode(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(null), 1500);
      notify(`Copied code ${code}`, 'success');
    } catch {
      notify('Could not copy invite code.', 'error');
    }
  }

  return (
    <div className="space-y-6 animate-merchant-in">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {isOwner
              ? 'Owner controls · public sign-up is blocked; invites expire after one use'
              : isManager
                ? 'Manager view · read-only access to team directory'
                : 'Staff view · showing your account card only'}
          </p>
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 mt-1">
            Team
          </h1>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setHandoverOpen(true)}
            className="h-10 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Mail className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584]" />
            Handover email
          </button>
          {isOwner && (
            <button
              type="button"
              onClick={() => {
                setInviteError(null);
                setInviteOpen(true);
              }}
              className="h-10 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Invite staff
            </button>
          )}
        </div>
      </div>

      {/* Staff list */}
      {visibleProfiles.length === 0 ? (
        <EmptyState
          title="No team members yet"
          description="Generate a one-time invite code to onboard a manager or staff member."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleProfiles.map((member) => {
            const isSelf = member.id === profile?.id;
            return (
              <div
                key={member.id}
                className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-5 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                      {member.name}
                    </h2>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                      {member.email}
                    </p>
                  </div>
                  <span className="text-xs font-medium capitalize text-[#0e6f4e] dark:text-[#2bb584] shrink-0">
                    {member.role}
                  </span>
                </div>

                <dl className="text-xs space-y-1.5 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                  <div className="flex justify-between gap-2">
                    <dt className="text-neutral-500 dark:text-neutral-400">Contact</dt>
                    <dd className="text-neutral-900 dark:text-neutral-100 font-mono tabular-nums truncate">
                      {member.contact || '—'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-neutral-500 dark:text-neutral-400">Last active</dt>
                    <dd className="text-neutral-700 dark:text-neutral-300 tabular-nums">
                      {formatRelativeTime(member.last_active)}
                    </dd>
                  </div>
                </dl>

                {isOwner && !isSelf && (
                  <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex items-center gap-2">
                    <select
                      aria-label={`Change role for ${member.name}`}
                      value={member.role}
                      onChange={(e) => void changeMemberRole(member.id, e.target.value as UserRole)}
                      className="flex-1 h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
                    >
                      <option value="owner">Owner</option>
                      <option value="manager">Manager</option>
                      <option value="staff">Staff</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => void removeMember(member.id)}
                      aria-label={`Remove ${member.name}`}
                      className="h-9 w-9 rounded-lg border border-neutral-200 dark:border-neutral-700 flex items-center justify-center text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* One-time invite codes table (owner & manager view) */}
      {(isOwner || isManager) && (
        <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] overflow-hidden">
          <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800">
            <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              One-time invites ({teamInvites.length})
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              Staff sign in with their invited Google email and enter this single-use code.
            </p>
          </div>
          {teamInvites.length === 0 ? (
            <p className="p-6 text-sm text-neutral-500">No invites issued yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[520px]">
                <thead>
                  <tr className="border-b border-neutral-100 dark:border-neutral-800 text-left text-xs text-neutral-500 dark:text-neutral-400">
                    <th className="py-2.5 px-5 font-medium">Email</th>
                    <th className="py-2.5 px-3 font-medium">Role</th>
                    <th className="py-2.5 px-3 font-medium">Code</th>
                    <th className="py-2.5 px-5 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
                  {teamInvites.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-3 px-5 text-neutral-900 dark:text-neutral-100">
                        {inv.email}
                      </td>
                      <td className="py-3 px-3 text-xs capitalize text-neutral-600 dark:text-neutral-300">
                        {inv.role}
                      </td>
                      <td className="py-3 px-3">
                        <div className="inline-flex items-center gap-2 font-mono text-xs text-neutral-900 dark:text-neutral-100">
                          <span>{inv.code}</span>
                          {!inv.used_at && (
                            <button
                              type="button"
                              onClick={() => void copyCode(inv.code)}
                              aria-label={`Copy code ${inv.code}`}
                              className="text-neutral-400 hover:text-[#0e6f4e] dark:hover:text-[#2bb584]"
                            >
                              {copiedCode === inv.code ? (
                                <Check className="w-3.5 h-3.5 text-[#0e6f4e] dark:text-[#2bb584]" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-5 text-right text-xs text-neutral-500 dark:text-neutral-400">
                        {inv.used_at ? 'Used (expired)' : 'Active'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {hasMoreTeamInvites && (
                <div className="p-4 border-t border-neutral-100 dark:border-neutral-800 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMoreTeamInvites}
                    onClick={() => void loadMoreTeamInvites()}
                    className="h-9 px-4 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:bg-neutral-50 dark:hover:bg-neutral-800 disabled:opacity-50"
                  >
                    {loadingMoreTeamInvites ? 'Loading more invites...' : 'Load more invites'}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Invite modal */}
      {inviteOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
          <form
            onSubmit={handleInvite}
            className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#151b19] border border-neutral-200 dark:border-neutral-800 overflow-hidden animate-merchant-in"
          >
            <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                Create one-time invite
              </h3>
              <button type="button" onClick={() => setInviteOpen(false)} className="p-2 text-neutral-500">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              {inviteError && (
                <p className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/30 rounded-lg px-3 py-2">
                  {inviteError}
                </p>
              )}
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                  Staff Google email
                </label>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="name@sedibaspar.co.za"
                  className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                  Role
                </label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as 'manager' | 'staff')}
                  className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-sm"
                >
                  <option value="staff">Staff (own card only)</option>
                  <option value="manager">Manager (view team + edit stock)</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setInviteOpen(false)}
                  className="h-10 px-4 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="h-10 px-4 rounded-lg bg-[#0e6f4e] text-white text-sm font-medium hover:bg-[#0b5a3f]"
                >
                  {creating ? 'Generating...' : 'Generate code'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
      <HandoverEmailModal open={handoverOpen} onClose={() => setHandoverOpen(false)} />
    </div>
  );
}
