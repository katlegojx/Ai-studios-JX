import { useEffect, useState } from 'react';
import { BellRing, Calendar, CheckSquare, Code2, FileText, LogOut, Mail, Plus, RefreshCw, Sheet, Volume2, X } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { APP_VERSION, STORE_NAME } from '../../lib/constants';
import {
  EXPIRY_REMINDER_SETTINGS_EVENT,
  loadExpiryReminderSettings,
  saveExpiryReminderSettings,
  type ExpiryReminderSettings,
} from '../../lib/expiryReminders';
import { getRoleCapabilities } from '../../lib/rbac';
import { playTone, unlockAudioContext } from '../../lib/utils';
import type { MotionMode, SoundMode, ThemeMode } from '../../types';
import { SyncStatusBadge } from '../ui/OfflineIndicator';
import { PWAInstallButton } from '../ui/PWAInstallButton';
import { RoleMatrixCard } from '../ui/RoleMatrixCard';

export function SettingsScreen() {
  const {
    store,
    effectiveSettings,
    profile,
    demoMode,
    updateUiPreferences,
    updateSettings,
    updateCategories,
    updateSizes,
    signOutUser,
    setSpecToolOpen,
    googleAccessToken,
    openWorkspace,
    notify,
  } = useApp();

  const [newCategory, setNewCategory] = useState('');
  const [newSize, setNewSize] = useState('');
  const [showPasswordHelp, setShowPasswordHelp] = useState(false);
  const [expiryPrefs, setExpiryPrefs] = useState<ExpiryReminderSettings>(() =>
    loadExpiryReminderSettings(profile?.id)
  );

  useEffect(() => {
    setExpiryPrefs(loadExpiryReminderSettings(profile?.id));
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<ExpiryReminderSettings>).detail;
      window.setTimeout(() => {
        if (detail) setExpiryPrefs(detail);
        else setExpiryPrefs(loadExpiryReminderSettings(profile?.id));
      }, 0);
    };
    window.addEventListener(EXPIRY_REMINDER_SETTINGS_EVENT, handler);
    return () => window.removeEventListener(EXPIRY_REMINDER_SETTINGS_EVENT, handler);
  }, [profile?.id]);

  const settings = store?.settings;
  if (!store || !settings) return null;

  const caps = getRoleCapabilities(profile?.role);
  const canEditShopLists = caps.canEditShopLists;

  function generateTelegramCode() {
    const code = `TG-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    void updateSettings({ telegramCode: code, telegramLinked: false });
    notify(`Generated Telegram code ${code}.`, 'success');
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6 animate-merchant-in">
      <div>
        <p className="text-xs text-neutral-500 dark:text-neutral-400">
          Every change takes effect immediately — no save button needed
        </p>
        <h1 className="text-2xl lg:text-3xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 mt-1">
          Settings
        </h1>
      </div>

      {/* Appearance (saved per user) */}
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] divide-y divide-neutral-100 dark:divide-neutral-800">
        <div className="px-5 py-3.5">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Appearance &amp; audio
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
            Personal preferences saved to your account across devices
          </p>
        </div>

        <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Theme</div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400">
              Shop-floor light, back-office dark, or follow device
            </div>
          </div>
          <div className="inline-flex p-1 rounded-lg bg-neutral-100 dark:bg-neutral-900 self-start">
            {(['light', 'dark', 'system'] as ThemeMode[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => void updateUiPreferences({ theme: t })}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                  effectiveSettings.theme === t
                    ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-xs'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Motion</div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400">
              Transitions and progress bar animation
            </div>
          </div>
          <div className="inline-flex p-1 rounded-lg bg-neutral-100 dark:bg-neutral-900 self-start">
            {(['system', 'on', 'off'] as MotionMode[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => void updateUiPreferences({ motion: m })}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                  effectiveSettings.motion === m
                    ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-xs'
                    : 'text-neutral-600 dark:text-neutral-400'
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </div>

        <div className="px-5 py-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">Sound</div>
              <div className="text-xs text-neutral-500 dark:text-neutral-400">
                Dual-tone POS chime on barcode scan and stock save
              </div>
            </div>
            <div className="inline-flex p-1 rounded-lg bg-neutral-100 dark:bg-neutral-900 self-start">
              {(['on', 'off'] as SoundMode[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    if (s === 'on') {
                      unlockAudioContext();
                      playTone('scan-match', 'on');
                    }
                    void updateUiPreferences({ sound: s });
                  }}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                    effectiveSettings.sound === s
                      ? 'bg-white dark:bg-[#151b19] text-neutral-900 dark:text-neutral-100 shadow-xs'
                      : 'text-neutral-600 dark:text-neutral-400'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={effectiveSettings.sound !== 'on'}
              onClick={() => {
                unlockAudioContext();
                playTone('scan-match', effectiveSettings.sound);
              }}
              className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Volume2 className="w-3.5 h-3.5 text-[#0e6f4e] dark:text-[#2bb584]" />
              Preview match beep
            </button>
            <button
              type="button"
              disabled={effectiveSettings.sound !== 'on'}
              onClick={() => {
                unlockAudioContext();
                playTone('scan-new', effectiveSettings.sound);
              }}
              className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-neutral-700 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Volume2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              Preview new barcode beep
            </button>
          </div>
        </div>
      </section>

      {/* Shop lists (Categories & Sizes used by Add) */}
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] divide-y divide-neutral-100 dark:divide-neutral-800">
        <div className="px-5 py-3.5">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Shop
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
            {canEditShopLists
              ? 'Editable category and size lists synced directly to the Add dropdowns'
              : 'Read-only category and size lists used in the Add dropdowns'}
          </p>
        </div>

        <div className="p-5 space-y-3">
          <div className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
            Categories ({store.categories.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {store.categories.map((cat) => (
              <span
                key={cat}
                className="inline-flex items-center gap-1.5 pl-3 pr-2 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0d1110] text-xs text-neutral-800 dark:text-neutral-200"
              >
                <span>{cat}</span>
                {canEditShopLists && (
                  <button
                    type="button"
                    aria-label={`Remove category ${cat}`}
                    onClick={() => void updateCategories(store.categories.filter((c) => c !== cat))}
                    className="text-neutral-400 hover:text-red-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </span>
            ))}
          </div>
          {canEditShopLists && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newCategory.trim()) return;
                void updateCategories([...store.categories, newCategory.trim()]);
                setNewCategory('');
              }}
              className="flex gap-2 max-w-sm pt-1"
            >
              <input
                type="text"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                placeholder="Add category..."
                className="flex-1 h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1 hover:bg-neutral-50 dark:hover:bg-neutral-800"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </form>
          )}
        </div>

        <div className="p-5 space-y-3">
          <div className="text-xs font-medium text-neutral-600 dark:text-neutral-400">
            Sizes ({store.sizes.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {store.sizes.map((sz) => (
              <span
                key={sz}
                className="inline-flex items-center gap-1.5 pl-3 pr-2 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-[#0d1110] text-xs font-mono text-neutral-800 dark:text-neutral-200"
              >
                <span>{sz}</span>
                {canEditShopLists && (
                  <button
                    type="button"
                    aria-label={`Remove size ${sz}`}
                    onClick={() => void updateSizes(store.sizes.filter((s) => s !== sz))}
                    className="text-neutral-400 hover:text-red-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </span>
            ))}
          </div>
          {canEditShopLists && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newSize.trim()) return;
                void updateSizes([...store.sizes, newSize.trim()]);
                setNewSize('');
              }}
              className="flex gap-2 max-w-sm pt-1"
            >
              <input
                type="text"
                value={newSize}
                onChange={(e) => setNewSize(e.target.value)}
                placeholder="Add size (e.g. 750ml)..."
                className="flex-1 h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs font-mono"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1 hover:bg-neutral-50 dark:hover:bg-neutral-800"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </form>
          )}
        </div>
      </section>

      {/* Notifications (Owner & Manager) */}
      {caps.canEditDailyEmailSettings && (
        <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] divide-y divide-neutral-100 dark:divide-neutral-800">
          <div className="px-5 py-3.5">
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Notifications
            </h2>
          </div>
          <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                Daily expiry email
              </div>
              <div className="text-xs text-neutral-500 dark:text-neutral-400">
                Morning summary of 2-day and 7-day risks
              </div>
            </div>
            <div className="flex items-center gap-3">
              <input
                type="time"
                aria-label="Daily email time"
                value={settings.dailyEmailTime || '06:30'}
                onChange={(e) => void updateSettings({ dailyEmailTime: e.target.value })}
                className="h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-xs tabular-nums"
              />
              <button
                type="button"
                role="switch"
                aria-checked={settings.dailyEmailEnabled}
                onClick={() => void updateSettings({ dailyEmailEnabled: !settings.dailyEmailEnabled })}
                className={`h-9 px-3 rounded-lg text-xs font-medium border transition-colors ${
                  settings.dailyEmailEnabled
                    ? 'bg-[#e7f3ee] dark:bg-[#132b23] border-[#0e6f4e]/40 text-[#0e6f4e] dark:text-[#2bb584]'
                    : 'border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400'
                }`}
              >
                {settings.dailyEmailEnabled ? 'On' : 'Off'}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Connections (Owner & Manager) */}
      {caps.canUseWorkspace && (
        <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] divide-y divide-neutral-100 dark:divide-neutral-800">
        <div className="px-5 py-3.5 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              Connections
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              {googleAccessToken
                ? 'Google Workspace connected in memory for this session'
                : 'Connect Google Workspace to sync Calendar, Gmail, Sheets, Docs, and Tasks'}
            </p>
          </div>
        </div>
        <div className="px-5 py-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => openWorkspace('calendar')}
            className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800"
          >
            <Calendar className="w-3.5 h-3.5" />
            Calendar
          </button>
          <button
            type="button"
            onClick={() => openWorkspace('gmail')}
            className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800"
          >
            <Mail className="w-3.5 h-3.5" />
            Gmail
          </button>
          <button
            type="button"
            onClick={() => openWorkspace('sheets')}
            className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800"
          >
            <Sheet className="w-3.5 h-3.5" />
            Sheets
          </button>
          <button
            type="button"
            onClick={() => openWorkspace('docs')}
            className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800"
          >
            <FileText className="w-3.5 h-3.5" />
            Docs
          </button>
          <button
            type="button"
            onClick={() => openWorkspace('tasks')}
            className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800"
          >
            <CheckSquare className="w-3.5 h-3.5" />
            Tasks
          </button>
        </div>
        <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
              <BellRing className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584] shrink-0" />
              Auto expiry calendar reminders
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
              {expiryPrefs.enabled
                ? `Active · ≤ ${expiryPrefs.thresholdDays}d left · ${
                    expiryPrefs.leadDays === 0 ? 'expiry morning' : `${expiryPrefs.leadDays}d before`
                  } at ${expiryPrefs.reminderTime}`
                : 'Automatically schedule Google Calendar reminders for high-risk batches'}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openWorkspace('calendar')}
              className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:bg-neutral-50 dark:hover:bg-neutral-800"
            >
              Configure
            </button>
            <button
              type="button"
              onClick={() => {
                if (!expiryPrefs.enabled && !googleAccessToken) {
                  openWorkspace('calendar');
                  notify('Sign in with Google to enable automatic expiry reminders.', 'neutral');
                  return;
                }
                const next = { ...expiryPrefs, enabled: !expiryPrefs.enabled };
                setExpiryPrefs(next);
                saveExpiryReminderSettings(profile?.id, next);
                notify(
                  next.enabled
                    ? 'Automatic Google Calendar expiry reminders turned on.'
                    : 'Automatic Google Calendar expiry reminders turned off.',
                  'success'
                );
              }}
              className={`h-9 px-3.5 rounded-lg text-xs font-medium border transition-colors ${
                expiryPrefs.enabled
                  ? 'bg-[#e7f3ee] dark:bg-[#132b23] border-[#0e6f4e]/40 text-[#0e6f4e] dark:text-[#2bb584]'
                  : 'border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400'
              }`}
            >
              {expiryPrefs.enabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>
        <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
              Telegram one-time link code
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400">
              {caps.canManageTelegram
                ? 'Send this code to your shop Telegram bot for floor alerts'
                : 'Owner-only setting'}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {settings.telegramCode && (
              <span className="font-mono text-xs font-semibold px-2.5 py-1.5 rounded-lg bg-neutral-100 dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100">
                {settings.telegramCode}
              </span>
            )}
            {caps.canManageTelegram && (
              <button
                type="button"
                onClick={generateTelegramCode}
                className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800 whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {settings.telegramCode ? 'New code' : 'Generate code'}
              </button>
            )}
          </div>
        </div>
        </section>
      )}

      {/* Account */}
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] divide-y divide-neutral-100 dark:divide-neutral-800">
        <div className="px-5 py-3.5">
          <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Account
          </h2>
        </div>
        <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
              {profile?.name}
            </div>
            <div className="text-xs text-neutral-500 dark:text-neutral-400">
              {profile?.email} · {profile?.role}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowPasswordHelp((v) => !v)}
              className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:bg-neutral-50 dark:hover:bg-neutral-800"
            >
              Change password
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="h-9 px-3 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        </div>
        {showPasswordHelp && (
          <div className="px-5 py-3 text-xs text-neutral-600 dark:text-neutral-400 bg-neutral-50 dark:bg-[#0d1110]">
            This shop uses Google Sign-In. Update your password directly in your Google Account security settings.
          </div>
        )}
      </section>

      {/* About & Offline PWA */}
      <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5 text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            <span>The Merchant · {STORE_NAME}</span>
            <SyncStatusBadge />
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 font-mono">
            Version {APP_VERSION} · Offline chiller cache enabled
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <PWAInstallButton />
          {caps.canRunSpecAnalyzer && (
            <button
              type="button"
              onClick={() => setSpecToolOpen(true)}
              className="h-9 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800 whitespace-nowrap"
            >
              <Code2 className="w-3.5 h-3.5" />
              Open spec analyzer
            </button>
          )}
        </div>
      </section>

      <RoleMatrixCard currentRole={profile?.role} />
    </div>
  );
}
