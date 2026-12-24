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
        return res;
      } finally {
        setRunningLocal(false);
      }
    },
    [moduleId, runningLocal, activeTask],
  );

  return {
    record: current === undefined ? undefined : current?.record,
    isToday: current?.isToday ?? false,
    loadingRecord: current === undefined,
    tasks: tasks || [],
    activeTask,
    latestFailedTask: !activeTask ? latestFailedTask : undefined,
    busy: Boolean(activeTask) || runningLocal,
    run,
  };
}

export { TASK_STATUS_LABELS, MODULE_NAMES };
