import { CalendarApiError } from './calendarApi';

export interface DriveDocumentFile {
  id: string;
  name: string;
  modifiedTime?: string;
}

export interface GoogleDocDetail {
  documentId: string;
  title: string;
  text: string;
  endIndex: number;
}

const DRIVE_BASE = 'https://www.googleapis.com/drive/v3';
const DOCS_BASE = 'https://docs.googleapis.com/v1/documents';

async function docsFetch<T>(
  accessToken: string,
  url: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
  if (!res.ok) {
    let message = `Google Docs request failed (${res.status}).`;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json?.error?.message) message = json.error.message;
    } catch {
      // keep fallback
    }
    throw new CalendarApiError(res.status, message);
  }
  return (await res.json()) as T;
}

interface DocsParagraphElement {
  textRun?: { content?: string };
}

interface DocsStructuralElement {
  endIndex?: number;
  paragraph?: { elements?: DocsParagraphElement[] };
  table?: {
    tableRows?: {
      tableCells?: { content?: DocsStructuralElement[] }[];
    }[];
  };
}

function extractTextFromElements(elements: DocsStructuralElement[] = []): string {
  const parts: string[] = [];
  for (const el of elements) {
    if (el.paragraph?.elements) {
      for (const pe of el.paragraph.elements) {
        if (pe.textRun?.content) parts.push(pe.textRun.content);
      }
    } else if (el.table?.tableRows) {
      for (const row of el.table.tableRows) {
        const cellTexts = (row.tableCells || []).map((cell) =>
          extractTextFromElements(cell.content || []).trim().replace(/\n+/g, ' ')
        );
        parts.push(`${cellTexts.join(' | ')}\n`);
      }
    }
  }
  return parts.join('');
}

export async function listUserDocs(
  accessToken: string,
  pageSize = 20
): Promise<DriveDocumentFile[]> {
  const q = "mimeType='application/vnd.google-apps.document' and trashed=false";
  const params = new URLSearchParams({
    q,
    pageSize: String(Math.min(50, Math.max(1, pageSize))),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,modifiedTime)',
  });
  const data = await docsFetch<{ files?: DriveDocumentFile[] }>(
    accessToken,
    `${DRIVE_BASE}/files?${params.toString()}`
  );
  return Array.isArray(data.files) ? data.files : [];
}

export async function getDocumentContent(
  accessToken: string,
  documentId: string
): Promise<GoogleDocDetail> {
  const data = await docsFetch<{
    documentId: string;
    title?: string;
    body?: { content?: DocsStructuralElement[] };
  }>(accessToken, `${DOCS_BASE}/${encodeURIComponent(documentId)}`);

  const content = data.body?.content || [];
  const lastEnd = content.length > 0 ? content[content.length - 1].endIndex || 2 : 2;
  return {
    documentId: data.documentId,
    title: data.title || 'Untitled document',
    text: extractTextFromElements(content).trim(),
    endIndex: Math.max(1, lastEnd - 1),
  };
}

export async function createDocumentWithText(
  accessToken: string,
  title: string,
  bodyText: string
): Promise<{ documentId: string; title: string }> {
  const created = await docsFetch<{ documentId: string; title: string }>(
    accessToken,
    DOCS_BASE,
    {
      method: 'POST',
      body: JSON.stringify({ title: title.trim() }),
    }
  );

  if (bodyText.trim()) {
    await docsFetch(
      accessToken,
      `${DOCS_BASE}/${encodeURIComponent(created.documentId)}:batchUpdate`,
      {
        method: 'POST',
        body: JSON.stringify({
          requests: [
            {
              insertText: {
                location: { index: 1 },
                text: bodyText,
              },
            },
          ],
        }),
      }
    );
  }
  return created;
}

export async function appendTextToDocument(
  accessToken: string,
  documentId: string,
  insertionIndex: number,
  textToAppend: string
): Promise<void> {
  const safeIndex = Math.max(1, insertionIndex);
  const formatted = `\n${textToAppend}`;
  await docsFetch(
    accessToken,
    `${DOCS_BASE}/${encodeURIComponent(documentId)}:batchUpdate`,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [
          {
            insertText: {
              location: { index: safeIndex },
              text: formatted,
            },
          },
        ],
      }),
    }
  );
}
