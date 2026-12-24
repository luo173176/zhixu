import Dexie, { type Table } from 'dexie';
import type {
  AILogEntry,
  AIProviderConfig,
  DailyContentRecord,
  FavoriteRecord,
  SearchLogEntry,
  SearchProviderConfig,
  StudyRecord,
  TaskRecord,
  TimerSessionRecord,
  AnyTimerTemplate,
  TimerSessionState,
  WrongQuestionRecord,
} from '../types';

export class ZhixuDatabase extends Dexie {
  kv!: Table<{ key: string; value: any; updatedAt: string }, string>;
  aiProviders!: Table<AIProviderConfig, string>;
  searchProviders!: Table<SearchProviderConfig, string>;
  aiLogs!: Table<AILogEntry, number>;
  searchLogs!: Table<SearchLogEntry, number>;
  tasks!: Table<TaskRecord, string>;
  dailyContents!: Table<DailyContentRecord, string>;
  favorites!: Table<FavoriteRecord, string>;
  wrongQuestions!: Table<WrongQuestionRecord, string>;
  studyRecords!: Table<StudyRecord, number>;
  timerSessions!: Table<TimerSessionRecord, string>;
  timerTemplates!: Table<AnyTimerTemplate & { id?: string }, string>;
  timerDraft!: Table<{ key: string; state: TimerSessionState; updatedAt: string }, string>;

  constructor(name = 'zhixu-db') {
    super(name);
    this.version(1).stores({
      kv: 'key, updatedAt',
      aiProviders: 'id, enabled, priority',
      searchProviders: 'id, pluginId, enabled, priority, healthStatus',
      aiLogs: '++id, at, providerId, moduleId, status',
      searchLogs: '++id, at, providerId, moduleId, status',
      tasks: 'id, moduleId, dateKey, status, createdAt',
      dailyContents: 'id, [moduleId+dateKey], [moduleId+dateKey+isCurrent], updatedAt',
      favorites: 'id, moduleId, createdAt',
      wrongQuestions: 'id, moduleId, lastWrongAt, mastered',
      studyRecords: '++id, moduleId, type, createdAt',
      timerSessions: 'id, mode, dateKey, startedAt, isFavorite',
      timerTemplates: 'id, mode, name',
      timerDraft: 'key, updatedAt',
    });
  }
}

export const db = new ZhixuDatabase();

export async function kvGet<T>(key: string, fallback: T): Promise<T> {
  const row = await db.kv.get(key);
  return row ? (row.value as T) : fallback;
}

export async function kvSet<T>(key: string, value: T): Promise<void> {
  await db.kv.put({ key, value, updatedAt: new Date().toISOString() });
}
