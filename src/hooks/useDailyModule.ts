import { useCallback, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { taskScheduler } from '../services/scheduler/taskScheduler';
import { localDateKey } from '../services/scheduler/capabilities';
import { MODULE_NAMES, type DailyContentRecord, type ModuleId, type TaskRecord } from '../types';
import { TASK_STATUS_LABELS } from '../types';

export function useDailyModule(moduleId: ModuleId) {
  const dateKey = localDateKey();
  const current = useLiveQuery(
    async () => {
      const today = await taskScheduler.getCurrent(moduleId, dateKey);
      if (today) return { record: today as DailyContentRecord, isToday: true };
      const latest = await taskScheduler.getLatestAnyDate(moduleId);
      return latest ? { record: latest as DailyContentRecord, isToday: false } : null;
    },
    [moduleId, dateKey],
  );

  const tasks = useLiveQuery(
    async () => {
      const all = await db.tasks.where('moduleId').equals(moduleId).toArray();
      return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10);
    },
    [moduleId],
  );

  const activeTask: TaskRecord | undefined = (tasks || []).find(
    (t) =>
      ['pending', 'searching', 'verifying', 'generating', 'reviewing'].includes(t.status) &&
      Date.now() - Date.parse(t.updatedAt) < 3 * 60 * 1000,
  );

  const latestFailedTask: TaskRecord | undefined = (tasks || []).find(
    (t) =>
      t.status === 'failed' &&
      t.error !== '任务已被用户取消' &&
      (current?.record ? Date.parse(t.createdAt) > Date.parse(current.record.createdAt) : true),
  );

  const [runningLocal, setRunningLocal] = useState(false);

  // Local display override for browsing any historical record in place without touching DB isCurrent / cache TTL
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const override = useLiveQuery(
    async () => (selectedId ? await db.dailyContents.get(selectedId) : undefined),
    [selectedId],
  );
  const meta = useLiveQuery(async () => {
    const rows = await db.dailyContents.where('moduleId').equals(moduleId).toArray();
    return rows.map((r) => ({ id: r.id, createdAt: r.createdAt })).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [moduleId]);

  const baseRecord = current?.record;
  const record = selectedId ? override ?? baseRecord : baseRecord;
  const orderedIds = (meta || []).map((x) => x.id);
  const idx = record ? orderedIds.indexOf(record.id) : -1;

  const run = useCallback(
    async (opts: { forceRefresh?: boolean; useSearch?: boolean; explicitSearchRequest?: boolean; customQuery?: string; extraInstruction?: string; topicOverride?: { topicTitle?: string; concept?: string; field?: string; interviewType?: string; question?: string; searchHint?: string } } = {}) => {
      if (runningLocal || activeTask) return null;
      setRunningLocal(true);
      try {
        const res = await taskScheduler.runDaily(moduleId, {
          forceRefresh: opts.forceRefresh ?? true,
          useSearch: opts.useSearch,
          explicitSearchRequest: opts.explicitSearchRequest,
          customQuery: opts.customQuery,
          extraInstruction: opts.extraInstruction,
          topicOverride: opts.topicOverride,
        });
        if (res) setSelectedId(null);
        return res;
      } finally {
        setRunningLocal(false);
      }
    },
    [moduleId, runningLocal, activeTask],
  );

  return {
    record,
    isToday: record?.dateKey === dateKey,
    isViewingHistory: Boolean(selectedId && record?.id === selectedId),
    viewHistory: (id: string | null) => setSelectedId(id),
    historyCount: meta?.length ?? 0,
    prevHistoryId: idx > 0 ? orderedIds[idx - 1] : undefined,
    nextHistoryId: idx >= 0 && idx < orderedIds.length - 1 ? orderedIds[idx + 1] : undefined,
    loadingRecord: current === undefined,
    tasks: tasks || [],
    activeTask,
    latestFailedTask: !activeTask ? latestFailedTask : undefined,
    busy: Boolean(activeTask) || runningLocal,
    run,
  };
}

export { TASK_STATUS_LABELS, MODULE_NAMES };
