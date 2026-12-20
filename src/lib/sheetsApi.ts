import { CalendarApiError } from './calendarApi';

export interface DriveSpreadsheetFile {
  id: string;
  name: string;
  modifiedTime?: string;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  sheets: { sheetId: number; title: string; rowCount: number; columnCount: number }[];
}

const DRIVE_BASE = 'https://www.googleapis.com/drive/v3';
const SHEETS_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

async function wsFetch<T>(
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
    let message = `Google Sheets request failed (${res.status}).`;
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

export async function listUserSpreadsheets(
  accessToken: string,
  pageSize = 20
): Promise<DriveSpreadsheetFile[]> {
  const q = "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false";
  const params = new URLSearchParams({
    q,
    pageSize: String(Math.min(50, Math.max(1, pageSize))),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,modifiedTime)',
  });
  const data = await wsFetch<{ files?: DriveSpreadsheetFile[] }>(
    accessToken,
    `${DRIVE_BASE}/files?${params.toString()}`
  );
  return Array.isArray(data.files) ? data.files : [];
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const data = await wsFetch<{
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: {
      properties?: {
        sheetId?: number;
        title?: string;
        gridProperties?: { rowCount?: number; columnCount?: number };
      };
    }[];
  }>(
    accessToken,
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,properties.title,sheets.properties(sheetId,title,gridProperties)`
  );
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Untitled spreadsheet',
    sheets: (data.sheets || []).map((s, idx) => ({
      sheetId: s.properties?.sheetId ?? idx,
      title: s.properties?.title || `Tab ${idx + 1}`,
      rowCount: s.properties?.gridProperties?.rowCount ?? 0,
      columnCount: s.properties?.gridProperties?.columnCount ?? 0,
    })),
  };
}

export async function readSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  rangeSuffix = 'A1:Z50'
): Promise<string[][]> {
  const quoted = `'${sheetTitle.replace(/'/g, "''")}'!${rangeSuffix}`;
  const data = await wsFetch<{ values?: string[][] }>(
    accessToken,
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(quoted)}`
  );
  return Array.isArray(data.values) ? data.values : [];
}

export async function createSpreadsheetWithRows(
  accessToken: string,
  title: string,
  tabTitle: string,
  rows: (string | number)[][]
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  const created = await wsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
  }>(accessToken, SHEETS_BASE, {
    method: 'POST',
    body: JSON.stringify({
      properties: { title },
      sheets: [{ properties: { title: tabTitle } }],
    }),
  });

  if (rows.length > 0) {
    const range = `'${tabTitle.replace(/'/g, "''")}'!A1`;
    await wsFetch(
      accessToken,
      `${SHEETS_BASE}/${encodeURIComponent(created.spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
      {
        method: 'PUT',
        body: JSON.stringify({ values: rows }),
      }
    );
  }
  return created;
}

export async function overwriteSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string,
  rows: (string | number)[][]
): Promise<void> {
  const range = `'${sheetTitle.replace(/'/g, "''")}'!A1`;
  await wsFetch(
    accessToken,
    `${SHEETS_BASE}/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    {
      method: 'PUT',
      body: JSON.stringify({ values: rows }),
    }
  );
}
