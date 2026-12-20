import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type QueryConstraint,
  type QueryDocumentSnapshot,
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
import {
  makeId,
  makeInviteCode,
  playTone,
  timestampToISO,
} from '../lib/utils';
import type {
  AppSettings,
  Delivery,
  FridgeDefinition,
  HandoverNote,
  Milestone,
  MilestoneStatus,
  Mission,
  OrderDraft,
  PlanogramCell,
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

export type WorkspaceTabId = 'calendar' | 'gmail' | 'sheets' | 'tasks' | 'docs';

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
  products: Product[];
  productEvents: ProductEvent[];
  wasteEvents: WasteEvent[];
  teamProfiles: Profile[];
  teamInvites: TeamInvite[];
  milestones: Milestone[];
  missions: Mission[];
  fridges: FridgeDefinition[];
  planogramCells: PlanogramCell[];
  orderDrafts: OrderDraft[];
  deliveries: Delivery[];
  handoverNotes: HandoverNote[];
  seasonPlans: SeasonPlan[];

  // Navigation & global overlays
  activeScreen: ScreenId;
  navigate: (screen: ScreenId) => void;
  scanOpen: boolean;
  setScanOpen: (open: boolean) => void;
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
  binProduct: (id: string, qty: number, reason: WasteReason) => Promise<void>;
  deleteProduct: (id: string) => Promise<void>;
  assignPlanogramCell: (productId: string, fridgeId: string, row: string, col: string) => Promise<void>;
  removePlanogramCell: (productId: string) => Promise<void>;
  updateMilestone: (id: string, patch: { status?: MilestoneStatus; completed?: number; notes?: string }) => Promise<void>;
  markDeliveryChecked: (deliveryId: string) => Promise<void>;
  sendOrderDraft: (draftId: string) => Promise<void>;
  createInvite: (email: string, role: 'manager' | 'staff') => Promise<TeamInvite>;
  changeMemberRole: (uid: string, role: UserRole) => Promise<void>;
  removeMember: (uid: string) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  updateCategories: (categories: string[]) => Promise<void>;
  updateSizes: (sizes: string[]) => Promise<void>;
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
  const [products, setProducts] = useState<Product[]>([]);
  const [productEvents, setProductEvents] = useState<ProductEvent[]>([]);
  const [wasteEvents, setWasteEvents] = useState<WasteEvent[]>([]);
  const [teamProfiles, setTeamProfiles] = useState<Profile[]>([]);
  const [teamInvites, setTeamInvites] = useState<TeamInvite[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [fridges, setFridges] = useState<FridgeDefinition[]>([]);
  const [planogramCells, setPlanogramCells] = useState<PlanogramCell[]>([]);
  const [orderDrafts, setOrderDrafts] = useState<OrderDraft[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [handoverNotes, setHandoverNotes] = useState<HandoverNote[]>([]);
  const [seasonPlans, setSeasonPlans] = useState<SeasonPlan[]>([]);

  // Pagination cursors & flags
  const [hasMoreProducts, setHasMoreProducts] = useState(false);
  const [loadingMoreProducts, setLoadingMoreProducts] = useState(false);
  const [hasMoreWasteEvents, setHasMoreWasteEvents] = useState(false);
  const [loadingMoreWasteEvents, setLoadingMoreWasteEvents] = useState(false);
  const [hasMoreProductEvents, setHasMoreProductEvents] = useState(false);
  const [hasMoreTeamInvites, setHasMoreTeamInvites] = useState(false);
  const [loadingMoreTeamInvites, setLoadingMoreTeamInvites] = useState(false);

  const productsCursorRef = useRef<QueryDocumentSnapshot | null>(null);
  const wasteCursorRef = useRef<QueryDocumentSnapshot | null>(null);
  const productEventsCursorRef = useRef<QueryDocumentSnapshot | null>(null);
  const invitesCursorRef = useRef<QueryDocumentSnapshot | null>(null);
  const loadedSectionsRef = useRef<{ productEvents: boolean; milestones: boolean; team: boolean }>({
    productEvents: false,
    milestones: false,
    team: false,
  });

  const [activeScreen, setActiveScreen] = useState<ScreenId>('today');
  const [scanOpen, setScanOpen] = useState(false);
  const [specToolOpen, setSpecToolOpen] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [selectedProductMode, setSelectedProductMode] = useState<'view' | 'merge'>('view');
  const [addPrefill, setAddPrefill] = useState<AddDraftPrefill | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const settingsRef = useRef<AppSettings>(DEFAULT_SETTINGS);
  useEffect(() => {
    if (store?.settings) {
      settingsRef.current = store.settings;
      applyThemeAndMotion(store.settings);
    } else {
      applyThemeAndMotion(DEFAULT_SETTINGS);
    }
  }, [store?.settings]);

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
    const demoProfiles = buildDemoTeamProfiles();
    const chosenProfile = demoProfiles.find((p) => p.role === asRole) || demoProfiles[0];
    setDemoMode(true);
    setNeedsInvite(false);
    setAuthError(null);
    setProfile(chosenProfile);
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
    setWasteEvents(buildSampleWasteEvents('demo-owner'));
    setProductEvents(buildSampleProductEvents('demo-owner'));
    setMilestones(buildSampleMilestones());
    setMissions(buildSampleMissions());
    setFridges(FRIDGES);
    setPlanogramCells(buildSamplePlanogramCells(buildSampleProducts('demo-owner')));
    setDeliveries(buildSampleDeliveries());
    setOrderDrafts(buildSampleOrders());
    setHandoverNotes(buildSampleHandovers('demo-owner'));
    setSeasonPlans(buildSampleSeasonPlans());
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
    productsCursorRef.current = null;
    wasteCursorRef.current = null;
    productEventsCursorRef.current = null;
    invitesCursorRef.current = null;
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
  }, []);

  // Load ONLY the collections needed for the initial Today/Stock experience.
  const loadStoreCollections = useCallback(async (activeProfile: Profile) => {
    setDataStatus('loading');
    setDataError(null);
    productsCursorRef.current = null;
    wasteCursorRef.current = null;
    productEventsCursorRef.current = null;
    invitesCursorRef.current = null;
    loadedSectionsRef.current = { productEvents: false, milestones: false, team: false };

    try {
      const storeRef = doc(db, 'stores', STORE_ID);
      const isStaff = activeProfile.role === 'staff';
      const wasteConstraints: QueryConstraint[] = isStaff
        ? [where('who_uid', '==', activeProfile.id), orderBy('when', 'desc'), orderBy(documentId(), 'desc'), limit(EVENTS_PAGE_SIZE)]
        : [orderBy('when', 'desc'), orderBy(documentId(), 'desc'), limit(EVENTS_PAGE_SIZE)];

      const [storeSnap, prodSnap, wasteSnap, delSnap, ordSnap, fridgeSnap, missionSnap, cellSnap, prefSnap] = await Promise.all([
        getDoc(storeRef),
        getDocs(
          query(
            collection(db, 'stores', STORE_ID, 'products'),
            orderBy('expiry_date', 'asc'),
            orderBy(documentId(), 'asc'),
            limit(PRODUCTS_PAGE_SIZE)
          )
        ),
        getDocs(query(collection(db, 'stores', STORE_ID, 'waste_events'), ...wasteConstraints)),
        getDocs(
          query(
            collection(db, 'stores', STORE_ID, 'deliveries'),
            orderBy('date', 'asc'),
            limit(OPS_PAGE_SIZE)
          )
        ),
        getDocs(
          query(
            collection(db, 'stores', STORE_ID, 'order_drafts'),
            orderBy('date', 'asc'),
            limit(OPS_PAGE_SIZE)
          )
        ),
        getDocs(query(collection(db, 'stores', STORE_ID, 'fridges'), orderBy('order', 'asc'))),
        getDocs(query(collection(db, 'stores', STORE_ID, 'missions'), orderBy('order', 'asc'))),
        getDocs(query(collection(db, 'stores', STORE_ID, 'planogram_cells'))),
        getDoc(doc(db, 'users', activeProfile.id, 'preferences', 'calendar')).catch(() => null),
      ]);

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

      setFridges(
        fridgeSnap.empty
          ? FRIDGES
          : fridgeSnap.docs.map((ds) => {
              const x = ds.data();
              return {
                id: ds.id,
                name: String(x.name || ''),
                zone: String(x.zone || ''),
                temperature: String(x.temperature || ''),
                sizes: Array.isArray(x.sizes) ? x.sizes.map(String) : [],
                types: Array.isArray(x.types) ? x.types.map(String) : [],
                store_id: STORE_ID,
                order: Number(x.order ?? 0),
                updatedAt: timestampToISO(x.updatedAt),
              };
            })
      );
      setMissions(
        missionSnap.docs.map((ds) => {
          const x = ds.data();
          return {
            id: ds.id,
            name: String(x.name || ''),
            description: String(x.description || ''),
            order: Number(x.order ?? 0),
            store_id: STORE_ID,
            updatedAt: timestampToISO(x.updatedAt),
          };
        })
      );
      setPlanogramCells(
        cellSnap.docs.map((ds) => {
          const x = ds.data();
          return {
            id: ds.id,
            fridge_id: String(x.fridge_id || ''),
            row: String(x.row || ''),
            col: String(x.col || ''),
            product_id: typeof x.product_id === 'string' && x.product_id ? x.product_id : null,
            store_id: STORE_ID,
            updatedAt: timestampToISO(x.updatedAt),
          };
        })
      );

      if (prefSnap && prefSnap.exists()) {
        const pd = prefSnap.data();
        setPreferredCalendarId(typeof pd.calendarId === 'string' ? pd.calendarId : null);
      }

      setProducts(prodSnap.docs.map(mapProductDoc));
      productsCursorRef.current = prodSnap.docs[prodSnap.docs.length - 1] || null;
      setHasMoreProducts(prodSnap.docs.length === PRODUCTS_PAGE_SIZE);

      setWasteEvents(wasteSnap.docs.map(mapWasteEventDoc));
      wasteCursorRef.current = wasteSnap.docs[wasteSnap.docs.length - 1] || null;
      setHasMoreWasteEvents(wasteSnap.docs.length === EVENTS_PAGE_SIZE);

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

      // Clear lazily loaded slices so they re-fetch when visited
      setProductEvents([]);
      setMilestones([]);
      setHandoverNotes([]);
      setSeasonPlans([]);
      if (isStaff) {
        setTeamProfiles([activeProfile]);
        setTeamInvites([]);
        loadedSectionsRef.current.team = true;
      } else {
        setTeamProfiles([activeProfile]);
        setTeamInvites([]);
      }

      setDataStatus('ready');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load store records.';
      setDataError(msg);
      setDataStatus('error');
    }
  }, []);

  // Lazy loaders for screen-specific collections
  const ensureProductEventsLoaded = useCallback(async () => {
    if (demoMode || !profile || !firebaseUser || loadedSectionsRef.current.productEvents) return;
    loadedSectionsRef.current.productEvents = true;
    try {
      const isStaff = profile.role === 'staff';
      const constraints: QueryConstraint[] = isStaff
        ? [where('who_uid', '==', profile.id), orderBy('when', 'desc'), orderBy(documentId(), 'desc'), limit(EVENTS_PAGE_SIZE)]
        : [orderBy('when', 'desc'), orderBy(documentId(), 'desc'), limit(EVENTS_PAGE_SIZE)];
      const snap = await getDocs(query(collection(db, 'stores', STORE_ID, 'product_events'), ...constraints));
      setProductEvents(snap.docs.map(mapProductEventDoc));
      productEventsCursorRef.current = snap.docs[snap.docs.length - 1] || null;
      setHasMoreProductEvents(snap.docs.length === EVENTS_PAGE_SIZE);
    } catch {
      loadedSectionsRef.current.productEvents = false;
    }
  }, [demoMode, firebaseUser, profile]);

  const ensureMilestonesLoaded = useCallback(async () => {
    if (demoMode || !profile || !firebaseUser || loadedSectionsRef.current.milestones) return;
    loadedSectionsRef.current.milestones = true;
    try {
      const snap = await getDocs(
        query(
          collection(db, 'stores', STORE_ID, 'milestones'),
          orderBy('order', 'asc'),
          orderBy(documentId(), 'asc'),
          limit(MILESTONES_PAGE_SIZE)
        )
      );
      setMilestones(
        snap.docs.map((ds) => {
          const x = ds.data();
          return {
            id: ds.id,
            mission: String(x.mission || ''),
            mission_id: typeof x.mission_id === 'string' ? x.mission_id : undefined,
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
    } catch {
      loadedSectionsRef.current.milestones = false;
    }
  }, [demoMode, firebaseUser, profile]);

  const ensureTeamLoaded = useCallback(async () => {
    if (demoMode || !profile || !firebaseUser || loadedSectionsRef.current.team) return;
    if (profile.role !== 'owner' && profile.role !== 'manager') {
      setTeamProfiles([profile]);
      setTeamInvites([]);
      loadedSectionsRef.current.team = true;
      return;
    }
    loadedSectionsRef.current.team = true;
    try {
      const [profSnap, invSnap] = await Promise.all([
        getDocs(query(collection(db, 'stores', STORE_ID, 'profiles'), limit(50))),
        getDocs(
          query(
            collection(db, 'stores', STORE_ID, 'team_invites'),
            orderBy('createdAt', 'desc'),
            orderBy(documentId(), 'desc'),
            limit(INVITES_PAGE_SIZE)
          )
        ),
      ]);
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
      setTeamInvites(invSnap.docs.map(mapInviteDoc));
      invitesCursorRef.current = invSnap.docs[invSnap.docs.length - 1] || null;
      setHasMoreTeamInvites(invSnap.docs.length === INVITES_PAGE_SIZE);
    } catch {
      loadedSectionsRef.current.team = false;
    }
  }, [demoMode, firebaseUser, profile]);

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

  // Cursor pagination loaders
  const loadMoreProducts = useCallback(async () => {
    if (demoMode || !firebaseUser || !productsCursorRef.current || loadingMoreProducts) return;
    setLoadingMoreProducts(true);
    try {
      const snap = await getDocs(
        query(
          collection(db, 'stores', STORE_ID, 'products'),
          orderBy('expiry_date', 'asc'),
          orderBy(documentId(), 'asc'),
          startAfter(productsCursorRef.current),
          limit(PRODUCTS_PAGE_SIZE)
        )
      );
      const next = snap.docs.map(mapProductDoc);
      setProducts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...next.filter((p) => !seen.has(p.id))];
      });
      productsCursorRef.current = snap.docs[snap.docs.length - 1] || null;
      setHasMoreProducts(snap.docs.length === PRODUCTS_PAGE_SIZE);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load more products.', 'error');
    } finally {
      setLoadingMoreProducts(false);
    }
  }, [demoMode, firebaseUser, loadingMoreProducts, notify]);

  const loadMoreWasteEvents = useCallback(async () => {
    if (demoMode || !profile || !firebaseUser || !wasteCursorRef.current || loadingMoreWasteEvents) return;
    setLoadingMoreWasteEvents(true);
    try {
      const isStaff = profile.role === 'staff';
      const constraints: QueryConstraint[] = isStaff
        ? [
            where('who_uid', '==', profile.id),
            orderBy('when', 'desc'),
            orderBy(documentId(), 'desc'),
            startAfter(wasteCursorRef.current),
            limit(EVENTS_PAGE_SIZE),
          ]
        : [
            orderBy('when', 'desc'),
            orderBy(documentId(), 'desc'),
            startAfter(wasteCursorRef.current),
            limit(EVENTS_PAGE_SIZE),
          ];
      const snap = await getDocs(query(collection(db, 'stores', STORE_ID, 'waste_events'), ...constraints));
      const next = snap.docs.map(mapWasteEventDoc);
      setWasteEvents((prev) => {
        const seen = new Set(prev.map((w) => w.id));
        return [...prev, ...next.filter((w) => !seen.has(w.id))];
      });
      wasteCursorRef.current = snap.docs[snap.docs.length - 1] || null;
      setHasMoreWasteEvents(snap.docs.length === EVENTS_PAGE_SIZE);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load more waste entries.', 'error');
    } finally {
      setLoadingMoreWasteEvents(false);
    }
  }, [demoMode, firebaseUser, loadingMoreWasteEvents, notify, profile]);

  const loadMoreProductEvents = useCallback(async () => {
    if (demoMode || !profile || !firebaseUser || !productEventsCursorRef.current) return;
    try {
      const isStaff = profile.role === 'staff';
      const constraints: QueryConstraint[] = isStaff
        ? [
            where('who_uid', '==', profile.id),
            orderBy('when', 'desc'),
            orderBy(documentId(), 'desc'),
            startAfter(productEventsCursorRef.current),
            limit(EVENTS_PAGE_SIZE),
          ]
        : [
            orderBy('when', 'desc'),
            orderBy(documentId(), 'desc'),
            startAfter(productEventsCursorRef.current),
            limit(EVENTS_PAGE_SIZE),
          ];
      const snap = await getDocs(query(collection(db, 'stores', STORE_ID, 'product_events'), ...constraints));
      const next = snap.docs.map(mapProductEventDoc);
      setProductEvents((prev) => {
        const seen = new Set(prev.map((e) => e.id));
        return [...prev, ...next.filter((e) => !seen.has(e.id))];
      });
      productEventsCursorRef.current = snap.docs[snap.docs.length - 1] || null;
      setHasMoreProductEvents(snap.docs.length === EVENTS_PAGE_SIZE);
    } catch {
      // silent fallback
    }
  }, [demoMode, firebaseUser, profile]);

  const loadMoreTeamInvites = useCallback(async () => {
    if (demoMode || !firebaseUser || !invitesCursorRef.current || loadingMoreTeamInvites) return;
    setLoadingMoreTeamInvites(true);
    try {
      const snap = await getDocs(
        query(
          collection(db, 'stores', STORE_ID, 'team_invites'),
          orderBy('createdAt', 'desc'),
          orderBy(documentId(), 'desc'),
          startAfter(invitesCursorRef.current),
          limit(INVITES_PAGE_SIZE)
        )
      );
      const next = snap.docs.map(mapInviteDoc);
      setTeamInvites((prev) => {
        const seen = new Set(prev.map((i) => i.id));
        return [...prev, ...next.filter((i) => !seen.has(i.id))];
      });
      invitesCursorRef.current = snap.docs[snap.docs.length - 1] || null;
      setHasMoreTeamInvites(snap.docs.length === INVITES_PAGE_SIZE);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load more invites.', 'error');
    } finally {
      setLoadingMoreTeamInvites(false);
    }
  }, [demoMode, firebaseUser, loadingMoreTeamInvites, notify]);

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
        // Clear any in-memory Google Workspace OAuth token on sign-out
        clearWorkspaceToken();
        setPreferredCalendarId(null);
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
  }, [bootstrapOwnerIfNeeded, clearWorkspaceToken, loadDemoData, loadStoreCollections]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      if (cred?.accessToken) {
        applyAccessToken(cred.accessToken);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in was cancelled.');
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
    setDemoMode(false);
    setProfile(null);
    clearWorkspaceToken();
    try {
      sessionStorage.removeItem(DEMO_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, [clearWorkspaceToken]);

  const signOutUser = useCallback(async () => {
    clearWorkspaceToken();
    setWorkspaceOpen(false);
    if (demoMode) {
      exitDemoMode();
      return;
    }
    await firebaseSignOut(auth);
    setProfile(null);
    setStore(null);
    setProducts([]);
    setProductEvents([]);
    setWasteEvents([]);
    setMilestones([]);
    setTeamProfiles([]);
    setTeamInvites([]);
    setNeedsInvite(false);
    setActiveScreen('today');
  }, [clearWorkspaceToken, demoMode, exitDemoMode]);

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
      playTone('scan', settingsRef.current.sound);
      setScanOpen(false);
      const match = products.find((p) => p.barcode && p.barcode === code);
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
      setProducts((prev) => [product, ...prev]);
      setProductEvents((prev) => [evt, ...prev]);

      if (!demoMode && firebaseUser) {
        const batch = writeBatch(db);
        const prodRef = doc(db, 'stores', STORE_ID, 'products', id);
        const evtRef = doc(db, 'stores', STORE_ID, 'product_events', evtId);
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
          low_stock_threshold: product.low_stock_threshold ?? 5,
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
    [demoMode, firebaseUser, notify, profile]
  );

  const updateProduct = useCallback(
    async (id: string, patch: Partial<Product>, reason = 'Updated product details') => {
      const existing = products.find((p) => p.id === id);
      if (!existing) return;
      const merged: Product = { ...existing, ...patch, updatedAt: new Date().toISOString() };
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
        const isPriv = profile?.role === 'owner' || profile?.role === 'manager';
        const safePatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
        // Staff-safe floor operational fields
        if (patch.quantity !== undefined) safePatch.quantity = Math.max(0, Number(patch.quantity));
        if (patch.markdown_price !== undefined) safePatch.markdown_price = Math.max(0, Number(patch.markdown_price));
        if (patch.marked_down !== undefined) safePatch.marked_down = Boolean(patch.marked_down);
        if (patch.expiry_date !== undefined) safePatch.expiry_date = String(patch.expiry_date).slice(0, 32);
        if (patch.photo_url !== undefined) safePatch.photo_url = String(patch.photo_url).slice(0, MAX_INLINE_PHOTO_LEN);
        if (patch.planogram_fridge !== undefined) safePatch.planogram_fridge = String(patch.planogram_fridge).slice(0, 64);
        if (patch.planogram_row !== undefined) safePatch.planogram_row = String(patch.planogram_row).slice(0, 64);
        if (patch.planogram_col !== undefined) safePatch.planogram_col = String(patch.planogram_col).slice(0, 64);
        // Owner / manager fields
        if (isPriv) {
          if (patch.name !== undefined) safePatch.name = String(patch.name).slice(0, 160);
          if (patch.size !== undefined) safePatch.size = String(patch.size).slice(0, 64);
          if (patch.category !== undefined) safePatch.category = String(patch.category).slice(0, 80);
          if (patch.barcode !== undefined) safePatch.barcode = String(patch.barcode).slice(0, 64);
          if (patch.supplier !== undefined) safePatch.supplier = String(patch.supplier).slice(0, 120);
          if (patch.price !== undefined) safePatch.price = Math.max(0, Number(patch.price));
          if (patch.low_stock_threshold !== undefined) safePatch.low_stock_threshold = Math.max(0, Number(patch.low_stock_threshold));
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
    [closeProduct, demoMode, firebaseUser, notify, products]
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
      const targetCellId = `${fridgeId}__${row}__${col}`.replace(/[^a-zA-Z0-9_-]/g, '-');

      setPlanogramCells((prev) => prev.map((cell) => {
        if (occupant && cell.fridge_id === fridgeId && cell.row === row && cell.col === col) {
          return { ...cell, product_id: productId, updatedAt: nowIso };
        }
        if (cell.fridge_id === fridgeId && cell.row === row && cell.col === col) {
          return { ...cell, product_id: productId, updatedAt: nowIso };
        }
        if (occupant && cell.product_id === occupant.id) {
          return { ...cell, product_id: null, updatedAt: nowIso };
        }
        if (cell.product_id === productId) {
          return { ...cell, product_id: null, updatedAt: nowIso };
        }
        return cell;
      }));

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
        if (target.planogram_fridge && target.planogram_row && target.planogram_col) {
          const sourceCellId = `${target.planogram_fridge}__${target.planogram_row}__${target.planogram_col}`.replace(/[^a-zA-Z0-9_-]/g, '-');
          batch.set(doc(db, 'stores', STORE_ID, 'planogram_cells', sourceCellId), {
            id: sourceCellId,
            fridge_id: target.planogram_fridge,
            row: target.planogram_row,
            col: target.planogram_col,
            product_id: occupant?.id || null,
            store_id: STORE_ID,
            updatedAt: serverTimestamp(),
          });
        }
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
        batch.set(doc(db, 'stores', STORE_ID, 'planogram_cells', targetCellId), {
          id: targetCellId,
          fridge_id: fridgeId,
          row,
          col,
          product_id: productId,
          store_id: STORE_ID,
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
      const product = products.find((p) => p.id === productId);
      if (product?.planogram_fridge && product.planogram_row && product.planogram_col) {
        const cellId = `${product.planogram_fridge}__${product.planogram_row}__${product.planogram_col}`.replace(/[^a-zA-Z0-9_-]/g, '-');
        setPlanogramCells((prev) => prev.map((cell) =>
          cell.id === cellId ? { ...cell, product_id: null, updatedAt: new Date().toISOString() } : cell
        ));
        if (!demoMode && firebaseUser) {
          await updateDoc(doc(db, 'stores', STORE_ID, 'planogram_cells', cellId), {
            product_id: null,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await updateProduct(
        productId,
        { planogram_fridge: '', planogram_row: '', planogram_col: '' },
        'Removed product from fridge slot'
      );
    },
    [demoMode, firebaseUser, products, updateProduct]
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

  const sendOrderDraft = useCallback(
    async (draftId: string) => {
      setOrderDrafts((prev) =>
        prev.map((o) => (o.id === draftId ? { ...o, status: 'sent' } : o))
      );
      if (!demoMode && firebaseUser) {
        const path = `stores/${STORE_ID}/order_drafts/${draftId}`;
        try {
          await updateDoc(doc(db, path), { status: 'sent' });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
      notify('Order draft marked as sent.', 'success');
    },
    [demoMode, firebaseUser, notify]
  );

  const createInvite = useCallback(
    async (email: string, role: 'manager' | 'staff'): Promise<TeamInvite> => {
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
    [demoMode, firebaseUser, notify, profile?.id]
  );

  const changeMemberRole = useCallback(
    async (uid: string, role: UserRole) => {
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
    [demoMode, firebaseUser, notify]
  );

  const removeMember = useCallback(
    async (uid: string) => {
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
    [demoMode, firebaseUser, notify]
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      if (!store) return;
      const nextSettings: AppSettings = { ...store.settings, ...patch };
      setStore({ ...store, settings: nextSettings });
      applyThemeAndMotion(nextSettings);
      if (!demoMode && firebaseUser && (profile?.role === 'owner' || profile?.role === 'manager')) {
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
    [demoMode, firebaseUser, profile?.role, store]
  );

  const updateCategories = useCallback(
    async (categories: string[]) => {
      if (!store) return;
      const clean = Array.from(new Set(categories.map((c) => c.trim()).filter(Boolean))).slice(0, 40);
      setStore({ ...store, categories: clean });
      if (!demoMode && firebaseUser && (profile?.role === 'owner' || profile?.role === 'manager')) {
        const path = `stores/${STORE_ID}`;
        try {
          await updateDoc(doc(db, path), { categories: clean, updatedAt: serverTimestamp() });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [demoMode, firebaseUser, profile?.role, store]
  );

  const updateSizes = useCallback(
    async (sizes: string[]) => {
      if (!store) return;
      const clean = Array.from(new Set(sizes.map((s) => s.trim()).filter(Boolean))).slice(0, 40);
      setStore({ ...store, sizes: clean });
      if (!demoMode && firebaseUser && (profile?.role === 'owner' || profile?.role === 'manager')) {
        const path = `stores/${STORE_ID}`;
        try {
          await updateDoc(doc(db, path), { sizes: clean, updatedAt: serverTimestamp() });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [demoMode, firebaseUser, profile?.role, store]
  );

  const seedSampleShopData = useCallback(async () => {
    if (demoMode) {
      loadDemoData(profile?.role || 'owner');
      notify('Sample shop catalogue reloaded.', 'success');
      return;
    }
    if (!firebaseUser) return;
    setDataStatus('loading');
    try {
      const batch = writeBatch(db);
      buildSampleProducts(firebaseUser.uid).forEach((p) => {
        batch.set(doc(db, 'stores', STORE_ID, 'products', p.id), {
          ...p,
          photo_url: (p.photo_url || '').slice(0, MAX_INLINE_PHOTO_LEN),
          createdAt: serverTimestamp(),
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
      buildSampleMissions().forEach((mission) => {
        batch.set(doc(db, 'stores', STORE_ID, 'missions', mission.id), {
          ...mission,
          updatedAt: serverTimestamp(),
        });
      });
      FRIDGES.forEach((fridge) => {
        batch.set(doc(db, 'stores', STORE_ID, 'fridges', fridge.id), {
          ...fridge,
          updatedAt: serverTimestamp(),
        });
      });
      buildSamplePlanogramCells(buildSampleProducts(firebaseUser.uid)).forEach((cell) => {
        batch.set(doc(db, 'stores', STORE_ID, 'planogram_cells', cell.id), {
          ...cell,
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
      store,
      products,
      productEvents,
      wasteEvents,
      teamProfiles,
      teamInvites,
      milestones,
      missions,
      fridges,
      planogramCells,
      orderDrafts,
      deliveries,
      handoverNotes,
      seasonPlans,
      activeScreen,
      navigate,
      scanOpen,
      setScanOpen,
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
      binProduct,
      deleteProduct,
      assignPlanogramCell,
      removePlanogramCell,
      updateMilestone,
      markDeliveryChecked,
      sendOrderDraft,
      createInvite,
      changeMemberRole,
      removeMember,
      updateSettings,
      updateCategories,
      updateSizes,
      seedSampleShopData,
    }),
    [
      acceptInviteCode,
      activeScreen,
      addPrefill,
      addProduct,
      assignPlanogramCell,
      authError,
      authReady,
      binProduct,
      changeMemberRole,
      clearAddPrefill,
      clearWorkspaceToken,
      closeProduct,
      closeWorkspace,
      connectGoogleWorkspace,
      createInvite,
      dataError,
      dataStatus,
      deleteProduct,
      deliveries,
      demoMode,
      dismissToast,
      ensureMilestonesLoaded,
      ensureProductEventsLoaded,
      ensureTeamLoaded,
      enterDemoMode,
      exitDemoMode,
      firebaseUser,
      googleAccessToken,
      handleScannedBarcode,
      handoverNotes,
      hasMoreProductEvents,
      hasMoreProducts,
      hasMoreTeamInvites,
      hasMoreWasteEvents,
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
      fridges,
      planogramCells,
      navigate,
      needsInvite,
      notify,
      openAddWithPrefill,
      openProduct,
      openWorkspace,
      orderDrafts,
      preferredCalendarId,
      productEvents,
      products,
      profile,
      reloadAllData,
      removeMember,
      removePlanogramCell,
      savePreferredCalendarId,
      scanOpen,
      seasonPlans,
      seedSampleShopData,
      selectedProductId,
      selectedProductMode,
      sendOrderDraft,
      signInWithGoogle,
      signOutUser,
      specToolOpen,
      store,
      teamInvites,
      teamProfiles,
      toasts,
      updateCategories,
      updateMilestone,
      updateProduct,
      updateSettings,
      updateSizes,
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
