import { CalendarApiError } from './calendarApi';

export interface GoogleTaskList {
  id: string;
  title: string;
  updated?: string;
}

export interface GoogleTaskItem {
  id: string;
  title: string;
  notes?: string;
  due?: string;
  status: 'needsAction' | 'completed';
  completed?: string;
}

export interface CreateTaskInput {
  title: string;
  notes?: string;
  dueDate?: string; // YYYY-MM-DD
}

const TASKS_BASE = 'https://tasks.googleapis.com/tasks/v1';

async function tasksFetch<T>(
  accessToken: string,
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(`${TASKS_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    let message = `Google Tasks request failed (${res.status}).`;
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

export async function listTaskLists(accessToken: string): Promise<GoogleTaskList[]> {
  const data = await tasksFetch<{ items?: GoogleTaskList[] }>(
    accessToken,
    '/users/@me/lists?maxResults=20'
  );
  return Array.isArray(data.items) ? data.items : [];
}

export async function listTasksInList(
  accessToken: string,
  taskListId: string
): Promise<GoogleTaskItem[]> {
  const data = await tasksFetch<{ items?: GoogleTaskItem[] }>(
    accessToken,
    `/lists/${encodeURIComponent(taskListId)}/tasks?showCompleted=true&maxResults=40`
  );
  return Array.isArray(data.items) ? data.items : [];
}

export async function createGoogleTask(
  accessToken: string,
  taskListId: string,
  input: CreateTaskInput
): Promise<GoogleTaskItem> {
  const body: Record<string, unknown> = {
    title: input.title.trim(),
    notes: input.notes?.trim() || undefined,
  };
  if (input.dueDate) {
    body.due = `${input.dueDate.slice(0, 10)}T00:00:00.000Z`;
  }
  return tasksFetch<GoogleTaskItem>(
    accessToken,
    `/lists/${encodeURIComponent(taskListId)}/tasks`,
    {
      method: 'POST',
      body: JSON.stringify(body),
    }
  );
}

export async function toggleGoogleTaskStatus(
  accessToken: string,
  taskListId: string,
  taskId: string,
  nextStatus: 'needsAction' | 'completed'
): Promise<GoogleTaskItem> {
  return tasksFetch<GoogleTaskItem>(
    accessToken,
    `/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status: nextStatus,
        completed: nextStatus === 'completed' ? new Date().toISOString() : null,
      }),
    }
  );
}

export async function deleteGoogleTask(
  accessToken: string,
  taskListId: string,
  taskId: string
): Promise<void> {
  await tasksFetch<void>(
    accessToken,
    `/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(taskId)}`,
    { method: 'DELETE' }
  );
}
