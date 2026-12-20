import { CalendarApiError } from './calendarApi';

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to: string;
  date: string;
  snippet: string;
  labelIds: string[];
}

export interface GmailSendInput {
  to: string;
  subject: string;
  body: string;
}

const GMAIL_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

async function gmailFetch<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(`${GMAIL_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    let message = `Gmail request failed (${res.status}).`;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json?.error?.message) message = json.error.message;
    } catch {
      // keep fallback
    }
    throw new CalendarApiError(res.status, message);
  }
  if (res.status === 204) return undefined as unknown as T;
  return (await res.json()) as T;
}

function getHeader(headers: { name?: string; value?: string }[] | undefined, name: string): string {
  const match = headers?.find((h) => h.name?.toLowerCase() === name.toLowerCase());
  return match?.value || '';
}

function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  bytes.forEach((b) => {
    binary += String.fromCharCode(b);
  });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function listGmailMessages(
  accessToken: string,
  query = '',
  maxResults = 15
): Promise<GmailMessageSummary[]> {
  const params = new URLSearchParams({
    maxResults: String(Math.min(25, Math.max(1, maxResults))),
  });
  if (query.trim()) params.set('q', query.trim());

  const list = await gmailFetch<{ messages?: { id: string; threadId: string }[] }>(
    accessToken,
    `/messages?${params.toString()}`
  );
  const items = list.messages || [];
  if (items.length === 0) return [];

  const details = await Promise.all(
    items.map((m) =>
      gmailFetch<{
        id: string;
        threadId: string;
        snippet?: string;
        labelIds?: string[];
        payload?: { headers?: { name?: string; value?: string }[] };
      }>(
        accessToken,
        `/messages/${encodeURIComponent(m.id)}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Date`
      )
    )
  );

  return details.map((d) => ({
    id: d.id,
    threadId: d.threadId,
    subject: getHeader(d.payload?.headers, 'Subject') || '(No subject)',
    from: getHeader(d.payload?.headers, 'From'),
    to: getHeader(d.payload?.headers, 'To'),
    date: getHeader(d.payload?.headers, 'Date'),
    snippet: d.snippet || '',
    labelIds: d.labelIds || [],
  }));
}

export async function sendGmailMessage(
  accessToken: string,
  input: GmailSendInput
): Promise<{ id: string }> {
  const cleanTo = input.to.trim();
  const cleanSubject = input.subject.trim().replace(/[\r\n]+/g, ' ');
  const mime = [
    `To: ${cleanTo}`,
    `Subject: ${cleanSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    '',
    input.body,
  ].join('\r\n');

  return gmailFetch<{ id: string }>(accessToken, '/messages/send', {
    method: 'POST',
    body: JSON.stringify({ raw: encodeBase64Url(mime) }),
  });
}

export async function trashGmailMessage(
  accessToken: string,
  messageId: string
): Promise<void> {
  await gmailFetch(accessToken, `/messages/${encodeURIComponent(messageId)}/trash`, {
    method: 'POST',
  });
}
