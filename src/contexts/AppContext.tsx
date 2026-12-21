import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  auth,
  clearGoogleAccessToken,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  setGoogleAccessToken,
} from '../lib/firebase';
import {
  BOOTSTRAP_OWNER_EMAIL,
  buildDefaultChecklistItems,
  buildDemoTeamProfiles,
  buildSampleDeliveries,
  buildSampleHandovers,
  buildSampleMilestones,
  buildSampleMissions,
  buildSampleOrders,
  buildSamplePlanogramCells,
  buildSampleProductEvents,
  buildSampleProducts,
  buildSampleSeasonPlans,
  buildSampleWasteEvents,
  DEFAULT_CATEGORIES,
  DEFAULT_SETTINGS,
  DEFAULT_SIZES,
  FRIDGES,
  STORE_ID,
  STORE_NAME,
} from '../lib/constants';
import { getRoleCapabilities } from '../lib/rbac';
import {
  evaluateChillerTempStatus,
  makeId,
  makeInviteCode,
  playTone,
  timestampToISO,
  todayISO,
} from '../lib/utils';
import type {
  AppSettings,
  ChecklistShift,
  ChillerTempLog,
  DailyChecklistItem,
  Delivery,
  FridgeDefinition,
  HandoverNote,
  Milestone,
  MilestoneStatus,
  Mission,
  OrderDraft,
  Product,
  ProductEvent,
  Profile,
  ScreenId,
  SeasonPlan,
  Store,
  TeamInvite,
  UserRole,
  WasteEvent,
  WasteReason,
} from '../types';

export interface ToastMessage {
  id: string;
  text: string;
  tone: 'neutral' | 'success' | 'error';
}

export interface AddDraftPrefill {
  barcode?: string;
  name?: string;
  size?: string;
  category?: string;
  supplier?: string;
  price?: number;
  expiry_date?: string;
}

export type WorkspaceTabId = 'calendar' | 'gmail' | 'sheets' | 'docs' | 'slides' | 'forms' | 'chat' | 'tasks';
export type ScanModalMode = 'lookup' | 'receive';

export interface SyncState {
  hasPendingWrites: boolean;
  fromCache: boolean;
  lastSyncedAt: number | null;
}

export interface DeliveryReceiveLine {
  lineId: string;
  barcode: string;
  productId?: string;
  name: string;
  size: string;
  category: string;
  supplier: string;
  price: number;
  qtyReceived: number;
  expiryDate: string;
  isNew: boolean;
}

export interface WorkspacePrefill {
  title?: string;
  description?: string;
  date?: string; // YYYY-MM-DD
  emailTo?: string;
  emailSubject?: string;
  emailBody?: string;
}

interface AppContextValue {
  // Auth & Mode
  authReady: boolean;
  firebaseUser: User | null;
  profile: Profile | null;
  demoMode: boolean;
  needsInvite: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  acceptInviteCode: (code: string, contact?: string) => Promise<void>;
  enterDemoMode: (asRole?: UserRole) => void;
  exitDemoMode: () => void;
  signOutUser: () => Promise<void>;

  // Google Workspace OAuth (in-memory access token only)
  googleAccessToken: string | null;
  connectGoogleWorkspace: () => Promise<string | null>;
  clearWorkspaceToken: () => void;
  preferredCalendarId: string | null;
  savePreferredCalendarId: (calendarId: string, calendarName: string) => Promise<void>;
  workspaceOpen: boolean;
  workspaceTab: WorkspaceTabId;
  workspacePrefill: WorkspacePrefill | null;
  openWorkspace: (tab?: WorkspaceTabId, prefill?: WorkspacePrefill | null) => void;
  closeWorkspace: () => void;
  setWorkspaceTab: (tab: WorkspaceTabId) => void;

  // Data status (for 4-state UI)
  dataStatus: 'loading' | 'error' | 'ready';
  dataError: string | null;
  reloadAllData: () => Promise<void>;

  // Pagination & lazy loading
  hasMoreProducts: boolean;
  loadingMoreProducts: boolean;
  loadMoreProducts: () => Promise<void>;
  hasMoreWasteEvents: boolean;
  loadingMoreWasteEvents: boolean;
  loadMoreWasteEvents: () => Promise<void>;
  hasMoreProductEvents: boolean;
  loadMoreProductEvents: () => Promise<void>;
  hasMoreTeamInvites: boolean;
  loadingMoreTeamInvites: boolean;
  loadMoreTeamInvites: () => Promise<void>;
  ensureProductEventsLoaded: () => Promise<void>;
  ensureMilestonesLoaded: () => Promise<void>;
  ensureTeamLoaded: () => Promise<void>;

  // Entities
  store: Store | null;
  effectiveSettings: AppSettings;
  products: Product[];
  fridges: FridgeDefinition[];
  productEvents: ProductEvent[];
  wasteEvents: WasteEvent[];
  teamProfiles: Profile[];
  teamInvites: TeamInvite[];
  milestones: Milestone[];
  missions: Mission[];
  orderDrafts: OrderDraft[];
  deliveries: Delivery[];
  handoverNotes: HandoverNote[];
  seasonPlans: SeasonPlan[];
  checklistDate: string;
  setChecklistDate: (date: string) => void;
  checklistItems: DailyChecklistItem[];
  chillerLogs: ChillerTempLog[];

  // Live sync status
  syncState: SyncState;

  // Navigation & global overlays
  activeScreen: ScreenId;
  navigate: (screen: ScreenId) => void;
  scanOpen: boolean;
  setScanOpen: (open: boolean) => void;
  scanMode: ScanModalMode;
  setScanMode: (mode: ScanModalMode) => void;
  preselectedDeliveryId: string | null;
  setPreselectedDeliveryId: (id: string | null) => void;
  openScanner: (mode?: ScanModalMode, deliveryId?: string | null) => void;
  reducedTagsOpen: boolean;
  setReducedTagsOpen: (open: boolean) => void;
  reducedTagsInitialIds: string[];
  openReducedTags: (productIds?: string[]) => void;
  specToolOpen: boolean;
  setSpecToolOpen: (open: boolean) => void;
  selectedProductId: string | null;
  selectedProductMode: 'view' | 'merge';
  openProduct: (productId: string, mode?: 'view' | 'merge') => void;
  closeProduct: () => void;
  addPrefill: AddDraftPrefill | null;
  openAddWithPrefill: (prefill: AddDraftPrefill | null) => void;
  clearAddPrefill: () => void;
  handleScannedBarcode: (barcode: string) => void;

  // Toasts
  toasts: ToastMessage[];
  notify: (text: string, tone?: 'neutral' | 'success' | 'error') => void;
  dismissToast: (id: string) => void;

  // Mutations
  addProduct: (input: Omit<Product, 'id' | 'store_id' | 'createdBy'>) => Promise<Product>;
  updateProduct: (id: string, patch: Partial<Product>, reason?: string) => Promise<void>;
  mergeProductStock: (id: string, addedQty: number, newExpiry?: string) => Promise<void>;
  markdownProduct: (id: string, markdownPrice: number) => Promise<void>;
  bulkMarkdownProducts: (items: { id: string; markdownPrice: number }[]) => Promise<void>;
  bulkClearMarkdownProducts: (ids: string[]) => Promise<void>;
  binProduct: (id: string, qty: number, reason: WasteReason) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
  assignPlanogramCell: (productId: string, fridgeId: string, row: string, col: string) => Promise<void>;
  removePlanogramCell: (productId: string) => Promise<void>;
  updateMilestone: (id: string, patch: { status?: MilestoneStatus; completed?: number; notes?: string }) => Promise<void>;
  markDeliveryChecked: (deliveryId: string) => Promise<void>;
  receiveDeliveryBatch: (input: {
    deliveryId?: string | null;
    supplier: string;
    date: string;
    lines: DeliveryReceiveLine[];
  }) => Promise<void>;
  createOrderDraft: (supplier: string, lines: string[], date?: string) => Promise<void>;
  updateOrderDraftStatus: (draftId: string, status: OrderDraft['status']) => Promise<void>;
  convertOrderDraftToDelivery: (draftId: string, deliveryDate?: string) => Promise<void>;
  deleteOrderDraft: (draftId: string) => Promise<void>;
  sendOrderDraft: (draftId: string) => Promise<void>;
  saveFridge: (fridge: FridgeDefinition) => Promise<void>;
  deleteFridge: (fridgeId: string) => Promise<void>;
  createInvite: (email: string, role: 'manager' | 'staff') => Promise<TeamInvite>;
  changeMemberRole: (uid: string, role: UserRole) => Promise<void>;
  removeMember: (uid: string) => Promise<void>;
  updateUiPreferences: (patch: Partial<Pick<AppSettings, 'theme' | 'motion' | 'sound'>>) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  updateCategories: (categories: string[]) => Promise<void>;
  updateSizes: (sizes: string[]) => Promise<void>;
  addHandoverNote: (input: { shift: string; text: string; open_tasks: string[] }) => Promise<void>;
  toggleHandoverTask: (noteId: string, taskText: string) => Promise<void>;
  toggleChecklistItem: (itemId: string) => Promise<void>;
  addChecklistItem: (shift: ChecklistShift, label: string, area: string) => Promise<void>;
  deleteChecklistItem: (itemId: string) => Promise<void>;
  resetShiftChecklist: (shift: ChecklistShift) => Promise<void>;
  addChillerLog: (fridgeId: string, tempC: number, note?: string) => Promise<void>;
  deleteChillerLog: (logId: string) => Promise<void>;
  loadChillerLogsForDate: (date: string) => Promise<ChillerTempLog[]>;
  seedSampleShopData: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

const DEMO_STORAGE_KEY = 'the_merchant_demo_active';
const MAX_INLINE_PHOTO_LEN = 39500;
const PRODUCTS_PAGE_SIZE = 50;
const EVENTS_PAGE_SIZE = 25;
const MILESTONES_PAGE_SIZE = 30;
const INVITES_PAGE_SIZE = 20;
const OPS_PAGE_SIZE = 20;

function applyThemeAndMotion(settings: AppSettings) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const prefersDark =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;
  const shouldDark =
    settings.theme === 'dark' || (settings.theme === 'system' && prefersDark);
  root.classList.toggle('dark', shouldDark);
  root.setAttribute('data-motion', settings.motion);
}

function mapProductDoc(ds: QueryDocumentSnapshot): Product {
  const x = ds.data();
  return {
    id: ds.id,
    name: String(x.name || ''),
    size: String(x.size || ''),
    category: String(x.category || ''),
    barcode: String(x.barcode || ''),
    supplier: String(x.supplier || ''),
    quantity: Number(x.quantity ?? 0),
    price: Number(x.price ?? 0),
    markdown_price: typeof x.markdown_price === 'number' ? x.markdown_price : undefined,
    marked_down: Boolean(x.marked_down),
    low_stock_threshold: typeof x.low_stock_threshold === 'number' ? x.low_stock_threshold : 5,
    expiry_date: String(x.expiry_date || ''),
    photo_url: String(x.photo_url || ''),
    planogram_fridge: x.planogram_fridge ? String(x.planogram_fridge) : undefined,
    planogram_row: x.planogram_row ? String(x.planogram_row) : undefined,
    planogram_col: x.planogram_col ? String(x.planogram_col) : undefined,
    sold_7d: typeof x.sold_7d === 'number' ? x.sold_7d : 0,
    store_id: STORE_ID,
    createdBy: String(x.createdBy || ''),
    updatedAt: timestampToISO(x.updatedAt),
  };
}

function mapProductEventDoc(ds: QueryDocumentSnapshot): ProductEvent {
  const x = ds.data();
  return {
    id: ds.id,
    product_id: String(x.product_id || ''),
    product_name: String(x.product_name || ''),
    type: (x.type as ProductEvent['type']) || 'edit',
    qty: Number(x.qty ?? 0),
    value: Number(x.value ?? 0),
    reason: String(x.reason || ''),
    who: String(x.who || ''),
    who_uid: String(x.who_uid || ''),
    when: timestampToISO(x.when),
    store_id: STORE_ID,
  };
}

function mapWasteEventDoc(ds: QueryDocumentSnapshot): WasteEvent {
  const x = ds.data();
  return {
    id: ds.id,
    product_id: String(x.product_id || ''),
    product_name: String(x.product_name || ''),
    qty: Number(x.qty ?? 0),
    reason: (x.reason as WasteReason) || 'other',
    value: Number(x.value ?? 0),
    who: String(x.who || ''),
    who_uid: String(x.who_uid || ''),
    when: timestampToISO(x.when),
    store_id: STORE_ID,
  };
}

function mapInviteDoc(ds: QueryDocumentSnapshot): TeamInvite {
  const x = ds.data();
  return {
    id: ds.id,
    email: String(x.email || ''),
    role: (x.role as 'manager' | 'staff') || 'staff',
    code: String(x.code || ''),
    used_at: x.used_at ? timestampToISO(x.used_at) : null,
    used_by: x.used_by ? String(x.used_by) : null,
    created_by: String(x.created_by || ''),
    store_id: STORE_ID,
    createdAt: timestampToISO(x.createdAt),
  };
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [demoMode, setDemoMode] = useState<boolean>(false);
  const [needsInvite, setNeedsInvite] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // In-memory-only Google Workspace access token state
  const [googleAccessToken, setGoogleAccessTokenState] = useState<string | null>(null);
  const [preferredCalendarId, setPreferredCalendarId] = useState<string | null>(null);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTabId>('calendar');
  const [workspacePrefill, setWorkspacePrefill] = useState<WorkspacePrefill | null>(null);

  const [dataStatus, setDataStatus] = useState<'loading' | 'error' | 'ready'>('loading');
  const [dataError, setDataError] = useState<string | null>(null);

  const [store, setStore] = useState<Store | null>(null);
  const [userUiPrefs, setUserUiPrefs] = useState<Partial<Pick<AppSettings, 'theme' | 'motion' | 'sound'>>>({});
  const [products, setProducts] = useState<Product[]>([]);
  const [fridges, setFridges] = useState<FridgeDefinition[]>(FRIDGES);
  const [productEvents, setProductEvents] = useState<ProductEvent[]>([]);
  const [wasteEvents, setWasteEvents] = useState<WasteEvent[]>([]);
  const [teamProfiles, setTeamProfiles] = useState<Profile[]>([]);
  const [teamInvites, setTeamInvites] = useState<TeamInvite[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [missions, setMissions] = useState<Mission[]>(() => buildSampleMissions());
  const [orderDrafts, setOrderDrafts] = useState<OrderDraft[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [handoverNotes, setHandoverNotes] = useState<HandoverNote[]>([]);
  const [seasonPlans, setSeasonPlans] = useState<SeasonPlan[]>([]);
  const [checklistDate, setChecklistDateState] = useState<string>(() => todayISO());
  const checklistDateRef = useRef<string>(checklistDate);
  const [remoteChecklistItems, setRemoteChecklistItems] = useState<DailyChecklistItem[]>([]);
  const [chillerLogs, setChillerLogs] = useState<ChillerTempLog[]>([]);
  const persistedChecklistIdsRef = useRef<Set<string>>(new Set());
  const persistedFridgeIdsRef = useRef<Set<string>>(new Set());

  // Pagination cursors & flags
  const [hasMoreProducts, setHasMoreProducts] = useState(false);
  const [loadingMoreProducts, setLoadingMoreProducts] = useState(false);
  const [hasMoreWasteEvents, setHasMoreWasteEvents] = useState(false);
  const [loadingMoreWasteEvents, setLoadingMoreWasteEvents] = useState(false);
  const [hasMoreProductEvents, setHasMoreProductEvents] = useState(false);
  const [hasMoreTeamInvites, setHasMoreTeamInvites] = useState(false);
  const [loadingMoreTeamInvites, setLoadingMoreTeamInvites] = useState(false);

  const [syncState, setSyncState] = useState<SyncState>({
    hasPendingWrites: false,
    fromCache: false,
    lastSyncedAt: null,
  });

  const activeUnsubsRef = useRef<Record<string, Unsubscribe>>({});
  const metaMapRef = useRef<Record<string, { pending: boolean; fromCache: boolean }>>({});
  const productsLimitRef = useRef<number>(PRODUCTS_PAGE_SIZE);
  const wasteLimitRef = useRef<number>(EVENTS_PAGE_SIZE);
  const productEventsLimitRef = useRef<number>(EVENTS_PAGE_SIZE);
  const invitesLimitRef = useRef<number>(INVITES_PAGE_SIZE);
  const loadedSectionsRef = useRef<{ productEvents: boolean; milestones: boolean; team: boolean }>({
    productEvents: false,
    milestones: false,
    team: false,
  });

  const [activeScreen, setActiveScreen] = useState<ScreenId>('today');
  const [scanOpen, setScanOpen] = useState(false);
  const [scanMode, setScanMode] = useState<ScanModalMode>('lookup');
  const [preselectedDeliveryId, setPreselectedDeliveryId] = useState<string | null>(null);
  const [reducedTagsOpen, setReducedTagsOpen] = useState(false);
  const [reducedTagsInitialIds, setReducedTagsInitialIds] = useState<string[]>([]);
  const [specToolOpen, setSpecToolOpen] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [selectedProductMode, setSelectedProductMode] = useState<'view' | 'merge'>('view');
  const [addPrefill, setAddPrefill] = useState<AddDraftPrefill | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const recordSnapshotMeta = useCallback((slot: string, pending: boolean, fromCache: boolean) => {
    metaMapRef.current[slot] = { pending, fromCache };
    const entries = Object.values(metaMapRef.current);
    const anyPending = entries.some((e) => e.pending);
    const anyCache = entries.some((e) => e.fromCache);
    setSyncState((prev) => ({
      hasPendingWrites: anyPending,
      fromCache: anyCache,
      lastSyncedAt: !anyPending ? Date.now() : prev.lastSyncedAt,
    }));
  }, []);

  const teardownLiveListeners = useCallback(() => {
    Object.values(activeUnsubsRef.current).forEach((unsub) => {
      try {
        unsub();
      } catch {
        // ignore unsubscribe errors
      }
    });
    activeUnsubsRef.current = {};
    metaMapRef.current = {};
    loadedSectionsRef.current = { productEvents: false, milestones: false, team: false };
    setSyncState({ hasPendingWrites: false, fromCache: false, lastSyncedAt: null });
  }, []);

  useEffect(() => {
    return () => {
      teardownLiveListeners();
    };
  }, [teardownLiveListeners]);

  const effectiveSettings = useMemo<AppSettings>(
    () => ({
      ...(store?.settings || DEFAULT_SETTINGS),
      ...userUiPrefs,
    }),
    [store?.settings, userUiPrefs]
  );

  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  useEffect(() => {
    settingsRef.current = effectiveSettings;
    applyThemeAndMotion(effectiveSettings);
  }, [effectiveSettings]);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => {
      if (settingsRef.current.theme === 'system') {
        applyThemeAndMotion(settingsRef.current);
      }
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const notify = useCallback(
    (text: string, tone: 'neutral' | 'success' | 'error' = 'neutral') => {
      const id = makeId('toast');
      setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3600);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const applyAccessToken = useCallback((token: string | null) => {
    setGoogleAccessToken(token);
    setGoogleAccessTokenState(token);
  }, []);

  const clearWorkspaceToken = useCallback(() => {
    clearGoogleAccessToken();
    setGoogleAccessTokenState(null);
  }, []);

  const openWorkspace = useCallback((tab: WorkspaceTabId = 'calendar', prefill: WorkspacePrefill | null = null) => {
    setWorkspaceTab(tab);
    setWorkspacePrefill(prefill);
    setWorkspaceOpen(true);
  }, []);

  const closeWorkspace = useCallback(() => {
    setWorkspaceOpen(false);
    setWorkspacePrefill(null);
  }, []);

  const loadDemoData = useCallback((asRole: UserRole = 'owner') => {
    teardownLiveListeners();
    const demoProfiles = buildDemoTeamProfiles();
    const chosenProfile = demoProfiles.find((p) => p.role === asRole) || demoProfiles[0];
    setDemoMode(true);
    setNeedsInvite(false);
    setAuthError(null);
    setProfile(chosenProfile);
    setUserUiPrefs({});
    setStore({
      id: STORE_ID,
      name: STORE_NAME,
      categories: [...DEFAULT_CATEGORIES],
      sizes: [...DEFAULT_SIZES],
      ownerUid: 'demo-owner',
      ownerEmail: BOOTSTRAP_OWNER_EMAIL,
      settings: { ...DEFAULT_SETTINGS },
      seeded: true,
    });
    setProducts(buildSampleProducts('demo-owner'));
    setFridges(FRIDGES);
    setWasteEvents(
      asRole === 'staff'
        ? buildSampleWasteEvents('demo-owner').filter((w) => w.who_uid === chosenProfile.id)
        : buildSampleWasteEvents('demo-owner')
    );
    setProductEvents(
      asRole === 'staff'
        ? buildSampleProductEvents('demo-owner').filter((e) => e.who_uid === chosenProfile.id)
        : buildSampleProductEvents('demo-owner')
    );
    setMilestones(buildSampleMilestones());
    setMissions(buildSampleMissions());
    setDeliveries(buildSampleDeliveries());
    setOrderDrafts(buildSampleOrders());
    setHandoverNotes(
      asRole === 'staff'
        ? buildSampleHandovers('demo-owner').filter((h) => h.who_uid === chosenProfile.id)
        : buildSampleHandovers('demo-owner')
    );
    setSeasonPlans(buildSampleSeasonPlans());
    const demoCheckDate = todayISO();
    const yesterdayDateObj = new Date();
    yesterdayDateObj.setDate(yesterdayDateObj.getDate() - 1);
    const demoYesterday = `${yesterdayDateObj.getFullYear()}-${String(yesterdayDateObj.getMonth() + 1).padStart(2, '0')}-${String(yesterdayDateObj.getDate()).padStart(2, '0')}`;
    const demoChecklist = buildDefaultChecklistItems(demoCheckDate, 'demo-owner').map((item, idx) =>
      item.shift === 'opening' && idx < 2
        ? {
            ...item,
            completed: true,
            completed_by: idx === 0 ? 'Katlego Josh' : 'Thabo Mokoena',
            completed_by_uid: idx === 0 ? 'demo-owner' : 'demo-staff',
            completed_at: new Date(Date.now() - (2 - idx) * 3600000).toISOString(),
          }
        : item
    );
    const demoYesterdayChecklist = buildDefaultChecklistItems(demoYesterday, 'demo-owner').map((item, idx) => ({
      ...item,
      completed: idx % 5 !== 4,
      completed_by: idx % 5 !== 4 ? (idx % 2 === 0 ? 'Katlego Josh' : 'Thabo Mokoena') : '',
      completed_by_uid: idx % 5 !== 4 ? (idx % 2 === 0 ? 'demo-owner' : 'demo-staff') : '',
      completed_at: idx % 5 !== 4 ? yesterdayDateObj.toISOString() : '',
    }));
    persistedChecklistIdsRef.current = new Set([
      ...demoChecklist.map((i) => i.id),
      ...demoYesterdayChecklist.map((i) => i.id),
    ]);
    persistedFridgeIdsRef.current = new Set(FRIDGES.map((f) => f.id));
    setChecklistDateState(demoCheckDate);
    checklistDateRef.current = demoCheckDate;
    setRemoteChecklistItems([...demoChecklist, ...demoYesterdayChecklist]);
    setChillerLogs([
      {
        id: 'log-demo-dairy',
        fridge_id: 'dairy-chiller',
        fridge_name: 'Dairy Chiller',
        temp_c: 2.8,
        target_range: '2°C – 4°C',
        status: 'nominal',
        note: 'Morning walk check',
        who: 'Thabo Mokoena',
        who_uid: 'demo-staff',
        when: new Date(Date.now() - 2 * 3600000).toISOString(),
        store_id: STORE_ID,
      },
      {
        id: 'log-demo-meat',
        fridge_id: 'meat-poultry',
        fridge_name: 'Fresh Meat & Poultry',
        temp_c: 1.4,
        target_range: '0°C – 2°C',
        status: 'nominal',
        note: 'Door seal intact',
        who: 'Katlego Josh',
        who_uid: 'demo-owner',
        when: new Date(Date.now() - 3.5 * 3600000).toISOString(),
        store_id: STORE_ID,
      },
    ]);
    setTeamProfiles(asRole === 'staff' ? [chosenProfile] : demoProfiles);
    setTeamInvites([
      {
        id: 'inv-demo-1',
        email: 'sipho@sedibaspar.co.za',
        role: 'staff',
        code: 'SPAR-7K4M9P',
        used_at: null,
        used_by: null,
        created_by: 'demo-owner',
        store_id: STORE_ID,
        createdAt: new Date(Date.now() - 2 * 3600000).toISOString(),
      },
    ]);
    setHasMoreProducts(false);
    setHasMoreWasteEvents(false);
    setHasMoreProductEvents(false);
    setHasMoreTeamInvites(false);
    loadedSectionsRef.current = { productEvents: true, milestones: true, team: true };
    setDataStatus('ready');
    setDataError(null);
    try {
      sessionStorage.setItem(DEMO_STORAGE_KEY, asRole);
    } catch {
      // ignore storage errors
    }
  }, [teardownLiveListeners]);

  const subscribeProducts = useCallback(
    (lim: number, onReady?: () => void) => {
      activeUnsubsRef.current.products?.();
      activeUnsubsRef.current.products = onSnapshot(
        query(
          collection(db, 'stores', STORE_ID, 'products'),
          orderBy('expiry_date', 'asc'),
          orderBy(documentId(), 'asc'),
          limit(lim)
        ),
        { includeMetadataChanges: true },
        (snap) => {
          recordSnapshotMeta('products', snap.metadata.hasPendingWrites, snap.metadata.fromCache);
          setProducts(snap.docs.map(mapProductDoc));
          setHasMoreProducts(snap.docs.length >= lim);
          setLoadingMoreProducts(false);
          onReady?.();
        },
        (err) => {
          setLoadingMoreProducts(false);
          setDataError(err.message || 'Unable to sync store products.');
          setDataStatus('error');
        }
      );
    },
    [recordSnapshotMeta]
  );

  const subscribeWasteEvents = useCallback(
    (activeProfile: Profile, lim: number) => {
      activeUnsubsRef.current.waste?.();
      const isStaff = activeProfile.role === 'staff';
      const wasteConstraints: QueryConstraint[] = isStaff
        ? [where('who_uid', '==', activeProfile.id), orderBy('when', 'desc'), orderBy(documentId(), 'desc'), limit(lim)]
        : [orderBy('when', 'desc'), orderBy(documentId(), 'desc'), limit(lim)];
      activeUnsubsRef.current.waste = onSnapshot(
        query(collection(db, 'stores', STORE_ID, 'waste_events'), ...wasteConstraints),
        { includeMetadataChanges: true },
        (snap) => {
          recordSnapshotMeta('waste', snap.metadata.hasPendingWrites, snap.metadata.fromCache);
          setWasteEvents(snap.docs.map(mapWasteEventDoc));
          setHasMoreWasteEvents(snap.docs.length >= lim);
          setLoadingMoreWasteEvents(false);
        },
        () => {
          setLoadingMoreWasteEvents(false);
        }
      );
    },
    [recordSnapshotMeta]
  );

  const subscribeProductEvents = useCallback(
    (activeProfile: Profile, lim: number) => {
      activeUnsubsRef.current.productEvents?.();
      const isStaff = activeProfile.role === 'staff';
      const constraints: QueryConstraint[] = isStaff
        ? [where('who_uid', '==', activeProfile.id), orderBy('when', 'desc'), orderBy(documentId(), 'desc'), limit(lim)]
        : [orderBy('when', 'desc'), orderBy(documentId(), 'desc'), limit(lim)];
      activeUnsubsRef.current.productEvents = onSnapshot(
        query(collection(db, 'stores', STORE_ID, 'product_events'), ...constraints),
        { includeMetadataChanges: true },
        (snap) => {
          recordSnapshotMeta('productEvents', snap.metadata.hasPendingWrites, snap.metadata.fromCache);
          setProductEvents(snap.docs.map(mapProductEventDoc));
          setHasMoreProductEvents(snap.docs.length >= lim);
        },
        () => {
          loadedSectionsRef.current.productEvents = false;
        }
      );
    },
    [recordSnapshotMeta]
  );

  const subscribeTeamInvites = useCallback(
    (lim: number) => {
      activeUnsubsRef.current.teamInvites?.();
      activeUnsubsRef.current.teamInvites = onSnapshot(
        query(
          collection(db, 'stores', STORE_ID, 'team_invites'),
          orderBy('createdAt', 'desc'),
          orderBy(documentId(), 'desc'),
          limit(lim)
        ),
        { includeMetadataChanges: true },
        (snap) => {
          recordSnapshotMeta('teamInvites', snap.metadata.hasPendingWrites, snap.metadata.fromCache);
          setTeamInvites(snap.docs.map(mapInviteDoc));
          setHasMoreTeamInvites(snap.docs.length >= lim);
          setLoadingMoreTeamInvites(false);
        },
        () => {
          setLoadingMoreTeamInvites(false);
        }
      );
    },
    [recordSnapshotMeta]
  );

  // Live multi-device sync + offline IndexedDB cache listeners
  const loadStoreCollections = useCallback(
    async (activeProfile: Profile) => {
      teardownLiveListeners();
      setDataStatus('loading');
      setDataError(null);
      productsLimitRef.current = PRODUCTS_PAGE_SIZE;
      wasteLimitRef.current = EVENTS_PAGE_SIZE;
      productEventsLimitRef.current = EVENTS_PAGE_SIZE;
      invitesLimitRef.current = INVITES_PAGE_SIZE;

      const isStaff = activeProfile.role === 'staff';
      const handoverConstraints: QueryConstraint[] = isStaff
        ? [where('who_uid', '==', activeProfile.id), orderBy('when', 'desc'), limit(20)]
        : [orderBy('when', 'desc'), limit(20)];

      let initialReady = false;
      const markReady = () => {
        if (!initialReady) {
          initialReady = true;
          setDataStatus('ready');
        }
      };

      activeUnsubsRef.current.store = onSnapshot(
        doc(db, 'stores', STORE_ID),
        { includeMetadataChanges: true },
        (storeSnap) => {
          recordSnapshotMeta('store', storeSnap.metadata.hasPendingWrites, storeSnap.metadata.fromCache);
          if (storeSnap.exists()) {
            const d = storeSnap.data();
            setStore({
              id: String(d.id || STORE_ID),
              name: String(d.name || STORE_NAME),
              categories: Array.isArray(d.categories) ? d.categories.map(String) : [...DEFAULT_CATEGORIES],
              sizes: Array.isArray(d.sizes) ? d.sizes.map(String) : [...DEFAULT_SIZES],
              ownerUid: String(d.ownerUid || ''),
              ownerEmail: String(d.ownerEmail || BOOTSTRAP_OWNER_EMAIL),
              settings: {
                ...DEFAULT_SETTINGS,
                ...(d.settings && typeof d.settings === 'object' ? d.settings : {}),
              },
              seeded: Boolean(d.seeded),
            });
          }
          markReady();
        },
        (err) => {
          setDataError(err.message || 'Unable to load store records.');
          setDataStatus('error');
        }
      );

      activeUnsubsRef.current.calPref = onSnapshot(
        doc(db, 'users', activeProfile.id, 'preferences', 'calendar'),
        (prefSnap) => {
          if (prefSnap.exists()) {
            const pd = prefSnap.data();
            setPreferredCalendarId(typeof pd.calendarId === 'string' ? pd.calendarId : null);
          } else {
            setPreferredCalendarId(null);
          }
        },
        () => {}
      );

      activeUnsubsRef.current.uiPref = onSnapshot(
        doc(db, 'users', activeProfile.id, 'preferences', 'ui'),
        (uiPrefSnap) => {
          if (uiPrefSnap.exists()) {
            const ud = uiPrefSnap.data();
            const nextUi: Partial<Pick<AppSettings, 'theme' | 'motion' | 'sound'>> = {};
            if (ud.theme === 'dark' || ud.theme === 'light' || ud.theme === 'system') nextUi.theme = ud.theme;
            if (ud.motion === 'system' || ud.motion === 'on' || ud.motion === 'off') nextUi.motion = ud.motion;
            if (ud.sound === 'on' || ud.sound === 'off') nextUi.sound = ud.sound;
            setUserUiPrefs(nextUi);
          } else {
            setUserUiPrefs({});
          }
        },
        () => {}
      );

      subscribeProducts(productsLimitRef.current, markReady);
      subscribeWasteEvents(activeProfile, wasteLimitRef.current);

      activeUnsubsRef.current.deliveries = onSnapshot(
        query(collection(db, 'stores', STORE_ID, 'deliveries'), orderBy('date', 'asc'), limit(OPS_PAGE_SIZE)),
        { includeMetadataChanges: true },
        (delSnap) => {
          recordSnapshotMeta('deliveries', delSnap.metadata.hasPendingWrites, delSnap.metadata.fromCache);
          setDeliveries(
            delSnap.docs.map((ds) => {
              const x = ds.data();
              return {
                id: ds.id,
                supplier: String(x.supplier || ''),
                lines: Array.isArray(x.lines) ? x.lines.map(String) : [],
                checked_by: String(x.checked_by || ''),
                status: (x.status as Delivery['status']) || 'pending',
                date: String(x.date || ''),
                store_id: STORE_ID,
              };
            })
          );
        },
        () => {}
      );

      activeUnsubsRef.current.orders = onSnapshot(
        query(collection(db, 'stores', STORE_ID, 'order_drafts'), orderBy('date', 'asc'), limit(OPS_PAGE_SIZE)),
        { includeMetadataChanges: true },
        (ordSnap) => {
          recordSnapshotMeta('orders', ordSnap.metadata.hasPendingWrites, ordSnap.metadata.fromCache);
          setOrderDrafts(
            ordSnap.docs.map((ds) => {
              const x = ds.data();
              return {
                id: ds.id,
                supplier: String(x.supplier || ''),
                lines: Array.isArray(x.lines) ? x.lines.map(String) : [],
                status: (x.status as OrderDraft['status']) || 'draft',
                date: String(x.date || ''),
                store_id: STORE_ID,
              };
            })
          );
        },
        () => {}
      );

      activeUnsubsRef.current.handovers = onSnapshot(
        query(collection(db, 'stores', STORE_ID, 'handover_notes'), ...handoverConstraints),
        { includeMetadataChanges: true },
        (handoverSnap) => {
          recordSnapshotMeta('handovers', handoverSnap.metadata.hasPendingWrites, handoverSnap.metadata.fromCache);
          setHandoverNotes(
            handoverSnap.docs.map((ds) => {
              const x = ds.data();
              return {
                id: ds.id,
                shift: String(x.shift || 'Morning Shift'),
                text: String(x.text || ''),
                open_tasks: Array.isArray(x.open_tasks) ? x.open_tasks.map(String) : [],
                completed_tasks: Array.isArray(x.completed_tasks) ? x.completed_tasks.map(String) : [],
                who: String(x.who || ''),
                who_uid: String(x.who_uid || ''),
                when: timestampToISO(x.when),
                store_id: STORE_ID,
              };
            })
          );
        },
        () => {}
      );

      activeUnsubsRef.current.fridges = onSnapshot(
        query(
          collection(db, 'stores', STORE_ID, 'fridges'),
          orderBy('order', 'asc'),
          orderBy(documentId(), 'asc'),
          limit(50)
        ),
        { includeMetadataChanges: true },
        (fridgeSnap) => {
          recordSnapshotMeta('fridges', fridgeSnap.metadata.hasPendingWrites, fridgeSnap.metadata.fromCache);
          persistedFridgeIdsRef.current = new Set(fridgeSnap.docs.map((ds) => ds.id));
          if (fridgeSnap.empty) {
            setFridges(FRIDGES);
          } else {
            setFridges(
              fridgeSnap.docs.map((ds) => {
                const x = ds.data();
                return {
                  id: ds.id,
                  name: String(x.name || ''),
                  zone: String(x.zone || ''),
                  temperature: String(x.temperature || ''),
                  sizes: Array.isArray(x.sizes) ? x.sizes.map(String) : [],
                  types: Array.isArray(x.types) ? x.types.map(String) : [],
                  order: Number(x.order ?? 0),
                  store_id: STORE_ID,
                  updatedAt: x.updatedAt ? timestampToISO(x.updatedAt) : undefined,
                };
              })
            );
          }
        },
        () => {
          persistedFridgeIdsRef.current = new Set();
          setFridges(FRIDGES);
        }
      );

      const initialChkDate = checklistDateRef.current || todayISO();
      activeUnsubsRef.current.checklist = onSnapshot(
        query(
          collection(db, 'stores', STORE_ID, 'daily_checklist_items'),
          where('date', '==', initialChkDate),
          limit(60)
        ),
        { includeMetadataChanges: true },
        (chkSnap) => {
          recordSnapshotMeta('checklist', chkSnap.metadata.hasPendingWrites, chkSnap.metadata.fromCache);
          persistedChecklistIdsRef.current = new Set(chkSnap.docs.map((ds) => ds.id));
          setRemoteChecklistItems(
            chkSnap.docs.map((ds) => {
              const x = ds.data();
              return {
                id: ds.id,
                date: String(x.date || initialChkDate),
                shift: x.shift === 'closing' ? 'closing' : 'opening',
                label: String(x.label || ''),
                area: String(x.area || 'General'),
                order: Number(x.order ?? 0),
                completed: Boolean(x.completed),
                completed_by: String(x.completed_by || ''),
                completed_by_uid: String(x.completed_by_uid || ''),
                completed_at: String(x.completed_at || ''),
                is_custom: Boolean(x.is_custom),
                created_by: String(x.created_by || ''),
                store_id: STORE_ID,
                updatedAt: x.updatedAt ? timestampToISO(x.updatedAt) : undefined,
              };
            })
          );
        },
        () => {}
      );

      activeUnsubsRef.current.chillerLogs = onSnapshot(
        query(
          collection(db, 'stores', STORE_ID, 'chiller_logs'),
          orderBy('when', 'desc'),
          orderBy(documentId(), 'desc'),
          limit(40)
        ),
        { includeMetadataChanges: true },
        (logSnap) => {
          recordSnapshotMeta('chillerLogs', logSnap.metadata.hasPendingWrites, logSnap.metadata.fromCache);
          setChillerLogs(
            logSnap.docs.map((ds) => {
              const x = ds.data();
              const status: ChillerTempLog['status'] =
                x.status === 'critical' ? 'critical' : x.status === 'warning' ? 'warning' : 'nominal';
              return {
                id: ds.id,
                fridge_id: String(x.fridge_id || ''),
                fridge_name: String(x.fridge_name || ''),
                temp_c: Number(x.temp_c ?? 0),
                target_range: String(x.target_range || ''),
                status,
                note: String(x.note || ''),
                who: String(x.who || ''),
                who_uid: String(x.who_uid || ''),
                when: timestampToISO(x.when),
                store_id: STORE_ID,
              };
            })
          );
        },
        () => {}
      );

      // Clear lazily loaded slices until visited
      setProductEvents([]);
      setMilestones([]);
      setMissions(buildSampleMissions());
      setSeasonPlans([]);
      if (isStaff) {
        setTeamProfiles([activeProfile]);
        setTeamInvites([]);
        loadedSectionsRef.current.team = true;
      } else {
        setTeamProfiles([activeProfile]);
        setTeamInvites([]);
      }
    },
    [recordSnapshotMeta, subscribeProducts, subscribeWasteEvents, teardownLiveListeners]
  );

  // Lazy live listeners for screen-specific collections
  const ensureProductEventsLoaded = useCallback(async () => {
    if (demoMode || !profile || !firebaseUser || loadedSectionsRef.current.productEvents) return;
    loadedSectionsRef.current.productEvents = true;
    subscribeProductEvents(profile, productEventsLimitRef.current);
  }, [demoMode, firebaseUser, profile, subscribeProductEvents]);

  const ensureMilestonesLoaded = useCallback(async () => {
    if (demoMode || !profile || !firebaseUser || loadedSectionsRef.current.milestones) return;
    loadedSectionsRef.current.milestones = true;
    activeUnsubsRef.current.missions?.();
    activeUnsubsRef.current.missions = onSnapshot(
      query(
        collection(db, 'stores', STORE_ID, 'missions'),
        orderBy('order', 'asc'),
        orderBy(documentId(), 'asc'),
        limit(50)
      ),
      { includeMetadataChanges: true },
      (missionSnap) => {
        recordSnapshotMeta('missions', missionSnap.metadata.hasPendingWrites, missionSnap.metadata.fromCache);
        if (missionSnap.empty) {
          setMissions(buildSampleMissions());
        } else {
          setMissions(
            missionSnap.docs.map((ds) => {
              const x = ds.data();
              return {
                id: ds.id,
                name: String(x.name || ''),
                description: String(x.description || ''),
                order: Number(x.order ?? 0),
                store_id: STORE_ID,
                updatedAt: x.updatedAt ? timestampToISO(x.updatedAt) : undefined,
              };
            })
          );
        }
      },
      () => {
        setMissions(buildSampleMissions());
      }
    );

    activeUnsubsRef.current.milestones?.();
    activeUnsubsRef.current.milestones = onSnapshot(
      query(
        collection(db, 'stores', STORE_ID, 'milestones'),
        orderBy('order', 'asc'),
        orderBy(documentId(), 'asc'),
        limit(MILESTONES_PAGE_SIZE)
      ),
      { includeMetadataChanges: true },
      (snap) => {
        recordSnapshotMeta('milestones', snap.metadata.hasPendingWrites, snap.metadata.fromCache);
        setMilestones(
          snap.docs.map((ds) => {
            const x = ds.data();
            return {
              id: ds.id,
              mission: String(x.mission || ''),
              mission_id: x.mission_id ? String(x.mission_id) : undefined,
              title: String(x.title || ''),
              status: (x.status as MilestoneStatus) || 'waiting',
              completed: Number(x.completed ?? 0),
              total: Math.max(1, Number(x.total ?? 1)),
              notes: String(x.notes || ''),
              order: Number(x.order ?? 0),
              store_id: STORE_ID,
              updatedAt: timestampToISO(x.updatedAt),
            };
          })
        );
      },
      () => {
        loadedSectionsRef.current.milestones = false;
      }
    );
  }, [demoMode, firebaseUser, profile, recordSnapshotMeta]);

  const ensureTeamLoaded = useCallback(async () => {
    if (demoMode || !profile || !firebaseUser || loadedSectionsRef.current.team) return;
    if (profile.role !== 'owner' && profile.role !== 'manager') {
      setTeamProfiles([profile]);
      setTeamInvites([]);
      loadedSectionsRef.current.team = true;
      return;
    }
    loadedSectionsRef.current.team = true;
    activeUnsubsRef.current.teamProfiles?.();
    activeUnsubsRef.current.teamProfiles = onSnapshot(
      query(collection(db, 'stores', STORE_ID, 'profiles'), limit(50)),
      { includeMetadataChanges: true },
      (profSnap) => {
        recordSnapshotMeta('teamProfiles', profSnap.metadata.hasPendingWrites, profSnap.metadata.fromCache);
        setTeamProfiles(
          profSnap.docs.map((ds) => {
            const x = ds.data();
            return {
              id: ds.id,
              name: String(x.name || ''),
              email: String(x.email || ''),
              contact: String(x.contact || ''),
              role: (x.role as UserRole) || 'staff',
              store_id: STORE_ID,
              last_active: timestampToISO(x.last_active),
            };
          })
        );
      },
      () => {
        loadedSectionsRef.current.team = false;
      }
    );
    subscribeTeamInvites(invitesLimitRef.current);
  }, [demoMode, firebaseUser, profile, recordSnapshotMeta, subscribeTeamInvites]);

  // Trigger lazy loading when switching screens or opening a product sheet
  useEffect(() => {
    if (demoMode || !profile || dataStatus !== 'ready') return;
    if (activeScreen === 'report' || selectedProductId) {
      void ensureProductEventsLoaded();
    }
    if (activeScreen === 'progress') {
      void ensureMilestonesLoaded();
    }
    if (activeScreen === 'team') {
      void ensureTeamLoaded();
    }
  }, [
    activeScreen,
    dataStatus,
    demoMode,
    ensureMilestonesLoaded,
    ensureProductEventsLoaded,
    ensureTeamLoaded,
    profile,
    selectedProductId,
  ]);

  // Reactive pagination expanders (keeps every loaded item live-synced)
  const loadMoreProducts = useCallback(async () => {
    if (demoMode || !firebaseUser || loadingMoreProducts) return;
    setLoadingMoreProducts(true);
    productsLimitRef.current += PRODUCTS_PAGE_SIZE;
    subscribeProducts(productsLimitRef.current);
  }, [demoMode, firebaseUser, loadingMoreProducts, subscribeProducts]);

  const loadMoreWasteEvents = useCallback(async () => {
    if (demoMode || !profile || !firebaseUser || loadingMoreWasteEvents) return;
    setLoadingMoreWasteEvents(true);
    wasteLimitRef.current += EVENTS_PAGE_SIZE;
    subscribeWasteEvents(profile, wasteLimitRef.current);
  }, [demoMode, firebaseUser, loadingMoreWasteEvents, profile, subscribeWasteEvents]);

  const loadMoreProductEvents = useCallback(async () => {
    if (demoMode || !profile || !firebaseUser) return;
    productEventsLimitRef.current += EVENTS_PAGE_SIZE;
    subscribeProductEvents(profile, productEventsLimitRef.current);
  }, [demoMode, firebaseUser, profile, subscribeProductEvents]);

  const loadMoreTeamInvites = useCallback(async () => {
    if (demoMode || !firebaseUser || loadingMoreTeamInvites) return;
    setLoadingMoreTeamInvites(true);
    invitesLimitRef.current += INVITES_PAGE_SIZE;
    subscribeTeamInvites(invitesLimitRef.current);
  }, [demoMode, firebaseUser, loadingMoreTeamInvites, subscribeTeamInvites]);

  const bootstrapOwnerIfNeeded = useCallback(async (user: User): Promise<Profile> => {
    const storeRef = doc(db, 'stores', STORE_ID);
    const profRef = doc(db, 'stores', STORE_ID, 'profiles', user.uid);

    let storeSnap;
    try {
      storeSnap = await getDoc(storeRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `stores/${STORE_ID}`);
    }

    if (!storeSnap.exists()) {
      try {
        await setDoc(storeRef, {
          id: STORE_ID,
          name: STORE_NAME,
          categories: DEFAULT_CATEGORIES,
          sizes: DEFAULT_SIZES,
          ownerUid: user.uid,
          ownerEmail: (user.email || BOOTSTRAP_OWNER_EMAIL).toLowerCase(),
          settings: DEFAULT_SETTINGS,
          seeded: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `stores/${STORE_ID}`);
      }
    }

    let profSnap;
    try {
      profSnap = await getDoc(profRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `stores/${STORE_ID}/profiles/${user.uid}`);
    }

    if (!profSnap.exists()) {
      const newProfile = {
        id: user.uid,
        name: user.displayName || 'Shop Owner',
        email: (user.email || BOOTSTRAP_OWNER_EMAIL).toLowerCase(),
        contact: user.phoneNumber || '',
        role: 'owner' as const,
        store_id: STORE_ID,
        last_active: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      try {
        await setDoc(profRef, newProfile);
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `stores/${STORE_ID}/profiles/${user.uid}`);
      }
      return {
        id: user.uid,
        name: newProfile.name,
        email: newProfile.email,
        contact: newProfile.contact,
        role: 'owner',
        store_id: STORE_ID,
        last_active: new Date().toISOString(),
      };
    }

    const d = profSnap.data();
    updateDoc(profRef, {
      last_active: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => {});

    return {
      id: user.uid,
      name: String(d.name || user.displayName || 'Shop Owner'),
      email: String(d.email || user.email || ''),
      contact: String(d.contact || ''),
      role: (d.role as UserRole) || 'owner',
      store_id: STORE_ID,
      last_active: new Date().toISOString(),
    };
  }, []);

  useEffect(() => {
    const savedDemoRole = (() => {
      try {
        return sessionStorage.getItem(DEMO_STORAGE_KEY) as UserRole | null;
      } catch {
        return null;
      }
    })();

    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);
      if (!user) {
        // Clear any in-memory Google Workspace OAuth token and live listeners on sign-out
        teardownLiveListeners();
        clearWorkspaceToken();
        setPreferredCalendarId(null);
        setUserUiPrefs({});
        if (savedDemoRole && ['owner', 'manager', 'staff'].includes(savedDemoRole)) {
          loadDemoData(savedDemoRole);
        } else {
          setDemoMode(false);
          setProfile(null);
          setNeedsInvite(false);
          setDataStatus('ready');
        }
        setAuthReady(true);
        return;
      }

      setDemoMode(false);
      try {
        sessionStorage.removeItem(DEMO_STORAGE_KEY);
      } catch {
        // ignore
      }

      const emailLower = (user.email || '').toLowerCase();
      if (!user.emailVerified) {
        setAuthError('Please sign in with a verified Google account.');
        setProfile(null);
        setAuthReady(true);
        return;
      }

      try {
        const isBootstrap = emailLower === BOOTSTRAP_OWNER_EMAIL.toLowerCase();
        if (isBootstrap) {
          const p = await bootstrapOwnerIfNeeded(user);
          setProfile(p);
          setNeedsInvite(false);
          setAuthReady(true);
          await loadStoreCollections(p);
          return;
        }

        const profSnap = await getDoc(doc(db, 'stores', STORE_ID, 'profiles', user.uid));
        if (profSnap.exists()) {
          const d = profSnap.data();
          const p: Profile = {
            id: user.uid,
            name: String(d.name || user.displayName || 'Team Member'),
            email: String(d.email || emailLower),
            contact: String(d.contact || ''),
            role: (d.role as UserRole) || 'staff',
            store_id: STORE_ID,
            last_active: new Date().toISOString(),
          };
          setProfile(p);
          setNeedsInvite(false);
          setAuthReady(true);
          updateDoc(doc(db, 'stores', STORE_ID, 'profiles', user.uid), {
            last_active: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }).catch(() => {});
          await loadStoreCollections(p);
        } else {
          setProfile(null);
          setNeedsInvite(true);
          setDataStatus('ready');
          setAuthReady(true);
        }
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : 'Sign-in verification failed.');
        setAuthReady(true);
      }
    });
    return unsub;
  }, [bootstrapOwnerIfNeeded, clearWorkspaceToken, loadDemoData, loadStoreCollections, teardownLiveListeners]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      if (cred?.accessToken) {
        applyAccessToken(cred.accessToken);
      }
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this preview domain';
        setAuthError(
          `Google Sign-In is not yet authorized for ${host} in Firebase Authentication, or use Explore Demo Mode (local) below.`
        );
      } else if (code === 'auth/popup-blocked' || code === 'auth/cancelled-popup-request') {
        setAuthError(
          'Sign-in popup was blocked by the preview frame. Open this preview in a new browser tab or use Explore Demo Mode (local).'
        );
      } else {
        setAuthError(err instanceof Error ? err.message : 'Google sign-in was cancelled.');
      }
    }
  }, [applyAccessToken]);

  const connectGoogleWorkspace = useCallback(async (): Promise<string | null> => {
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      const token = cred?.accessToken || null;
      applyAccessToken(token);
      if (token) {
        notify('Connected to Google Workspace for this session.', 'success');
      }
      return token;
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Google Workspace sign-in was cancelled.',
        'error'
      );
      return null;
    }
  }, [applyAccessToken, notify]);

  const savePreferredCalendarId = useCallback(
    async (calendarId: string, calendarName: string) => {
      setPreferredCalendarId(calendarId);
      if (demoMode || !firebaseUser) return;
      const path = `users/${firebaseUser.uid}/preferences/calendar`;
      try {
        await setDoc(doc(db, path), {
          calendarId: calendarId.slice(0, 256),
          calendarName: calendarName.slice(0, 160),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [demoMode, firebaseUser]
  );

  const acceptInviteCode = useCallback(
    async (rawCode: string, contact = '') => {
      const code = rawCode.trim().toUpperCase();
      if (!firebaseUser || !firebaseUser.email) {
        throw new Error('Sign in with Google first before entering your invite code.');
      }
      if (!code || code.length < 6) {
        throw new Error('Enter the full one-time invite code (e.g. SPAR-XXXXXX).');
      }

      const codeRef = doc(db, 'invite_codes', code);
      let codeSnap;
      try {
        codeSnap = await getDoc(codeRef);
      } catch {
        throw new Error('Invite code not found or does not match your signed-in email.');
      }

      if (!codeSnap.exists()) {
        throw new Error('Invite code not found.');
      }
      const data = codeSnap.data();
      if (data.used_at) {
        throw new Error('This invite code has already been used and expired.');
      }
      if (String(data.email || '').toLowerCase() !== firebaseUser.email.toLowerCase()) {
        throw new Error('This invite code was issued for a different email address.');
      }

      const role = data.role === 'manager' ? 'manager' : 'staff';
      const batch = writeBatch(db);
      const profRef = doc(db, 'stores', STORE_ID, 'profiles', firebaseUser.uid);
      const invRef = doc(db, 'stores', STORE_ID, 'team_invites', String(data.invite_id));

      batch.set(profRef, {
        id: firebaseUser.uid,
        name: firebaseUser.displayName || firebaseUser.email.split('@')[0],
        email: firebaseUser.email.toLowerCase(),
        contact: contact.trim().slice(0, 100),
        role,
        store_id: STORE_ID,
        invite_code: code,
        last_active: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.update(codeRef, {
        used_at: serverTimestamp(),
        used_by: firebaseUser.uid,
      });
      batch.update(invRef, {
        used_at: serverTimestamp(),
        used_by: firebaseUser.uid,
      });

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `invite_codes/${code}`);
      }

      const newProfile: Profile = {
        id: firebaseUser.uid,
        name: firebaseUser.displayName || firebaseUser.email.split('@')[0],
        email: firebaseUser.email.toLowerCase(),
        contact: contact.trim(),
        role,
        store_id: STORE_ID,
        last_active: new Date().toISOString(),
      };
      setProfile(newProfile);
      setNeedsInvite(false);
      await loadStoreCollections(newProfile);
      notify(`Welcome to ${STORE_NAME}. Joined as ${role}.`, 'success');
    },
    [firebaseUser, loadStoreCollections, notify]
  );

  const enterDemoMode = useCallback(
    (asRole: UserRole = 'owner') => {
      loadDemoData(asRole);
      notify(`Opened local demo mode as ${asRole}.`, 'neutral');
    },
    [loadDemoData, notify]
  );

  const exitDemoMode = useCallback(() => {
    teardownLiveListeners();
    setDemoMode(false);
    setProfile(null);
    setUserUiPrefs({});
    clearWorkspaceToken();
    try {
      sessionStorage.removeItem(DEMO_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, [clearWorkspaceToken, teardownLiveListeners]);

  const signOutUser = useCallback(async () => {
    teardownLiveListeners();
    clearWorkspaceToken();
    setWorkspaceOpen(false);
    if (demoMode) {
      exitDemoMode();
      return;
    }
    await firebaseSignOut(auth);
    setProfile(null);
    setStore(null);
    setUserUiPrefs({});
    setProducts([]);
    setFridges(FRIDGES);
    setProductEvents([]);
    setWasteEvents([]);
    setMilestones([]);
    setMissions(buildSampleMissions());
    setTeamProfiles([]);
    setTeamInvites([]);
    const freshToday = todayISO();
    setChecklistDateState(freshToday);
    checklistDateRef.current = freshToday;
    setRemoteChecklistItems([]);
    persistedChecklistIdsRef.current = new Set();
    persistedFridgeIdsRef.current = new Set();
    setNeedsInvite(false);
    setActiveScreen('today');
  }, [clearWorkspaceToken, demoMode, exitDemoMode, teardownLiveListeners]);

  const reloadAllData = useCallback(async () => {
    if (demoMode) {
      loadDemoData(profile?.role || 'owner');
      return;
    }
    if (profile) {
      await loadStoreCollections(profile);
      if (activeScreen === 'report') await ensureProductEventsLoaded();
      if (activeScreen === 'progress') await ensureMilestonesLoaded();
      if (activeScreen === 'team') await ensureTeamLoaded();
    }
  }, [
    activeScreen,
    demoMode,
    ensureMilestonesLoaded,
    ensureProductEventsLoaded,
    ensureTeamLoaded,
    loadDemoData,
    loadStoreCollections,
    profile,
  ]);

  const navigate = useCallback((screen: ScreenId) => {
    setActiveScreen(screen);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openScanner = useCallback((mode: ScanModalMode = 'lookup', deliveryId: string | null = null) => {
    setScanMode(mode);
    setPreselectedDeliveryId(deliveryId);
    setScanOpen(true);
  }, []);

  const openReducedTags = useCallback((productIds: string[] = []) => {
    setReducedTagsInitialIds(productIds);
    setReducedTagsOpen(true);
  }, []);

  const openProduct = useCallback((productId: string, mode: 'view' | 'merge' = 'view') => {
    setSelectedProductId(productId);
    setSelectedProductMode(mode);
  }, []);

  const closeProduct = useCallback(() => {
    setSelectedProductId(null);
    setSelectedProductMode('view');
  }, []);

  const openAddWithPrefill = useCallback((prefill: AddDraftPrefill | null) => {
    setAddPrefill(prefill);
    setActiveScreen('add');
  }, []);

  const clearAddPrefill = useCallback(() => {
    setAddPrefill(null);
  }, []);

  const handleScannedBarcode = useCallback(
    (rawBarcode: string) => {
      const code = rawBarcode.trim();
      if (!code) return;
      const match = products.find((p) => p.barcode && p.barcode === code);
      playTone(match ? 'scan-match' : 'scan-new', settingsRef.current.sound);
      setScanOpen(false);
      if (match) {
        openProduct(match.id, 'merge');
        notify(`Found "${match.name}" — choose Merge or Add new.`, 'neutral');
      } else {
        openAddWithPrefill({ barcode: code });
        notify(`New barcode ${code} filled into Add.`, 'success');
      }
    },
    [notify, openAddWithPrefill, openProduct, products]
  );

  // Atomic batched mutations
  const addProduct = useCallback(
    async (input: Omit<Product, 'id' | 'store_id' | 'createdBy'>): Promise<Product> => {
      const id = makeId('prod');
      const evtId = makeId('evt');
      const who = profile?.name || 'Team Member';
      const whoUid = firebaseUser?.uid || profile?.id || 'demo-owner';
      const product: Product = {
        ...input,
        id,
        photo_url: (input.photo_url || '').slice(0, MAX_INLINE_PHOTO_LEN),
        store_id: STORE_ID,
        createdBy: whoUid,
        low_stock_threshold: input.low_stock_threshold ?? 5,
        sold_7d: input.sold_7d ?? 0,
        updatedAt: new Date().toISOString(),
      };
      const evt: ProductEvent = {
        id: evtId,
        product_id: product.id,
        product_name: product.name,
        type: 'add',
        qty: product.quantity,
        value: Number((product.quantity * product.price).toFixed(2)),
        reason: 'Added new stock line',
        who,
        who_uid: whoUid,
        when: new Date().toISOString(),
        store_id: STORE_ID,
      };
      setProducts((prev) => {
        const planFridge = input.planogram_fridge?.trim() || '';
        const planRow = input.planogram_row?.trim() || '';
        const planCol = input.planogram_col?.trim() || '';
        const cleared =
          planFridge && planRow && planCol
            ? prev.map((p) =>
                p.planogram_fridge === planFridge &&
                p.planogram_row === planRow &&
                p.planogram_col === planCol
                  ? { ...p, planogram_fridge: '', planogram_row: '', planogram_col: '' }
                  : p
              )
            : prev;
        return [product, ...cleared];
      });
      setProductEvents((prev) => [evt, ...prev]);

      if (!demoMode && firebaseUser) {
        const batch = writeBatch(db);
        const prodRef = doc(db, 'stores', STORE_ID, 'products', id);
        const evtRef = doc(db, 'stores', STORE_ID, 'product_events', evtId);
        const planFridge = input.planogram_fridge?.trim() || '';
        const planRow = input.planogram_row?.trim() || '';
        const planCol = input.planogram_col?.trim() || '';
        const occupant =
          planFridge && planRow && planCol
            ? products.find(
                (p) =>
                  p.planogram_fridge === planFridge &&
                  p.planogram_row === planRow &&
                  p.planogram_col === planCol
              )
            : undefined;
        if (occupant) {
          batch.update(doc(db, 'stores', STORE_ID, 'products', occupant.id), {
            planogram_fridge: '',
            planogram_row: '',
            planogram_col: '',
            updatedAt: serverTimestamp(),
          });
        }
        batch.set(prodRef, {
          id,
          name: product.name.slice(0, 160),
          size: product.size.slice(0, 64),
          category: product.category.slice(0, 80),
          barcode: product.barcode.slice(0, 64),
          supplier: product.supplier.slice(0, 120),
          quantity: Math.max(0, Math.min(100000, Number(product.quantity))),
          price: Math.max(0, Math.min(100000, Number(product.price))),
          expiry_date: product.expiry_date.slice(0, 32),
          photo_url: product.photo_url.slice(0, MAX_INLINE_PHOTO_LEN),
          low_stock_threshold: Math.max(0, Math.min(10000, Number(product.low_stock_threshold ?? 5))),
          ...(planFridge ? { planogram_fridge: planFridge.slice(0, 64) } : {}),
          ...(planRow ? { planogram_row: planRow.slice(0, 64) } : {}),
          ...(planCol ? { planogram_col: planCol.slice(0, 64) } : {}),
          marked_down: false,
          sold_7d: 0,
          store_id: STORE_ID,
          createdBy: firebaseUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        batch.set(evtRef, {
          id: evtId,
          product_id: id,
          product_name: product.name.slice(0, 160),
          type: 'add',
          qty: Math.max(0, product.quantity),
          value: Math.max(0, Number((product.quantity * product.price).toFixed(2))),
          reason: 'Added new stock line',
          who: who.slice(0, 120),
          who_uid: firebaseUser.uid,
          when: serverTimestamp(),
          store_id: STORE_ID,
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `stores/${STORE_ID}/products/${id}`);
        }
      }
      playTone('success', settingsRef.current.sound);
      notify(`Saved "${product.name}" (${product.quantity} units).`, 'success');
      return product;
    },
    [demoMode, firebaseUser, notify, products, profile]
  );

  const updateProduct = useCallback(
    async (id: string, patch: Partial<Product>, reason = 'Updated product details') => {
      const existing = products.find((p) => p.id === id);
      if (!existing) return;
      const caps = getRoleCapabilities(profile?.role);
      const filteredPatch: Partial<Product> = caps.canEditProductPrice
        ? patch
        : {
            ...(patch.quantity !== undefined ? { quantity: patch.quantity } : {}),
            ...(patch.markdown_price !== undefined ? { markdown_price: patch.markdown_price } : {}),
            ...(patch.marked_down !== undefined ? { marked_down: patch.marked_down } : {}),
            ...(patch.expiry_date !== undefined ? { expiry_date: patch.expiry_date } : {}),
            ...(patch.photo_url !== undefined ? { photo_url: patch.photo_url } : {}),
            ...(patch.planogram_fridge !== undefined ? { planogram_fridge: patch.planogram_fridge } : {}),
            ...(patch.planogram_row !== undefined ? { planogram_row: patch.planogram_row } : {}),
            ...(patch.planogram_col !== undefined ? { planogram_col: patch.planogram_col } : {}),
          };
      const merged: Product = { ...existing, ...filteredPatch, updatedAt: new Date().toISOString() };
      const evtId = makeId('evt');
      const who = profile?.name || 'Team Member';
      const whoUid = firebaseUser?.uid || profile?.id || 'demo-owner';
      const evt: ProductEvent = {
        id: evtId,
        product_id: id,
        product_name: merged.name,
        type: 'edit',
        qty: merged.quantity,
        value: Number((merged.quantity * merged.price).toFixed(2)),
        reason,
        who,
        who_uid: whoUid,
        when: new Date().toISOString(),
        store_id: STORE_ID,
      };
      setProducts((prev) => prev.map((p) => (p.id === id ? merged : p)));
      setProductEvents((prev) => [evt, ...prev]);

      if (!demoMode && firebaseUser) {
        const safePatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
        // Staff-safe floor operational fields
        if (filteredPatch.quantity !== undefined) safePatch.quantity = Math.max(0, Number(filteredPatch.quantity));
        if (filteredPatch.markdown_price !== undefined) safePatch.markdown_price = Math.max(0, Number(filteredPatch.markdown_price));
        if (filteredPatch.marked_down !== undefined) safePatch.marked_down = Boolean(filteredPatch.marked_down);
        if (filteredPatch.expiry_date !== undefined) safePatch.expiry_date = String(filteredPatch.expiry_date).slice(0, 32);
        if (filteredPatch.photo_url !== undefined) safePatch.photo_url = String(filteredPatch.photo_url).slice(0, MAX_INLINE_PHOTO_LEN);
        if (filteredPatch.planogram_fridge !== undefined) safePatch.planogram_fridge = String(filteredPatch.planogram_fridge).slice(0, 64);
        if (filteredPatch.planogram_row !== undefined) safePatch.planogram_row = String(filteredPatch.planogram_row).slice(0, 64);
        if (filteredPatch.planogram_col !== undefined) safePatch.planogram_col = String(filteredPatch.planogram_col).slice(0, 64);
        // Owner / manager fields
        if (caps.canEditProductPrice) {
          if (filteredPatch.name !== undefined) safePatch.name = String(filteredPatch.name).slice(0, 160);
          if (filteredPatch.size !== undefined) safePatch.size = String(filteredPatch.size).slice(0, 64);
          if (filteredPatch.category !== undefined) safePatch.category = String(filteredPatch.category).slice(0, 80);
          if (filteredPatch.barcode !== undefined) safePatch.barcode = String(filteredPatch.barcode).slice(0, 64);
          if (filteredPatch.supplier !== undefined) safePatch.supplier = String(filteredPatch.supplier).slice(0, 120);
          if (filteredPatch.price !== undefined) safePatch.price = Math.max(0, Number(filteredPatch.price));
          if (filteredPatch.low_stock_threshold !== undefined) safePatch.low_stock_threshold = Math.max(0, Number(filteredPatch.low_stock_threshold));
        }

        const batch = writeBatch(db);
        batch.update(doc(db, 'stores', STORE_ID, 'products', id), safePatch);
        batch.set(doc(db, 'stores', STORE_ID, 'product_events', evtId), {
          id: evtId,
          product_id: id,
          product_name: merged.name.slice(0, 160),
          type: 'edit',
          qty: Math.max(0, merged.quantity),
          value: Math.max(0, Number((merged.quantity * merged.price).toFixed(2))),
          reason: reason.slice(0, 240),
          who: who.slice(0, 120),
          who_uid: firebaseUser.uid,
          when: serverTimestamp(),
          store_id: STORE_ID,
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `stores/${STORE_ID}/products/${id}`);
        }
      }
      playTone('success', settingsRef.current.sound);
      notify(reason, 'success');
    },
    [demoMode, firebaseUser, notify, products, profile]
  );

  const mergeProductStock = useCallback(
    async (id: string, addedQty: number, newExpiry?: string) => {
      const existing = products.find((p) => p.id === id);
      if (!existing) return;
      const nextQty = existing.quantity + Math.max(0, addedQty);
      const nextExpiry =
        newExpiry && newExpiry < existing.expiry_date ? newExpiry : existing.expiry_date;
      await updateProduct(
        id,
        { quantity: nextQty, expiry_date: nextExpiry },
        `Merged +${addedQty} units into "${existing.name}"`
      );
    },
    [products, updateProduct]
  );

  const markdownProduct = useCallback(
    async (id: string, markdownPrice: number) => {
      const existing = products.find((p) => p.id === id);
      if (!existing) return;
      const clamped = Math.max(0, Math.min(existing.price, Number(markdownPrice.toFixed(2))));
      const evtId = makeId('evt');
      const who = profile?.name || 'Team Member';
      const whoUid = firebaseUser?.uid || profile?.id || 'demo-owner';
      const reason = `Marked down from R ${existing.price.toFixed(2)} to R ${clamped.toFixed(2)}`;
      const savings = Number(((existing.price - clamped) * existing.quantity).toFixed(2));

      setProducts((prev) =>
        prev.map((p) =>
          p.id === id
            ? { ...p, marked_down: true, markdown_price: clamped, updatedAt: new Date().toISOString() }
            : p
        )
      );
      setProductEvents((prev) => [
        {
          id: evtId,
          product_id: id,
          product_name: existing.name,
          type: 'markdown',
          qty: existing.quantity,
          value: savings,
          reason,
          who,
          who_uid: whoUid,
          when: new Date().toISOString(),
          store_id: STORE_ID,
        },
        ...prev,
      ]);

      if (!demoMode && firebaseUser) {
        const batch = writeBatch(db);
        batch.update(doc(db, 'stores', STORE_ID, 'products', id), {
          marked_down: true,
          markdown_price: clamped,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'stores', STORE_ID, 'product_events', evtId), {
          id: evtId,
          product_id: id,
          product_name: existing.name.slice(0, 160),
          type: 'markdown',
          qty: Math.max(0, existing.quantity),
          value: Math.max(0, savings),
          reason: reason.slice(0, 240),
          who: who.slice(0, 120),
          who_uid: firebaseUser.uid,
          when: serverTimestamp(),
          store_id: STORE_ID,
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `stores/${STORE_ID}/products/${id}`);
        }
      }
      playTone('success', settingsRef.current.sound);
      notify(`Marked down "${existing.name}" to R ${clamped.toFixed(2)}.`, 'success');
    },
    [demoMode, firebaseUser, notify, products, profile]
  );

  const bulkMarkdownProducts = useCallback(
    async (items: { id: string; markdownPrice: number }[]) => {
      if (items.length === 0) return;
      const who = profile?.name || 'Team Member';
      const whoUid = firebaseUser?.uid || profile?.id || 'demo-owner';
      const nowIso = new Date().toISOString();
      const batch = !demoMode && firebaseUser ? writeBatch(db) : null;
      const eventsToAdd: ProductEvent[] = [];
      const priceMap = new Map<string, number>();

      items.slice(0, 100).forEach((entry) => {
        const existing = products.find((p) => p.id === entry.id);
        if (!existing) return;
        const clamped = Math.max(0, Math.min(existing.price, Number(entry.markdownPrice.toFixed(2))));
        priceMap.set(existing.id, clamped);
        const evtId = makeId('evt');
        const reason = `Marked down from R ${existing.price.toFixed(2)} to R ${clamped.toFixed(2)} (batch tag print)`;
        const savings = Number(((existing.price - clamped) * existing.quantity).toFixed(2));
        eventsToAdd.push({
          id: evtId,
          product_id: existing.id,
          product_name: existing.name,
          type: 'markdown',
          qty: existing.quantity,
          value: savings,
          reason,
          who,
          who_uid: whoUid,
          when: nowIso,
          store_id: STORE_ID,
        });
        if (batch && firebaseUser) {
          batch.update(doc(db, 'stores', STORE_ID, 'products', existing.id), {
            marked_down: true,
            markdown_price: clamped,
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'stores', STORE_ID, 'product_events', evtId), {
            id: evtId,
            product_id: existing.id,
            product_name: existing.name.slice(0, 160),
            type: 'markdown',
            qty: Math.max(0, existing.quantity),
            value: Math.max(0, savings),
            reason: reason.slice(0, 240),
            who: who.slice(0, 120),
            who_uid: firebaseUser.uid,
            when: serverTimestamp(),
            store_id: STORE_ID,
          });
        }
      });

      if (priceMap.size === 0) return;

      setProducts((prev) =>
        prev.map((p) => {
          const nextMd = priceMap.get(p.id);
          return nextMd !== undefined
            ? { ...p, marked_down: true, markdown_price: nextMd, updatedAt: nowIso }
            : p;
        })
      );
      setProductEvents((prev) => [...eventsToAdd, ...prev]);

      if (batch) {
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `stores/${STORE_ID}/products`);
        }
      }
      playTone('success', settingsRef.current.sound);
      notify(`Saved markdown pricing on ${priceMap.size} batch${priceMap.size === 1 ? '' : 'es'}.`, 'success');
    },
    [demoMode, firebaseUser, notify, products, profile]
  );

  const bulkClearMarkdownProducts = useCallback(
    async (ids: string[]) => {
      const targets = products.filter((p) => ids.includes(p.id) && p.marked_down).slice(0, 100);
      if (targets.length === 0) return;
      const who = profile?.name || 'Team Member';
      const whoUid = firebaseUser?.uid || profile?.id || 'demo-owner';
      const nowIso = new Date().toISOString();
      const targetIds = new Set(targets.map((t) => t.id));
      const eventsToAdd: ProductEvent[] = targets.map((existing) => ({
        id: makeId('evt'),
        product_id: existing.id,
        product_name: existing.name,
        type: 'edit',
        qty: existing.quantity,
        value: Number((existing.quantity * existing.price).toFixed(2)),
        reason: 'Cleared markdown pricing (batch update)',
        who,
        who_uid: whoUid,
        when: nowIso,
        store_id: STORE_ID,
      }));

      setProducts((prev) =>
        prev.map((p) =>
          targetIds.has(p.id)
            ? { ...p, marked_down: false, markdown_price: p.price, updatedAt: nowIso }
            : p
        )
      );
      setProductEvents((prev) => [...eventsToAdd, ...prev]);

      if (!demoMode && firebaseUser) {
        const batch = writeBatch(db);
        targets.forEach((existing, idx) => {
          const evt = eventsToAdd[idx];
          batch.update(doc(db, 'stores', STORE_ID, 'products', existing.id), {
            marked_down: false,
            markdown_price: existing.price,
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'stores', STORE_ID, 'product_events', evt.id), {
            id: evt.id,
            product_id: existing.id,
            product_name: existing.name.slice(0, 160),
            type: 'edit',
            qty: Math.max(0, existing.quantity),
            value: Math.max(0, evt.value),
            reason: evt.reason,
            who: who.slice(0, 120),
            who_uid: firebaseUser.uid,
            when: serverTimestamp(),
            store_id: STORE_ID,
          });
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `stores/${STORE_ID}/products`);
        }
      }
      playTone('success', settingsRef.current.sound);
      notify(`Cleared markdown on ${targets.length} item${targets.length === 1 ? '' : 's'}.`, 'neutral');
    },
    [demoMode, firebaseUser, notify, products, profile]
  );

  const binProduct = useCallback(
    async (id: string, qty: number, reason: WasteReason) => {
      const existing = products.find((p) => p.id === id);
      if (!existing) return;
      const binQty = Math.max(1, Math.min(existing.quantity, Math.round(qty)));
      const unitPrice =
        existing.marked_down && existing.markdown_price !== undefined
          ? existing.markdown_price
          : existing.price;
      const value = Number((binQty * unitPrice).toFixed(2));
      const nextQty = Math.max(0, existing.quantity - binQty);
      const who = profile?.name || 'Team Member';
      const whoUid = firebaseUser?.uid || profile?.id || 'demo-owner';

      setProducts((prev) =>
        prev.map((p) => (p.id === id ? { ...p, quantity: nextQty, updatedAt: new Date().toISOString() } : p))
      );

      const wasteEvt: WasteEvent = {
        id: makeId('waste'),
        product_id: id,
        product_name: existing.name,
        qty: binQty,
        reason,
        value,
        who,
        who_uid: whoUid,
        when: new Date().toISOString(),
        store_id: STORE_ID,
      };
      const pevtId = makeId('evt');
      setWasteEvents((prev) => [wasteEvt, ...prev]);
      setProductEvents((prev) => [
        {
          id: pevtId,
          product_id: id,
          product_name: existing.name,
          type: 'bin',
          qty: binQty,
          value,
          reason: `Binned (${reason})`,
          who,
          who_uid: whoUid,
          when: new Date().toISOString(),
          store_id: STORE_ID,
        },
        ...prev,
      ]);

      if (!demoMode && firebaseUser) {
        const batch = writeBatch(db);
        batch.update(doc(db, 'stores', STORE_ID, 'products', id), {
          quantity: nextQty,
          updatedAt: serverTimestamp(),
        });
        batch.set(doc(db, 'stores', STORE_ID, 'waste_events', wasteEvt.id), {
          id: wasteEvt.id,
          product_id: id,
          product_name: existing.name.slice(0, 160),
          qty: binQty,
          reason,
          value,
          who: who.slice(0, 120),
          who_uid: firebaseUser.uid,
          when: serverTimestamp(),
          store_id: STORE_ID,
        });
        batch.set(doc(db, 'stores', STORE_ID, 'product_events', pevtId), {
          id: pevtId,
          product_id: id,
          product_name: existing.name.slice(0, 160),
          type: 'bin',
          qty: binQty,
          value,
          reason: `Binned (${reason})`,
          who: who.slice(0, 120),
          who_uid: firebaseUser.uid,
          when: serverTimestamp(),
          store_id: STORE_ID,
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `stores/${STORE_ID}/waste_events/${wasteEvt.id}`);
        }
      }

      playTone('warn', settingsRef.current.sound);
      notify(`Binned ${binQty} × "${existing.name}" (${reason}).`, 'neutral');
    },
    [demoMode, firebaseUser, notify, products, profile]
  );

  const deleteProduct = useCallback(
    async (id: string) => {
      if (!getRoleCapabilities(profile?.role).canDeleteProduct) {
        notify('Only managers and owners can delete product lines.', 'error');
        return;
      }
      const existing = products.find((p) => p.id === id);
      if (!existing) return;
      setProducts((prev) => prev.filter((p) => p.id !== id));
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/products/${id}`;
        try {
          await deleteDoc(doc(db, path));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
      closeProduct();
      notify(`Removed "${existing.name}".`, 'neutral');
    },
    [closeProduct, demoMode, firebaseUser, notify, products, profile?.role]
  );

  // Atomic single-batch shelf swap + audit events
  const assignPlanogramCell = useCallback(
    async (productId: string, fridgeId: string, row: string, col: string) => {
      const target = products.find((p) => p.id === productId);
      if (!target) return;
      const occupant = products.find(
        (p) =>
          p.id !== productId &&
          p.planogram_fridge === fridgeId &&
          p.planogram_row === row &&
          p.planogram_col === col
      );
      const nowIso = new Date().toISOString();
      const who = profile?.name || 'Team Member';
      const whoUid = firebaseUser?.uid || profile?.id || 'demo-owner';

      setProducts((prev) =>
        prev.map((p) => {
          if (occupant && p.id === occupant.id) {
            return { ...p, planogram_fridge: '', planogram_row: '', planogram_col: '', updatedAt: nowIso };
          }
          if (p.id === productId) {
            return { ...p, planogram_fridge: fridgeId, planogram_row: row, planogram_col: col, updatedAt: nowIso };
          }
          return p;
        })
      );

      if (!demoMode && firebaseUser) {
        const batch = writeBatch(db);
        if (occupant) {
          batch.update(doc(db, 'stores', STORE_ID, 'products', occupant.id), {
            planogram_fridge: '',
            planogram_row: '',
            planogram_col: '',
            updatedAt: serverTimestamp(),
          });
          const occEvtId = makeId('evt');
          batch.set(doc(db, 'stores', STORE_ID, 'product_events', occEvtId), {
            id: occEvtId,
            product_id: occupant.id,
            product_name: occupant.name.slice(0, 160),
            type: 'edit',
            qty: Math.max(0, occupant.quantity),
            value: Math.max(0, Number((occupant.quantity * occupant.price).toFixed(2))),
            reason: `Moved "${occupant.name}" off shelf slot`.slice(0, 240),
            who: who.slice(0, 120),
            who_uid: firebaseUser.uid,
            when: serverTimestamp(),
            store_id: STORE_ID,
          });
        }
        batch.update(doc(db, 'stores', STORE_ID, 'products', productId), {
          planogram_fridge: fridgeId.slice(0, 64),
          planogram_row: row.slice(0, 64),
          planogram_col: col.slice(0, 64),
          updatedAt: serverTimestamp(),
        });
        const evtId = makeId('evt');
        batch.set(doc(db, 'stores', STORE_ID, 'product_events', evtId), {
          id: evtId,
          product_id: productId,
          product_name: target.name.slice(0, 160),
          type: 'edit',
          qty: Math.max(0, target.quantity),
          value: Math.max(0, Number((target.quantity * target.price).toFixed(2))),
          reason: `Placed in ${row} × ${col}`.slice(0, 240),
          who: who.slice(0, 120),
          who_uid: whoUid,
          when: serverTimestamp(),
          store_id: STORE_ID,
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `stores/${STORE_ID}/products/${productId}`);
        }
      }

      playTone('success', settingsRef.current.sound);
      notify(`Placed "${target.name}" in ${row} × ${col}.`, 'success');
    },
    [demoMode, firebaseUser, notify, products, profile]
  );

  const removePlanogramCell = useCallback(
    async (productId: string) => {
      await updateProduct(
        productId,
        { planogram_fridge: '', planogram_row: '', planogram_col: '' },
        'Removed product from fridge slot'
      );
    },
    [updateProduct]
  );

  const updateMilestone = useCallback(
    async (
      id: string,
      patch: { status?: MilestoneStatus; completed?: number; notes?: string }
    ) => {
      const existing = milestones.find((m) => m.id === id);
      if (!existing) return;
      const next: Milestone = {
        ...existing,
        status: patch.status ?? existing.status,
        completed: Math.max(0, Math.min(existing.total, patch.completed ?? existing.completed)),
        notes: patch.notes ?? existing.notes,
        updatedAt: new Date().toISOString(),
      };
      setMilestones((prev) => prev.map((m) => (m.id === id ? next : m)));
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/milestones/${id}`;
        try {
          await updateDoc(doc(db, path), {
            status: next.status,
            completed: next.completed,
            notes: next.notes.slice(0, 1200),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
      playTone('success', settingsRef.current.sound);
      notify('Milestone updated.', 'success');
    },
    [demoMode, firebaseUser, milestones, notify]
  );

  const markDeliveryChecked = useCallback(
    async (deliveryId: string) => {
      const checker = profile?.name || 'Team Member';
      setDeliveries((prev) =>
        prev.map((d) => (d.id === deliveryId ? { ...d, status: 'checked', checked_by: checker } : d))
      );
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/deliveries/${deliveryId}`;
        try {
          await updateDoc(doc(db, path), { status: 'checked', checked_by: checker.slice(0, 120) });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
      playTone('success', settingsRef.current.sound);
      notify('Delivery marked as checked.', 'success');
    },
    [demoMode, firebaseUser, notify, profile?.name]
  );

  const receiveDeliveryBatch = useCallback(
    async (input: {
      deliveryId?: string | null;
      supplier: string;
      date: string;
      lines: DeliveryReceiveLine[];
    }) => {
      const validLines = input.lines.filter((l) => l.qtyReceived > 0).slice(0, 80);
      if (validLines.length === 0) return;

      const who = profile?.name || 'Team Member';
      const whoUid = firebaseUser?.uid || profile?.id || 'demo-owner';
      const supplierClean = (input.supplier.trim() || 'Supplier Drop').slice(0, 120);
      const nowIso = new Date().toISOString();
      const batch = !demoMode && firebaseUser ? writeBatch(db) : null;

      const updatedProductsMap = new Map<string, { qty: number; expiry: string }>();
      const createdProducts: Product[] = [];
      const createdEvents: ProductEvent[] = [];

      validLines.forEach((line) => {
        const matched = line.productId
          ? products.find((p) => p.id === line.productId)
          : products.find((p) => p.barcode && line.barcode && p.barcode === line.barcode);

        if (matched) {
          const prevAdded = updatedProductsMap.get(matched.id);
          const baseQty = prevAdded ? prevAdded.qty : matched.quantity;
          const baseExpiry = prevAdded ? prevAdded.expiry : matched.expiry_date;
          const nextQty = Math.min(100000, baseQty + Math.max(0, Math.round(line.qtyReceived)));
          const nextExpiry =
            line.expiryDate && (!baseExpiry || line.expiryDate < baseExpiry)
              ? line.expiryDate
              : baseExpiry;
          updatedProductsMap.set(matched.id, { qty: nextQty, expiry: nextExpiry });

          const evtId = makeId('evt');
          const reason = `Received +${line.qtyReceived} units from ${supplierClean}`;
          createdEvents.push({
            id: evtId,
            product_id: matched.id,
            product_name: matched.name,
            type: 'edit',
            qty: line.qtyReceived,
            value: Number((line.qtyReceived * matched.price).toFixed(2)),
            reason,
            who,
            who_uid: whoUid,
            when: nowIso,
            store_id: STORE_ID,
          });

          if (batch && firebaseUser) {
            batch.update(doc(db, 'stores', STORE_ID, 'products', matched.id), {
              quantity: nextQty,
              expiry_date: nextExpiry.slice(0, 32),
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'stores', STORE_ID, 'product_events', evtId), {
              id: evtId,
              product_id: matched.id,
              product_name: matched.name.slice(0, 160),
              type: 'edit',
              qty: Math.max(0, Math.round(line.qtyReceived)),
              value: Math.max(0, Number((line.qtyReceived * matched.price).toFixed(2))),
              reason: reason.slice(0, 240),
              who: who.slice(0, 120),
              who_uid: firebaseUser.uid,
              when: serverTimestamp(),
              store_id: STORE_ID,
            });
          }
        } else {
          const newId = makeId('prod');
          const evtId = makeId('evt');
          const prodName = (line.name.trim() || `New SKU ${line.barcode}`).slice(0, 160);
          const safeQty = Math.max(0, Math.min(100000, Math.round(line.qtyReceived)));
          const safePrice = Math.max(0, Math.min(100000, Number(line.price) || 0));
          const safeExpiry = (line.expiryDate || input.date).slice(0, 32);
          const newProduct: Product = {
            id: newId,
            name: prodName,
            size: (line.size || 'Unit').slice(0, 64),
            category: (line.category || 'Dairy').slice(0, 80),
            barcode: line.barcode.slice(0, 64),
            supplier: (line.supplier || supplierClean).slice(0, 120),
            quantity: safeQty,
            price: safePrice,
            low_stock_threshold: 5,
            marked_down: false,
            sold_7d: 0,
            expiry_date: safeExpiry,
            photo_url: '',
            store_id: STORE_ID,
            createdBy: whoUid,
            updatedAt: nowIso,
          };
          createdProducts.push(newProduct);

          const reason = `Received new stock line (+${safeQty}) from ${supplierClean}`;
          createdEvents.push({
            id: evtId,
            product_id: newId,
            product_name: prodName,
            type: 'add',
            qty: safeQty,
            value: Number((safeQty * safePrice).toFixed(2)),
            reason,
            who,
            who_uid: whoUid,
            when: nowIso,
            store_id: STORE_ID,
          });

          if (batch && firebaseUser) {
            batch.set(doc(db, 'stores', STORE_ID, 'products', newId), {
              id: newId,
              name: prodName,
              size: newProduct.size,
              category: newProduct.category,
              barcode: newProduct.barcode,
              supplier: newProduct.supplier,
              quantity: safeQty,
              price: safePrice,
              expiry_date: safeExpiry,
              photo_url: '',
              low_stock_threshold: 5,
              marked_down: false,
              sold_7d: 0,
              store_id: STORE_ID,
              createdBy: firebaseUser.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'stores', STORE_ID, 'product_events', evtId), {
              id: evtId,
              product_id: newId,
              product_name: prodName,
              type: 'add',
              qty: safeQty,
              value: Math.max(0, Number((safeQty * safePrice).toFixed(2))),
              reason: reason.slice(0, 240),
              who: who.slice(0, 120),
              who_uid: firebaseUser.uid,
              when: serverTimestamp(),
              store_id: STORE_ID,
            });
          }
        }
      });

      const lineSummaries = validLines
        .slice(0, 30)
        .map((l) => `${l.name || l.barcode} × ${l.qtyReceived} (exp ${l.expiryDate})`.slice(0, 140));

      const targetDeliveryId = input.deliveryId || makeId('del');
      const existingDelivery = input.deliveryId ? deliveries.find((d) => d.id === input.deliveryId) : undefined;

      setProducts((prev) => [
        ...createdProducts,
        ...prev.map((p) => {
          const upd = updatedProductsMap.get(p.id);
          return upd ? { ...p, quantity: upd.qty, expiry_date: upd.expiry, updatedAt: nowIso } : p;
        }),
      ]);
      setProductEvents((prev) => [...createdEvents, ...prev]);

      if (existingDelivery) {
        setDeliveries((prev) =>
          prev.map((d) =>
            d.id === targetDeliveryId
              ? { ...d, status: 'checked', checked_by: who, lines: lineSummaries, date: input.date }
              : d
          )
        );
        if (batch) {
          batch.update(doc(db, 'stores', STORE_ID, 'deliveries', targetDeliveryId), {
            status: 'checked',
            checked_by: who.slice(0, 120),
            lines: lineSummaries,
            date: input.date.slice(0, 32),
          });
        }
      } else {
        const newDel: Delivery = {
          id: targetDeliveryId,
          supplier: supplierClean,
          lines: lineSummaries,
          checked_by: who,
          status: 'checked',
          date: input.date.slice(0, 32),
          store_id: STORE_ID,
        };
        setDeliveries((prev) => [newDel, ...prev]);
        if (batch) {
          batch.set(doc(db, 'stores', STORE_ID, 'deliveries', targetDeliveryId), newDel);
        }
      }

      if (batch) {
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `stores/${STORE_ID}/deliveries/${targetDeliveryId}`);
        }
      }

      const totalUnits = validLines.reduce((sum, l) => sum + l.qtyReceived, 0);
      playTone('success', settingsRef.current.sound);
      notify(
        `Received ${totalUnits} units across ${validLines.length} line(s) from ${supplierClean}.`,
        'success'
      );
    },
    [deliveries, demoMode, firebaseUser, notify, products, profile]
  );

  const createOrderDraft = useCallback(
    async (supplier: string, lines: string[], date?: string) => {
      const cleanSupplier = supplier.trim().slice(0, 120);
      const cleanLines = lines.map((l) => l.trim()).filter(Boolean).slice(0, 30);
      if (!cleanSupplier || cleanLines.length === 0) {
        notify('Add a supplier name and at least one line item.', 'error');
        return;
      }
      const draft: OrderDraft = {
        id: makeId('ord'),
        supplier: cleanSupplier,
        lines: cleanLines,
        status: 'draft',
        date: (date || todayISO()).slice(0, 32),
        store_id: STORE_ID,
      };
      setOrderDrafts((prev) => [draft, ...prev]);
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/order_drafts/${draft.id}`;
        try {
          await setDoc(doc(db, path), draft);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }
      playTone('success', settingsRef.current.sound);
      notify(`Created reorder draft for ${cleanSupplier} (${cleanLines.length} line${cleanLines.length === 1 ? '' : 's'}).`, 'success');
    },
    [demoMode, firebaseUser, notify]
  );

  const updateOrderDraftStatus = useCallback(
    async (draftId: string, status: OrderDraft['status']) => {
      setOrderDrafts((prev) =>
        prev.map((o) => (o.id === draftId ? { ...o, status } : o))
      );
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/order_drafts/${draftId}`;
        try {
          await updateDoc(doc(db, path), { status });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
      notify(`Order draft marked as ${status}.`, 'success');
    },
    [demoMode, firebaseUser, notify]
  );

  const convertOrderDraftToDelivery = useCallback(
    async (draftId: string, deliveryDate?: string) => {
      const draft = orderDrafts.find((o) => o.id === draftId);
      if (!draft || draft.status === 'received') return;
      const newDel: Delivery = {
        id: makeId('del'),
        supplier: draft.supplier.slice(0, 120),
        lines: draft.lines.slice(0, 30),
        checked_by: '',
        status: 'pending',
        date: (deliveryDate || todayISO()).slice(0, 32),
        store_id: STORE_ID,
      };
      setDeliveries((prev) => [newDel, ...prev]);
      setOrderDrafts((prev) =>
        prev.map((o) => (o.id === draftId ? { ...o, status: 'received' } : o))
      );
      if (!demoMode && firebaseUser) {
        const batch = writeBatch(db);
        batch.set(doc(db, 'stores', STORE_ID, 'deliveries', newDel.id), newDel);
        batch.update(doc(db, 'stores', STORE_ID, 'order_drafts', draftId), {
          status: 'received',
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `stores/${STORE_ID}/deliveries/${newDel.id}`);
        }
      }
      playTone('success', settingsRef.current.sound);
      notify(`Added ${draft.supplier} to incoming pending deliveries.`, 'success');
    },
    [demoMode, firebaseUser, notify, orderDrafts]
  );

  const deleteOrderDraft = useCallback(
    async (draftId: string) => {
      if (!getRoleCapabilities(profile?.role).isPrivileged) {
        notify('Only managers and owners can delete order drafts.', 'error');
        return;
      }
      setOrderDrafts((prev) => prev.filter((o) => o.id !== draftId));
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/order_drafts/${draftId}`;
        try {
          await deleteDoc(doc(db, path));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
      notify('Removed order draft.', 'neutral');
    },
    [demoMode, firebaseUser, notify, profile?.role]
  );

  const sendOrderDraft = useCallback(
    async (draftId: string) => {
      await updateOrderDraftStatus(draftId, 'sent');
    },
    [updateOrderDraftStatus]
  );

  const saveFridge = useCallback(
    async (fridge: FridgeDefinition) => {
      if (!getRoleCapabilities(profile?.role).isOwner) {
        notify('Only the store owner can edit fridge units and target ranges.', 'error');
        return;
      }
      const cleanId = fridge.id.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64);
      const cleanName = fridge.name.trim().slice(0, 160);
      if (!cleanId || !cleanName) {
        notify('Fridge name is required.', 'error');
        return;
      }
      const normalized: FridgeDefinition = {
        id: cleanId,
        name: cleanName,
        zone: fridge.zone.trim().slice(0, 160),
        temperature: fridge.temperature.trim().slice(0, 64),
        sizes: fridge.sizes.map((s) => s.trim()).filter(Boolean).slice(0, 100),
        types: fridge.types.map((t) => t.trim()).filter(Boolean).slice(0, 100),
        order: Math.max(0, Math.min(10000, Math.round(Number(fridge.order) || 0))),
        store_id: STORE_ID,
        updatedAt: new Date().toISOString(),
      };
      const prevList = fridges;
      setFridges((prev) => {
        const exists = prev.some((f) => f.id === cleanId);
        const next = exists
          ? prev.map((f) => (f.id === cleanId ? normalized : f))
          : [...prev, normalized];
        return [...next].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
      });
      if (!demoMode && firebaseUser) {
        const batch = writeBatch(db);
        // Seed existing fallback fridges once if subcollection was previously empty
        if (persistedFridgeIdsRef.current.size === 0) {
          prevList.forEach((f) => {
            if (f.id === cleanId) return;
            batch.set(doc(db, 'stores', STORE_ID, 'fridges', f.id), {
              id: f.id,
              name: f.name.slice(0, 160),
              zone: f.zone.slice(0, 160),
              temperature: f.temperature.slice(0, 64),
              sizes: f.sizes.slice(0, 100),
              types: f.types.slice(0, 100),
              order: Math.max(0, Math.min(10000, Number(f.order) || 0)),
              store_id: STORE_ID,
              updatedAt: serverTimestamp(),
            });
          });
        }
        batch.set(doc(db, 'stores', STORE_ID, 'fridges', cleanId), {
          id: cleanId,
          name: normalized.name,
          zone: normalized.zone,
          temperature: normalized.temperature,
          sizes: normalized.sizes,
          types: normalized.types,
          order: normalized.order,
          store_id: STORE_ID,
          updatedAt: serverTimestamp(),
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `stores/${STORE_ID}/fridges/${cleanId}`);
        }
      }
      playTone('success', settingsRef.current.sound);
      notify(`Saved fridge "${normalized.name}".`, 'success');
    },
    [demoMode, firebaseUser, fridges, notify, profile?.role]
  );

  const deleteFridge = useCallback(
    async (fridgeId: string) => {
      if (!getRoleCapabilities(profile?.role).isOwner) {
        notify('Only the store owner can remove fridge units.', 'error');
        return;
      }
      if (fridges.length <= 1) {
        notify('Keep at least one fridge or cold-room unit configured.', 'error');
        return;
      }
      const prevList = fridges;
      setFridges((prev) => prev.filter((f) => f.id !== fridgeId));
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/fridges/${fridgeId}`;
        try {
          if (persistedFridgeIdsRef.current.size === 0) {
            const batch = writeBatch(db);
            prevList.forEach((f) => {
              if (f.id === fridgeId) return;
              batch.set(doc(db, 'stores', STORE_ID, 'fridges', f.id), {
                id: f.id,
                name: f.name.slice(0, 160),
                zone: f.zone.slice(0, 160),
                temperature: f.temperature.slice(0, 64),
                sizes: f.sizes.slice(0, 100),
                types: f.types.slice(0, 100),
                order: Math.max(0, Math.min(10000, Number(f.order) || 0)),
                store_id: STORE_ID,
                updatedAt: serverTimestamp(),
              });
            });
            await batch.commit();
          } else if (persistedFridgeIdsRef.current.has(fridgeId)) {
            await deleteDoc(doc(db, path));
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
      notify('Removed fridge unit.', 'neutral');
    },
    [demoMode, firebaseUser, fridges, notify, profile?.role]
  );

  const createInvite = useCallback(
    async (email: string, role: 'manager' | 'staff'): Promise<TeamInvite> => {
      if (!getRoleCapabilities(profile?.role).canManageTeamInvites) {
        throw new Error('Only the store owner can create one-time team invites.');
      }
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        throw new Error('Enter a valid staff email address.');
      }
      const code = makeInviteCode();
      const inv: TeamInvite = {
        id: makeId('inv'),
        email: cleanEmail,
        role,
        code,
        used_at: null,
        used_by: null,
        created_by: firebaseUser?.uid || profile?.id || 'demo-owner',
        store_id: STORE_ID,
        createdAt: new Date().toISOString(),
      };
      setTeamInvites((prev) => [inv, ...prev]);

      if (!demoMode && firebaseUser) {
        const batch = writeBatch(db);
        batch.set(doc(db, 'stores', STORE_ID, 'team_invites', inv.id), {
          id: inv.id,
          email: inv.email,
          role: inv.role,
          code: inv.code,
          used_at: null,
          used_by: null,
          created_by: firebaseUser.uid,
          store_id: STORE_ID,
          createdAt: serverTimestamp(),
        });
        batch.set(doc(db, 'invite_codes', inv.code), {
          code: inv.code,
          invite_id: inv.id,
          email: inv.email,
          role: inv.role,
          store_id: STORE_ID,
          used_at: null,
          used_by: null,
          created_by: firebaseUser.uid,
          createdAt: serverTimestamp(),
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `stores/${STORE_ID}/team_invites/${inv.id}`);
        }
      }

      playTone('success', settingsRef.current.sound);
      notify(`Created one-time code ${code} for ${cleanEmail}.`, 'success');
      return inv;
    },
    [demoMode, firebaseUser, notify, profile?.id, profile?.role]
  );

  const addHandoverNote = useCallback(
    async (input: { shift: string; text: string; open_tasks: string[] }) => {
      const id = makeId('handover');
      const who = profile?.name || 'Manager';
      const whoUid = firebaseUser?.uid || profile?.id || 'demo-owner';
      const nowISO = new Date().toISOString();
      const note: HandoverNote = {
        id,
        shift: input.shift,
        text: input.text,
        open_tasks: input.open_tasks,
        completed_tasks: [],
        who,
        who_uid: whoUid,
        when: nowISO,
        store_id: STORE_ID,
      };

      setHandoverNotes((prev) => [note, ...prev]);

      if (!demoMode && firebaseUser) {
        try {
          await setDoc(doc(db, 'stores', STORE_ID, 'handover_notes', id), {
            id,
            shift: input.shift.slice(0, 64),
            text: input.text.slice(0, 1000),
            open_tasks: input.open_tasks.map((t) => String(t).slice(0, 200)),
            completed_tasks: [],
            who: who.slice(0, 120),
            who_uid: firebaseUser.uid,
            when: serverTimestamp(),
            store_id: STORE_ID,
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `stores/${STORE_ID}/handover_notes/${id}`);
        }
      }
      playTone('success', settingsRef.current.sound);
      notify('Logged shift handover note.', 'success');
    },
    [demoMode, firebaseUser, notify, profile?.name, profile?.id]
  );

  const toggleHandoverTask = useCallback(
    async (noteId: string, taskText: string) => {
      const target = handoverNotes.find((n) => n.id === noteId);
      if (!target) return;
      const existingDone = target.completed_tasks || [];
      const isDone = existingDone.includes(taskText);
      const nextDone = isDone
        ? existingDone.filter((t) => t !== taskText)
        : [...existingDone, taskText].slice(0, 20);
      setHandoverNotes((prev) =>
        prev.map((n) => (n.id === noteId ? { ...n, completed_tasks: nextDone } : n))
      );
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/handover_notes/${noteId}`;
        try {
          await updateDoc(doc(db, path), { completed_tasks: nextDone });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
      if (!isDone) {
        playTone('success', settingsRef.current.sound);
      }
    },
    [demoMode, firebaseUser, handoverNotes]
  );

  const setChecklistDate = useCallback(
    (nextDate: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(nextDate)) return;
      const today = todayISO();
      const clamped = nextDate > today ? today : nextDate;
      checklistDateRef.current = clamped;
      setChecklistDateState(clamped);

      if (!demoMode && firebaseUser && profile) {
        activeUnsubsRef.current.checklist?.();
        activeUnsubsRef.current.checklist = onSnapshot(
          query(
            collection(db, 'stores', STORE_ID, 'daily_checklist_items'),
            where('date', '==', clamped),
            limit(60)
          ),
          { includeMetadataChanges: true },
          (chkSnap) => {
            recordSnapshotMeta('checklist', chkSnap.metadata.hasPendingWrites, chkSnap.metadata.fromCache);
            persistedChecklistIdsRef.current = new Set(chkSnap.docs.map((ds) => ds.id));
            setRemoteChecklistItems(
              chkSnap.docs.map((ds) => {
                const x = ds.data();
                return {
                  id: ds.id,
                  date: String(x.date || clamped),
                  shift: x.shift === 'closing' ? 'closing' : 'opening',
                  label: String(x.label || ''),
                  area: String(x.area || 'General'),
                  order: Number(x.order ?? 0),
                  completed: Boolean(x.completed),
                  completed_by: String(x.completed_by || ''),
                  completed_by_uid: String(x.completed_by_uid || ''),
                  completed_at: String(x.completed_at || ''),
                  is_custom: Boolean(x.is_custom),
                  created_by: String(x.created_by || ''),
                  store_id: STORE_ID,
                  updatedAt: x.updatedAt ? timestampToISO(x.updatedAt) : undefined,
                };
              })
            );
          },
          () => {}
        );
      }
    },
    [demoMode, firebaseUser, profile, recordSnapshotMeta]
  );

  const checklistItems = useMemo<DailyChecklistItem[]>(() => {
    const today = todayISO();
    const isToday = checklistDate === today;
    const byId = new Map<string, DailyChecklistItem>();
    if (isToday) {
      const defaults = buildDefaultChecklistItems(today, firebaseUser?.uid || profile?.id || 'system');
      defaults.forEach((item) => byId.set(item.id, item));
    }
    remoteChecklistItems
      .filter((item) => item.date === checklistDate)
      .forEach((item) => byId.set(item.id, item));
    return Array.from(byId.values()).sort((a, b) => {
      if (a.shift !== b.shift) return a.shift === 'opening' ? -1 : 1;
      if (a.order !== b.order) return a.order - b.order;
      return a.id.localeCompare(b.id);
    });
  }, [checklistDate, firebaseUser?.uid, profile?.id, remoteChecklistItems]);

  const toggleChecklistItem = useCallback(
    async (itemId: string) => {
      if (checklistDate !== todayISO()) {
        notify('Past daily checklists are read-only archive records.', 'neutral');
        return;
      }
      const target = checklistItems.find((i) => i.id === itemId);
      if (!target) return;
      const nextCompleted = !target.completed;
      const who = profile?.name || 'Team Member';
      const whoUid = firebaseUser?.uid || profile?.id || 'demo-owner';
      const nowIso = new Date().toISOString();

      const updated: DailyChecklistItem = {
        ...target,
        completed: nextCompleted,
        completed_by: nextCompleted ? who : '',
        completed_by_uid: nextCompleted ? whoUid : '',
        completed_at: nextCompleted ? nowIso : '',
        updatedAt: nowIso,
      };

      setRemoteChecklistItems((prev) => {
        const exists = prev.some((p) => p.id === itemId);
        return exists ? prev.map((p) => (p.id === itemId ? updated : p)) : [...prev, updated];
      });

      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/daily_checklist_items/${itemId}`;
        try {
          if (persistedChecklistIdsRef.current.has(itemId)) {
            await updateDoc(doc(db, path), {
              completed: nextCompleted,
              completed_by: updated.completed_by.slice(0, 120),
              completed_by_uid: updated.completed_by_uid.slice(0, 128),
              completed_at: updated.completed_at.slice(0, 40),
              updatedAt: serverTimestamp(),
            });
          } else {
            persistedChecklistIdsRef.current.add(itemId);
            await setDoc(doc(db, path), {
              id: itemId,
              date: updated.date,
              shift: updated.shift,
              label: updated.label.slice(0, 160),
              area: updated.area.slice(0, 64),
              order: updated.order,
              completed: nextCompleted,
              completed_by: updated.completed_by.slice(0, 120),
              completed_by_uid: updated.completed_by_uid.slice(0, 128),
              completed_at: updated.completed_at.slice(0, 40),
              is_custom: Boolean(updated.is_custom),
              created_by: firebaseUser.uid,
              store_id: STORE_ID,
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, path);
        }
      }

      if (nextCompleted) {
        playTone('success', settingsRef.current.sound);
      }
    },
    [checklistDate, checklistItems, demoMode, firebaseUser, notify, profile?.id, profile?.name]
  );

  const addChecklistItem = useCallback(
    async (shift: ChecklistShift, label: string, area: string) => {
      if (!getRoleCapabilities(profile?.role).canManageChecklists) {
        notify('Only managers and owners can add custom shift checklist tasks.', 'error');
        return;
      }
      const cleanLabel = label.trim().slice(0, 160);
      if (!cleanLabel) return;
      const cleanArea = (area.trim() || 'General').slice(0, 64);
      const date = todayISO();
      const id = makeId(`chk-${shift}`);
      const shiftItems = checklistItems.filter((i) => i.shift === shift);
      const nextOrder = shiftItems.reduce((max, i) => Math.max(max, i.order), 0) + 1;
      const whoUid = firebaseUser?.uid || profile?.id || 'demo-owner';
      const nowIso = new Date().toISOString();

      const item: DailyChecklistItem = {
        id,
        date,
        shift,
        label: cleanLabel,
        area: cleanArea,
        order: nextOrder,
        completed: false,
        completed_by: '',
        completed_by_uid: '',
        completed_at: '',
        is_custom: true,
        created_by: whoUid,
        store_id: STORE_ID,
        updatedAt: nowIso,
      };

      setRemoteChecklistItems((prev) => [...prev, item]);

      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/daily_checklist_items/${id}`;
        persistedChecklistIdsRef.current.add(id);
        try {
          await setDoc(doc(db, path), {
            id,
            date,
            shift,
            label: cleanLabel,
            area: cleanArea,
            order: nextOrder,
            completed: false,
            completed_by: '',
            completed_by_uid: '',
            completed_at: '',
            is_custom: true,
            created_by: firebaseUser.uid,
            store_id: STORE_ID,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      playTone('success', settingsRef.current.sound);
      notify(`Added to ${shift} checklist.`, 'success');
    },
    [checklistItems, demoMode, firebaseUser, notify, profile?.id, profile?.role]
  );

  const deleteChecklistItem = useCallback(
    async (itemId: string) => {
      if (!getRoleCapabilities(profile?.role).canManageChecklists) {
        notify('Only managers and owners can remove custom shift checklist tasks.', 'error');
        return;
      }
      setRemoteChecklistItems((prev) => prev.filter((i) => i.id !== itemId));
      if (!demoMode && firebaseUser && persistedChecklistIdsRef.current.has(itemId)) {
        const path = `stores/${STORE_ID}/daily_checklist_items/${itemId}`;
        persistedChecklistIdsRef.current.delete(itemId);
        try {
          await deleteDoc(doc(db, path));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
      notify('Removed custom checklist task.', 'neutral');
    },
    [demoMode, firebaseUser, notify, profile?.role]
  );

  const resetShiftChecklist = useCallback(
    async (shift: ChecklistShift) => {
      if (!getRoleCapabilities(profile?.role).canManageChecklists) {
        notify('Only managers and owners can reset a shift checklist.', 'error');
        return;
      }
      const completedInShift = checklistItems.filter((i) => i.shift === shift && i.completed);
      if (completedInShift.length === 0) return;

      const nowIso = new Date().toISOString();
      const targetIds = new Set(completedInShift.map((i) => i.id));
      setRemoteChecklistItems((prev) =>
        prev.map((i) =>
          targetIds.has(i.id)
            ? { ...i, completed: false, completed_by: '', completed_by_uid: '', completed_at: '', updatedAt: nowIso }
            : i
        )
      );

      if (!demoMode && firebaseUser) {
        const persistedTargets = completedInShift.filter((i) => persistedChecklistIdsRef.current.has(i.id));
        if (persistedTargets.length > 0) {
          const batch = writeBatch(db);
          persistedTargets.forEach((item) => {
            batch.update(doc(db, 'stores', STORE_ID, 'daily_checklist_items', item.id), {
              completed: false,
              completed_by: '',
              completed_by_uid: '',
              completed_at: '',
              updatedAt: serverTimestamp(),
            });
          });
          try {
            await batch.commit();
          } catch (err) {
            handleFirestoreError(err, OperationType.WRITE, `stores/${STORE_ID}/daily_checklist_items`);
          }
        }
      }

      notify(`Reset ${shift} checklist for a fresh sign-off.`, 'neutral');
    },
    [checklistItems, demoMode, firebaseUser, notify, profile?.role]
  );

  const addChillerLog = useCallback(
    async (fridgeId: string, tempC: number, note = '') => {
      const fridge = fridges.find((f) => f.id === fridgeId);
      if (!fridge) {
        notify('Select a valid fridge or cold room.', 'error');
        return;
      }
      if (!Number.isFinite(tempC) || tempC < -40 || tempC > 40) {
        notify('Enter a valid temperature between -40°C and 40°C.', 'error');
        return;
      }
      const rounded = Number(tempC.toFixed(1));
      const status = evaluateChillerTempStatus(rounded, fridge.temperature);
      const who = profile?.name || 'Team Member';
      const whoUid = firebaseUser?.uid || profile?.id || 'demo-owner';
      const cleanNote = note.trim().slice(0, 240);
      const log: ChillerTempLog = {
        id: makeId('tlog'),
        fridge_id: fridge.id,
        fridge_name: fridge.name.slice(0, 160),
        temp_c: rounded,
        target_range: fridge.temperature.slice(0, 64),
        status,
        note: cleanNote,
        who: who.slice(0, 120),
        who_uid: whoUid,
        when: new Date().toISOString(),
        store_id: STORE_ID,
      };
      setChillerLogs((prev) => [log, ...prev]);

      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/chiller_logs/${log.id}`;
        try {
          await setDoc(doc(db, path), {
            id: log.id,
            fridge_id: log.fridge_id,
            fridge_name: log.fridge_name,
            temp_c: log.temp_c,
            target_range: log.target_range,
            status: log.status,
            note: log.note,
            who: log.who,
            who_uid: firebaseUser.uid,
            when: serverTimestamp(),
            store_id: STORE_ID,
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      playTone(status === 'nominal' ? 'success' : 'warn', settingsRef.current.sound);
      notify(
        status === 'nominal'
          ? `Logged ${rounded}°C for ${fridge.name}.`
          : `Logged ${rounded}°C for ${fridge.name} (${status.toUpperCase()} — outside ${fridge.temperature}).`,
        status === 'nominal' ? 'success' : 'error'
      );
    },
    [demoMode, firebaseUser, fridges, notify, profile]
  );

  const deleteChillerLog = useCallback(
    async (logId: string) => {
      if (!getRoleCapabilities(profile?.role).isPrivileged) {
        notify('Only managers and owners can delete temperature logs.', 'error');
        return;
      }
      setChillerLogs((prev) => prev.filter((l) => l.id !== logId));
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/chiller_logs/${logId}`;
        try {
          await deleteDoc(doc(db, path));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
      notify('Removed temperature reading.', 'neutral');
    },
    [demoMode, firebaseUser, notify, profile?.role]
  );

  const loadChillerLogsForDate = useCallback(
    async (date: string): Promise<ChillerTempLog[]> => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
      const [y, m, d] = date.split('-').map(Number);
      const start = new Date(y, m - 1, d, 0, 0, 0, 0);
      const end = new Date(y, m - 1, d + 1, 0, 0, 0, 0);
      if (demoMode || !firebaseUser) {
        return chillerLogs.filter((log) => {
          const dt = new Date(log.when);
          return dt >= start && dt < end;
        });
      }
      try {
        const snap = await getDocs(
          query(
            collection(db, 'stores', STORE_ID, 'chiller_logs'),
            where('when', '>=', Timestamp.fromDate(start)),
            where('when', '<', Timestamp.fromDate(end)),
            orderBy('when', 'desc'),
            limit(100)
          )
        );
        return snap.docs.map((ds) => {
          const x = ds.data();
          const status: ChillerTempLog['status'] =
            x.status === 'critical' ? 'critical' : x.status === 'warning' ? 'warning' : 'nominal';
          return {
            id: ds.id,
            fridge_id: String(x.fridge_id || ''),
            fridge_name: String(x.fridge_name || ''),
            temp_c: Number(x.temp_c ?? 0),
            target_range: String(x.target_range || ''),
            status,
            note: String(x.note || ''),
            who: String(x.who || ''),
            who_uid: String(x.who_uid || ''),
            when: timestampToISO(x.when),
            store_id: STORE_ID,
          };
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, `stores/${STORE_ID}/chiller_logs`);
      }
    },
    [chillerLogs, demoMode, firebaseUser]
  );

  const changeMemberRole = useCallback(
    async (uid: string, role: UserRole) => {
      if (!getRoleCapabilities(profile?.role).canChangeMemberRoles) {
        notify('Only the store owner can change team roles.', 'error');
        return;
      }
      setTeamProfiles((prev) => prev.map((m) => (m.id === uid ? { ...m, role } : m)));
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/profiles/${uid}`;
        try {
          await updateDoc(doc(db, path), { role, updatedAt: serverTimestamp() });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
      notify(`Updated member role to ${role}.`, 'success');
    },
    [demoMode, firebaseUser, notify, profile?.role]
  );

  const removeMember = useCallback(
    async (uid: string) => {
      if (!getRoleCapabilities(profile?.role).canRemoveMembers) {
        notify('Only the store owner can remove team members.', 'error');
        return;
      }
      setTeamProfiles((prev) => prev.filter((m) => m.id !== uid));
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/profiles/${uid}`;
        try {
          await deleteDoc(doc(db, path));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
      notify('Removed team member.', 'neutral');
    },
    [demoMode, firebaseUser, notify, profile?.role]
  );

  const updateUiPreferences = useCallback(
    async (patch: Partial<Pick<AppSettings, 'theme' | 'motion' | 'sound'>>) => {
      const mergedUi: Pick<AppSettings, 'theme' | 'motion' | 'sound'> = {
        theme: patch.theme ?? settingsRef.current.theme,
        motion: patch.motion ?? settingsRef.current.motion,
        sound: patch.sound ?? settingsRef.current.sound,
      };
      setUserUiPrefs(mergedUi);
      const nextEffective: AppSettings = { ...settingsRef.current, ...mergedUi };
      settingsRef.current = nextEffective;
      applyThemeAndMotion(nextEffective);

      if (!demoMode && firebaseUser) {
        const path = `users/${firebaseUser.uid}/preferences/ui`;
        try {
          await setDoc(
            doc(db, path),
            {
              theme: mergedUi.theme,
              motion: mergedUi.motion,
              sound: mergedUi.sound,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, path);
        }
      }
    },
    [demoMode, firebaseUser]
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      if (!store) return;
      const caps = getRoleCapabilities(profile?.role);
      if (!caps.canEditDailyEmailSettings) {
        notify('Only managers and owners can update store-wide settings.', 'error');
        return;
      }
      const safePatch: Partial<AppSettings> = { ...patch };
      if (!caps.canManageTelegram) {
        delete safePatch.telegramCode;
        delete safePatch.telegramLinked;
      }
      const nextSettings: AppSettings = { ...store.settings, ...safePatch };
      setStore({ ...store, settings: nextSettings });
      applyThemeAndMotion({ ...nextSettings, ...userUiPrefs });
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}`;
        try {
          await updateDoc(doc(db, path), {
            settings: nextSettings,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [demoMode, firebaseUser, notify, profile?.role, store, userUiPrefs]
  );

  const updateCategories = useCallback(
    async (categories: string[]) => {
      if (!store) return;
      if (!getRoleCapabilities(profile?.role).canEditShopLists) {
        notify('Only managers and owners can edit shop categories.', 'error');
        return;
      }
      const clean = Array.from(new Set(categories.map((c) => c.trim()).filter(Boolean))).slice(0, 40);
      setStore({ ...store, categories: clean });
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}`;
        try {
          await updateDoc(doc(db, path), { categories: clean, updatedAt: serverTimestamp() });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [demoMode, firebaseUser, notify, profile?.role, store]
  );

  const updateSizes = useCallback(
    async (sizes: string[]) => {
      if (!store) return;
      if (!getRoleCapabilities(profile?.role).canEditShopLists) {
        notify('Only managers and owners can edit shop sizes.', 'error');
        return;
      }
      const clean = Array.from(new Set(sizes.map((s) => s.trim()).filter(Boolean))).slice(0, 40);
      setStore({ ...store, sizes: clean });
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}`;
        try {
          await updateDoc(doc(db, path), { sizes: clean, updatedAt: serverTimestamp() });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [demoMode, firebaseUser, notify, profile?.role, store]
  );

  const seedSampleShopData = useCallback(async () => {
    if (!getRoleCapabilities(profile?.role).canSeedSampleData) {
      notify('Only managers and owners can seed sample shop data.', 'error');
      return;
    }
    if (demoMode) {
      loadDemoData(profile?.role || 'owner');
      notify('Sample shop catalogue reloaded.', 'success');
      return;
    }
    if (!firebaseUser) return;
    setDataStatus('loading');
    try {
      const batch = writeBatch(db);
      const sampleProducts = buildSampleProducts(firebaseUser.uid);
      sampleProducts.forEach((p) => {
        batch.set(doc(db, 'stores', STORE_ID, 'products', p.id), {
          ...p,
          photo_url: (p.photo_url || '').slice(0, MAX_INLINE_PHOTO_LEN),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      if (profile?.role === 'owner') {
        FRIDGES.forEach((f) => {
          batch.set(doc(db, 'stores', STORE_ID, 'fridges', f.id), {
            ...f,
            updatedAt: serverTimestamp(),
          });
        });
        buildSampleMissions().forEach((m) => {
          batch.set(doc(db, 'stores', STORE_ID, 'missions', m.id), {
            ...m,
            updatedAt: serverTimestamp(),
          });
        });
      }
      buildSamplePlanogramCells(sampleProducts).forEach((c) => {
        batch.set(doc(db, 'stores', STORE_ID, 'planogram_cells', c.id), {
          ...c,
          updatedAt: serverTimestamp(),
        });
      });
      buildSampleWasteEvents(firebaseUser.uid).forEach((w) => {
        batch.set(doc(db, 'stores', STORE_ID, 'waste_events', w.id), {
          ...w,
          when: serverTimestamp(),
        });
      });
      buildSampleProductEvents(firebaseUser.uid).forEach((e) => {
        batch.set(doc(db, 'stores', STORE_ID, 'product_events', e.id), {
          ...e,
          when: serverTimestamp(),
        });
      });
      buildSampleMilestones().forEach((m) => {
        batch.set(doc(db, 'stores', STORE_ID, 'milestones', m.id), {
          ...m,
          updatedAt: serverTimestamp(),
        });
      });
      buildSampleDeliveries().forEach((d) => {
        batch.set(doc(db, 'stores', STORE_ID, 'deliveries', d.id), d);
      });
      buildSampleOrders().forEach((o) => {
        batch.set(doc(db, 'stores', STORE_ID, 'order_drafts', o.id), o);
      });
      buildSampleHandovers(firebaseUser.uid).forEach((h) => {
        batch.set(doc(db, 'stores', STORE_ID, 'handover_notes', h.id), {
          ...h,
          when: serverTimestamp(),
        });
      });
      buildSampleSeasonPlans().forEach((s) => {
        batch.set(doc(db, 'stores', STORE_ID, 'season_plans', s.id), s);
      });
      batch.update(doc(db, 'stores', STORE_ID), {
        seeded: true,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      if (profile) await loadStoreCollections(profile);
      notify('Loaded sample shop data for SEDIBA SPAR EXPRESS.', 'success');
    } catch (err) {
      setDataStatus('error');
      setDataError(err instanceof Error ? err.message : 'Failed to load sample data.');
    }
  }, [demoMode, firebaseUser, loadDemoData, loadStoreCollections, notify, profile]);

  const value = useMemo<AppContextValue>(
    () => ({
      authReady,
      firebaseUser,
      profile,
      demoMode,
      needsInvite,
      authError,
      signInWithGoogle,
      acceptInviteCode,
      enterDemoMode,
      exitDemoMode,
      signOutUser,
      googleAccessToken,
      connectGoogleWorkspace,
      clearWorkspaceToken,
      preferredCalendarId,
      savePreferredCalendarId,
      workspaceOpen,
      workspaceTab,
      workspacePrefill,
      openWorkspace,
      closeWorkspace,
      setWorkspaceTab,
      dataStatus,
      dataError,
      reloadAllData,
      hasMoreProducts,
      loadingMoreProducts,
      loadMoreProducts,
      hasMoreWasteEvents,
      loadingMoreWasteEvents,
      loadMoreWasteEvents,
      hasMoreProductEvents,
      loadMoreProductEvents,
      hasMoreTeamInvites,
      loadingMoreTeamInvites,
      loadMoreTeamInvites,
      ensureProductEventsLoaded,
      ensureMilestonesLoaded,
      ensureTeamLoaded,
      syncState,
      store,
      effectiveSettings,
      products,
      fridges,
      productEvents,
      wasteEvents,
      teamProfiles,
      teamInvites,
      milestones,
      missions,
      orderDrafts,
      deliveries,
      handoverNotes,
      seasonPlans,
      checklistDate,
      setChecklistDate,
      checklistItems,
      chillerLogs,
      activeScreen,
      navigate,
      scanOpen,
      setScanOpen,
      scanMode,
      setScanMode,
      preselectedDeliveryId,
      setPreselectedDeliveryId,
      openScanner,
      reducedTagsOpen,
      setReducedTagsOpen,
      reducedTagsInitialIds,
      openReducedTags,
      specToolOpen,
      setSpecToolOpen,
      selectedProductId,
      selectedProductMode,
      openProduct,
      closeProduct,
      addPrefill,
      openAddWithPrefill,
      clearAddPrefill,
      handleScannedBarcode,
      toasts,
      notify,
      dismissToast,
      addProduct,
      updateProduct,
      mergeProductStock,
      markdownProduct,
      bulkMarkdownProducts,
      bulkClearMarkdownProducts,
      binProduct,
      deleteProduct,
      assignPlanogramCell,
      removePlanogramCell,
      updateMilestone,
      markDeliveryChecked,
      receiveDeliveryBatch,
      createOrderDraft,
      updateOrderDraftStatus,
      convertOrderDraftToDelivery,
      deleteOrderDraft,
      sendOrderDraft,
      saveFridge,
      deleteFridge,
      createInvite,
      changeMemberRole,
      removeMember,
      updateUiPreferences,
      updateSettings,
      updateCategories,
      updateSizes,
      addHandoverNote,
      toggleHandoverTask,
      toggleChecklistItem,
      addChecklistItem,
      deleteChecklistItem,
      resetShiftChecklist,
      addChillerLog,
      deleteChillerLog,
      loadChillerLogsForDate,
      seedSampleShopData,
    }),
    [
      acceptInviteCode,
      activeScreen,
      addChecklistItem,
      addChillerLog,
      addHandoverNote,
      addPrefill,
      addProduct,
      assignPlanogramCell,
      authError,
      authReady,
      binProduct,
      bulkClearMarkdownProducts,
      bulkMarkdownProducts,
      changeMemberRole,
      checklistDate,
      checklistItems,
      chillerLogs,
      clearAddPrefill,
      clearWorkspaceToken,
      closeProduct,
      closeWorkspace,
      connectGoogleWorkspace,
      convertOrderDraftToDelivery,
      createInvite,
      createOrderDraft,
      dataError,
      dataStatus,
      deleteChecklistItem,
      deleteChillerLog,
      deleteFridge,
      deleteOrderDraft,
      deleteProduct,
      deliveries,
      demoMode,
      dismissToast,
      effectiveSettings,
      ensureMilestonesLoaded,
      ensureProductEventsLoaded,
      ensureTeamLoaded,
      enterDemoMode,
      exitDemoMode,
      firebaseUser,
      fridges,
      googleAccessToken,
      handleScannedBarcode,
      handoverNotes,
      hasMoreProductEvents,
      hasMoreProducts,
      hasMoreTeamInvites,
      hasMoreWasteEvents,
      loadChillerLogsForDate,
      loadMoreProductEvents,
      loadMoreProducts,
      loadMoreTeamInvites,
      loadMoreWasteEvents,
      loadingMoreProducts,
      loadingMoreTeamInvites,
      loadingMoreWasteEvents,
      markdownProduct,
      markDeliveryChecked,
      mergeProductStock,
      milestones,
      missions,
      navigate,
      needsInvite,
      notify,
      openAddWithPrefill,
      openProduct,
      openReducedTags,
      openScanner,
      openWorkspace,
      orderDrafts,
      preferredCalendarId,
      preselectedDeliveryId,
      productEvents,
      products,
      profile,
      receiveDeliveryBatch,
      reducedTagsInitialIds,
      reducedTagsOpen,
      reloadAllData,
      removeMember,
      removePlanogramCell,
      resetShiftChecklist,
      saveFridge,
      savePreferredCalendarId,
      scanMode,
      scanOpen,
      seasonPlans,
      seedSampleShopData,
      selectedProductId,
      selectedProductMode,
      sendOrderDraft,
      setChecklistDate,
      signInWithGoogle,
      signOutUser,
      specToolOpen,
      store,
      syncState,
      teamInvites,
      teamProfiles,
      toggleChecklistItem,
      toggleHandoverTask,
      toasts,
      updateCategories,
      updateMilestone,
      updateOrderDraftStatus,
      updateProduct,
      updateSettings,
      updateSizes,
      updateUiPreferences,
      wasteEvents,
      workspaceOpen,
      workspacePrefill,
      workspaceTab,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider.');
  return ctx;
}
