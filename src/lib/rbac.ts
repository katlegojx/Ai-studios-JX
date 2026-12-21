import type { ScreenId, UserRole } from '../types';

export type ScreenAccessLevel = 'full' | 'limited';
export type ApiEndpointId = 'extract-label' | 'morning-briefing' | 'parse-spec';

export interface RoleScreenPolicy {
  access: ScreenAccessLevel;
  summary: string;
  capabilities: string[];
  restrictions: string[];
}

export interface ScreenRbacEntry {
  screen: ScreenId;
  label: string;
  category: 'operational' | 'oversight';
  roles: Record<UserRole, RoleScreenPolicy>;
}

export interface ApiRbacEntry {
  id: ApiEndpointId;
  method: 'POST';
  path: string;
  label: string;
  allowedRoles: UserRole[];
  description: string;
}

export const SCREEN_RBAC_MATRIX: ScreenRbacEntry[] = [
  {
    screen: 'today',
    label: 'Today',
    category: 'operational',
    roles: {
      owner: {
        access: 'full',
        summary: 'Full store overview, financial waste KPI, Morning Briefing & shift checklists',
        capabilities: [
          'View urgent/7-day expiry alerts & waste value KPI',
          'Run Opening & Closing shift checklists (add, edit & reset items)',
          'Generate AI Morning Briefing, Calendar reminders, deliveries & order drafts',
        ],
        restrictions: [],
      },
      manager: {
        access: 'full',
        summary: 'Full opening/closing operations, Morning Briefing & floor task orchestration',
        capabilities: [
          'View urgent/7-day expiry alerts & waste value KPI',
          'Run Opening & Closing shift checklists (add, edit & reset items)',
          'Generate AI Morning Briefing, deliveries, order drafts & handover email',
        ],
        restrictions: [],
      },
      staff: {
        access: 'limited',
        summary: 'Floor expiry alerts, shift checklist sign-off, scanning & shelf tasks',
        capabilities: [
          'Complete & sign off Opening and Closing shift checklist tasks',
          'Review 48h urgent expiry banner, scan barcodes & mark deliveries checked',
        ],
        restrictions: [
          'Adding/resetting checklist templates, Morning Briefing & handover email hidden',
          'Store-wide waste value (ZAR) replaced with personal shelf-check summary',
        ],
      },
    },
  },
  {
    screen: 'stock',
    label: 'Stock',
    category: 'operational',
    roles: {
      owner: {
        access: 'full',
        summary: 'Full inventory catalog, Stock Audit, Sheets sync, pricing & SKU deletion',
        capabilities: [
          'Search/filter inventory, run Stock Audit & Push to Keep',
          'Edit all SKU fields including retail price, delete SKUs & sync Sheets',
        ],
        restrictions: [],
      },
      manager: {
        access: 'full',
        summary: 'Full inventory catalog, Stock Audit, Sheets sync, pricing & SKU deletion',
        capabilities: [
          'Search/filter inventory, run Stock Audit & Push to Keep',
          'Edit all SKU fields including retail price, delete SKUs & sync Sheets',
        ],
        restrictions: [],
      },
      staff: {
        access: 'full',
        summary: 'Full floor stock lookup, expiry updates, markdowns, bins & Stock Audit',
        capabilities: [
          'Search/filter catalog, run Stock Audit & apply count adjustments',
          'Update batch quantities, expiry dates, markdowns & log waste',
        ],
        restrictions: [
          'Retail price editing, SKU deletion & Google Sheets/CSV exports locked',
        ],
      },
    },
  },
  {
    screen: 'add',
    label: 'Add',
    category: 'operational',
    roles: {
      owner: {
        access: 'full',
        summary: 'Full product intake via manual entry, barcode scan & AI Label OCR',
        capabilities: [
          'Create new stock lines, scan barcodes & run AI label extraction',
        ],
        restrictions: [],
      },
      manager: {
        access: 'full',
        summary: 'Full product intake via manual entry, barcode scan & AI Label OCR',
        capabilities: [
          'Create new stock lines, scan barcodes & run AI label extraction',
        ],
        restrictions: [],
      },
      staff: {
        access: 'full',
        summary: 'Full product intake via manual entry, barcode scan & AI Label OCR',
        capabilities: [
          'Receive new stock lines, scan barcodes & run AI label extraction',
        ],
        restrictions: [],
      },
    },
  },
  {
    screen: 'planogram',
    label: 'Planogram',
    category: 'operational',
    roles: {
      owner: {
        access: 'full',
        summary: 'Full floor map, fridge grids & slot placement updates',
        capabilities: [
          'Inspect all chiller bays and assign or clear product slots',
        ],
        restrictions: [],
      },
      manager: {
        access: 'full',
        summary: 'Full floor map, fridge grids & slot placement updates',
        capabilities: [
          'Inspect all chiller bays and assign or clear product slots',
        ],
        restrictions: [],
      },
      staff: {
        access: 'full',
        summary: 'Full floor map, fridge grids & slot placement updates',
        capabilities: [
          'Inspect all chiller bays and move or place batches in slots',
        ],
        restrictions: [],
      },
    },
  },
  {
    screen: 'report',
    label: 'Report',
    category: 'oversight',
    roles: {
      owner: {
        access: 'full',
        summary: 'Store-wide waste & margin analytics, CSV export & Gmail dispatch',
        capabilities: [
          'Inspect store-wide waste value, category value & slow-seller charts',
          'Export period CSV reports and email summaries via Gmail',
        ],
        restrictions: [],
      },
      manager: {
        access: 'full',
        summary: 'Store-wide waste & margin analytics, CSV export & Gmail dispatch',
        capabilities: [
          'Inspect store-wide waste value, category value & slow-seller charts',
          'Export period CSV reports and email summaries via Gmail',
        ],
        restrictions: [],
      },
      staff: {
        access: 'limited',
        summary: 'Personal audit & waste log contribution only (store financials hidden)',
        capabilities: [
          'Review your own logged checks, edits, markdowns & waste entries',
        ],
        restrictions: [
          'Store-wide valuation KPIs, peer waste logs, CSV & Gmail exports restricted',
        ],
      },
    },
  },
  {
    screen: 'progress',
    label: 'Progress',
    category: 'oversight',
    roles: {
      owner: {
        access: 'full',
        summary: 'Shop missions, milestone updates & Spec Analyzer',
        capabilities: [
          'Update milestone progress & launch notes',
          'Run AI Spec Analyzer & boilerplate generator',
        ],
        restrictions: [],
      },
      manager: {
        access: 'full',
        summary: 'Shop missions, milestone updates & Spec Analyzer',
        capabilities: [
          'Update milestone progress & launch notes',
          'Run AI Spec Analyzer & boilerplate generator',
        ],
        restrictions: [],
      },
      staff: {
        access: 'limited',
        summary: 'View shop missions and update task completion & floor notes',
        capabilities: [
          'View mission progress and update milestone status, count & notes',
        ],
        restrictions: [
          'AI Spec Analyzer & code generator restricted to Owner and Manager',
        ],
      },
    },
  },
  {
    screen: 'team',
    label: 'Team',
    category: 'oversight',
    roles: {
      owner: {
        access: 'full',
        summary: 'Full directory, invite codes, role changes, member removal & shift handover',
        capabilities: [
          'Create one-time staff/manager invites, change roles & remove profiles',
          'Read and log store-wide shift handover notes & send handover emails',
        ],
        restrictions: [],
      },
      manager: {
        access: 'limited',
        summary: 'Read team directory & invites; log and read all shift handover notes',
        capabilities: [
          'View team profiles & active invite codes',
          'Log and read all shift handover notes & send handover email',
        ],
        restrictions: [
          'Creating invites, changing roles & removing members locked to Owner',
        ],
      },
      staff: {
        access: 'limited',
        summary: 'Own profile card, Role Access Matrix & own shift handover notes',
        capabilities: [
          'View your own profile & active permission matrix',
          'Log handover notes for your shift and review your own entries',
        ],
        restrictions: [
          'Peer profiles/emails/contacts, invite list & team management hidden',
        ],
      },
    },
  },
  {
    screen: 'settings',
    label: 'Settings',
    category: 'oversight',
    roles: {
      owner: {
        access: 'full',
        summary: 'Store lists, daily email, Telegram bot, Workspace, Spec tool & personal UI',
        capabilities: [
          'Edit store categories & sizes, daily expiry email & Telegram link code',
          'Manage Google Workspace, Spec Analyzer & personal Theme/Motion/Sound',
        ],
        restrictions: [],
      },
      manager: {
        access: 'limited',
        summary: 'Store categories/sizes, daily email, Workspace & personal UI prefs',
        capabilities: [
          'Edit store categories & sizes, daily expiry email & Workspace connections',
          'Open Spec Analyzer & customize personal Theme/Motion/Sound',
        ],
        restrictions: [
          'Telegram bot link code generation locked to Owner',
        ],
      },
      staff: {
        access: 'limited',
        summary: 'Personal Theme, Motion & Sound saved per user; store governance read-only',
        capabilities: [
          'Customize personal Theme, Motion & POS Scanner Sound per user',
          'View store category/size lists, account details & Role Access Matrix',
        ],
        restrictions: [
          'Store lists, daily email, Workspace, Telegram & Spec Analyzer restricted',
        ],
      },
    },
  },
];

export const API_RBAC_MATRIX: ApiRbacEntry[] = [
  {
    id: 'extract-label',
    method: 'POST',
    path: '/api/extract-label',
    label: 'Label OCR & Barcode Extraction',
    allowedRoles: ['owner', 'manager', 'staff'],
    description: 'Extracts product details and barcodes from shelf/label photos.',
  },
  {
    id: 'morning-briefing',
    method: 'POST',
    path: '/api/morning-briefing',
    label: 'AI Morning Briefing',
    allowedRoles: ['owner', 'manager'],
    description: 'Summarizes store-wide risk metrics, waste & opening checklist.',
  },
  {
    id: 'parse-spec',
    method: 'POST',
    path: '/api/parse-spec',
    label: 'Spec & Requirements Analyzer',
    allowedRoles: ['owner', 'manager'],
    description: 'Parses product specs into schemas, routes & security audits.',
  },
];

export interface RoleCapabilities {
  role: UserRole;
  isOwner: boolean;
  isManager: boolean;
  isStaff: boolean;
  isPrivileged: boolean;
  // Screen-scoped action gates
  canViewStoreFinancialKPIs: boolean;
  canGenerateMorningBriefing: boolean;
  canSeedSampleData: boolean;
  canEditProductPrice: boolean;
  canDeleteProduct: boolean;
  canExportData: boolean;
  canUseWorkspace: boolean;
  canSendHandoverEmail: boolean;
  canRunSpecAnalyzer: boolean;
  canViewStoreReports: boolean;
  canViewFullTeam: boolean;
  canManageTeamInvites: boolean;
  canChangeMemberRoles: boolean;
  canRemoveMembers: boolean;
  canReadAllHandoverNotes: boolean;
  canEditShopLists: boolean;
  canEditDailyEmailSettings: boolean;
  canManageTelegram: boolean;
  canManageChecklists: boolean;
  // Backend API route gates
  canCallExtractLabel: boolean;
  canCallMorningBriefing: boolean;
  canCallParseSpec: boolean;
}

export function getRoleCapabilities(role?: UserRole | null): RoleCapabilities {
  const normalized: UserRole = role === 'owner' || role === 'manager' ? role : 'staff';
  const isOwner = normalized === 'owner';
  const isManager = normalized === 'manager';
  const isStaff = normalized === 'staff';
  const isPrivileged = isOwner || isManager;

  return {
    role: normalized,
    isOwner,
    isManager,
    isStaff,
    isPrivileged,
    canViewStoreFinancialKPIs: isPrivileged,
    canGenerateMorningBriefing: isPrivileged,
    canSeedSampleData: isPrivileged,
    canEditProductPrice: isPrivileged,
    canDeleteProduct: isPrivileged,
    canExportData: isPrivileged,
    canUseWorkspace: isPrivileged,
    canSendHandoverEmail: isPrivileged,
    canRunSpecAnalyzer: isPrivileged,
    canViewStoreReports: isPrivileged,
    canViewFullTeam: isPrivileged,
    canManageTeamInvites: isOwner,
    canChangeMemberRoles: isOwner,
    canRemoveMembers: isOwner,
    canReadAllHandoverNotes: isPrivileged,
    canEditShopLists: isPrivileged,
    canEditDailyEmailSettings: isPrivileged,
    canManageTelegram: isOwner,
    canManageChecklists: isPrivileged,
    canCallExtractLabel: true,
    canCallMorningBriefing: isPrivileged,
    canCallParseSpec: isPrivileged,
  };
}

export function canAccessApiEndpoint(role: UserRole | null | undefined, endpoint: ApiEndpointId): boolean {
  const normalized: UserRole = role === 'owner' || role === 'manager' ? role : 'staff';
  const entry = API_RBAC_MATRIX.find((e) => e.id === endpoint);
  return entry ? entry.allowedRoles.includes(normalized) : false;
}
