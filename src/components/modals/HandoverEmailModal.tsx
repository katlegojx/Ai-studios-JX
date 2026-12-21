import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Mail, Send, Users, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { CalendarApiError } from '../../lib/calendarApi';
import { sendGmailMessage } from '../../lib/gmailApi';
import {
  buildShiftHandoverEmail,
  getManagerEmails,
  parseRecipientEmails,
} from '../../lib/handoverEmail';
import { formatZAR, playTone } from '../../lib/utils';
import { GoogleMark } from '../ui/GoogleMark';

interface HandoverEmailModalProps {
  open: boolean;
  onClose: () => void;
}

export function HandoverEmailModal({ open, onClose }: HandoverEmailModalProps) {
  const {
    store,
    profile,
    teamProfiles,
    products,
    wasteEvents,
    deliveries,
    orderDrafts,
    handoverNotes,
    checklistItems,
    googleAccessToken,
    connectGoogleWorkspace,
    clearWorkspaceToken,
    ensureTeamLoaded,
    notify,
  } = useApp();

  const [recipientsInput, setRecipientsInput] = useState('');
  const [subjectInput, setSubjectInput] = useState('');
  const [customNote, setCustomNote] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const managerEmails = useMemo(
    () => getManagerEmails(teamProfiles, store),
    [teamProfiles, store]
  );

  const draft = useMemo(
    () =>
      buildShiftHandoverEmail({
        store,
        profile,
        products,
        wasteEvents,
        deliveries,
        orderDrafts,
        handoverNotes,
        checklistItems,
        customNote,
      }),
    [store, profile, products, wasteEvents, deliveries, orderDrafts, handoverNotes, checklistItems, customNote]
  );

  useEffect(() => {
    if (!open) return;
    setError(null);
    setCustomNote('');
    void ensureTeamLoaded();
  }, [open, ensureTeamLoaded]);

  useEffect(() => {
    if (!open) return;
    setRecipientsInput(managerEmails.join(', '));
  }, [open, managerEmails]);

  useEffect(() => {
    if (!open) return;
    setSubjectInput(draft.subject);
  }, [open, draft.subject]);

  if (!open) return null;

  const parsedRecipients = parseRecipientEmails(recipientsInput);

  async function handleConfirmSend(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (parsedRecipients.length === 0) {
      setError('Enter at least one valid manager or owner email address.');
      return;
    }

    let token = googleAccessToken;
    if (!token) {
      token = await connectGoogleWorkspace();
      if (!token) {
        setError('Connect Google Workspace to send the shift handover email via Gmail.');
        return;
      }
    }

    setSending(true);
    try {
      await sendGmailMessage(token, {
        to: parsedRecipients.join(', '),
        subject: subjectInput.trim() || draft.subject,
        body: draft.body,
      });
      playTone('success', store?.settings.sound ?? 'on');
      notify(
        `Sent shift handover summary to ${parsedRecipients.length} recipient${
          parsedRecipients.length === 1 ? '' : 's'
        } via Gmail.`,
        'success'
      );
      onClose();
    } catch (err) {
      if (err instanceof CalendarApiError && err.status === 401) {
        clearWorkspaceToken();
        setError('Your Google session expired. Sign in again to send the handover email.');
      } else {
        setError(err instanceof Error ? err.message : 'Failed to send shift handover email.');
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Send shift handover summary"
        className="w-full sm:max-w-lg max-h-[92vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-white dark:bg-[#151b19] border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden animate-merchant-in"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 shrink-0">
          <div className="flex items-center gap-2.5">
            <Mail className="w-5 h-5 text-[#0e6f4e] dark:text-[#2bb584]" />
            <div>
              <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100 leading-tight">
                Send shift handover
              </h2>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                {draft.shiftLabel} · review recipients and summary before sending via Gmail
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close handover email dialog"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleConfirmSend} className="p-5 space-y-4 overflow-y-auto">
          {/* Compact live stats summary */}
          <dl className="grid grid-cols-3 gap-2 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-[#0d1110]/70 p-3 text-xs tabular-nums">
            <div>
              <dt className="text-[11px] text-neutral-500 dark:text-neutral-400">Urgent (≤2d)</dt>
              <dd className="font-mono font-semibold text-red-600 dark:text-red-400 mt-0.5">
                {draft.stats.urgentUnits} units
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-neutral-500 dark:text-neutral-400">Waste today</dt>
              <dd className="font-mono font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">
                {formatZAR(draft.stats.wasteTodayValue)}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-neutral-500 dark:text-neutral-400">Stock gaps</dt>
              <dd className="font-mono font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">
                {draft.stats.outOfStockCount + draft.stats.lowStockCount} lines
              </dd>
            </div>
          </dl>

          {error && (
            <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="handover-recipients"
              className="flex items-center justify-between text-xs font-medium text-neutral-700 dark:text-neutral-300"
            >
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-neutral-500" />
                To (team managers)
              </span>
              <span className="text-[11px] font-normal text-neutral-500 dark:text-neutral-400 tabular-nums">
                {parsedRecipients.length} recipient{parsedRecipients.length === 1 ? '' : 's'}
              </span>
            </label>
            <input
              id="handover-recipients"
              type="text"
              required
              value={recipientsInput}
              onChange={(e) => setRecipientsInput(e.target.value)}
              placeholder="manager@store.co.za, owner@store.co.za"
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs text-neutral-900 dark:text-neutral-100"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="handover-subject"
              className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
            >
              Subject
            </label>
            <input
              id="handover-subject"
              type="text"
              required
              value={subjectInput}
              onChange={(e) => setSubjectInput(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs text-neutral-900 dark:text-neutral-100"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="handover-note"
              className="block text-xs font-medium text-neutral-700 dark:text-neutral-300"
            >
              Add closing shift note (optional)
            </label>
            <textarea
              id="handover-note"
              rows={2}
              value={customNote}
              onChange={(e) => setCustomNote(e.target.value)}
              placeholder="e.g. Chiller 2 temperature checked at 14:30. Rotated milk crates forward."
              className="w-full p-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs text-neutral-900 dark:text-neutral-100"
            />
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
              Email preview
            </p>
            <pre className="max-h-44 overflow-y-auto whitespace-pre-wrap rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0d1110] p-3 font-mono text-[11px] leading-relaxed text-neutral-700 dark:text-neutral-300">
              {draft.body}
            </pre>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
            <button
              type="button"
              onClick={onClose}
              disabled={sending}
              className="h-10 px-4 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sending || parsedRecipients.length === 0}
              className="h-10 px-4 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center gap-2 disabled:opacity-50"
            >
              {sending ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : googleAccessToken ? (
                <Send className="w-3.5 h-3.5" />
              ) : (
                <GoogleMark className="w-3.5 h-3.5" />
              )}
              {sending
                ? 'Sending...'
                : googleAccessToken
                  ? `Confirm & send to ${parsedRecipients.length}`
                  : 'Connect Google & send'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
