import { CalendarApiError } from './calendarApi';

export interface DrivePresentationFile {
  id: string;
  name: string;
  modifiedTime?: string;
}

export interface GoogleSlideSummary {
  objectId: string;
  index: number;
  title: string;
  textPreview: string;
}

export interface GooglePresentationDetail {
  presentationId: string;
  title: string;
  slides: GoogleSlideSummary[];
}

const DRIVE_BASE = 'https://www.googleapis.com/drive/v3';
const SLIDES_BASE = 'https://slides.googleapis.com/v1/presentations';

async function slidesFetch<T>(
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
    let message = `Google Slides request failed (${res.status}).`;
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

interface RawTextElement {
  textRun?: {
    content?: string;
  };
}

interface RawPageElement {
  objectId?: string;
  shape?: {
    placeholder?: {
      type?: string;
    };
    text?: {
      textElements?: RawTextElement[];
    };
  };
}

interface RawSlide {
  objectId?: string;
  pageElements?: RawPageElement[];
}

interface RawPresentation {
  presentationId: string;
  title?: string;
  slides?: RawSlide[];
}

function extractElementText(el: RawPageElement): string {
  const parts = (el.shape?.text?.textElements || [])
    .map((te) => te.textRun?.content || '')
    .join('');
  return parts.replace(/\s+/g, ' ').trim();
}

export async function listUserPresentations(
  accessToken: string,
  pageSize = 20
): Promise<DrivePresentationFile[]> {
  const q = "mimeType='application/vnd.google-apps.presentation' and trashed=false";
  const params = new URLSearchParams({
    q,
    pageSize: String(Math.min(50, Math.max(1, pageSize))),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,modifiedTime)',
  });
  const data = await slidesFetch<{ files?: DrivePresentationFile[] }>(
    accessToken,
    `${DRIVE_BASE}/files?${params.toString()}`
  );
  return Array.isArray(data.files) ? data.files : [];
}

export async function getPresentationDetail(
  accessToken: string,
  presentationId: string
): Promise<GooglePresentationDetail> {
  const safeId = encodeURIComponent(presentationId.trim());
  const data = await slidesFetch<RawPresentation>(
    accessToken,
    `${SLIDES_BASE}/${safeId}`
  );
  const slides: GoogleSlideSummary[] = (data.slides || []).map((slide, idx) => {
    const elements = slide.pageElements || [];
    let title = '';
    const snippets: string[] = [];

    for (const el of elements) {
      const txt = extractElementText(el);
      if (!txt) continue;
      const pType = el.shape?.placeholder?.type;
      if (!title && (pType === 'TITLE' || pType === 'CENTERED_TITLE')) {
        title = txt;
      } else {
        snippets.push(txt);
      }
    }

    if (!title && snippets.length > 0) {
      title = snippets.shift() || '';
    }

    return {
      objectId: slide.objectId || `slide-${idx + 1}`,
      index: idx + 1,
      title: title || `Slide ${idx + 1}`,
      textPreview: snippets.join(' · ').slice(0, 260),
    };
  });

  return {
    presentationId: data.presentationId,
    title: data.title?.trim() || 'Untitled presentation',
    slides,
  };
}

export async function createPresentation(
  accessToken: string,
  input: {
    title: string;
    subtitle?: string;
  }
): Promise<{ presentationId: string; title: string }> {
  const cleanTitle = input.title.trim();
  const created = await slidesFetch<RawPresentation>(accessToken, SLIDES_BASE, {
    method: 'POST',
    body: JSON.stringify({ title: cleanTitle }),
  });

  const firstSlide = created.slides?.[0];
  const requests: Record<string, unknown>[] = [];
  if (firstSlide?.pageElements?.length) {
    const titleEl = firstSlide.pageElements.find(
      (el) =>
        el.objectId &&
        (el.shape?.placeholder?.type === 'CENTERED_TITLE' ||
          el.shape?.placeholder?.type === 'TITLE')
    );
    const subtitleEl = firstSlide.pageElements.find(
      (el) => el.objectId && el.shape?.placeholder?.type === 'SUBTITLE'
    );
    if (titleEl?.objectId) {
      requests.push({
        insertText: {
          objectId: titleEl.objectId,
          insertionIndex: 0,
          text: cleanTitle,
        },
      });
    }
    if (subtitleEl?.objectId && input.subtitle?.trim()) {
      requests.push({
        insertText: {
          objectId: subtitleEl.objectId,
          insertionIndex: 0,
          text: input.subtitle.trim(),
        },
      });
    }
  }

  if (requests.length > 0) {
    const safeId = encodeURIComponent(created.presentationId.trim());
    await slidesFetch(accessToken, `${SLIDES_BASE}/${safeId}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ requests }),
    });
  }

  return {
    presentationId: created.presentationId,
    title: created.title?.trim() || cleanTitle,
  };
}

export async function appendSlideWithText(
  accessToken: string,
  presentationId: string,
  input: {
    heading: string;
    body?: string;
  }
): Promise<void> {
  const safeId = encodeURIComponent(presentationId.trim());
  const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const slideId = `slide_${suffix}`;
  const titleId = `title_${suffix}`;
  const bodyId = `body_${suffix}`;

  const requests: Record<string, unknown>[] = [
    {
      createSlide: {
        objectId: slideId,
        slideLayoutReference: {
          predefinedLayout: 'TITLE_AND_BODY',
        },
        placeholderIdMappings: [
          {
            layoutPlaceholder: { type: 'TITLE', index: 0 },
            objectId: titleId,
          },
          {
            layoutPlaceholder: { type: 'BODY', index: 0 },
            objectId: bodyId,
          },
        ],
      },
    },
    {
      insertText: {
        objectId: titleId,
        insertionIndex: 0,
        text: input.heading.trim(),
      },
    },
  ];

  if (input.body?.trim()) {
    requests.push({
      insertText: {
        objectId: bodyId,
        insertionIndex: 0,
        text: input.body.trim(),
      },
    });
  }

  await slidesFetch(accessToken, `${SLIDES_BASE}/${safeId}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({ requests }),
  });
}
