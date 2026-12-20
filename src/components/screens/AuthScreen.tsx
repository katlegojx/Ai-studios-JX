import React, { useState } from 'react';
import { ArrowRight, KeyRound, ShieldCheck } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { STORE_NAME } from '../../lib/constants';
import { GoogleMark } from '../ui/GoogleMark';

export function AuthScreen() {
  const {
    needsInvite,
    firebaseUser,
    authError,
    signInWithGoogle,
    acceptInviteCode,
    enterDemoMode,
    signOutUser,
  } = useApp();

  const [code, setCode] = useState('');
  const [contact, setContact] = useState('');
  const [inviteErr, setInviteErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleAcceptInvite(e: React.FormEvent) {
    e.preventDefault();
    setInviteErr(null);
    setSubmitting(true);
    try {
      await acceptInviteCode(code, contact);
    } catch (err) {
      setInviteErr(err instanceof Error ? err.message : 'Invite code rejected.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f6f7f5] dark:bg-[#0d1110] p-4">
      <div className="w-full max-w-md rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-7 sm:p-8 space-y-6">
        <div>
          <p className="text-xs font-medium text-[#0e6f4e] dark:text-[#2bb584]">
            {STORE_NAME}
          </p>
          <h1 className="font-display text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 mt-1">
            The Merchant
          </h1>
          <p className="text-sm text-neutral-600 dark:text-neutral-400 mt-2 leading-relaxed">
            Stock, expiry alerts, fridge planograms, waste reporting, and team access for one shop.
          </p>
        </div>

        {(authError || inviteErr) && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300"
          >
            {inviteErr || authError}
          </div>
        )}

        {needsInvite && firebaseUser ? (
          <form onSubmit={handleAcceptInvite} className="space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0d1110] p-3.5 text-xs text-neutral-600 dark:text-neutral-400">
              <KeyRound className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584] shrink-0 mt-0.5" />
              <span>
                Signed in as <strong className="text-neutral-900 dark:text-neutral-100">{firebaseUser.email}</strong>. Public sign-up is blocked — enter your one-time invite code from the shop owner.
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                Invite code
              </label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="SPAR-XXXXXX"
                className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm uppercase tracking-wider"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-600 dark:text-neutral-400 mb-1.5">
                Contact number (optional)
              </label>
              <input
                type="tel"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="+27 82 000 0000"
                className="w-full h-11 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-sm font-medium transition-colors"
            >
              {submitting ? 'Verifying invite...' : 'Accept invite & enter'}
            </button>

            <button
              type="button"
              onClick={() => void signOutUser()}
              className="w-full h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium text-neutral-600 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
            >
              Use a different Google account
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="w-full h-11 rounded-lg bg-white dark:bg-[#0d1110] hover:bg-neutral-50 dark:hover:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 text-neutral-900 dark:text-neutral-100 text-sm font-medium inline-flex items-center justify-center gap-2.5 shadow-xs transition-colors"
            >
              <GoogleMark className="w-4 h-4" />
              Sign in with Google
              <ArrowRight className="w-4 h-4 text-neutral-400" />
            </button>

            <button
              type="button"
              onClick={() => enterDemoMode('owner')}
              className="w-full h-10 rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-medium text-neutral-800 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors"
            >
              Explore Demo Mode (local)
            </button>

            <p className="pt-3 border-t border-neutral-100 dark:border-neutral-800 text-xs text-neutral-500 dark:text-neutral-400 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              Invite-only access for owner, managers, and staff.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
