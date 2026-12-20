import { AppProvider, useApp } from './contexts/AppContext';
import { AppShell } from './components/layout/AppShell';
import { ScanModal } from './components/modals/ScanModal';
import { ReducedTagsModal } from './components/modals/ReducedTagsModal';
import { ProductSheet } from './components/modals/ProductSheet';
import { SpecGeneratorModal } from './components/modals/SpecGeneratorModal';
import { WorkspaceModal } from './components/modals/WorkspaceModal';
import { ExpiryCalendarAutoSync } from './components/modals/ExpiryCalendarAutoSync';
import { ToastStack } from './components/ui/ToastStack';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { getRoleCapabilities } from './lib/rbac';
import { TodayScreen } from './components/screens/TodayScreen';
import { StockScreen } from './components/screens/StockScreen';
import { AddScreen } from './components/screens/AddScreen';
import { PlanogramScreen } from './components/screens/PlanogramScreen';
import { ReportScreen } from './components/screens/ReportScreen';
import { ProgressScreen } from './components/screens/ProgressScreen';
import { TeamScreen } from './components/screens/TeamScreen';
import { SettingsScreen } from './components/screens/SettingsScreen';
import { AuthScreen } from './components/screens/AuthScreen';

function AppRouter() {
  const { authReady, profile, activeScreen, specToolOpen, setSpecToolOpen } = useApp();

  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f6f7f5] dark:bg-[#0d1110]">
        <div className="text-center space-y-2">
          <div className="font-display text-xl font-bold text-neutral-900 dark:text-neutral-100">
            The Merchant
          </div>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            Loading shop workspace...
          </p>
        </div>
      </div>
    );
  }

  if (!profile) {
    return <AuthScreen />;
  }

  const caps = getRoleCapabilities(profile.role);

  return (
    <AppShell>
      {activeScreen === 'today' && <TodayScreen />}
      {activeScreen === 'stock' && <StockScreen />}
      {activeScreen === 'add' && <AddScreen />}
      {activeScreen === 'planogram' && <PlanogramScreen />}
      {activeScreen === 'report' && <ReportScreen />}
      {activeScreen === 'progress' && <ProgressScreen />}
      {activeScreen === 'team' && <TeamScreen />}
      {activeScreen === 'settings' && <SettingsScreen />}

      <ScanModal />
      <ReducedTagsModal />
      <ProductSheet />
      {caps.canRunSpecAnalyzer && (
        <SpecGeneratorModal open={specToolOpen} onClose={() => setSpecToolOpen(false)} />
      )}
      {caps.canUseWorkspace && <WorkspaceModal />}
      {caps.canUseWorkspace && <ExpiryCalendarAutoSync />}
      <ToastStack />
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppRouter />
      </AppProvider>
    </ErrorBoundary>
  );
}
