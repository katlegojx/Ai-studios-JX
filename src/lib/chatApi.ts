import { CalendarApiError } from './calendarApi';
import firebaseConfig from '../../firebase-applet-config.json';

export interface GoogleChatSpace {
  name: string;
  displayName: string;
  spaceType?: string;
  spaceUri?: string;
  singleUserBotDm?: boolean;
}

export interface GoogleChatMessage {
  name: string;
  text: string;
  createTime?: string;
  senderName: string;
  senderType?: string;
  threadName?: string;
}

const CHAT_BASE = 'https://chat.googleapis.com/v1';
const FIREBASE_PROJECT_ID =
  (firebaseConfig as { projectId?: string }).projectId || 'gen-lang-client-0185931662';

export const CHAT_APP_CONFIG_URL = `https://console.cloud.google.com/apis/api/chat.googleapis.com/hangouts-chat?project=${encodeURIComponent(FIREBASE_PROJECT_ID)}`;

function encodeResourcePath(name: string): string {
  return name
    .trim()
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function isChatAppNotConfiguredError(err: unknown): boolean {
  if (!(err instanceof CalendarApiError)) return false;
  if (err.status === 404 && /chat app not found|configure the app/i.test(err.message)) {
    return true;
  }
  return /google chat app not found/i.test(err.message);
}

async function chatFetch<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(`${CHAT_BASE}/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    let message = `Google Chat request failed (${res.status}).`;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json?.error?.message) message = json.error.message;
    } catch {
      // keep fallback
    }
    throw new CalendarApiError(res.status, message);
  }
  if (res.status === 204) {
    return {} as T;
  }
  const text = await res.text();
  if (!text) return {} as T;
  return JSON.parse(text) as T;
}

interface RawSpace {
  name?: string;
  displayName?: string;
  spaceType?: string;
  type?: string;
  spaceUri?: string;
  singleUserBotDm?: boolean;
}

interface RawMessage {
  name?: string;
  text?: string;
  formattedText?: string;
  createTime?: string;
  sender?: {
    displayName?: string;
    name?: string;
    type?: string;
  };
  thread?: {
    name?: string;
  };
}

export async function listChatSpaces(
  accessToken: string,
  pageSize = 25
): Promise<GoogleChatSpace[]> {
  const params = new URLSearchParams({
    pageSize: String(Math.min(100, Math.max(1, pageSize))),
  });
  const data = await chatFetch<{ spaces?: RawSpace[] }>(
    accessToken,
    `spaces?${params.toString()}`
  );
  return (data.spaces || [])
    .filter((s) => Boolean(s.name))
    .map((s) => {
      const kind = s.spaceType || s.type || 'SPACE';
      const fallbackLabel =
        kind === 'DIRECT_MESSAGE' ? 'Direct message' : kind === 'GROUP_CHAT' ? 'Group chat' : 'Untitled space';
      return {
        name: s.name as string,
        displayName: s.displayName?.trim() || fallbackLabel,
        spaceType: kind,
        spaceUri: s.spaceUri,
        singleUserBotDm: s.singleUserBotDm,
      };
    });
}

export async function createChatSpace(
  accessToken: string,
  displayName: string
): Promise<GoogleChatSpace> {
  const cleanName = displayName.trim();
  const data = await chatFetch<RawSpace>(accessToken, 'spaces', {
    method: 'POST',
    body: JSON.stringify({
      spaceType: 'SPACE',
      displayName: cleanName,
    }),
  });
  return {
    name: data.name || '',
    displayName: data.displayName?.trim() || cleanName,
    spaceType: data.spaceType || 'SPACE',
    spaceUri: data.spaceUri,
  };
}

export async function listSpaceMessages(
  accessToken: string,
  spaceName: string,
  pageSize = 30
): Promise<GoogleChatMessage[]> {
  const safePath = encodeResourcePath(spaceName);
  const params = new URLSearchParams({
    pageSize: String(Math.min(100, Math.max(1, pageSize))),
    orderBy: 'createTime desc',
  });
  const data = await chatFetch<{ messages?: RawMessage[] }>(
    accessToken,
    `${safePath}/messages?${params.toString()}`
  );
  return (data.messages || [])
    .filter((m) => Boolean(m.name))
    .map((m) => ({
      name: m.name as string,
      text: (m.text || m.formattedText || '').trim() || '(No text content)',
      createTime: m.createTime,
      senderName: m.sender?.displayName?.trim() || (m.sender?.type === 'BOT' ? 'Bot' : 'Team member'),
      senderType: m.sender?.type,
      threadName: m.thread?.name,
    }));
}

export async function sendChatMessage(
  accessToken: string,
  spaceName: string,
  text: string
): Promise<GoogleChatMessage> {
  const safePath = encodeResourcePath(spaceName);
  const data = await chatFetch<RawMessage>(accessToken, `${safePath}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      text: text.trim(),
    }),
  });
  return {
    name: data.name || '',
    text: (data.text || text).trim(),
    createTime: data.createTime,
    senderName: data.sender?.displayName?.trim() || 'You',
    senderType: data.sender?.type,
    threadName: data.thread?.name,
  };
}

export async function deleteChatMessage(
  accessToken: string,
  messageName: string
): Promise<void> {
  const safePath = encodeResourcePath(messageName);
  await chatFetch<void>(accessToken, safePath, {
    method: 'DELETE',
  });
}
