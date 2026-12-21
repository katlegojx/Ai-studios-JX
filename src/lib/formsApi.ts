import { CalendarApiError } from './calendarApi';

export interface DriveFormFile {
  id: string;
  name: string;
  modifiedTime?: string;
}

export interface GoogleFormQuestionSummary {
  questionId: string;
  title: string;
  kind: string;
}

export interface GoogleFormDetail {
  formId: string;
  title: string;
  description: string;
  responderUri?: string;
  questions: GoogleFormQuestionSummary[];
}

export interface GoogleFormResponseAnswer {
  questionId: string;
  questionTitle: string;
  value: string;
}

export interface GoogleFormResponseSummary {
  responseId: string;
  createTime?: string;
  lastSubmittedTime?: string;
  respondentEmail?: string;
  answers: GoogleFormResponseAnswer[];
}

const DRIVE_BASE = 'https://www.googleapis.com/drive/v3';
const FORMS_BASE = 'https://forms.googleapis.com/v1/forms';

async function formsFetch<T>(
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
    let message = `Google Forms request failed (${res.status}).`;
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

interface RawFormItem {
  itemId?: string;
  title?: string;
  questionItem?: {
    question?: {
      questionId?: string;
      textQuestion?: { paragraph?: boolean };
      choiceQuestion?: { type?: string };
      scaleQuestion?: unknown;
      dateQuestion?: unknown;
      timeQuestion?: unknown;
      rowQuestion?: unknown;
      fileUploadQuestion?: unknown;
    };
  };
}

interface RawFormResource {
  formId: string;
  info?: {
    title?: string;
    documentTitle?: string;
    description?: string;
  };
  responderUri?: string;
  items?: RawFormItem[];
}

interface RawFormAnswer {
  questionId?: string;
  textAnswers?: {
    answers?: { value?: string }[];
  };
  fileUploadAnswers?: {
    answers?: { fileName?: string }[];
  };
}

interface RawFormResponse {
  responseId?: string;
  createTime?: string;
  lastSubmittedTime?: string;
  respondentEmail?: string;
  answers?: Record<string, RawFormAnswer>;
}

function detectQuestionKind(question: NonNullable<RawFormItem['questionItem']>['question']): string {
  if (!question) return 'Question';
  if (question.textQuestion) return question.textQuestion.paragraph ? 'Paragraph' : 'Short answer';
  if (question.choiceQuestion) return question.choiceQuestion.type || 'Choice';
  if (question.scaleQuestion) return 'Linear scale';
  if (question.dateQuestion) return 'Date';
  if (question.timeQuestion) return 'Time';
  if (question.fileUploadQuestion) return 'File upload';
  if (question.rowQuestion) return 'Grid row';
  return 'Question';
}

export async function listUserForms(
  accessToken: string,
  pageSize = 20
): Promise<DriveFormFile[]> {
  const q = "mimeType='application/vnd.google-apps.form' and trashed=false";
  const params = new URLSearchParams({
    q,
    pageSize: String(Math.min(50, Math.max(1, pageSize))),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,modifiedTime)',
  });
  const data = await formsFetch<{ files?: DriveFormFile[] }>(
    accessToken,
    `${DRIVE_BASE}/files?${params.toString()}`
  );
  return Array.isArray(data.files) ? data.files : [];
}

export async function getFormDetail(
  accessToken: string,
  formId: string
): Promise<GoogleFormDetail> {
  const safeFormId = encodeURIComponent(formId.trim());
  const data = await formsFetch<RawFormResource>(
    accessToken,
    `${FORMS_BASE}/${safeFormId}`
  );
  const questions: GoogleFormQuestionSummary[] = [];
  for (const item of data.items || []) {
    const q = item.questionItem?.question;
    if (!q?.questionId) continue;
    questions.push({
      questionId: q.questionId,
      title: item.title?.trim() || 'Untitled question',
      kind: detectQuestionKind(q),
    });
  }
  return {
    formId: data.formId,
    title: data.info?.title?.trim() || data.info?.documentTitle?.trim() || 'Untitled form',
    description: data.info?.description?.trim() || '',
    responderUri: data.responderUri,
    questions,
  };
}

export async function listFormResponses(
  accessToken: string,
  formId: string,
  questions: GoogleFormQuestionSummary[],
  pageSize = 25
): Promise<GoogleFormResponseSummary[]> {
  const safeFormId = encodeURIComponent(formId.trim());
  const params = new URLSearchParams({
    pageSize: String(Math.min(100, Math.max(1, pageSize))),
  });
  const data = await formsFetch<{ responses?: RawFormResponse[] }>(
    accessToken,
    `${FORMS_BASE}/${safeFormId}/responses?${params.toString()}`
  );
  const titleById = new Map(questions.map((q) => [q.questionId, q.title]));
  return (data.responses || []).map((r, idx) => {
    const answers: GoogleFormResponseAnswer[] = [];
    for (const [qid, raw] of Object.entries(r.answers || {})) {
      const textVals = (raw.textAnswers?.answers || [])
        .map((a) => a.value || '')
        .filter(Boolean);
      const fileVals = (raw.fileUploadAnswers?.answers || [])
        .map((f) => f.fileName || '')
        .filter(Boolean);
      const combined = [...textVals, ...fileVals].join(', ');
      answers.push({
        questionId: qid,
        questionTitle: titleById.get(qid) || 'Question',
        value: combined || '—',
      });
    }
    return {
      responseId: r.responseId || `resp-${idx}`,
      createTime: r.createTime,
      lastSubmittedTime: r.lastSubmittedTime,
      respondentEmail: r.respondentEmail,
      answers,
    };
  });
}

export async function createFormWithQuestions(
  accessToken: string,
  input: {
    title: string;
    description?: string;
    questions: string[];
  }
): Promise<{ formId: string; title: string; responderUri?: string }> {
  const cleanTitle = input.title.trim();
  const created = await formsFetch<RawFormResource>(accessToken, FORMS_BASE, {
    method: 'POST',
    body: JSON.stringify({
      info: {
        title: cleanTitle,
        documentTitle: cleanTitle,
      },
    }),
  });

  const requests: Record<string, unknown>[] = [];
  if (input.description?.trim()) {
    requests.push({
      updateFormInfo: {
        info: {
          description: input.description.trim(),
        },
        updateMask: 'description',
      },
    });
  }

  const cleanQuestions = input.questions.map((q) => q.trim()).filter(Boolean).slice(0, 20);
  cleanQuestions.forEach((questionTitle, idx) => {
    requests.push({
      createItem: {
        item: {
          title: questionTitle,
          questionItem: {
            question: {
              required: false,
              textQuestion: { paragraph: false },
            },
          },
        },
        location: { index: idx },
      },
    });
  });

  if (requests.length > 0) {
    const safeFormId = encodeURIComponent(created.formId.trim());
    await formsFetch(accessToken, `${FORMS_BASE}/${safeFormId}:batchUpdate`, {
      method: 'POST',
      body: JSON.stringify({ requests }),
    });
  }

  return {
    formId: created.formId,
    title: created.info?.title || cleanTitle,
    responderUri: created.responderUri,
  };
}

export async function appendQuestionToForm(
  accessToken: string,
  formId: string,
  questionTitle: string,
  index: number
): Promise<void> {
  const safeFormId = encodeURIComponent(formId.trim());
  await formsFetch(accessToken, `${FORMS_BASE}/${safeFormId}:batchUpdate`, {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        {
          createItem: {
            item: {
              title: questionTitle.trim(),
              questionItem: {
                question: {
                  required: false,
                  textQuestion: { paragraph: false },
                },
              },
            },
            location: { index: Math.max(0, index) },
          },
        },
      ],
    }),
  });
}
