import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  Calendar,
  Check,
  CheckSquare,
  ClipboardList,
  ExternalLink,
  FileText,
  Loader2,
  Mail,
  MessageSquare,
  Pencil,
  Plus,
  Presentation,
  RefreshCw,
  Sheet,
  Trash2,
  X,
} from 'lucide-react';
import { useApp, type WorkspaceTabId } from '../../contexts/AppContext';
import {
  CalendarApiError,
  createCalendarEvent,
  deleteCalendarEvent,
  listCalendars,
  listUpcomingEvents,
  updateCalendarEvent,
  type GoogleCalendarEvent,
  type GoogleCalendarSummary,
} from '../../lib/calendarApi';
import {
  listGmailMessages,
  sendGmailMessage,
  trashGmailMessage,
  type GmailMessageSummary,
} from '../../lib/gmailApi';
import {
  createSpreadsheetWithRows,
  getSpreadsheetMetadata,
  listUserSpreadsheets,
  overwriteSheetValues,
  readSheetValues,
  type DriveSpreadsheetFile,
  type SpreadsheetMetadata,
} from '../../lib/sheetsApi';
import {
  createGoogleTask,
  deleteGoogleTask,
  listTaskLists,
  listTasksInList,
  toggleGoogleTaskStatus,
  type GoogleTaskItem,
  type GoogleTaskList,
} from '../../lib/tasksApi';
import {
  appendTextToDocument,
  createDocumentWithText,
  getDocumentContent,
  listUserDocs,
  type DriveDocumentFile,
  type GoogleDocDetail,
} from '../../lib/docsApi';
import {
  appendQuestionToForm,
  createFormWithQuestions,
  getFormDetail,
  listFormResponses,
  listUserForms,
  type DriveFormFile,
  type GoogleFormDetail,
  type GoogleFormResponseSummary,
} from '../../lib/formsApi';
import {
  CHAT_APP_CONFIG_URL,
  createChatSpace,
  deleteChatMessage,
  isChatAppNotConfiguredError,
  listChatSpaces,
  listSpaceMessages,
  sendChatMessage,
  type GoogleChatMessage,
  type GoogleChatSpace,
} from '../../lib/chatApi';
import {
  appendSlideWithText,
  createPresentation,
  getPresentationDetail,
  listUserPresentations,
  type DrivePresentationFile,
  type GooglePresentationDetail,
} from '../../lib/slidesApi';
import { addDaysISO, formatDaysLeft, formatShortDate } from '../../lib/utils';
import {
  EXPIRY_REMINDER_SETTINGS_EVENT,
  fetchScheduledExpiryBatchKeys,
  getHighRiskBatches,
  loadExpiryReminderSettings,
  saveExpiryReminderSettings,
  syncExpiryRemindersToCalendar,
  type ExpiryReminderSettings,
} from '../../lib/expiryReminders';
import {
  buildShiftHandoverEmail,
  getManagerEmails,
} from '../../lib/handoverEmail';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { GoogleMark } from '../ui/GoogleMark';

interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  tone: 'primary' | 'danger';
  action: () => Promise<void>;
}

const TABS: { id: WorkspaceTabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'calendar', label: 'Calendar', icon: Calendar },
  { id: 'gmail', label: 'Gmail', icon: Mail },
  { id: 'sheets', label: 'Sheets', icon: Sheet },
  { id: 'docs', label: 'Docs', icon: FileText },
  { id: 'slides', label: 'Slides', icon: Presentation },
  { id: 'forms', label: 'Forms', icon: ClipboardList },
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
];

function formatEventWhen(ev: GoogleCalendarEvent): string {
  const startRaw = ev.start?.dateTime || ev.start?.date;
  if (!startRaw) return 'No date';
  if (ev.start?.date && !ev.start?.dateTime) {
    return `${formatShortDate(ev.start.date)} · All day`;
  }
  const d = new Date(startRaw);
  if (Number.isNaN(d.getTime())) return startRaw;
  return d.toLocaleString('en-ZA', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function defaultDateTimeRange(dateIso?: string): { start: string; end: string } {
  const day = dateIso || addDaysISO(0);
  return { start: `${day}T09:00`, end: `${day}T09:30` };
}

export function WorkspaceModal() {
  const {
    workspaceOpen,
    workspaceTab,
    workspacePrefill,
    setWorkspaceTab,
    closeWorkspace,
    googleAccessToken,
    connectGoogleWorkspace,
    clearWorkspaceToken,
    preferredCalendarId,
    savePreferredCalendarId,
    products,
    wasteEvents,
    deliveries,
    orderDrafts,
    handoverNotes,
    teamProfiles,
    store,
    ensureTeamLoaded,
    profile,
    notify,
  } = useApp();

  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirm | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Calendar state
  const [calendars, setCalendars] = useState<GoogleCalendarSummary[]>([]);
  const [selectedCalendarId, setSelectedCalendarId] = useState<string>('primary');
  const [events, setEvents] = useState<GoogleCalendarEvent[]>([]);
  const [calLoading, setCalLoading] = useState(false);
  const [calError, setCalError] = useState<string | null>(null);
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [evTitle, setEvTitle] = useState('');
  const [evStart, setEvStart] = useState(() => defaultDateTimeRange().start);
  const [evEnd, setEvEnd] = useState(() => defaultDateTimeRange().end);
  const [evLocation, setEvLocation] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evSaving, setEvSaving] = useState(false);

  // Automatic high-risk stock expiry reminders state
  const [expiryPrefs, setExpiryPrefs] = useState<ExpiryReminderSettings>(() =>
    loadExpiryReminderSettings(profile?.id)
  );
  const [scheduledKeys, setScheduledKeys] = useState<Set<string>>(new Set());
  const [expirySyncBusy, setExpirySyncBusy] = useState(false);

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

  const highRiskBatches = useMemo(
    () => getHighRiskBatches(products, expiryPrefs.thresholdDays, expiryPrefs.leadDays),
    [products, expiryPrefs.thresholdDays, expiryPrefs.leadDays]
  );

  const pendingBatches = useMemo(
    () => highRiskBatches.filter((b) => !scheduledKeys.has(b.batchKey)),
    [highRiskBatches, scheduledKeys]
  );

  const updateExpiryPrefs = useCallback(
    (patch: Partial<ExpiryReminderSettings>) => {
      setExpiryPrefs((prev) => {
        const next = { ...prev, ...patch };
        saveExpiryReminderSettings(profile?.id, next);
        return next;
      });
    },
    [profile?.id]
  );

  // Gmail state
  const [mailQuery, setMailQuery] = useState('');
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [mailLoading, setMailLoading] = useState(false);
  const [mailError, setMailError] = useState<string | null>(null);
  const [mailTo, setMailTo] = useState('');
  const [mailSubject, setMailSubject] = useState('');
  const [mailBody, setMailBody] = useState('');

  // Sheets state
  const [files, setFiles] = useState<DriveSpreadsheetFile[]>([]);
  const [selectedFileId, setSelectedFileId] = useState<string>('');
  const [sheetMeta, setSheetMeta] = useState<SpreadsheetMetadata | null>(null);
  const [selectedSheetTitle, setSelectedSheetTitle] = useState<string>('');
  const [sheetRows, setSheetRows] = useState<string[][]>([]);
  const [sheetsLoading, setSheetsLoading] = useState(false);
  const [sheetsError, setSheetsError] = useState<string | null>(null);
  const [newSheetName, setNewSheetName] = useState('SEDIBA SPAR Stock Snapshot');

  // Tasks state
  const [taskLists, setTaskLists] = useState<GoogleTaskList[]>([]);
  const [selectedTaskListId, setSelectedTaskListId] = useState<string>('');
  const [tasks, setTasks] = useState<GoogleTaskItem[]>([]);
  const [tasksLoading, setTasksLoading] = useState(false);
  const [tasksError, setTasksError] = useState<string | null>(null);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskNotes, setTaskNotes] = useState('');
  const [taskDue, setTaskDue] = useState('');

  // Docs state
  const [docFiles, setDocFiles] = useState<DriveDocumentFile[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string>('');
  const [docDetail, setDocDetail] = useState<GoogleDocDetail | null>(null);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docsError, setDocsError] = useState<string | null>(null);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocBody, setNewDocBody] = useState('');
  const [appendText, setAppendText] = useState('');

  // Forms state
  const [formFiles, setFormFiles] = useState<DriveFormFile[]>([]);
  const [selectedFormId, setSelectedFormId] = useState<string>('');
  const [formDetail, setFormDetail] = useState<GoogleFormDetail | null>(null);
  const [formResponses, setFormResponses] = useState<GoogleFormResponseSummary[]>([]);
  const [formsLoading, setFormsLoading] = useState(false);
  const [formsError, setFormsError] = useState<string | null>(null);
  const [newFormTitle, setNewFormTitle] = useState('');
  const [newFormDesc, setNewFormDesc] = useState('');
  const [newFormQuestions, setNewFormQuestions] = useState('');
  const [newQuestionTitle, setNewQuestionTitle] = useState('');

  // Chat state
  const [chatSpaces, setChatSpaces] = useState<GoogleChatSpace[]>([]);
  const [selectedSpaceName, setSelectedSpaceName] = useState<string>('');
  const [chatMessages, setChatMessages] = useState<GoogleChatMessage[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatNeedsConfig, setChatNeedsConfig] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState('');
  const [newChatText, setNewChatText] = useState('');

  // Slides state
  const [slideFiles, setSlideFiles] = useState<DrivePresentationFile[]>([]);
  const [selectedSlideDeckId, setSelectedSlideDeckId] = useState<string>('');
  const [slideDeckDetail, setSlideDeckDetail] = useState<GooglePresentationDetail | null>(null);
  const [slidesLoading, setSlidesLoading] = useState(false);
  const [slidesError, setSlidesError] = useState<string | null>(null);
  const [newDeckTitle, setNewDeckTitle] = useState('');
  const [newDeckSubtitle, setNewDeckSubtitle] = useState('');
  const [newSlideHeading, setNewSlideHeading] = useState('');
  const [newSlideBody, setNewSlideBody] = useState('');

  const handleApiFailure = useCallback(
    (err: unknown, setErr: (msg: string) => void) => {
      if (err instanceof CalendarApiError && err.status === 401) {
        clearWorkspaceToken();
        setErr('Your Google session expired. Sign in again to reconnect.');
        return;
      }
      setErr(err instanceof Error ? err.message : 'Google Workspace request failed.');
    },
    [clearWorkspaceToken]
  );

  // Apply task/event prefill when opened from Today or Report
  useEffect(() => {
    if (!workspaceOpen || !workspacePrefill) return;
    if (workspacePrefill.title) {
      setEvTitle(workspacePrefill.title);
      setTaskTitle(workspacePrefill.title);
    }
    if (workspacePrefill.description) {
      setEvDesc(workspacePrefill.description);
      setTaskNotes(workspacePrefill.description);
    }
    if (workspacePrefill.date) {
      const range = defaultDateTimeRange(workspacePrefill.date);
      setEvStart(range.start);
      setEvEnd(range.end);
      setTaskDue(workspacePrefill.date);
    }
    if (workspacePrefill.emailTo) setMailTo(workspacePrefill.emailTo);
    if (workspacePrefill.emailSubject) setMailSubject(workspacePrefill.emailSubject);
    if (workspacePrefill.emailBody) setMailBody(workspacePrefill.emailBody);
  }, [workspaceOpen, workspacePrefill]);

  // Clear local Workspace lists immediately when disconnected
  useEffect(() => {
    if (!googleAccessToken) {
      setCalendars([]);
      setEvents([]);
      setScheduledKeys(new Set());
      setMessages([]);
      setFiles([]);
      setSheetMeta(null);
      setSheetRows([]);
      setTaskLists([]);
      setTasks([]);
      setDocFiles([]);
      setDocDetail(null);
      setFormFiles([]);
      setSelectedFormId('');
      setFormDetail(null);
      setFormResponses([]);
      setFormsError(null);
      setChatSpaces([]);
      setSelectedSpaceName('');
      setChatMessages([]);
      setChatError(null);
      setChatNeedsConfig(false);
      setSlideFiles([]);
      setSelectedSlideDeckId('');
      setSlideDeckDetail(null);
      setSlidesError(null);
    }
  }, [googleAccessToken]);

  // Calendar loaders
  const loadCalendarEvents = useCallback(
    async (token: string, calId: string) => {
      setCalLoading(true);
      setCalError(null);
      try {
        const [list, keys] = await Promise.all([
          listUpcomingEvents(token, calId, 25),
          fetchScheduledExpiryBatchKeys(token, calId).catch(() => new Set<string>()),
        ]);
        setEvents(list);
        setScheduledKeys(keys);
      } catch (err) {
        handleApiFailure(err, setCalError);
      } finally {
        setCalLoading(false);
      }
    },
    [handleApiFailure]
  );

  const loadCalendars = useCallback(
    async (token: string) => {
      setCalLoading(true);
      setCalError(null);
      try {
        const list = await listCalendars(token);
        setCalendars(list);
        const preferred = list.find((c) => c.id === preferredCalendarId);
        const primary = list.find((c) => c.primary) || list[0];
        const chosen = preferred?.id || primary?.id || 'primary';
        setSelectedCalendarId(chosen);
        await loadCalendarEvents(token, chosen);
      } catch (err) {
        handleApiFailure(err, setCalError);
      }
    },
    [handleApiFailure, loadCalendarEvents, preferredCalendarId]
  );

  // Gmail loader
  const loadMessages = useCallback(
    async (token: string, q = mailQuery) => {
      setMailLoading(true);
      setMailError(null);
      try {
        const list = await listGmailMessages(token, q, 15);
        setMessages(list);
      } catch (err) {
        handleApiFailure(err, setMailError);
      } finally {
        setMailLoading(false);
      }
    },
    [handleApiFailure, mailQuery]
  );

  // Sheets loaders (always fetches real metadata before reading values)
  const loadSheetTabValues = useCallback(
    async (token: string, fileId: string, tabTitle: string) => {
      setSheetsLoading(true);
      setSheetsError(null);
      try {
        const vals = await readSheetValues(token, fileId, tabTitle, 'A1:H40');
        setSheetRows(vals);
      } catch (err) {
        handleApiFailure(err, setSheetsError);
      } finally {
        setSheetsLoading(false);
      }
    },
    [handleApiFailure]
  );

  const loadSpreadsheetMetaAndPreview = useCallback(
    async (token: string, fileId: string) => {
      setSheetsLoading(true);
      setSheetsError(null);
      try {
        const meta = await getSpreadsheetMetadata(token, fileId);
        setSheetMeta(meta);
        const firstTab = meta.sheets[0]?.title || '';
        setSelectedSheetTitle(firstTab);
        if (firstTab) {
          await loadSheetTabValues(token, fileId, firstTab);
        } else {
          setSheetRows([]);
          setSheetsLoading(false);
        }
      } catch (err) {
        handleApiFailure(err, setSheetsError);
        setSheetsLoading(false);
      }
    },
    [handleApiFailure, loadSheetTabValues]
  );

  const loadSpreadsheets = useCallback(
    async (token: string) => {
      setSheetsLoading(true);
      setSheetsError(null);
      try {
        const list = await listUserSpreadsheets(token, 20);
        setFiles(list);
        if (list.length > 0) {
          const targetId = selectedFileId && list.some((f) => f.id === selectedFileId)
            ? selectedFileId
            : list[0].id;
          setSelectedFileId(targetId);
          await loadSpreadsheetMetaAndPreview(token, targetId);
        } else {
          setSheetMeta(null);
          setSheetRows([]);
          setSheetsLoading(false);
        }
      } catch (err) {
        handleApiFailure(err, setSheetsError);
        setSheetsLoading(false);
      }
    },
    [handleApiFailure, loadSpreadsheetMetaAndPreview, selectedFileId]
  );

  // Tasks loaders
  const loadTasks = useCallback(
    async (token: string, listId: string) => {
      setTasksLoading(true);
      setTasksError(null);
      try {
        const items = await listTasksInList(token, listId);
        setTasks(items);
      } catch (err) {
        handleApiFailure(err, setTasksError);
      } finally {
        setTasksLoading(false);
      }
    },
    [handleApiFailure]
  );

  const loadTaskLists = useCallback(
    async (token: string) => {
      setTasksLoading(true);
      setTasksError(null);
      try {
        const lists = await listTaskLists(token);
        setTaskLists(lists);
        if (lists.length > 0) {
          const chosen = selectedTaskListId && lists.some((l) => l.id === selectedTaskListId)
            ? selectedTaskListId
            : lists[0].id;
          setSelectedTaskListId(chosen);
          await loadTasks(token, chosen);
        } else {
          setTasks([]);
          setTasksLoading(false);
        }
      } catch (err) {
        handleApiFailure(err, setTasksError);
        setTasksLoading(false);
      }
    },
    [handleApiFailure, loadTasks, selectedTaskListId]
  );

  // Docs loaders
  const loadDocDetail = useCallback(
    async (token: string, docId: string) => {
      setDocsLoading(true);
      setDocsError(null);
      try {
        const detail = await getDocumentContent(token, docId);
        setDocDetail(detail);
      } catch (err) {
        handleApiFailure(err, setDocsError);
      } finally {
        setDocsLoading(false);
      }
    },
    [handleApiFailure]
  );

  const loadDocs = useCallback(
    async (token: string) => {
      setDocsLoading(true);
      setDocsError(null);
      try {
        const list = await listUserDocs(token, 20);
        setDocFiles(list);
        if (list.length > 0) {
          const targetId = selectedDocId && list.some((f) => f.id === selectedDocId)
            ? selectedDocId
            : list[0].id;
          setSelectedDocId(targetId);
          await loadDocDetail(token, targetId);
        } else {
          setDocDetail(null);
          setDocsLoading(false);
        }
      } catch (err) {
        handleApiFailure(err, setDocsError);
        setDocsLoading(false);
      }
    },
    [handleApiFailure, loadDocDetail, selectedDocId]
  );

  // Forms loaders
  const loadFormDetailAndResponses = useCallback(
    async (token: string, formId: string) => {
      setFormsLoading(true);
      setFormsError(null);
      try {
        const detail = await getFormDetail(token, formId);
        setFormDetail(detail);
        const responses = await listFormResponses(token, formId, detail.questions, 25);
        setFormResponses(responses);
      } catch (err) {
        handleApiFailure(err, setFormsError);
      } finally {
        setFormsLoading(false);
      }
    },
    [handleApiFailure]
  );

  const loadForms = useCallback(
    async (token: string) => {
      setFormsLoading(true);
      setFormsError(null);
      try {
        const list = await listUserForms(token, 20);
        setFormFiles(list);
        if (list.length > 0) {
          const targetId =
            selectedFormId && list.some((f) => f.id === selectedFormId)
              ? selectedFormId
              : list[0].id;
          setSelectedFormId(targetId);
          await loadFormDetailAndResponses(token, targetId);
        } else {
          setFormDetail(null);
          setFormResponses([]);
          setFormsLoading(false);
        }
      } catch (err) {
        handleApiFailure(err, setFormsError);
        setFormsLoading(false);
      }
    },
    [handleApiFailure, loadFormDetailAndResponses, selectedFormId]
  );

  // Chat loaders
  const loadChatMessages = useCallback(
    async (token: string, spaceName: string) => {
      setChatLoading(true);
      setChatError(null);
      setChatNeedsConfig(false);
      try {
        const list = await listSpaceMessages(token, spaceName, 30);
        setChatMessages(list);
      } catch (err) {
        if (isChatAppNotConfiguredError(err)) {
          setChatNeedsConfig(true);
        }
        handleApiFailure(err, setChatError);
      } finally {
        setChatLoading(false);
      }
    },
    [handleApiFailure]
  );

  const loadChatSpaces = useCallback(
    async (token: string) => {
      setChatLoading(true);
      setChatError(null);
      setChatNeedsConfig(false);
      try {
        const list = await listChatSpaces(token, 25);
        setChatSpaces(list);
        if (list.length > 0) {
          const target =
            selectedSpaceName && list.some((s) => s.name === selectedSpaceName)
              ? selectedSpaceName
              : list[0].name;
          setSelectedSpaceName(target);
          await loadChatMessages(token, target);
        } else {
          setSelectedSpaceName('');
          setChatMessages([]);
          setChatLoading(false);
        }
      } catch (err) {
        if (isChatAppNotConfiguredError(err)) {
          setChatNeedsConfig(true);
        }
        handleApiFailure(err, setChatError);
        setChatLoading(false);
      }
    },
    [handleApiFailure, loadChatMessages, selectedSpaceName]
  );

  // Slides loaders
  const loadPresentationDetail = useCallback(
    async (token: string, presentationId: string) => {
      setSlidesLoading(true);
      setSlidesError(null);
      try {
        const detail = await getPresentationDetail(token, presentationId);
        setSlideDeckDetail(detail);
      } catch (err) {
        handleApiFailure(err, setSlidesError);
      } finally {
        setSlidesLoading(false);
      }
    },
    [handleApiFailure]
  );

  const loadPresentations = useCallback(
    async (token: string) => {
      setSlidesLoading(true);
      setSlidesError(null);
      try {
        const list = await listUserPresentations(token, 20);
        setSlideFiles(list);
        if (list.length > 0) {
          const targetId =
            selectedSlideDeckId && list.some((f) => f.id === selectedSlideDeckId)
              ? selectedSlideDeckId
              : list[0].id;
          setSelectedSlideDeckId(targetId);
          await loadPresentationDetail(token, targetId);
        } else {
          setSelectedSlideDeckId('');
          setSlideDeckDetail(null);
          setSlidesLoading(false);
        }
      } catch (err) {
        handleApiFailure(err, setSlidesError);
        setSlidesLoading(false);
      }
    },
    [handleApiFailure, loadPresentationDetail, selectedSlideDeckId]
  );

  useEffect(() => {
    if (!workspaceOpen || !googleAccessToken) return;
    if (workspaceTab === 'calendar' && calendars.length === 0) void loadCalendars(googleAccessToken);
    if (workspaceTab === 'gmail' && messages.length === 0) void loadMessages(googleAccessToken);
    if (workspaceTab === 'sheets' && files.length === 0) void loadSpreadsheets(googleAccessToken);
    if (workspaceTab === 'docs' && docFiles.length === 0) void loadDocs(googleAccessToken);
    if (workspaceTab === 'slides' && slideFiles.length === 0) void loadPresentations(googleAccessToken);
    if (workspaceTab === 'forms' && formFiles.length === 0) void loadForms(googleAccessToken);
    if (workspaceTab === 'chat' && chatSpaces.length === 0 && !chatNeedsConfig) {
      void loadChatSpaces(googleAccessToken);
    }
    if (workspaceTab === 'tasks' && taskLists.length === 0) void loadTaskLists(googleAccessToken);
  }, [
    calendars.length,
    chatNeedsConfig,
    chatSpaces.length,
    docFiles.length,
    files.length,
    formFiles.length,
    googleAccessToken,
    loadCalendars,
    loadChatSpaces,
    loadDocs,
    loadForms,
    loadMessages,
    loadPresentations,
    loadSpreadsheets,
    loadTaskLists,
    messages.length,
    slideFiles.length,
    taskLists.length,
    workspaceOpen,
    workspaceTab,
  ]);

  if (!workspaceOpen) return null;

  async function runConfirmedAction() {
    if (!pendingConfirm) return;
    setConfirmBusy(true);
    try {
      await pendingConfirm.action();
      setPendingConfirm(null);
    } finally {
      setConfirmBusy(false);
    }
  }

  function buildInventoryRows(): (string | number)[][] {
    const header = ['Name', 'Size', 'Category', 'Barcode', 'Supplier', 'Quantity', 'Price (ZAR)', 'Expiry Date'];
    const body = products.map((p) => [
      p.name,
      p.size,
      p.category,
      p.barcode,
      p.supplier,
      p.quantity,
      p.marked_down && p.markdown_price !== undefined ? p.markdown_price : p.price,
      p.expiry_date,
    ]);
    return [header, ...body];
  }

  async function handleSaveEvent(e: React.FormEvent) {
    e.preventDefault();
    if (!googleAccessToken || !evTitle.trim()) return;
    const payload = {
      summary: evTitle.trim(),
      description: evDesc.trim(),
      location: evLocation.trim(),
      startIso: evStart,
      endIso: evEnd,
    };
    if (editingEventId) {
      setPendingConfirm({
        title: 'Update Google Calendar event?',
        description: `Save changes to "${payload.summary}" starting ${payload.startIso.replace('T', ' ')} on your selected calendar?`,
        confirmLabel: 'Update event',
        tone: 'primary',
        action: async () => {
          setEvSaving(true);
          try {
            await updateCalendarEvent(googleAccessToken, selectedCalendarId, editingEventId, payload);
            notify('Updated Google Calendar event.', 'success');
            setEditingEventId(null);
            setEvTitle('');
            setEvDesc('');
            setEvLocation('');
            await loadCalendarEvents(googleAccessToken, selectedCalendarId);
          } catch (err) {
            handleApiFailure(err, setCalError);
          } finally {
            setEvSaving(false);
          }
        },
      });
      return;
    }

    setEvSaving(true);
    setCalError(null);
    try {
      await createCalendarEvent(googleAccessToken, selectedCalendarId, payload);
      notify('Added event to Google Calendar.', 'success');
      setEvTitle('');
      setEvDesc('');
      setEvLocation('');
      await loadCalendarEvents(googleAccessToken, selectedCalendarId);
    } catch (err) {
      handleApiFailure(err, setCalError);
    } finally {
      setEvSaving(false);
    }
  }

  function handleSendGmail(e: React.FormEvent) {
    e.preventDefault();
    if (!googleAccessToken || !mailTo.trim() || !mailSubject.trim()) return;
    setPendingConfirm({
      title: 'Send email from Gmail?',
      description: `To: ${mailTo.trim()}\nSubject: ${mailSubject.trim()}\n\nThis sends immediately using your connected Google account.`,
      confirmLabel: 'Send email',
      tone: 'primary',
      action: async () => {
        try {
          await sendGmailMessage(googleAccessToken, {
            to: mailTo.trim(),
            subject: mailSubject.trim(),
            body: mailBody,
          });
          notify('Email sent via Gmail.', 'success');
          setMailTo('');
          setMailSubject('');
          setMailBody('');
          await loadMessages(googleAccessToken);
        } catch (err) {
          handleApiFailure(err, setMailError);
        }
      },
    });
  }

  function handleCreateStockSheet(e: React.FormEvent) {
    e.preventDefault();
    if (!googleAccessToken || !newSheetName.trim()) return;
    const rows = buildInventoryRows();
    setPendingConfirm({
      title: 'Create new Google Sheet?',
      description: `Create "${newSheetName.trim()}" in Google Drive and write ${products.length} stock rows to it?`,
      confirmLabel: 'Create sheet',
      tone: 'primary',
      action: async () => {
        try {
          const created = await createSpreadsheetWithRows(
            googleAccessToken,
            newSheetName.trim(),
            'Inventory',
            rows
          );
          notify(`Created "${newSheetName.trim()}" in Google Sheets.`, 'success');
          setSelectedFileId(created.spreadsheetId);
          await loadSpreadsheets(googleAccessToken);
        } catch (err) {
          handleApiFailure(err, setSheetsError);
        }
      },
    });
  }

  function handleOverwriteSelectedSheet() {
    if (!googleAccessToken || !selectedFileId || !selectedSheetTitle || !sheetMeta) return;
    const rows = buildInventoryRows();
    setPendingConfirm({
      title: 'Overwrite Google Sheet tab?',
      description: `Write ${products.length} stock rows starting at A1 on tab "${selectedSheetTitle}" in "${sheetMeta.title}". Existing cells in that range will be replaced.`,
      confirmLabel: 'Write stock rows',
      tone: 'danger',
      action: async () => {
        try {
          await overwriteSheetValues(googleAccessToken, selectedFileId, selectedSheetTitle, rows);
          notify(`Updated "${selectedSheetTitle}" with ${products.length} rows.`, 'success');
          await loadSheetTabValues(googleAccessToken, selectedFileId, selectedSheetTitle);
        } catch (err) {
          handleApiFailure(err, setSheetsError);
        }
      },
    });
  }

  async function handleCreateTask(e: React.FormEvent) {
    e.preventDefault();
    if (!googleAccessToken || !selectedTaskListId || !taskTitle.trim()) return;
    setTasksError(null);
    try {
      await createGoogleTask(googleAccessToken, selectedTaskListId, {
        title: taskTitle.trim(),
        notes: taskNotes.trim(),
        dueDate: taskDue || undefined,
      });
      notify('Added task to Google Tasks.', 'success');
      setTaskTitle('');
      setTaskNotes('');
      setTaskDue('');
      await loadTasks(googleAccessToken, selectedTaskListId);
    } catch (err) {
      handleApiFailure(err, setTasksError);
    }
  }

  function handleCreateDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!googleAccessToken || !newDocTitle.trim()) return;
    setPendingConfirm({
      title: 'Create new Google Doc?',
      description: `Create "${newDocTitle.trim()}" in Google Drive${newDocBody.trim() ? ' with the text you entered' : ''}?`,
      confirmLabel: 'Create doc',
      tone: 'primary',
      action: async () => {
        try {
          const created = await createDocumentWithText(
            googleAccessToken,
            newDocTitle.trim(),
            newDocBody
          );
          notify(`Created "${created.title}" in Google Docs.`, 'success');
          setNewDocTitle('');
          setNewDocBody('');
          setSelectedDocId(created.documentId);
          await loadDocs(googleAccessToken);
        } catch (err) {
          handleApiFailure(err, setDocsError);
        }
      },
    });
  }

  function handleAppendToDoc(e: React.FormEvent) {
    e.preventDefault();
    if (!googleAccessToken || !docDetail || !appendText.trim()) return;
    setPendingConfirm({
      title: 'Append text to Google Doc?',
      description: `Insert your new paragraph at the end of "${docDetail.title}"?`,
      confirmLabel: 'Append text',
      tone: 'primary',
      action: async () => {
        try {
          await appendTextToDocument(
            googleAccessToken,
            docDetail.documentId,
            docDetail.endIndex,
            appendText.trim()
          );
          notify(`Appended text to "${docDetail.title}".`, 'success');
          setAppendText('');
          await loadDocDetail(googleAccessToken, docDetail.documentId);
        } catch (err) {
          handleApiFailure(err, setDocsError);
        }
      },
    });
  }

  function handleCreateForm(e: React.FormEvent) {
    e.preventDefault();
    if (!googleAccessToken || !newFormTitle.trim()) return;
    const questions = newFormQuestions
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    setPendingConfirm({
      title: 'Create new Google Form?',
      description: `Create "${newFormTitle.trim()}" in Google Drive${
        questions.length > 0 ? ` with ${questions.length} short-answer question${questions.length === 1 ? '' : 's'}` : ''
      }?`,
      confirmLabel: 'Create form',
      tone: 'primary',
      action: async () => {
        try {
          const created = await createFormWithQuestions(googleAccessToken, {
            title: newFormTitle.trim(),
            description: newFormDesc.trim() || undefined,
            questions,
          });
          notify(`Created "${created.title}" in Google Forms.`, 'success');
          setNewFormTitle('');
          setNewFormDesc('');
          setNewFormQuestions('');
          setSelectedFormId(created.formId);
          await loadForms(googleAccessToken);
        } catch (err) {
          handleApiFailure(err, setFormsError);
        }
      },
    });
  }

  function handleAppendQuestion(e: React.FormEvent) {
    e.preventDefault();
    if (!googleAccessToken || !formDetail || !newQuestionTitle.trim()) return;
    const cleanQuestion = newQuestionTitle.trim();
    setPendingConfirm({
      title: 'Add question to Google Form?',
      description: `Append "${cleanQuestion}" as a short-answer question on "${formDetail.title}"?`,
      confirmLabel: 'Add question',
      tone: 'primary',
      action: async () => {
        try {
          await appendQuestionToForm(
            googleAccessToken,
            formDetail.formId,
            cleanQuestion,
            formDetail.questions.length
          );
          notify(`Added question to "${formDetail.title}".`, 'success');
          setNewQuestionTitle('');
          await loadFormDetailAndResponses(googleAccessToken, formDetail.formId);
        } catch (err) {
          handleApiFailure(err, setFormsError);
        }
      },
    });
  }

  function handleCreateChatSpace(e: React.FormEvent) {
    e.preventDefault();
    if (!googleAccessToken || !newSpaceName.trim()) return;
    const cleanName = newSpaceName.trim();
    setPendingConfirm({
      title: 'Create Google Chat space?',
      description: `Create a new Google Chat space named "${cleanName}" using your connected Google Workspace account?`,
      confirmLabel: 'Create space',
      tone: 'primary',
      action: async () => {
        try {
          const created = await createChatSpace(googleAccessToken, cleanName);
          notify(`Created space "${created.displayName}".`, 'success');
          setNewSpaceName('');
          if (created.name) setSelectedSpaceName(created.name);
          await loadChatSpaces(googleAccessToken);
        } catch (err) {
          if (isChatAppNotConfiguredError(err)) setChatNeedsConfig(true);
          handleApiFailure(err, setChatError);
        }
      },
    });
  }

  function handleSendChatMessage(e: React.FormEvent) {
    e.preventDefault();
    if (!googleAccessToken || !selectedSpaceName || !newChatText.trim()) return;
    const activeSpace = chatSpaces.find((s) => s.name === selectedSpaceName);
    const cleanText = newChatText.trim();
    setPendingConfirm({
      title: 'Send Google Chat message?',
      description: `Post to "${activeSpace?.displayName || 'selected space'}":\n\n"${cleanText}"`,
      confirmLabel: 'Send message',
      tone: 'primary',
      action: async () => {
        try {
          await sendChatMessage(googleAccessToken, selectedSpaceName, cleanText);
          notify('Message sent to Google Chat.', 'success');
          setNewChatText('');
          await loadChatMessages(googleAccessToken, selectedSpaceName);
        } catch (err) {
          if (isChatAppNotConfiguredError(err)) setChatNeedsConfig(true);
          handleApiFailure(err, setChatError);
        }
      },
    });
  }

  function handleDeleteChatMessage(msg: GoogleChatMessage) {
    if (!googleAccessToken || !msg.name) return;
    setPendingConfirm({
      title: 'Delete Google Chat message?',
      description: `Permanently delete this message from Google Chat?\n\n"${msg.text.slice(0, 120)}${msg.text.length > 120 ? '…' : ''}"`,
      confirmLabel: 'Delete message',
      tone: 'danger',
      action: async () => {
        try {
          await deleteChatMessage(googleAccessToken, msg.name);
          notify('Deleted Google Chat message.', 'neutral');
          if (selectedSpaceName) {
            await loadChatMessages(googleAccessToken, selectedSpaceName);
          }
        } catch (err) {
          if (isChatAppNotConfiguredError(err)) setChatNeedsConfig(true);
          handleApiFailure(err, setChatError);
        }
      },
    });
  }

  function handleCreateDeck(e: React.FormEvent) {
    e.preventDefault();
    if (!googleAccessToken || !newDeckTitle.trim()) return;
    const cleanTitle = newDeckTitle.trim();
    const cleanSubtitle = newDeckSubtitle.trim();
    setPendingConfirm({
      title: 'Create Google Slides presentation?',
      description: `Create "${cleanTitle}" in Google Drive${
        cleanSubtitle ? ` with subtitle "${cleanSubtitle}"` : ''
      }?`,
      confirmLabel: 'Create presentation',
      tone: 'primary',
      action: async () => {
        try {
          const created = await createPresentation(googleAccessToken, {
            title: cleanTitle,
            subtitle: cleanSubtitle || undefined,
          });
          notify(`Created "${created.title}" in Google Slides.`, 'success');
          setNewDeckTitle('');
          setNewDeckSubtitle('');
          setSelectedSlideDeckId(created.presentationId);
          await loadPresentations(googleAccessToken);
        } catch (err) {
          handleApiFailure(err, setSlidesError);
        }
      },
    });
  }

  function handleAppendSlide(e: React.FormEvent) {
    e.preventDefault();
    if (!googleAccessToken || !slideDeckDetail || !newSlideHeading.trim()) return;
    const cleanHeading = newSlideHeading.trim();
    const cleanBody = newSlideBody.trim();
    setPendingConfirm({
      title: 'Add slide to presentation?',
      description: `Append a new slide titled "${cleanHeading}" to "${slideDeckDetail.title}"?`,
      confirmLabel: 'Add slide',
      tone: 'primary',
      action: async () => {
        try {
          await appendSlideWithText(googleAccessToken, slideDeckDetail.presentationId, {
            heading: cleanHeading,
            body: cleanBody || undefined,
          });
          notify(`Added slide to "${slideDeckDetail.title}".`, 'success');
          setNewSlideHeading('');
          setNewSlideBody('');
          await loadPresentationDetail(googleAccessToken, slideDeckDetail.presentationId);
        } catch (err) {
          handleApiFailure(err, setSlidesError);
        }
      },
    });
  }

  function fillStockSummarySlide() {
    const today = addDaysISO(0);
    const totalUnits = products.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0);
    const expiringSoon = products
      .filter((p) => p.expiry_date && p.expiry_date <= addDaysISO(3))
      .sort((a, b) => a.expiry_date.localeCompare(b.expiry_date));
    const lines = [
      `Date: ${formatShortDate(today)}`,
      `Active SKUs: ${products.length} (${totalUnits} units on hand)`,
      `Expiring within 3 days: ${expiringSoon.length}`,
      ...expiringSoon
        .slice(0, 5)
        .map((p) => `• ${p.name} (${p.quantity}) — exp ${formatShortDate(p.expiry_date)}`),
    ];
    setNewSlideHeading(`${store?.name || 'Store'} stock briefing — ${formatShortDate(today)}`);
    setNewSlideBody(lines.join('\n'));
  }

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4">
        <div className="w-full sm:max-w-4xl max-h-[92vh] rounded-t-2xl sm:rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] flex flex-col overflow-hidden animate-merchant-in">
          {/* Header */}
          <div className="px-5 py-4 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 shrink-0">
            <div>
              <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                Google Workspace
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                Calendar, Gmail, Sheets, Docs, Slides, Forms, Chat, and Tasks connected in memory for this session
              </p>
            </div>
            <button
              type="button"
              onClick={closeWorkspace}
              aria-label="Close Google Workspace"
              className="p-2 rounded-lg text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Tab bar */}
          <div className="px-5 pt-3 border-b border-neutral-200 dark:border-neutral-800 flex items-center gap-1 overflow-x-auto shrink-0">
            {TABS.map(({ id, label, icon: Icon }) => {
              const active = workspaceTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setWorkspaceTab(id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#0e6f4e] dark:border-[#2bb584] text-[#0e6f4e] dark:text-[#2bb584]'
                      : 'border-transparent text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              );
            })}
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-5">
            {!googleAccessToken ? (
              <div className="max-w-md mx-auto py-12 text-center space-y-4">
                <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                  Connect your Google account
                </p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                  For your security, Google access tokens are kept in memory only and cleared when you refresh or sign out. Sign in with Google to load your live Calendar, Gmail, Sheets, Docs, Slides, Forms, Chat, and Tasks data.
                </p>
                <button
                  type="button"
                  onClick={() => void connectGoogleWorkspace()}
                  className="h-10 px-4 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] hover:bg-neutral-50 dark:hover:bg-neutral-800 text-sm font-medium text-neutral-800 dark:text-neutral-100 inline-flex items-center gap-2.5 shadow-xs transition-colors"
                >
                  <GoogleMark className="w-4 h-4" />
                  Sign in with Google
                </button>
              </div>
            ) : workspaceTab === 'calendar' ? (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <select
                    aria-label="Select Google Calendar"
                    value={selectedCalendarId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedCalendarId(nextId);
                      const cal = calendars.find((c) => c.id === nextId);
                      void savePreferredCalendarId(nextId, cal?.summary || nextId);
                      void loadCalendarEvents(googleAccessToken, nextId);
                    }}
                    className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
                  >
                    {calendars.length === 0 ? (
                      <option value="primary">Primary Calendar</option>
                    ) : (
                      calendars.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.summary}{c.primary ? ' (Primary)' : ''}
                        </option>
                      ))
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() => void loadCalendarEvents(googleAccessToken, selectedCalendarId)}
                    className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh
                  </button>
                </div>

                {calError && (
                  <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3 py-2">
                    {calError}
                  </p>
                )}

                {/* Automatic high-risk stock expiry reminders */}
                <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 space-y-3 bg-white dark:bg-[#151b19]">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                        <BellRing className="w-3.5 h-3.5 text-[#0e6f4e] dark:text-[#2bb584]" />
                        Auto expiry reminders
                      </h3>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 tabular-nums">
                        {highRiskBatches.length} high-risk batch{highRiskBatches.length === 1 ? '' : 'es'} ·{' '}
                        {highRiskBatches.length - pendingBatches.length} scheduled ·{' '}
                        <span className={pendingBatches.length > 0 ? 'text-amber-700 dark:text-amber-400 font-medium' : ''}>
                          {pendingBatches.length} pending
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const nextEnabled = !expiryPrefs.enabled;
                        updateExpiryPrefs({ enabled: nextEnabled });
                        notify(
                          nextEnabled
                            ? 'Auto-create Google Calendar expiry reminders enabled.'
                            : 'Auto-create Google Calendar expiry reminders paused.',
                          'success'
                        );
                      }}
                      className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors shrink-0 ${
                        expiryPrefs.enabled
                          ? 'bg-[#e7f3ee] dark:bg-[#132b23] border-[#0e6f4e]/40 text-[#0e6f4e] dark:text-[#2bb584]'
                          : 'border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                      }`}
                    >
                      {expiryPrefs.enabled ? 'Auto: On' : 'Auto: Off'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <label className="space-y-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                      <span>High-risk window</span>
                      <select
                        value={expiryPrefs.thresholdDays}
                        onChange={(e) => updateExpiryPrefs({ thresholdDays: Number(e.target.value) })}
                        className="w-full h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs text-neutral-900 dark:text-neutral-100"
                      >
                        <option value={1}>≤ 1 day left</option>
                        <option value={2}>≤ 2 days left</option>
                        <option value={3}>≤ 3 days left</option>
                        <option value={5}>≤ 5 days left</option>
                        <option value={7}>≤ 7 days left</option>
                      </select>
                    </label>
                    <label className="space-y-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                      <span>Remind when</span>
                      <select
                        value={expiryPrefs.leadDays}
                        onChange={(e) => updateExpiryPrefs({ leadDays: Number(e.target.value) })}
                        className="w-full h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs text-neutral-900 dark:text-neutral-100"
                      >
                        <option value={0}>Morning of expiry</option>
                        <option value={1}>1 day before</option>
                        <option value={2}>2 days before</option>
                      </select>
                    </label>
                    <label className="space-y-1 text-[11px] text-neutral-500 dark:text-neutral-400">
                      <span>Alert time</span>
                      <input
                        type="time"
                        value={expiryPrefs.reminderTime}
                        onChange={(e) => {
                          if (e.target.value) updateExpiryPrefs({ reminderTime: e.target.value });
                        }}
                        className="w-full h-9 px-2.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] font-mono text-xs text-neutral-900 dark:text-neutral-100 tabular-nums"
                      />
                    </label>
                  </div>

                  {highRiskBatches.length > 0 && (
                    <ul className="divide-y divide-neutral-100 dark:divide-neutral-800/80 rounded-lg border border-neutral-100 dark:border-neutral-800 bg-neutral-50/60 dark:bg-[#0d1110]/60">
                      {highRiskBatches.slice(0, 4).map((b) => {
                        const isScheduled = scheduledKeys.has(b.batchKey);
                        return (
                          <li
                            key={b.batchKey}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-medium text-neutral-900 dark:text-neutral-100 truncate block">
                                {b.product.name} ({b.product.quantity})
                              </span>
                              <span className="text-[11px] text-neutral-500 dark:text-neutral-400 tabular-nums">
                                Exp {formatShortDate(b.product.expiry_date)} ({formatDaysLeft(b.daysLeft)}) · Remind{' '}
                                {formatShortDate(b.reminderDateISO)} at {expiryPrefs.reminderTime}
                              </span>
                            </div>
                            <span
                              className={`text-[11px] font-medium shrink-0 inline-flex items-center gap-1 ${
                                isScheduled
                                  ? 'text-[#0e6f4e] dark:text-[#2bb584]'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {isScheduled && <Check className="w-3 h-3" />}
                              {isScheduled ? 'Scheduled' : 'Pending'}
                            </span>
                          </li>
                        );
                      })}
                      {highRiskBatches.length > 4 && (
                        <li className="px-3 py-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                          +{highRiskBatches.length - 4} more high-risk batch
                          {highRiskBatches.length - 4 === 1 ? '' : 'es'}
                        </li>
                      )}
                    </ul>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={expirySyncBusy || pendingBatches.length === 0}
                      onClick={() => {
                        const targetName =
                          calendars.find((c) => c.id === selectedCalendarId)?.summary ||
                          'your selected calendar';
                        const previewNames = pendingBatches
                          .slice(0, 5)
                          .map(
                            (b) =>
                              `• ${b.product.name} (${formatShortDate(b.product.expiry_date)})`
                          )
                          .join('\n');
                        const extra =
                          pendingBatches.length > 5
                            ? `\n...and ${pendingBatches.length - 5} more`
                            : '';
                        setPendingConfirm({
                          title: `Create ${pendingBatches.length} expiry reminder${
                            pendingBatches.length === 1 ? '' : 's'
                          }?`,
                          description: `Schedule popup reminders on "${targetName}" at ${expiryPrefs.reminderTime} for:\n${previewNames}${extra}`,
                          confirmLabel: `Create ${pendingBatches.length} reminder${
                            pendingBatches.length === 1 ? '' : 's'
                          }`,
                          tone: 'primary',
                          action: async () => {
                            setExpirySyncBusy(true);
                            setCalError(null);
                            try {
                              const res = await syncExpiryRemindersToCalendar({
                                accessToken: googleAccessToken,
                                calendarId: selectedCalendarId,
                                products,
                                settings: expiryPrefs,
                                knownKeys: scheduledKeys,
                              });
                              if (res.createdKeys.length > 0) {
                                setScheduledKeys((prev) => {
                                  const next = new Set(prev);
                                  res.createdKeys.forEach((k) => next.add(k));
                                  return next;
                                });
                              }
                              if (res.createdCount > 0) {
                                notify(
                                  `Created ${res.createdCount} Google Calendar expiry reminder${
                                    res.createdCount === 1 ? '' : 's'
                                  }.`,
                                  'success'
                                );
                              } else if (res.failedCount > 0) {
                                setCalError(
                                  res.errors[0] || 'Some expiry reminders could not be created.'
                                );
                              } else {
                                notify('All high-risk batches already have reminders.', 'neutral');
                              }
                              await loadCalendarEvents(googleAccessToken, selectedCalendarId);
                            } catch (err) {
                              handleApiFailure(err, setCalError);
                            } finally {
                              setExpirySyncBusy(false);
                            }
                          },
                        });
                      }}
                      className="h-9 px-3.5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {expirySyncBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Calendar className="w-3.5 h-3.5" />
                      )}
                      {pendingBatches.length === 0
                        ? highRiskBatches.length === 0
                          ? 'No high-risk batches'
                          : 'All reminders scheduled'
                        : `Create ${pendingBatches.length} reminder${
                            pendingBatches.length === 1 ? '' : 's'
                          }`}
                    </button>
                  </div>
                </div>

                <form
                  onSubmit={handleSaveEvent}
                  className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 space-y-3 bg-neutral-50/50 dark:bg-[#0d1110]"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                      {editingEventId ? 'Edit event' : 'Schedule shop event'}
                    </h3>
                    {editingEventId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingEventId(null);
                          setEvTitle('');
                          setEvDesc('');
                          setEvLocation('');
                        }}
                        className="text-xs text-neutral-500 hover:text-neutral-800"
                      >
                        Cancel edit
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      value={evTitle}
                      onChange={(e) => setEvTitle(e.target.value)}
                      placeholder="Event title (e.g. Clover delivery check)"
                      className="sm:col-span-2 h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                    />
                    <input
                      type="datetime-local"
                      required
                      value={evStart}
                      onChange={(e) => setEvStart(e.target.value)}
                      className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] font-mono text-xs"
                    />
                    <input
                      type="datetime-local"
                      required
                      value={evEnd}
                      onChange={(e) => setEvEnd(e.target.value)}
                      className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] font-mono text-xs"
                    />
                    <input
                      type="text"
                      value={evLocation}
                      onChange={(e) => setEvLocation(e.target.value)}
                      placeholder="Location (optional)"
                      className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                    />
                    <input
                      type="text"
                      value={evDesc}
                      onChange={(e) => setEvDesc(e.target.value)}
                      placeholder="Notes (optional)"
                      className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={evSaving}
                      className="h-9 px-3.5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {editingEventId ? 'Review update' : 'Add event'}
                    </button>
                  </div>
                </form>

                {calLoading ? (
                  <div className="space-y-2">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-14 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 animate-pulse" />
                    ))}
                  </div>
                ) : events.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-8 text-center">
                    No upcoming events on this calendar.
                  </p>
                ) : (
                  <ul className="divide-y divide-neutral-100 dark:divide-neutral-800 rounded-xl border border-neutral-200 dark:border-neutral-800">
                    {events.map((ev) => (
                      <li key={ev.id} className="px-4 py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                            {ev.summary || '(Untitled event)'}
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 tabular-nums mt-0.5">
                            {formatEventWhen(ev)}
                            {ev.location ? ` · ${ev.location}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {ev.htmlLink && (
                            <a
                              href={ev.htmlLink}
                              target="_blank"
                              rel="noreferrer"
                              aria-label="Open in Google Calendar"
                              className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            aria-label={`Edit ${ev.summary || 'event'}`}
                            onClick={() => {
                              setEditingEventId(ev.id);
                              setEvTitle(ev.summary || '');
                              setEvLocation(ev.location || '');
                              setEvDesc(ev.description || '');
                              if (ev.start?.dateTime) setEvStart(ev.start.dateTime.slice(0, 16));
                              if (ev.end?.dateTime) setEvEnd(ev.end.dateTime.slice(0, 16));
                            }}
                            className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${ev.summary || 'event'}`}
                            onClick={() =>
                              setPendingConfirm({
                                title: 'Delete Google Calendar event?',
                                description: `Permanently delete "${ev.summary || 'Untitled event'}" (${formatEventWhen(ev)}) from your calendar?`,
                                confirmLabel: 'Delete event',
                                tone: 'danger',
                                action: async () => {
                                  try {
                                    await deleteCalendarEvent(googleAccessToken, selectedCalendarId, ev.id);
                                    notify('Deleted calendar event.', 'neutral');
                                    await loadCalendarEvents(googleAccessToken, selectedCalendarId);
                                  } catch (err) {
                                    handleApiFailure(err, setCalError);
                                  }
                                },
                              })
                            }
                            className="p-1.5 rounded-lg text-neutral-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : workspaceTab === 'gmail' ? (
              <div className="space-y-5">
                {mailError && (
                  <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3 py-2">
                    {mailError}
                  </p>
                )}

                <form
                  onSubmit={handleSendGmail}
                  className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 space-y-2.5 bg-neutral-50/50 dark:bg-[#0d1110]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                      Compose email (confirmation required before sending)
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        void ensureTeamLoaded();
                        const recipients = getManagerEmails(teamProfiles, store);
                        const draft = buildShiftHandoverEmail({
                          store,
                          profile,
                          products,
                          wasteEvents,
                          deliveries,
                          orderDrafts,
                          handoverNotes,
                        });
                        setMailTo(recipients.join(', '));
                        setMailSubject(draft.subject);
                        setMailBody(draft.body);
                        notify(
                          `Loaded ${draft.shiftLabel.toLowerCase()} handover summary for ${recipients.length} manager${
                            recipients.length === 1 ? '' : 's'
                          }.`,
                          'success'
                        );
                      }}
                      className="h-7 px-2.5 rounded-md border border-[#0e6f4e]/35 dark:border-[#2bb584]/40 bg-[#e7f3ee]/70 dark:bg-[#132b23]/80 text-[11px] font-medium text-[#0e6f4e] dark:text-[#2bb584] hover:bg-[#e7f3ee] dark:hover:bg-[#132b23] transition-colors whitespace-nowrap"
                    >
                      Fill shift handover
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      value={mailTo}
                      onChange={(e) => setMailTo(e.target.value)}
                      placeholder="Recipient email(s), comma-separated"
                      className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                    />
                    <input
                      type="text"
                      required
                      value={mailSubject}
                      onChange={(e) => setMailSubject(e.target.value)}
                      placeholder="Subject"
                      className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                    />
                  </div>
                  <textarea
                    rows={3}
                    value={mailBody}
                    onChange={(e) => setMailBody(e.target.value)}
                    placeholder="Write supplier order or daily expiry summary..."
                    className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="h-9 px-3.5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium"
                    >
                      Review & send
                    </button>
                  </div>
                </form>

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={mailQuery}
                    onChange={(e) => setMailQuery(e.target.value)}
                    placeholder="Search Gmail (e.g. Clover OR invoice)"
                    className="flex-1 h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void loadMessages(googleAccessToken, mailQuery)}
                    className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Load
                  </button>
                </div>

                {mailLoading ? (
                  <div className="space-y-2">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-14 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 animate-pulse" />
                    ))}
                  </div>
                ) : messages.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-8 text-center">No Gmail messages found.</p>
                ) : (
                  <ul className="divide-y divide-neutral-100 dark:divide-neutral-800 rounded-xl border border-neutral-200 dark:border-neutral-800">
                    {messages.map((m) => (
                      <li key={m.id} className="px-4 py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                            {m.subject}
                          </div>
                          <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                            {m.from} · {m.date}
                          </div>
                          {m.snippet && (
                            <p className="text-xs text-neutral-600 dark:text-neutral-400 line-clamp-1 mt-1">
                              {m.snippet}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label={`Move "${m.subject}" to trash`}
                          onClick={() =>
                            setPendingConfirm({
                              title: 'Move email to Trash?',
                              description: `Move "${m.subject}" from ${m.from || 'unknown sender'} to Gmail Trash?`,
                              confirmLabel: 'Move to trash',
                              tone: 'danger',
                              action: async () => {
                                try {
                                  await trashGmailMessage(googleAccessToken, m.id);
                                  notify('Moved message to Gmail Trash.', 'neutral');
                                  await loadMessages(googleAccessToken);
                                } catch (err) {
                                  handleApiFailure(err, setMailError);
                                }
                              },
                            })
                          }
                          className="p-1.5 rounded-lg text-neutral-400 hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : workspaceTab === 'sheets' ? (
              <div className="space-y-5">
                {sheetsError && (
                  <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3 py-2">
                    {sheetsError}
                  </p>
                )}

                <form
                  onSubmit={handleCreateStockSheet}
                  className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 flex flex-col sm:flex-row gap-2.5 bg-neutral-50/50 dark:bg-[#0d1110]"
                >
                  <input
                    type="text"
                    required
                    value={newSheetName}
                    onChange={(e) => setNewSheetName(e.target.value)}
                    placeholder="New spreadsheet title"
                    className="flex-1 h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                  />
                  <button
                    type="submit"
                    className="h-9 px-3.5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium whitespace-nowrap"
                  >
                    Create stock sheet ({products.length} rows)
                  </button>
                </form>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    aria-label="Select spreadsheet"
                    value={selectedFileId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedFileId(nextId);
                      void loadSpreadsheetMetaAndPreview(googleAccessToken, nextId);
                    }}
                    className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
                  >
                    {files.length === 0 ? (
                      <option value="">No spreadsheets found</option>
                    ) : (
                      files.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))
                    )}
                  </select>

                  {sheetMeta && sheetMeta.sheets.length > 0 && (
                    <select
                      aria-label="Select sheet tab"
                      value={selectedSheetTitle}
                      onChange={(e) => {
                        const tab = e.target.value;
                        setSelectedSheetTitle(tab);
                        void loadSheetTabValues(googleAccessToken, selectedFileId, tab);
                      }}
                      className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
                    >
                      {sheetMeta.sheets.map((s) => (
                        <option key={s.sheetId} value={s.title}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => void loadSpreadsheets(googleAccessToken)}
                    className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh
                  </button>

                  {selectedFileId && selectedSheetTitle && (
                    <button
                      type="button"
                      onClick={handleOverwriteSelectedSheet}
                      className="h-9 px-3 rounded-lg border border-red-300 dark:border-red-900/60 text-xs font-medium text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      Write stock to tab
                    </button>
                  )}
                </div>

                {sheetsLoading ? (
                  <div className="h-40 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 animate-pulse" />
                ) : sheetRows.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-8 text-center">
                    {files.length === 0
                      ? 'No Google Sheets found in Drive yet.'
                      : 'This tab is currently empty.'}
                  </p>
                ) : (
                  <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <tbody>
                        {sheetRows.map((row, rIdx) => (
                          <tr
                            key={rIdx}
                            className={
                              rIdx === 0
                                ? 'bg-neutral-50 dark:bg-neutral-900 font-semibold border-b border-neutral-200 dark:border-neutral-800'
                                : 'border-b border-neutral-100 dark:border-neutral-800/60 last:border-0'
                            }
                          >
                            {row.map((cell, cIdx) => (
                              <td key={cIdx} className="py-2 px-3 whitespace-nowrap text-neutral-800 dark:text-neutral-200">
                                {cell}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : workspaceTab === 'docs' ? (
              <div className="space-y-5">
                {docsError && (
                  <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3 py-2">
                    {docsError}
                  </p>
                )}

                <form
                  onSubmit={handleCreateDoc}
                  className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 space-y-2.5 bg-neutral-50/50 dark:bg-[#0d1110]"
                >
                  <h3 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                    Create Google Doc
                  </h3>
                  <input
                    type="text"
                    required
                    value={newDocTitle}
                    onChange={(e) => setNewDocTitle(e.target.value)}
                    placeholder="Document title (e.g. Shift Handover Log)"
                    className="w-full h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                  />
                  <textarea
                    rows={3}
                    value={newDocBody}
                    onChange={(e) => setNewDocBody(e.target.value)}
                    placeholder="Initial content (optional)..."
                    className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="h-9 px-3.5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Create doc
                    </button>
                  </div>
                </form>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    aria-label="Select Google Doc"
                    value={selectedDocId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedDocId(id);
                      if (id) void loadDocDetail(googleAccessToken, id);
                    }}
                    className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
                  >
                    {docFiles.length === 0 ? (
                      <option value="">No Google Docs found</option>
                    ) : (
                      docFiles.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() => void loadDocs(googleAccessToken)}
                    className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh
                  </button>
                </div>

                {docsLoading ? (
                  <div className="h-40 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 animate-pulse" />
                ) : !docDetail ? (
                  <p className="text-xs text-neutral-500 py-8 text-center">
                    {docFiles.length === 0
                      ? 'No Google Docs found in Drive yet.'
                      : 'Select a document to preview its contents.'}
                  </p>
                ) : (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 bg-white dark:bg-[#0d1110] max-h-64 overflow-y-auto">
                      <div className="flex items-center justify-between gap-2 pb-2 mb-2 border-b border-neutral-100 dark:border-neutral-800">
                        <h4 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                          {docDetail.title}
                        </h4>
                        <a
                          href={`https://docs.google.com/document/d/${encodeURIComponent(docDetail.documentId)}/edit`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-[#0e6f4e] dark:text-[#2bb584] hover:underline inline-flex items-center gap-1 shrink-0"
                        >
                          Open
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                      <pre className="text-xs text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap font-sans leading-relaxed">
                        {docDetail.text || '(Empty document)'}
                      </pre>
                    </div>

                    <form onSubmit={handleAppendToDoc} className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={appendText}
                        onChange={(e) => setAppendText(e.target.value)}
                        placeholder="Append a line or shift note to this doc..."
                        className="flex-1 h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
                      />
                      <button
                        type="submit"
                        className="h-9 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:bg-neutral-50 dark:hover:bg-neutral-800 whitespace-nowrap"
                      >
                        Append
                      </button>
                    </form>
                  </div>
                )}
              </div>
            ) : workspaceTab === 'forms' ? (
              <div className="space-y-5">
                {formsError && (
                  <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3 py-2">
                    {formsError}
                  </p>
                )}

                <form
                  onSubmit={handleCreateForm}
                  className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 space-y-2.5 bg-neutral-50/50 dark:bg-[#0d1110]"
                >
                  <h3 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                    Create Google Form
                  </h3>
                  <input
                    type="text"
                    required
                    value={newFormTitle}
                    onChange={(e) => setNewFormTitle(e.target.value)}
                    placeholder="Form title (e.g. Shift Handover Checklist)"
                    className="w-full h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                  />
                  <input
                    type="text"
                    value={newFormDesc}
                    onChange={(e) => setNewFormDesc(e.target.value)}
                    placeholder="Description (optional)"
                    className="w-full h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                  />
                  <textarea
                    rows={3}
                    value={newFormQuestions}
                    onChange={(e) => setNewFormQuestions(e.target.value)}
                    placeholder="Questions (one per line, optional — added as short-answer items)"
                    className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="h-9 px-3.5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Create form
                    </button>
                  </div>
                </form>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    aria-label="Select Google Form"
                    value={selectedFormId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedFormId(id);
                      if (id) void loadFormDetailAndResponses(googleAccessToken, id);
                    }}
                    className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
                  >
                    {formFiles.length === 0 ? (
                      <option value="">No Google Forms found</option>
                    ) : (
                      formFiles.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() => void loadForms(googleAccessToken)}
                    className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh
                  </button>
                </div>

                {formsLoading ? (
                  <div className="space-y-2">
                    <div className="h-32 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 animate-pulse" />
                    <div className="h-24 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 animate-pulse" />
                  </div>
                ) : !formDetail ? (
                  <p className="text-xs text-neutral-500 py-8 text-center">
                    {formFiles.length === 0
                      ? 'No Google Forms found in Drive yet.'
                      : 'Select a form to view its questions and responses.'}
                  </p>
                ) : (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 bg-white dark:bg-[#0d1110] space-y-3">
                      <div className="flex items-start justify-between gap-2 pb-2 border-b border-neutral-100 dark:border-neutral-800">
                        <div className="min-w-0">
                          <h4 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                            {formDetail.title}
                          </h4>
                          {formDetail.description && (
                            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                              {formDetail.description}
                            </p>
                          )}
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          {formDetail.responderUri && (
                            <a
                              href={formDetail.responderUri}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs text-neutral-600 dark:text-neutral-300 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              Fill out
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          <a
                            href={`https://docs.google.com/forms/d/${encodeURIComponent(formDetail.formId)}/edit`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs text-[#0e6f4e] dark:text-[#2bb584] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            Edit
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                          Questions (<span className="font-mono tabular-nums">{formDetail.questions.length}</span>)
                        </p>
                        {formDetail.questions.length === 0 ? (
                          <p className="text-xs text-neutral-500">No questions added yet.</p>
                        ) : (
                          <ul className="divide-y divide-neutral-100 dark:divide-neutral-800/70">
                            {formDetail.questions.map((q, idx) => (
                              <li key={q.questionId} className="py-1.5 flex items-baseline justify-between gap-3 text-xs">
                                <span className="text-neutral-800 dark:text-neutral-200 min-w-0">
                                  <span className="font-mono tabular-nums text-neutral-400 mr-2">{idx + 1}.</span>
                                  {q.title}
                                </span>
                                <span className="text-[11px] text-neutral-500 dark:text-neutral-400 shrink-0">
                                  {q.kind}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <form onSubmit={handleAppendQuestion} className="flex gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800">
                        <input
                          type="text"
                          required
                          value={newQuestionTitle}
                          onChange={(e) => setNewQuestionTitle(e.target.value)}
                          placeholder="Add a short-answer question..."
                          className="flex-1 h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                        />
                        <button
                          type="submit"
                          className="h-9 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:bg-neutral-50 dark:hover:bg-neutral-800 whitespace-nowrap shrink-0"
                        >
                          Add question
                        </button>
                      </form>
                    </div>

                    <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 bg-white dark:bg-[#0d1110] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                          Responses (<span className="font-mono tabular-nums">{formResponses.length}</span>)
                        </h4>
                        <button
                          type="button"
                          onClick={() => void loadFormDetailAndResponses(googleAccessToken, formDetail.formId)}
                          className="text-[11px] font-medium text-[#0e6f4e] dark:text-[#2bb584] hover:underline whitespace-nowrap shrink-0"
                        >
                          Reload responses
                        </button>
                      </div>

                      {formResponses.length === 0 ? (
                        <p className="text-xs text-neutral-500 py-4 text-center">
                          No responses submitted yet.
                        </p>
                      ) : (
                        <ul className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
                          {formResponses.map((resp) => {
                            const stamp = resp.lastSubmittedTime || resp.createTime;
                            return (
                              <li key={resp.responseId} className="py-3 space-y-1.5">
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                                  <span className="font-medium text-neutral-700 dark:text-neutral-300 truncate">
                                    {resp.respondentEmail || 'Anonymous response'}
                                  </span>
                                  {stamp && (
                                    <span className="font-mono tabular-nums shrink-0">
                                      {new Date(stamp).toLocaleString('en-ZA', {
                                        day: 'numeric',
                                        month: 'short',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </span>
                                  )}
                                </div>
                                {resp.answers.length === 0 ? (
                                  <p className="text-xs text-neutral-500">No recorded answers.</p>
                                ) : (
                                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 text-xs">
                                    {resp.answers.map((ans) => (
                                      <div key={ans.questionId} className="min-w-0">
                                        <dt className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                                          {ans.questionTitle}
                                        </dt>
                                        <dd className="text-neutral-900 dark:text-neutral-100 break-words">
                                          {ans.value}
                                        </dd>
                                      </div>
                                    ))}
                                  </dl>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : workspaceTab === 'chat' ? (
              <div className="space-y-5">
                {chatError && (
                  <div className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3 py-2.5 space-y-2">
                    <p>{chatError}</p>
                    {chatNeedsConfig && (
                      <div className="space-y-1.5 pt-1 border-t border-red-200/70 dark:border-red-900/50 text-red-800 dark:text-red-200">
                        <p className="text-[11px] leading-relaxed">
                          Google Chat requires a Business or Enterprise Google Workspace account and a one-time Chat app setup in Google Cloud Console.
                        </p>
                        <a
                          href={CHAT_APP_CONFIG_URL}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium underline hover:opacity-80"
                        >
                          Configure Google Chat API in Cloud Console
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    )}
                  </div>
                )}

                <form
                  onSubmit={handleCreateChatSpace}
                  className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 space-y-2.5 bg-neutral-50/50 dark:bg-[#0d1110]"
                >
                  <h3 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                    Create Google Chat space
                  </h3>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      required
                      value={newSpaceName}
                      onChange={(e) => setNewSpaceName(e.target.value)}
                      placeholder="Space name (e.g. Shift Floor Updates)"
                      className="flex-1 h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                    />
                    <button
                      type="submit"
                      className="h-9 px-3.5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Create space
                    </button>
                  </div>
                </form>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    aria-label="Select Google Chat space"
                    value={selectedSpaceName}
                    onChange={(e) => {
                      const nextSpace = e.target.value;
                      setSelectedSpaceName(nextSpace);
                      if (nextSpace) void loadChatMessages(googleAccessToken, nextSpace);
                    }}
                    className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
                  >
                    {chatSpaces.length === 0 ? (
                      <option value="">No Google Chat spaces found</option>
                    ) : (
                      chatSpaces.map((sp) => (
                        <option key={sp.name} value={sp.name}>
                          {sp.displayName}
                        </option>
                      ))
                    )}
                  </select>
                  {selectedSpaceName &&
                    chatSpaces.find((s) => s.name === selectedSpaceName)?.spaceUri && (
                      <a
                        href={chatSpaces.find((s) => s.name === selectedSpaceName)?.spaceUri}
                        target="_blank"
                        rel="noreferrer"
                        className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800 whitespace-nowrap shrink-0"
                      >
                        Open
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  <button
                    type="button"
                    onClick={() => void loadChatSpaces(googleAccessToken)}
                    className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh
                  </button>
                </div>

                {selectedSpaceName && (
                  <form onSubmit={handleSendChatMessage} className="flex gap-2">
                    <input
                      type="text"
                      required
                      value={newChatText}
                      onChange={(e) => setNewChatText(e.target.value)}
                      placeholder="Write a message to this space..."
                      className="flex-1 h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
                    />
                    <button
                      type="submit"
                      className="h-9 px-3.5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium whitespace-nowrap shrink-0"
                    >
                      Send
                    </button>
                  </form>
                )}

                {chatLoading ? (
                  <div className="space-y-2">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-14 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 animate-pulse" />
                    ))}
                  </div>
                ) : !selectedSpaceName ? (
                  <p className="text-xs text-neutral-500 py-8 text-center">
                    {chatNeedsConfig
                      ? 'Finish configuring the Google Chat app in Cloud Console to load spaces.'
                      : 'No Google Chat spaces found yet.'}
                  </p>
                ) : chatMessages.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-8 text-center">
                    No messages in this space yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-neutral-100 dark:divide-neutral-800 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#0d1110]">
                    {chatMessages.map((msg) => (
                      <li key={msg.name} className="px-4 py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                            <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                              {msg.senderName}
                            </span>
                            {msg.createTime && (
                              <span className="font-mono tabular-nums">
                                {new Date(msg.createTime).toLocaleString('en-ZA', {
                                  day: 'numeric',
                                  month: 'short',
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap break-words leading-relaxed">
                            {msg.text}
                          </p>
                        </div>
                        <button
                          type="button"
                          aria-label="Delete Google Chat message"
                          onClick={() => handleDeleteChatMessage(msg)}
                          className="p-1.5 rounded-lg text-neutral-400 hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : workspaceTab === 'slides' ? (
              <div className="space-y-5">
                {slidesError && (
                  <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3 py-2">
                    {slidesError}
                  </p>
                )}

                <form
                  onSubmit={handleCreateDeck}
                  className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 space-y-2.5 bg-neutral-50/50 dark:bg-[#0d1110]"
                >
                  <h3 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                    Create Google Slides deck
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      required
                      value={newDeckTitle}
                      onChange={(e) => setNewDeckTitle(e.target.value)}
                      placeholder="Presentation title (e.g. Weekly Store Briefing)"
                      className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                    />
                    <input
                      type="text"
                      value={newDeckSubtitle}
                      onChange={(e) => setNewDeckSubtitle(e.target.value)}
                      placeholder="Subtitle (optional)"
                      className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="h-9 px-3.5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Create deck
                    </button>
                  </div>
                </form>

                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    aria-label="Select Google Slides presentation"
                    value={selectedSlideDeckId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedSlideDeckId(id);
                      if (id) void loadPresentationDetail(googleAccessToken, id);
                    }}
                    className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
                  >
                    {slideFiles.length === 0 ? (
                      <option value="">No Google Slides found</option>
                    ) : (
                      slideFiles.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))
                    )}
                  </select>
                  {slideDeckDetail && (
                    <a
                      href={`https://docs.google.com/presentation/d/${encodeURIComponent(slideDeckDetail.presentationId)}/edit`}
                      target="_blank"
                      rel="noreferrer"
                      className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-neutral-50 dark:hover:bg-neutral-800 whitespace-nowrap shrink-0"
                    >
                      Open
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => void loadPresentations(googleAccessToken)}
                    className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh
                  </button>
                </div>

                {slidesLoading ? (
                  <div className="space-y-2">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-14 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 animate-pulse" />
                    ))}
                  </div>
                ) : !slideDeckDetail ? (
                  <p className="text-xs text-neutral-500 py-8 text-center">
                    {slideFiles.length === 0
                      ? 'No Google Slides presentations found in Drive yet.'
                      : 'Select a presentation to view its slides.'}
                  </p>
                ) : (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 bg-white dark:bg-[#0d1110] space-y-3">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-neutral-100 dark:border-neutral-800">
                        <h4 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                          {slideDeckDetail.title}
                        </h4>
                        <span className="text-[11px] font-mono tabular-nums text-neutral-500 dark:text-neutral-400 shrink-0">
                          {slideDeckDetail.slides.length} slide{slideDeckDetail.slides.length === 1 ? '' : 's'}
                        </span>
                      </div>

                      {slideDeckDetail.slides.length === 0 ? (
                        <p className="text-xs text-neutral-500">No slides in this presentation yet.</p>
                      ) : (
                        <ul className="divide-y divide-neutral-100 dark:divide-neutral-800/70 max-h-60 overflow-y-auto">
                          {slideDeckDetail.slides.map((sl) => (
                            <li key={sl.objectId} className="py-2.5 flex items-start gap-3 text-xs">
                              <span className="font-mono tabular-nums text-neutral-400 w-5 shrink-0 pt-0.5">
                                {sl.index}.
                              </span>
                              <div className="min-w-0 space-y-0.5">
                                <div className="font-medium text-neutral-900 dark:text-neutral-100 truncate">
                                  {sl.title}
                                </div>
                                {sl.textPreview && (
                                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 line-clamp-2">
                                    {sl.textPreview}
                                  </p>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <form
                      onSubmit={handleAppendSlide}
                      className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 space-y-2.5 bg-neutral-50/50 dark:bg-[#0d1110]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                          Add slide to &ldquo;{slideDeckDetail.title}&rdquo;
                        </h4>
                        <button
                          type="button"
                          onClick={fillStockSummarySlide}
                          className="text-[11px] font-medium text-[#0e6f4e] dark:text-[#2bb584] hover:underline whitespace-nowrap shrink-0"
                        >
                          Fill stock summary
                        </button>
                      </div>
                      <input
                        type="text"
                        required
                        value={newSlideHeading}
                        onChange={(e) => setNewSlideHeading(e.target.value)}
                        placeholder="Slide heading"
                        className="w-full h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                      />
                      <textarea
                        rows={4}
                        value={newSlideBody}
                        onChange={(e) => setNewSlideBody(e.target.value)}
                        placeholder="Slide body text or bullet points (optional)..."
                        className="w-full p-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                      />
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          className="h-9 px-3.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium hover:bg-neutral-50 dark:hover:bg-neutral-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add slide
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-5">
                {tasksError && (
                  <p className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3 py-2">
                    {tasksError}
                  </p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <select
                    aria-label="Select Google Task list"
                    value={selectedTaskListId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedTaskListId(nextId);
                      void loadTasks(googleAccessToken, nextId);
                    }}
                    className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#0d1110] text-xs"
                  >
                    {taskLists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => selectedTaskListId && void loadTasks(googleAccessToken, selectedTaskListId)}
                    className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh
                  </button>
                </div>

                <form
                  onSubmit={handleCreateTask}
                  className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-4 space-y-2.5 bg-neutral-50/50 dark:bg-[#0d1110]"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      required
                      value={taskTitle}
                      onChange={(e) => setTaskTitle(e.target.value)}
                      placeholder="New task (e.g. Check dairy dates)"
                      className="sm:col-span-2 h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                    />
                    <input
                      type="date"
                      value={taskDue}
                      onChange={(e) => setTaskDue(e.target.value)}
                      className="h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] font-mono text-xs"
                    />
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={taskNotes}
                      onChange={(e) => setTaskNotes(e.target.value)}
                      placeholder="Notes (optional)"
                      className="flex-1 h-9 px-3 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#151b19] text-xs"
                    />
                    <button
                      type="submit"
                      className="h-9 px-3.5 rounded-lg bg-[#0e6f4e] hover:bg-[#0b5a3f] dark:bg-[#2bb584] dark:hover:bg-[#3ac896] text-white dark:text-[#081511] text-xs font-medium inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add task
                    </button>
                  </div>
                </form>

                {tasksLoading ? (
                  <div className="space-y-2">
                    {[1, 2, 3].map((i) => (
                      <div key={i} className="h-12 rounded-xl bg-neutral-100 dark:bg-neutral-800/60 animate-pulse" />
                    ))}
                  </div>
                ) : tasks.length === 0 ? (
                  <p className="text-xs text-neutral-500 py-8 text-center">No tasks in this list yet.</p>
                ) : (
                  <ul className="divide-y divide-neutral-100 dark:divide-neutral-800 rounded-xl border border-neutral-200 dark:border-neutral-800">
                    {tasks.map((t) => {
                      const done = t.status === 'completed';
                      return (
                        <li key={t.id} className="px-4 py-3 flex items-center justify-between gap-3">
                          <div className="min-w-0 flex items-center gap-3">
                            <input
                              type="checkbox"
                              checked={done}
                              onChange={() =>
                                setPendingConfirm({
                                  title: done ? 'Reopen task?' : 'Complete task?',
                                  description: `Mark "${t.title}" as ${done ? 'needs action' : 'completed'} in Google Tasks?`,
                                  confirmLabel: done ? 'Reopen' : 'Mark complete',
                                  tone: 'primary',
                                  action: async () => {
                                    try {
                                      await toggleGoogleTaskStatus(
                                        googleAccessToken,
                                        selectedTaskListId,
                                        t.id,
                                        done ? 'needsAction' : 'completed'
                                      );
                                      await loadTasks(googleAccessToken, selectedTaskListId);
                                    } catch (err) {
                                      handleApiFailure(err, setTasksError);
                                    }
                                  },
                                })
                              }
                              className="w-4 h-4 accent-[#0e6f4e]"
                            />
                            <div className="min-w-0">
                              <div
                                className={`text-sm ${
                                  done
                                    ? 'line-through text-neutral-400'
                                    : 'text-neutral-900 dark:text-neutral-100 font-medium'
                                } truncate`}
                              >
                                {t.title}
                              </div>
                              {(t.due || t.notes) && (
                                <div className="text-xs text-neutral-500 truncate mt-0.5 tabular-nums">
                                  {t.due ? formatShortDate(t.due.slice(0, 10)) : ''}
                                  {t.due && t.notes ? ' · ' : ''}
                                  {t.notes || ''}
                                </div>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            aria-label={`Delete task ${t.title}`}
                            onClick={() =>
                              setPendingConfirm({
                                title: 'Delete Google Task?',
                                description: `Permanently delete "${t.title}" from your selected task list?`,
                                confirmLabel: 'Delete task',
                                tone: 'danger',
                                action: async () => {
                                  try {
                                    await deleteGoogleTask(googleAccessToken, selectedTaskListId, t.id);
                                    notify('Deleted task.', 'neutral');
                                    await loadTasks(googleAccessToken, selectedTaskListId);
                                  } catch (err) {
                                    handleApiFailure(err, setTasksError);
                                  }
                                },
                              })
                            }
                            className="p-1.5 rounded-lg text-neutral-400 hover:text-red-600 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title || ''}
        description={pendingConfirm?.description || ''}
        confirmLabel={pendingConfirm?.confirmLabel || 'Confirm'}
        tone={pendingConfirm?.tone || 'primary'}
        busy={confirmBusy}
        onCancel={() => !confirmBusy && setPendingConfirm(null)}
        onConfirm={() => void runConfirmedAction()}
      />
    </>
  );
}
