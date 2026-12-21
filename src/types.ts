export type UserRole = 'owner' | 'manager' | 'staff';

export type ScreenId =
  | 'today'
  | 'stock'
  | 'add'
  | 'planogram'
  | 'report'
  | 'progress'
  | 'team'
  | 'settings';

export type ThemeMode = 'dark' | 'light' | 'system';
export type MotionMode = 'system' | 'on' | 'off';
export type SoundMode = 'on' | 'off';

export type WasteReason = 'expired' | 'damaged' | 'theft' | 'returned' | 'other';
export type ProductEventType = 'add' | 'edit' | 'markdown' | 'bin' | 'check';
export type MilestoneStatus = 'done' | 'doing' | 'waiting';

export interface AppSettings {
  theme: ThemeMode;
  motion: MotionMode;
  sound: SoundMode;
  dailyEmailEnabled: boolean;
  dailyEmailTime: string;
  telegramLinked: boolean;
  telegramCode: string;
}

export interface Store {
  id: string;
  name: string;
  categories: string[];
  sizes: string[];
  ownerUid: string;
  ownerEmail: string;
  settings: AppSettings;
  seeded?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Profile {
  id: string;
  name: string;
  email: string;
  contact: string;
  role: UserRole;
  store_id: string;
  last_active: string;
  invite_code?: string;
}

export interface Product {
  id: string;
  name: string;
  size: string;
  category: string;
  barcode: string;
  supplier: string;
  quantity: number;
  price: number;
  markdown_price?: number;
  marked_down?: boolean;
  low_stock_threshold?: number;
  expiry_date: string; // YYYY-MM-DD
  photo_url: string;
  planogram_fridge?: string;
  planogram_row?: string;
  planogram_col?: string;
  sold_7d?: number;
  store_id: string;
  createdBy: string;
  updatedAt?: string;
}

export interface ProductEvent {
  id: string;
  product_id: string;
  product_name: string;
  type: ProductEventType;
  qty: number;
  value: number;
  reason: string;
  who: string;
  who_uid: string;
  when: string; // ISO string for UI
  store_id: string;
}

export interface WasteEvent {
  id: string;
  product_id: string;
  product_name: string;
  qty: number;
  reason: WasteReason;
  value: number;
  who: string;
  who_uid: string;
  when: string;
  store_id: string;
}

export interface TeamInvite {
  id: string;
  email: string;
  role: 'manager' | 'staff';
  code: string;
  used_at?: string | null;
  used_by?: string | null;
  created_by: string;
  store_id: string;
  createdAt: string;
}

export interface Milestone {
  id: string;
  mission: string;
  mission_id?: string;
  title: string;
  status: MilestoneStatus;
  completed: number;
  total: number;
  notes: string;
  order: number;
  store_id: string;
  updatedAt?: string;
}

export interface OrderDraft {
  id: string;
  supplier: string;
  lines: string[];
  status: 'draft' | 'sent' | 'received';
  date: string;
  store_id: string;
}

export interface Delivery {
  id: string;
  supplier: string;
  lines: string[];
  checked_by: string;
  status: 'pending' | 'checked' | 'issue';
  date: string;
  store_id: string;
}

export interface HandoverNote {
  id: string;
  shift: string;
  text: string;
  open_tasks: string[];
  completed_tasks?: string[];
  who: string;
  who_uid: string;
  when: string;
  store_id: string;
}

export interface SeasonPlan {
  id: string;
  name: string;
  dates: string;
  category: string;
  expected_lift: string;
  store_id: string;
}

export interface FridgeDefinition {
  id: string;
  name: string;
  zone: string;
  temperature: string;
  sizes: string[]; // rows down the side
  types: string[]; // columns across the top
  store_id: string;
  order: number;
  updatedAt?: string;
}

export interface Mission {
  id: string;
  name: string;
  description: string;
  order: number;
  store_id: string;
  updatedAt?: string;
}

export interface PlanogramCell {
  id: string;
  fridge_id: string;
  row: string;
  col: string;
  product_id: string | null;
  store_id: string;
  updatedAt?: string;
}

export type ChecklistShift = 'opening' | 'closing';

export interface DailyChecklistItem {
  id: string;
  date: string; // YYYY-MM-DD
  shift: ChecklistShift;
  label: string;
  area: string;
  order: number;
  completed: boolean;
  completed_by: string;
  completed_by_uid: string;
  completed_at: string;
  is_custom?: boolean;
  created_by: string;
  store_id: string;
  updatedAt?: string;
}

export type ChillerTempStatus = 'nominal' | 'warning' | 'critical';

export interface ChillerTempLog {
  id: string;
  fridge_id: string;
  fridge_name: string;
  temp_c: number;
  target_range: string;
  status: ChillerTempStatus;
  note: string;
  who: string;
  who_uid: string;
  when: string;
  store_id: string;
}

export type ExpiryTier = 'urgent' | 'warning' | 'normal';

export interface SearchJumpTarget {
  type: 'product' | 'screen' | 'action';
  id: string;
  label: string;
  sublabel: string;
  screen: ScreenId;
  productId?: string;
  action?: 'scan' | 'add' | 'export' | 'invite';
}
