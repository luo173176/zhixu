import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { kvGet, kvSet } from '../db/database';
import { defaultSettings, ensureSeeded } from '../services/seed';
import { taskScheduler } from '../services/scheduler/taskScheduler';
import { setRuntimeCorsProxyPrefix } from '../services/transport';
import type { AppSettings, ModuleId } from '../types';

export type TabId = 'home' | 'study' | 'stats' | 'me';

export type Route =
  | { name: 'module'; moduleId: ModuleId; autoStartMode?: 'xingce' | 'shenlun' }
  | { name: 'reports' }
  | { name: 'report-detail'; id: string }
  | { name: 'favorites' }
  | { name: 'wrong' }
  | { name: 'history' }
  | { name: 'settings-ai' }
  | { name: 'settings-search' }
  | { name: 'settings-modules' }
  | { name: 'settings-monitor' }
  | { name: 'settings-data' }
  | { name: 'about' };

interface AppContextValue {
  ready: boolean;
  tab: TabId;
  setTab: (t: TabId) => void;
  stack: Route[];
  pushRoute: (r: Route) => void;
  popRoute: () => void;
  resetToTab: (t: TabId) => void;
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  refreshSettings: () => Promise<void>;
  resolvedTheme: 'light' | 'dark';
  toggleTheme: () => Promise<void>;
  showOpenSourceModal: () => void;
  openSourceModalOpen: boolean;
  setOpenSourceModalOpen: (v: boolean) => void;
  toast: (msg: string) => void;
  toastMsg: string | null;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [tab, setTabState] = useState<TabId>('home');
  const [stack, setStack] = useState<Route[]>([]);
  const [settings, setSettings] = useState<AppSettings>(defaultSettings());
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('light');
  const [openSourceModalOpen, setOpenSourceModalOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 3200);
    return () => clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    (async () => {
      await ensureSeeded();
      await taskScheduler.recoverStaleTasks().catch(() => {});
      const s = await kvGet<AppSettings>('app_settings', defaultSettings());
      setSettings({ ...defaultSettings(), ...s });
      setRuntimeCorsProxyPrefix(s.corsProxyPrefix || '');
      setReady(true);
    })();
  }, []);

  useEffect(() => {
    const apply = () => {
      const dark =
        settings.theme === 'dark' ||
        (settings.theme === 'system' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      setResolvedTheme(dark ? 'dark' : 'light');
      document.documentElement.classList.toggle('dark', dark);
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener?.('change', apply);
    return () => mq.removeEventListener?.('change', apply);
  }, [settings.theme]);

  const refreshSettings = useCallback(async () => {
    const s = await kvGet<AppSettings>('app_settings', defaultSettings());
    setSettings({ ...defaultSettings(), ...s });
    setRuntimeCorsProxyPrefix(s.corsProxyPrefix || '');
  }, []);

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const cur = await kvGet<AppSettings>('app_settings', defaultSettings());
    const next = { ...defaultSettings(), ...cur, ...patch };
    await kvSet('app_settings', next);
    setSettings(next);
    setRuntimeCorsProxyPrefix(next.corsProxyPrefix || '');
  }, []);

  const toggleTheme = useCallback(async () => {
    const nextTheme = resolvedTheme === 'dark' ? 'light' : 'dark';
    await updateSettings({ theme: nextTheme });
  }, [resolvedTheme, updateSettings]);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      tab,
      setTab: (t) => {
        setTabState(t);
        setStack([]);
      },
      stack,
      pushRoute: (r) => setStack((s) => [...s, r]),
      popRoute: () => setStack((s) => s.slice(0, -1)),
      resetToTab: (t) => {
        setTabState(t);
        setStack([]);
      },
      settings,
      updateSettings,
      refreshSettings,
      resolvedTheme,
      toggleTheme,
      showOpenSourceModal: () => setOpenSourceModalOpen(true),
      openSourceModalOpen,
      setOpenSourceModalOpen,
      toast,
      toastMsg,
    }),
    [ready, tab, stack, settings, updateSettings, refreshSettings, resolvedTheme, toggleTheme, openSourceModalOpen, toast, toastMsg],
  );

  // Show onboarding modal on first launch when user has not chosen "不再提醒" and not seen before
  // Scroll to top when switching bottom tabs or pushing/popping routes
  useEffect(() => {
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
  }, [tab, stack.length, stack[stack.length - 1]?.name]);

  useEffect(() => {
    if (ready && !settings.onboardingSeen && !settings.onboardingDontRemind) {
      setOpenSourceModalOpen(true);
    }
  }, [ready, settings.onboardingSeen, settings.onboardingDontRemind]);

  // Native Android hardware back button -> pop internal navigation stack instead of exiting app abruptly
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const handlePromise = CapacitorApp.addListener('backButton', () => {
      if (openSourceModalOpen) {
        setOpenSourceModalOpen(false);
      } else if (stack.length > 0) {
        setStack((s) => s.slice(0, -1));
      } else if (tab !== 'home') {
        setTabState('home');
      } else {
        CapacitorApp.minimizeApp();
      }
    });
    return () => {
      handlePromise.then((h) => h.remove()).catch(() => {});
    };
  }, [stack.length, tab, openSourceModalOpen]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
