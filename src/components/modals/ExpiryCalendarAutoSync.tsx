import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../contexts/AppContext';
import { CalendarApiError } from '../../lib/calendarApi';
import {
  EXPIRY_REMINDER_SETTINGS_EVENT,
  getHighRiskBatches,
  loadExpiryReminderSettings,
  syncExpiryRemindersToCalendar,
  type ExpiryReminderSettings,
} from '../../lib/expiryReminders';

/**
 * Background watcher that automatically creates Google Calendar reminders
 * for high-risk stock batches whenever the user enables auto-reminders and
 * holds an active in-memory Google Workspace access token.
 */
export function ExpiryCalendarAutoSync() {
  const {
    profile,
    products,
    googleAccessToken,
    preferredCalendarId,
    clearWorkspaceToken,
    notify,
  } = useApp();

  const [settings, setSettings] = useState<ExpiryReminderSettings>(() =>
    loadExpiryReminderSettings(profile?.id)
  );
  const syncingRef = useRef(false);
  const syncedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setSettings(loadExpiryReminderSettings(profile?.id));
  }, [profile?.id]);

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<ExpiryReminderSettings>).detail;
      window.setTimeout(() => {
        if (detail) {
          setSettings(detail);
        } else {
          setSettings(loadExpiryReminderSettings(profile?.id));
        }
      }, 0);
    };
    window.addEventListener(EXPIRY_REMINDER_SETTINGS_EVENT, handler);
    return () => window.removeEventListener(EXPIRY_REMINDER_SETTINGS_EVENT, handler);
  }, [profile?.id]);

  // Reset in-memory synced keys if the target calendar changes or token clears
  useEffect(() => {
    syncedKeysRef.current.clear();
  }, [preferredCalendarId, googleAccessToken]);

  useEffect(() => {
    if (!settings.enabled || !googleAccessToken || products.length === 0) return;

    const batches = getHighRiskBatches(products, settings.thresholdDays, settings.leadDays);
    const hasUnsyncedCandidate = batches.some((b) => !syncedKeysRef.current.has(b.batchKey));
    if (!hasUnsyncedCandidate || syncingRef.current) return;

    const timer = window.setTimeout(async () => {
      if (syncingRef.current || !googleAccessToken) return;
      syncingRef.current = true;
      try {
        const result = await syncExpiryRemindersToCalendar({
          accessToken: googleAccessToken,
          calendarId: preferredCalendarId || 'primary',
          products,
          settings,
          knownKeys: syncedKeysRef.current,
        });
        batches.forEach((b) => syncedKeysRef.current.add(b.batchKey));
        if (result.createdCount > 0) {
          notify(
            `Auto-created ${result.createdCount} Google Calendar expiry reminder${
              result.createdCount === 1 ? '' : 's'
            }.`,
            'success'
          );
        }
      } catch (err) {
        if (err instanceof CalendarApiError && err.status === 401) {
          clearWorkspaceToken();
        }
      } finally {
        syncingRef.current = false;
      }
    }, 1800);

    return () => window.clearTimeout(timer);
  }, [
    clearWorkspaceToken,
    googleAccessToken,
    notify,
    preferredCalendarId,
    products,
    settings,
  ]);

  return null;
}
