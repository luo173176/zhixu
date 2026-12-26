import { App as CapacitorApp } from '@capacitor/app';
import { db } from '../../db/database';
import type { ShenlunQuestion, TimerSessionRecord, TimerSessionState, XingceCategory } from '../../types';
import {
  addFreeTask as engineAddFreeTask,
  buildTimerSessionRecord,
  completeFreeTask as engineCompleteFreeTask,
  createFreeSession,
  createShenlunSession,
  createXingceSession,
  editExamDuration as engineEditExamDuration,
  editShenlunQuestions,
  editXingceCategories,
  getTotalElapsedMs,
  heartbeat,
  nowClock,
  pauseSession,
  recoverInterruptedSession,
  resetFreeTask as engineResetFreeTask,
  startSession,
  switchItem as engineSwitchItem,
  updateAnswerCount,
} from './engine';

const LS_KEY = 'zhixu_active_timer_v1';
const DRAFT_KEY = 'current';

type Listener = () => void;

class TimerController {
  private state: TimerSessionState | null = null;
  private listeners = new Set<Listener>();
  private version = 0;
  private initialized = false;
  private lastDraftWriteAt = 0;

  init() {
    if (this.initialized) return;
    this.initialized = true;
    this.restoreFromStorage();

    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', () => this.flushPersistence(true));
      window.addEventListener('pagehide', () => this.flushPersistence(true));
      document.addEventListener('visibilitychange', () => {
        // Checkpoint on background/foreground transitions so heartbeat is fresh
        this.beat();
      });
      try {
        CapacitorApp.addListener('pause', () => this.beat());
        CapacitorApp.addListener('resume', () => this.emitTick());
      } catch {
        /* not native */
      }
    }

    setInterval(() => this.beat(), 4000);
  }

  private restoreFromStorage() {
    const initVersion = this.version;
    const applySaved = (saved: TimerSessionState) => {
      const clock = nowClock();
      if (saved.status === 'running' && saved.runtimeId !== clock.runtimeId) {
        this.state = recoverInterruptedSession(saved, clock);
      } else {
        this.state = saved;
      }
      this.persist(this.state);
      this.version++;
      this.writeDexieDraft(this.state).catch(() => {});
    };
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as TimerSessionState;
        if (saved && saved.id) {
          applySaved(saved);
          return;
        }
      }
      // Fallback to Dexie timerDraft if localStorage unavailable/cleared/corrupted
      db.timerDraft
        .get(DRAFT_KEY)
        .then((row) => {
          if (!this.state && row?.state?.id && this.version === initVersion) applySaved(row.state);
        })
        .catch(() => {});
    } catch {
      db.timerDraft
        .get(DRAFT_KEY)
        .then((row) => {
          if (!this.state && row?.state?.id && this.version === initVersion) applySaved(row.state);
        })
        .catch(() => {});
    }
  }

  subscribe = (listener: Listener) => {
    this.init();
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = () => this.version;

  getState(): TimerSessionState | null {
    this.init();
    return this.state;
  }

  getLiveElapsedMs(): number {
    if (!this.state) return 0;
    return getTotalElapsedMs(this.state, nowClock());
  }

  private persist(s: TimerSessionState | null) {
    try {
      if (s) localStorage.setItem(LS_KEY, JSON.stringify(s));
      else localStorage.removeItem(LS_KEY);
    } catch {
      /* storage quota fallback handled by Dexie */
    }
  }

  private async writeDexieDraft(s: TimerSessionState | null) {
    try {
      if (s) await db.timerDraft.put({ key: DRAFT_KEY, state: JSON.parse(JSON.stringify(s)), updatedAt: new Date().toISOString() });
      else await db.timerDraft.delete(DRAFT_KEY);
    } catch {
      /* ignore */
    }
  }

  private setState(next: TimerSessionState | null, immediateDb = false) {
    this.state = next;
    this.version++;
    this.persist(next);
    const now = Date.now();
    if (immediateDb || now - this.lastDraftWriteAt > 1500) {
      this.lastDraftWriteAt = now;
      this.writeDexieDraft(next).catch(() => {});
    }
    this.listeners.forEach((l) => l());
  }

  private flushPersistence(immediateDb: boolean) {
    if (!this.state) return;
    const beat = heartbeat(this.state, nowClock());
    this.state = beat;
    this.persist(beat);
    if (immediateDb) {
      this.writeDexieDraft(beat).catch(() => {});
      this.listeners.forEach((l) => l());
    }
  }

  private beat() {
    if (!this.state) return;
    if (this.state.status === 'running') {
      const next = heartbeat(this.state, nowClock());
      this.state = next;
      this.persist(next);
      this.version++;
      this.writeDexieDraft(next).catch(() => {});
    }
    this.emitTick();
  }

  emitTick() {
    this.version++;
    this.listeners.forEach((l) => l());
  }

  startNewXingce(categories: XingceCategory[], examDurationSec: number, templateName: string) {
    this.setState(createXingceSession({ categories, examDurationSec, templateName, clock: nowClock() }), true);
  }

  startNewShenlun(questions: ShenlunQuestion[], examDurationSec: number, templateName: string) {
    this.setState(createShenlunSession({ questions, examDurationSec, templateName, clock: nowClock() }), true);
  }

  startNewFree(tasks?: Array<{ name: string; mode: 'countup' | 'countdown'; targetSeconds: number }>) {
    this.setState(createFreeSession({ tasks, clock: nowClock() }), true);
  }

  startOrResume() {
    if (!this.state) return;
    this.setState(startSession(this.state, nowClock()), true);
  }

  pause() {
    if (!this.state) return;
    this.setState(pauseSession(this.state, nowClock()), true);
  }

  switchItem(itemId: string) {
    if (!this.state) return;
    this.setState(engineSwitchItem(this.state, itemId, nowClock()), true);
  }

  updateAnswers(categoryId: string, field: 'done' | 'correct' | 'wrong' | 'unanswered', value: number, absolute = false) {
    if (!this.state) return;
    this.setState(updateAnswerCount(this.state, categoryId, field, value, absolute));
  }

  editCategories(cats: XingceCategory[]) {
    if (!this.state) return;
    this.setState(editXingceCategories(this.state, cats, nowClock()), true);
  }

  editQuestions(qs: ShenlunQuestion[]) {
    if (!this.state) return;
    this.setState(editShenlunQuestions(this.state, qs, nowClock()), true);
  }

  editExamDuration(examDurationSec: number) {
    if (!this.state) return;
    this.setState(engineEditExamDuration(this.state, examDurationSec), true);
  }

  addFreeTask(name: string, mode: 'countup' | 'countdown', targetSeconds: number) {
    if (!this.state || this.state.mode !== 'free') return;
    this.setState(engineAddFreeTask(this.state, name, mode, targetSeconds, nowClock()), true);
  }

  completeFreeTask(taskId: string) {
    if (!this.state || this.state.mode !== 'free') return;
    this.setState(engineCompleteFreeTask(this.state, taskId, nowClock()), true);
  }

  resetFreeTask(taskId: string) {
    if (!this.state || this.state.mode !== 'free') return;
    this.setState(engineResetFreeTask(this.state, taskId, nowClock()), true);
  }

  private finishing = false;

  async finish(extraTitle?: string): Promise<TimerSessionRecord | null> {
    if (this.finishing || !this.state) return null;
    this.finishing = true;
    try {
      // Immediately pause & detach draft state so double taps or background heartbeats cannot write twice
      const paused = pauseSession(this.state, nowClock());
      this.setState(paused, true);
      const clock = nowClock();
      const history = await db.timerSessions.orderBy('startedAt').reverse().limit(30).toArray();
      const record = buildTimerSessionRecord(paused, clock, history, extraTitle);
      if (record.totalElapsedMs <= 0 && paused.segments.length === 0) {
        this.setState(null, true);
        return null;
      }
      await db.transaction('rw', db.timerSessions, db.studyRecords, db.timerDraft, async () => {
        await db.timerSessions.put(record);
        const existingRec = await db.studyRecords.filter((r) => r.refId === record.id).first();
        if (!existingRec) {
          await db.studyRecords.add({
            moduleId: 'timer',
            type: record.mode,
            refId: record.id,
            summary: `${record.title}：${Math.round(record.totalElapsedMs / 1000)} 秒`,
            detail: record.report.summary,
            durationSec: Math.round(record.totalElapsedMs / 1000),
            createdAt: new Date(clock.wall).toISOString(),
          });
        }
        await db.timerDraft.delete(DRAFT_KEY);
      });
      this.setState(null, true);
      return record;
    } finally {
      this.finishing = false;
    }
  }

  clearDraft() {
    this.setState(null, true);
  }
}

export const timerController = new TimerController();
