import { useEffect, useSyncExternalStore } from 'react';
import { Home, BookOpenCheck, BarChart3, User } from 'lucide-react';
import { AppProvider, useApp, type TabId } from './context/AppContext';
import HomePage from './pages/HomePage';
import StudyPage from './pages/StudyPage';
import StatsPage from './pages/StatsPage';
import MePage from './pages/MePage';
import TimerPage from './pages/modules/TimerPage';
import IdiomPage from './pages/modules/IdiomPage';
import NewsPage from './pages/modules/NewsPage';
import FablePage from './pages/modules/FablePage';
import LogicPage from './pages/modules/LogicPage';
import InterviewPage from './pages/modules/InterviewPage';
import AISettingsPage from './pages/settings/AISettingsPage';
import SearchSettingsPage from './pages/settings/SearchSettingsPage';
import ModuleSettingsPage from './pages/settings/ModuleSettingsPage';
import MonitorSettingsPage from './pages/settings/MonitorSettingsPage';
import DataSettingsPage from './pages/settings/DataSettingsPage';
import { FavoritesPage, ReportsPage, ReportDetailPage, StudyHistoryPage, WrongQuestionsPage } from './pages/UserCollections';
import { ConfirmDialogHost, OnboardingModal } from './components/Shared';
import { timerController } from './services/timer/timerController';
import { getTotalElapsedMs, nowClock } from './services/timer/engine';
import { formatHMS } from './pages/timer/TimerReports';
import { useAvailableUpdateBadge } from './components/UpdateCheckerCard';
import { maybeAutoCheckUpdates } from './services/update/updateChecker';

function Shell() {
  const { ready, tab, setTab, stack, pushRoute, toastMsg } = useApp();
  const hasAppUpdate = useAvailableUpdateBadge();
  useEffect(() => {
    if (ready) maybeAutoCheckUpdates();
  }, [ready]);
  const timerVer = useSyncExternalStore(timerController.subscribe, timerController.getVersion);
  void timerVer;

  if (!ready) {
    return (
      <div className="app-shell flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="font-serif-zh text-3xl font-bold">知序</div>
          <p className="text-xs text-secondary mt-2">知其理，明其序。正在初始化本地数据库…</p>
        </div>
      </div>
    );
  }

  const renderStackRoute = () => {
    const current = stack[stack.length - 1];
    if (!current) return null;
    switch (current.name) {
      case 'module':
        switch (current.moduleId) {
          case 'timer': return <TimerPage />;
          case 'idiom': return <IdiomPage />;
          case 'news': return <NewsPage />;
          case 'fable': return <FablePage />;
          case 'logic': return <LogicPage />;
          case 'interview': return <InterviewPage />;
        }
      case 'reports': return <ReportsPage />;
      case 'report-detail': return <ReportDetailPage id={current.id} />;
      case 'favorites': return <FavoritesPage />;
      case 'wrong': return <WrongQuestionsPage />;
      case 'history': return <StudyHistoryPage />;
      case 'settings-ai': return <AISettingsPage />;
      case 'settings-search': return <SearchSettingsPage />;
      case 'settings-modules': return <ModuleSettingsPage />;
      case 'settings-monitor': return <MonitorSettingsPage />;
      case 'settings-data': return <DataSettingsPage />;
      default: return null;
    }
  };

  const stackedView = renderStackRoute();
  const timerState = timerController.getState();
  const showMiniTimer = timerState && timerState.status === 'running' && !(stackedView && stack[stack.length - 1]?.name === 'module' && (stack[stack.length - 1] as any).moduleId === 'timer');

  const tabs: Array<{ id: TabId; label: string; icon: any }> = [
    { id: 'home', label: '首页', icon: Home },
    { id: 'study', label: '学习', icon: BookOpenCheck },
    { id: 'stats', label: '统计', icon: BarChart3 },
    { id: 'me', label: '我的', icon: User },
  ];

  return (
    <div className="app-shell mx-auto max-w-[640px] relative min-h-dvh shadow-2xl">
      {/* Main content */}
      {stackedView ? stackedView : tab === 'home' ? <HomePage /> : tab === 'study' ? <StudyPage /> : tab === 'stats' ? <StatsPage /> : <MePage />}

      {/* Floating mini timer when training in background */}
      {showMiniTimer && timerState && (
        <button
          onClick={() => pushRoute({ name: 'module', moduleId: 'timer' })}
          className="fixed bottom-[86px] left-1/2 -translate-x-1/2 z-40 btn-primary px-4 min-h-[40px] rounded-full text-xs shadow-xl flex items-center gap-2 tabular-nums"
          data-testid="mini-running-timer"
        >
          <span className="w-2 h-2 rounded-full bg-current live-dot inline-block" />
          {timerState.title} · {formatHMS(getTotalElapsedMs(timerState, nowClock()))} · 点此返回工作台
        </button>
      )}

      {/* Floating glass bottom four-tab navigation (functional layer only) */}
      <nav className="tab-bar-float glass-bar bottom-nav-safe" data-testid="bottom-nav" aria-label="底部导航">
        <div className="grid grid-cols-4 px-1.5 py-1">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id && !stackedView;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex flex-col items-center justify-center py-1.5 min-h-[52px] gap-0.5 text-xs rounded-2xl transition ${active ? 'tab-item-active font-semibold' : 'text-muted'}`}
                aria-label={t.label}
                aria-current={active ? 'page' : undefined}
                data-testid={`nav-${t.id}`}
              >
                <div className="relative">
                  <Icon size={20} strokeWidth={active ? 2.4 : 1.8} />
                  {t.id === 'me' && hasAppUpdate && <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-red-500" data-testid="nav-update-dot" />}
                </div>
                <span className="text-[11px]">{t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <OnboardingModal />
      <ConfirmDialogHost />

      {/* Toast */}
      {toastMsg && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl text-xs shadow-2xl max-w-[90vw] text-center break-words" style={{ backgroundColor: 'var(--ink)', color: 'var(--surface)' }} role="status">
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
