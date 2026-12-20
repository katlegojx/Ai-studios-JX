import React, { useState } from 'react';
import {
  BarChart3,
  Boxes,
  CalendarClock,
  Flag,
  LayoutGrid,
  Menu,
  PlusSquare,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { STORE_NAME } from '../../lib/constants';
import { getRoleCapabilities } from '../../lib/rbac';
import type { ScreenId } from '../../types';
import { OfflineBanner, SyncStatusBadge } from '../ui/OfflineIndicator';
import { PWAInstallButton } from '../ui/PWAInstallButton';
import { GlobalSearch } from './GlobalSearch';

interface NavItem {
  id: ScreenId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'today', label: 'Today', icon: CalendarClock },
  { id: 'stock', label: 'Stock', icon: Boxes },
  { id: 'add', label: 'Add', icon: PlusSquare },
  { id: 'planogram', label: 'Planogram', icon: LayoutGrid },
  { id: 'report', label: 'Report', icon: BarChart3 },
  { id: 'progress', label: 'Progress', icon: Flag },
  { id: 'team', label: 'Team', icon: Users },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const MOBILE_PRIMARY: NavItem[] = NAV_ITEMS.slice(0, 4);
const MOBILE_MORE: NavItem[] = NAV_ITEMS.slice(4);

export function AppShell({ children }: { children: React.ReactNode }) {
  const { activeScreen, navigate, profile } = useApp();
  const [moreOpen, setMoreOpen] = useState(false);
  const caps = getRoleCapabilities(profile?.role);

  return (
    <div className="min-h-screen flex bg-[#f6f7f5] dark:bg-[#0d1110] text-[#141917] dark:text-[#eff3f1]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 border-r border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#121816] z-30">
        <div className="h-16 px-5 flex items-center border-b border-neutral-200 dark:border-neutral-800">
          <span className="font-display text-lg font-bold tracking-tight text-neutral-900 dark:text-neutral-100 whitespace-nowrap">
            The Merchant
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto" aria-label="Primary">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeScreen === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#e7f3ee] dark:bg-[#132b23] text-[#0e6f4e] dark:text-[#2bb584]'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100/70 dark:hover:bg-neutral-800/50'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="px-4 py-4 border-t border-neutral-200 dark:border-neutral-800 text-xs">
          <div className="font-medium text-neutral-900 dark:text-neutral-100 truncate">
            {profile?.name || 'Team Member'}
          </div>
          <div className="text-neutral-500 dark:text-neutral-400 mt-0.5 truncate capitalize">
            {STORE_NAME} · {caps.role}
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-60">
        {/* Compact single-row Top Bar (under 56px mobile) */}
        <header className="sticky top-0 z-30 h-14 lg:h-16 bg-white/95 dark:bg-[#121816]/95 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 px-4 lg:px-8 flex items-center gap-3">
          <span className="lg:hidden font-display text-base font-bold tracking-tight text-neutral-900 dark:text-neutral-100 whitespace-nowrap shrink-0">
            The Merchant
          </span>

          <GlobalSearch />

          <div className="flex items-center gap-2.5 ml-auto shrink-0 text-xs text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
            <span className="hidden md:inline">{STORE_NAME}</span>
            <SyncStatusBadge />
            <PWAInstallButton compact />
          </div>
        </header>

        {/* Scrollable Content */}
        <main className="flex-1 px-4 py-5 lg:px-8 lg:py-7 pb-24 lg:pb-10 max-w-6xl w-full mx-auto">
          <OfflineBanner />
          {children}
        </main>
      </div>

      {/* Mobile Bottom Nav (compact 56px, keeps combined sticky height well below 15% cap) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-14 bg-white/95 dark:bg-[#121816]/95 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-800 grid grid-cols-5 items-center pb-safe"
      >
        {MOBILE_PRIMARY.map((item) => {
          const Icon = item.icon;
          const active = activeScreen === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setMoreOpen(false);
                navigate(item.id);
              }}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
                active
                  ? 'text-[#0e6f4e] dark:text-[#2bb584]'
                  : 'text-neutral-500 dark:text-neutral-400'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" />
              <span>{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen((v) => !v)}
          className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium transition-colors ${
            MOBILE_MORE.some((m) => m.id === activeScreen) || moreOpen
              ? 'text-[#0e6f4e] dark:text-[#2bb584]'
              : 'text-neutral-500 dark:text-neutral-400'
          }`}
        >
          {moreOpen ? <X className="w-[18px] h-[18px]" /> : <Menu className="w-[18px] h-[18px]" />}
          <span>More</span>
        </button>
      </nav>

      {/* Mobile More Drawer */}
      {moreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-40 bg-black/40"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="absolute bottom-14 inset-x-0 bg-white dark:bg-[#151b19] border-t border-neutral-200 dark:border-neutral-800 rounded-t-2xl p-4 grid grid-cols-2 gap-2 animate-merchant-in"
            onClick={(e) => e.stopPropagation()}
          >
            {MOBILE_MORE.map((item) => {
              const Icon = item.icon;
              const active = activeScreen === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    navigate(item.id);
                  }}
                  className={`flex items-center gap-3 px-4 py-3.5 rounded-xl text-sm font-medium border transition-colors ${
                    active
                      ? 'border-[#0e6f4e] dark:border-[#2bb584] bg-[#e7f3ee] dark:bg-[#132b23] text-[#0e6f4e] dark:text-[#2bb584]'
                      : 'border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
