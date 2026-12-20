import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Package,
  ScanBarcode,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { getRoleCapabilities } from '../../lib/rbac';
import { daysLeftFromExpiry, formatDaysLeft } from '../../lib/utils';
import type { ScreenId, SearchJumpTarget } from '../../types';

const SCREEN_TARGETS: SearchJumpTarget[] = [
  { type: 'screen', id: 's-today', label: 'Today', sublabel: 'Expiry overview & tasks', screen: 'today' },
  { type: 'screen', id: 's-stock', label: 'Stock', sublabel: 'All products & filters', screen: 'stock' },
  { type: 'screen', id: 's-add', label: 'Add', sublabel: 'Add product or snap label', screen: 'add' },
  { type: 'screen', id: 's-planogram', label: 'Planogram', sublabel: 'Fridge shelf grids', screen: 'planogram' },
  { type: 'screen', id: 's-report', label: 'Report', sublabel: 'Owner KPIs, charts & waste', screen: 'report' },
  { type: 'screen', id: 's-progress', label: 'Progress', sublabel: 'Shop missions & milestones', screen: 'progress' },
  { type: 'screen', id: 's-team', label: 'Team', sublabel: 'Staff roles & invite codes', screen: 'team' },
  { type: 'screen', id: 's-settings', label: 'Settings', sublabel: 'Theme, lists & connections', screen: 'settings' },
];

const ACTION_TARGETS: SearchJumpTarget[] = [
  { type: 'action', id: 'a-scan', label: 'Scan barcode', sublabel: 'Open camera or manual scanner', screen: 'stock', action: 'scan' },
  { type: 'action', id: 'a-add', label: 'Add new product', sublabel: 'Jump straight to Add form', screen: 'add', action: 'add' },
  { type: 'action', id: 'a-export', label: 'Export report CSV', sublabel: 'Go to Report screen', screen: 'report', action: 'export' },
  { type: 'action', id: 'a-invite', label: 'Invite staff member', sublabel: 'Create one-time invite code', screen: 'team', action: 'invite' },
  { type: 'action', id: 'a-spec', label: 'Spec analyzer & code generator', sublabel: 'Find gaps and generate boilerplate', screen: 'progress' },
  { type: 'action', id: 'a-ws-calendar', label: 'Google Calendar', sublabel: 'View or schedule shop events', screen: 'today' },
  { type: 'action', id: 'a-ws-gmail', label: 'Gmail', sublabel: 'Read or send supplier emails', screen: 'report' },
  { type: 'action', id: 'a-ws-sheets', label: 'Google Sheets', sublabel: 'Browse or sync stock sheets', screen: 'stock' },
  { type: 'action', id: 'a-ws-docs', label: 'Google Docs', sublabel: 'View, create, or append shop docs', screen: 'progress' },
  { type: 'action', id: 'a-ws-tasks', label: 'Google Tasks', sublabel: 'Manage Google checklist tasks', screen: 'today' },
];

export function GlobalSearch() {
  const { products, profile, navigate, openProduct, setScanOpen, setSpecToolOpen, openWorkspace } = useApp();
  const caps = getRoleCapabilities(profile?.role);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      } else if (e.key === 'Escape') {
        setOpen(false);
        inputRef.current?.blur();
      }
    }
    function onClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClick);
    };
  }, []);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const productTargets: SearchJumpTarget[] = products
      .filter((p) =>
        !q
          ? false
          : p.name.toLowerCase().includes(q) ||
            p.barcode.toLowerCase().includes(q) ||
            p.category.toLowerCase().includes(q) ||
            p.supplier.toLowerCase().includes(q)
      )
      .slice(0, 6)
      .map((p) => {
        const d = daysLeftFromExpiry(p.expiry_date);
        return {
          type: 'product',
          id: p.id,
          label: p.name,
          sublabel: `${p.size || 'Unit'} · ${p.quantity} left · ${formatDaysLeft(d)}`,
          screen: 'stock' as ScreenId,
          productId: p.id,
        };
      });

    const screens = SCREEN_TARGETS.filter(
      (s) => !q || s.label.toLowerCase().includes(q) || s.sublabel.toLowerCase().includes(q)
    ).slice(0, q ? 4 : 4);

    const allowedActions = ACTION_TARGETS.filter((a) => {
      if (a.id === 'a-export') return caps.canExportData;
      if (a.id === 'a-invite') return caps.canManageTeamInvites;
      if (a.id === 'a-spec') return caps.canRunSpecAnalyzer;
      if (a.id.startsWith('a-ws-')) return caps.canUseWorkspace;
      return true;
    });

    const actions = allowedActions
      .filter((a) => !q || a.label.toLowerCase().includes(q) || a.sublabel.toLowerCase().includes(q))
      .slice(0, q ? 4 : 3);

    return { products: productTargets, screens, actions };
  }, [
    caps.canExportData,
    caps.canManageTeamInvites,
    caps.canRunSpecAnalyzer,
    caps.canUseWorkspace,
    products,
    query,
  ]);

  function handleSelect(item: SearchJumpTarget) {
    setOpen(false);
    setQuery('');
    if (item.type === 'product' && item.productId) {
      navigate('stock');
      openProduct(item.productId, 'view');
    } else if (item.id === 'a-spec') {
      setSpecToolOpen(true);
    } else if (item.id === 'a-ws-calendar') {
      openWorkspace('calendar');
    } else if (item.id === 'a-ws-gmail') {
      openWorkspace('gmail');
    } else if (item.id === 'a-ws-sheets') {
      openWorkspace('sheets');
    } else if (item.id === 'a-ws-docs') {
      openWorkspace('docs');
    } else if (item.id === 'a-ws-tasks') {
      openWorkspace('tasks');
    } else if (item.action === 'scan') {
      setScanOpen(true);
    } else {
      navigate(item.screen);
    }
  }

  const hasAny =
    results.products.length > 0 || results.screens.length > 0 || results.actions.length > 0;

  return (
    <div ref={wrapRef} className="relative flex-1 max-w-md min-w-0">
      <div className="relative flex items-center">
        <Search className="w-4 h-4 text-neutral-400 absolute left-3 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder="Search products, screens, or actions..."
          aria-label="Global search"
          className="w-full h-10 pl-9 pr-9 rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#0d1110] text-sm text-neutral-900 dark:text-neutral-100 placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:bg-white dark:focus:bg-[#151b19] focus:border-[#0e6f4e] dark:focus:border-[#2bb584] transition-colors"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute right-2 p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-40 rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#151b19] shadow-xl overflow-hidden max-h-[65vh] overflow-y-auto">
          {!hasAny ? (
            <p className="p-4 text-sm text-neutral-500 dark:text-neutral-400">
              No matches for "{query}".
            </p>
          ) : (
            <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {results.products.length > 0 && (
                <div className="p-1.5">
                  <div className="px-2.5 py-1 text-[11px] font-medium text-neutral-400">
                    Products
                  </div>
                  {results.products.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelect(item)}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                    >
                      <Package className="w-4 h-4 text-[#0e6f4e] dark:text-[#2bb584] shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                          {item.label}
                        </div>
                        <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate tabular-nums">
                          {item.sublabel}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {results.actions.length > 0 && (
                <div className="p-1.5">
                  <div className="px-2.5 py-1 text-[11px] font-medium text-neutral-400">
                    Actions
                  </div>
                  {results.actions.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelect(item)}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                    >
                      {item.action === 'scan' ? (
                        <ScanBarcode className="w-4 h-4 text-neutral-500 shrink-0" />
                      ) : (
                        <Sparkles className="w-4 h-4 text-neutral-500 shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100 truncate">
                          {item.label}
                        </div>
                        <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                          {item.sublabel}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {results.screens.length > 0 && (
                <div className="p-1.5">
                  <div className="px-2.5 py-1 text-[11px] font-medium text-neutral-400">
                    Screens
                  </div>
                  {results.screens.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelect(item)}
                      className="w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-left hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-neutral-900 dark:text-neutral-100">
                          {item.label}
                        </div>
                        <div className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                          {item.sublabel}
                        </div>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
