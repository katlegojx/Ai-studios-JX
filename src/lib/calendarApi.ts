export interface GoogleCalendarSummary {
  id: string;
  summary: string;
  description?: string;
  primary?: boolean;
  accessRole?: string;
  backgroundColor?: string;
  timeZone?: string;
}

export interface GoogleCalendarEventDateTime {
  dateTime?: string;
  date?: string;
  timeZone?: string;
}

export interface GoogleCalendarEvent {
  id: string;
  summary?: string;
  description?: string;
  location?: string;
  status?: string;
  htmlLink?: string;
  colorId?: string;
  start?: GoogleCalendarEventDateTime;
  end?: GoogleCalendarEventDateTime;
  extendedProperties?: {
    private?: Record<string, string>;
    shared?: Record<string, string>;
  };
}

export interface CalendarEventInput {
  summary: string;
  description?: string;
  location?: string;
  startIso: string; // YYYY-MM-DDTHH:mm (local) or YYYY-MM-DD for all-day
  endIso: string;
  allDay?: boolean;
  colorId?: string;
  reminderMinutes?: number[];
  privateProperties?: Record<string, string>;
}

export const MERCHANT_EXPIRY_SOURCE = 'sediba-spar-expiry';

export class CalendarApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'CalendarApiError';
    this.status = status;
  }
}

const API_BASE = 'https://www.googleapis.com/calendar/v3';

function getLocalTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Johannesburg';
  } catch {
    return 'Africa/Johannesburg';
  }
}

function buildEventBody(input: CalendarEventInput) {
  const timeZone = getLocalTimeZone();
  const baseExtras: Record<string, unknown> = {};
  if (input.colorId) baseExtras.colorId = input.colorId;
  if (input.reminderMinutes && input.reminderMinutes.length > 0) {
    baseExtras.reminders = {
      useDefault: false,
      overrides: input.reminderMinutes.map((minutes) => ({ method: 'popup', minutes })),
    };
  }
  if (input.privateProperties && Object.keys(input.privateProperties).length > 0) {
    baseExtras.extendedProperties = { private: input.privateProperties };
  }

  if (input.allDay) {
    return {
      summary: input.summary.trim(),
      description: input.description?.trim() || undefined,
      location: input.location?.trim() || undefined,
      start: { date: input.startIso.slice(0, 10) },
      end: { date: input.endIso.slice(0, 10) },
      ...baseExtras,
    };
  }
  const startDate = new Date(input.startIso);
  const endDate = new Date(input.endIso);
  const safeEnd =
    Number.isNaN(endDate.getTime()) || endDate.getTime() <= startDate.getTime()
      ? new Date(startDate.getTime() + 30 * 60000)
      : endDate;
  return {
    summary: input.summary.trim(),
    description: input.description?.trim() || undefined,
    location: input.location?.trim() || undefined,
    start: { dateTime: startDate.toISOString(), timeZone },
    end: { dateTime: safeEnd.toISOString(), timeZone },
    ...baseExtras,
  };
}

async function calendarFetch<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });

  if (!res.ok) {
    let message = `Google Calendar request failed (${res.status}).`;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json?.error?.message) message = json.error.message;
    } catch {
      // keep fallback message
    }
    throw new CalendarApiError(res.status, message);
  }

  if (res.status === 204) {
    return undefined as unknown as T;
  }
  return (await res.json()) as T;
}

export async function listCalendars(accessToken: string): Promise<GoogleCalendarSummary[]> {
  const data = await calendarFetch<{ items?: GoogleCalendarSummary[] }>(
    accessToken,
    '/users/me/calendarList?minAccessRole=reader'
  );
  return Array.isArray(data.items) ? data.items : [];
}

export async function listUpcomingEvents(
  accessToken: string,
  calendarId: string,
  maxResults = 25
): Promise<GoogleCalendarEvent[]> {
  const params = new URLSearchParams({
    singleEvents: 'true',
    orderBy: 'startTime',
    timeMin: new Date(Date.now() - 2 * 3600000).toISOString(),
    maxResults: String(Math.min(50, Math.max(1, maxResults))),
  });
  const data = await calendarFetch<{ items?: GoogleCalendarEvent[] }>(
    accessToken,
    `/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`
  );
  return Array.isArray(data.items) ? data.items : [];
}

export async function listExpiryReminderEvents(
  accessToken: string,
  calendarId: string
): Promise<GoogleCalendarEvent[]> {
  const params = new URLSearchParams({
    singleEvents: 'true',
    privateExtendedProperty: `merchantSource=${MERCHANT_EXPIRY_SOURCE}`,
    timeMin: new Date(Date.now() - 21 * 86400000).toISOString(),
    maxResults: '250',
  });
  const data = await calendarFetch<{ items?: GoogleCalendarEvent[] }>(
    accessToken,
    `/calendars/${encodeURIComponent(calendarId)}/events?${params.toString()}`
  );
  return Array.isArray(data.items) ? data.items : [];
}

export async function createCalendarEvent(
  accessToken: string,
  calendarId: string,
  input: CalendarEventInput
): Promise<GoogleCalendarEvent> {
  return calendarFetch<GoogleCalendarEvent>(
    accessToken,
    `/calendars/${encodeURIComponent(calendarId)}/events`,
    {
      method: 'POST',
      body: JSON.stringify(buildEventBody(input)),
    }
  );
}

export async function updateCalendarEvent(
  accessToken: string,
  calendarId: string,
  eventId: string,
  input: CalendarEventInput
): Promise<GoogleCalendarEvent> {
  return calendarFetch<GoogleCalendarEvent>(
    accessToken,
    `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(buildEventBody(input)),
    }
  );
}

export async function deleteCalendarEvent(
  accessToken: string,
  calendarId: string,
  eventId: string
): Promise<void> {
  await calendarFetch<void>(
    accessToken,
    `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    { method: 'DELETE' }
  );
}
