import type {
  FreeTaskItem,
  ShenlunQuestion,
  TimerSegment,
  TimerSessionRecord,
  TimerSessionState,
  XingceCategory,
} from '../../types';

export interface ClockReading {
  wall: number; // Date.now() epoch ms
  mono: number; // performance.now() ms (monotonic within runtime)
  runtimeId: string; // unique per JS runtime (regenerated on reload/restart)
}

export const HEARTBEAT_TOLERANCE_MS = 10_000; // max unverified gap between last heartbeat and actual pause when recovering
let cachedRuntimeId = `rt-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

export function getRuntimeId(): string {
  return cachedRuntimeId;
}

export function setRuntimeIdForTest(id: string) {
  cachedRuntimeId = id;
}

export function nowClock(): ClockReading {
  const mono = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
  return { wall: Date.now(), mono, runtimeId: cachedRuntimeId };
}

function clone<T>(s: T): T {
  return JSON.parse(JSON.stringify(s));
}

function event(state: TimerSessionState, clock: ClockReading, type: string, note: string) {
  state.events.push({ at: clock.wall, type, note });
  if (state.events.length > 500) state.events = state.events.slice(-500);
}

export function makeSegment(itemId: string, clock: ClockReading): TimerSegment {
  return {
    itemId,
    enteredAt: clock.wall,
    leftAt: null,
    durationMs: 0,
    anchorWall: clock.wall,
    anchorMono: clock.mono,
  };
}

export function liveSegmentMs(seg: TimerSegment, clock: ClockReading, runtimeId: string | null): { ms: number; clockDrift: boolean } {
  if (seg.leftAt !== null) return { ms: Math.max(0, seg.durationMs), clockDrift: false };
  // Open segment: only trust monotonic clock from the same runtime that opened/anchored it
  if (runtimeId && seg.anchorMono !== undefined && seg.anchorMono !== null) {
    const monoDelta = Math.max(0, clock.mono - seg.anchorMono);
    const wallDelta = clock.wall - (seg.anchorWall ?? seg.enteredAt);
    const clockDrift = Math.abs(wallDelta - monoDelta) > 2000;
    return { ms: Math.max(0, seg.durationMs) + monoDelta, clockDrift };
  }
  // Fallback (only before recovery runs): conservative wall delta
  const wallDelta = Math.max(0, clock.wall - (seg.anchorWall ?? seg.enteredAt));
  return { ms: Math.max(0, seg.durationMs) + wallDelta, clockDrift: false };
}

export function closeOpenSegments(state: TimerSessionState, clock: ClockReading): TimerSessionState {
  const s = clone(state);
  for (const seg of s.segments) {
    if (seg.leftAt === null) {
      const { ms } = liveSegmentMs(seg, clock, s.runtimeId);
      seg.durationMs = Math.round(ms);
      seg.leftAt = clock.wall;
    }
  }
  return s;
}

export function getItemElapsedMs(state: TimerSessionState, itemId: string, clock: ClockReading): number {
  let total = 0;
  for (const seg of state.segments) {
    if (seg.itemId === itemId) total += liveSegmentMs(seg, clock, state.runtimeId).ms;
  }
  return Math.round(total);
}

export function getTotalElapsedMs(state: TimerSessionState, clock: ClockReading): number {
  let total = 0;
  for (const seg of state.segments) total += liveSegmentMs(seg, clock, state.runtimeId).ms;
  return Math.round(total);
}

export function getActiveOpenItemIds(state: TimerSessionState): string[] {
  const set = new Set<string>();
  for (const seg of state.segments) if (seg.leftAt === null) set.add(seg.itemId);
  return [...set];
}

export function createXingceSession(opts: {
  categories: XingceCategory[];
  examDurationSec: number;
  templateName?: string;
  clock: ClockReading;
}): TimerSessionState {
  const cats = opts.categories.map((c) => ({ ...c }));
  const firstVisible = cats.find((c) => !c.hidden) || cats[0];
  const now = opts.clock;
  const answers: TimerSessionState['answers'] = {};
  for (const c of cats) answers![c.id] = { done: 0, correct: 0, wrong: 0, unanswered: 0 };
  return {
    id: `ts-${now.wall}-${Math.random().toString(36).slice(2, 7)}`,
    mode: 'xingce',
    title: opts.templateName || '行测训练',
    status: 'idle',
    startedAt: now.wall,
    targetDurationMs: Math.max(0, opts.examDurationSec || 0) * 1000,
    runtimeId: null,
    lastHeartbeatWall: now.wall,
    activeItemId: firstVisible ? firstVisible.id : null,
    segments: [],
    categories: cats,
    answers,
    events: [{ at: now.wall, type: 'created', note: '创建行测训练工作台' }],
  };
}

export function createShenlunSession(opts: {
  questions: ShenlunQuestion[];
  examDurationSec: number;
  templateName?: string;
  clock: ClockReading;
}): TimerSessionState {
  const qs = opts.questions.map((q) => ({ ...q }));
  const now = opts.clock;
  return {
    id: `ts-${now.wall}-${Math.random().toString(36).slice(2, 7)}`,
    mode: 'shenlun',
    title: opts.templateName || '申论训练',
    status: 'idle',
    startedAt: now.wall,
    targetDurationMs: Math.max(0, opts.examDurationSec || 0) * 1000,
    runtimeId: null,
    lastHeartbeatWall: now.wall,
    activeItemId: qs[0]?.id || null,
    segments: [],
    questions: qs,
    events: [{ at: now.wall, type: 'created', note: '创建申论训练工作台（自动定位第一题）' }],
  };
}

export function createFreeSession(opts: { tasks?: Array<{ name: string; mode: 'countup' | 'countdown'; targetSeconds: number }>; clock: ClockReading }): TimerSessionState {
  const now = opts.clock;
  const list = opts.tasks?.length
    ? opts.tasks
    : [{ name: '自由专注计时', mode: 'countup' as const, targetSeconds: 0 }];
  const freeTasks: FreeTaskItem[] = list.map((t, i) => ({
    id: `ft-${now.wall}-${i}-${Math.random().toString(36).slice(2, 5)}`,
    name: t.name,
    mode: t.mode,
    targetSeconds: t.targetSeconds || 0,
    status: i === 0 ? 'active' : 'todo',
    committedMs: 0,
    currentStartedWall: null,
  }));
  return {
    id: `ts-${now.wall}-${Math.random().toString(36).slice(2, 7)}`,
    mode: 'free',
    title: '自由计时',
    status: 'idle',
    startedAt: now.wall,
    targetDurationMs: freeTasks[0]?.mode === 'countdown' ? freeTasks[0].targetSeconds * 1000 : 0,
    runtimeId: null,
    lastHeartbeatWall: now.wall,
    activeItemId: freeTasks[0]?.id || null,
    freeSelectedTaskId: freeTasks[0]?.id || null,
    segments: [],
    freeTasks,
    events: [{ at: now.wall, type: 'created', note: '创建自由计时' }],
  };
}

export function startSession(state: TimerSessionState, clock: ClockReading): TimerSessionState {
  if (state.status !== 'idle' && state.status !== 'paused') return clone(state);
  const s = clone(state);
  s.status = 'running';
  s.runtimeId = clock.runtimeId;
  s.lastHeartbeatWall = clock.wall;

  if (s.mode === 'free') {
    // Free mode: active task segment only runs if task itself isn't done
    const task = s.freeTasks?.find((t) => t.id === s.activeItemId && t.status !== 'done') || s.freeTasks?.find((t) => t.status !== 'done');
    if (task) {
      s.activeItemId = task.id;
      s.freeSelectedTaskId = task.id;
      task.status = 'active';
      s.segments.push(makeSegment(task.id, clock));
    }
  } else if (s.activeItemId) {
    s.segments.push(makeSegment(s.activeItemId, clock));
  }
  event(s, clock, state.status === 'idle' ? 'start' : 'resume', state.status === 'idle' ? '开始整场训练' : '恢复整场训练与当前题目计时');
  return s;
}

export function pauseSession(state: TimerSessionState, clock: ClockReading): TimerSessionState {
  if (state.status !== 'running') return clone(state);
  const s = closeOpenSegments(state, clock);
  s.status = 'paused';
  s.runtimeId = null;
  s.lastHeartbeatWall = clock.wall;
  event(s, clock, 'pause', '暂停整场训练（所有独立计时同时暂停）');
  return s;
}

/**
 * Commit monotonic progress into open segments WITHOUT closing them (keeps them running).
 */
export function checkpointOpenSegments(state: TimerSessionState, clock: ClockReading): TimerSessionState {
  const s = clone(state);
  if (s.status !== 'running') return s;
  s.runtimeId = clock.runtimeId;
  for (const seg of s.segments) {
    if (seg.leftAt === null) {
      const { ms } = liveSegmentMs(seg, clock, s.runtimeId);
      seg.durationMs = Math.round(ms);
      seg.anchorWall = clock.wall;
      seg.anchorMono = clock.mono;
    }
  }
  s.lastHeartbeatWall = clock.wall;
  return s;
}

export function switchItem(state: TimerSessionState, targetItemId: string, clock: ClockReading): TimerSessionState {
  if (state.activeItemId === targetItemId) return clone(state);
  const s = closeOpenSegments(state, clock);
  if (s.mode === 'xingce') {
    const exists = s.categories?.some((c) => c.id === targetItemId && !c.hidden);
    if (!exists) return clone(state);
    s.activeItemId = targetItemId;
    const cat = s.categories!.find((c) => c.id === targetItemId)!;
    event(s, clock, 'switch_item', `切换题型至「${cat.group} · ${cat.name}」${s.status === 'paused' ? '（暂停中，仅切换当前选中项）' : ''}`);
  } else if (s.mode === 'shenlun') {
    const exists = s.questions?.some((q) => q.id === targetItemId);
    if (!exists) return clone(state);
    s.activeItemId = targetItemId;
    const q = s.questions!.find((x) => x.id === targetItemId)!;
    event(s, clock, 'switch_item', `切换至「${q.name}」${s.status === 'paused' ? '（暂停中）' : ''}`);
  } else {
    const task = s.freeTasks?.find((t) => t.id === targetItemId);
    if (!task) return clone(state);
    if (task.status === 'todo') task.status = 'active';
    // Pause previous 'active' tasks back to 'todo' only if they haven't been completed
    for (const t of s.freeTasks || []) {
      if (t.id !== targetItemId && t.status === 'active') t.status = 'todo';
    }
    s.activeItemId = targetItemId;
    s.freeSelectedTaskId = targetItemId;
    s.targetDurationMs = task.mode === 'countdown' ? task.targetSeconds * 1000 : 0;
    event(s, clock, 'switch_item', `切换自由任务至「${task.name}」`);
  }
  // Open new segment ONLY if session is running and target isn't a completed free task
  if (s.status === 'running' && (s.mode !== 'free' || s.freeTasks?.find((t) => t.id === targetItemId)?.status !== 'done')) {
    s.segments.push(makeSegment(targetItemId, clock));
  }
  return s;
}

export function completeFreeTask(state: TimerSessionState, taskId: string, clock: ClockReading): TimerSessionState {
  const s = closeOpenSegments(state, clock);
  const task = s.freeTasks?.find((t) => t.id === taskId);
  if (!task) return clone(state);
  task.status = 'done';
  event(s, clock, 'free_task_done', `完成自由任务「${task.name}」`);
  const next = s.freeTasks?.find((t) => t.status !== 'done');
  if (next && s.status === 'running') {
    s.activeItemId = next.id;
    next.status = 'active';
    s.segments.push(makeSegment(next.id, clock));
  } else if (!next) {
    s.status = 'paused';
    s.runtimeId = null;
    event(s, clock, 'all_free_done', '全部自由任务已完成，整场计时自动暂停（可结束保存记录）');
  } else {
    s.activeItemId = next.id;
  }
  return s;
}

export function resetFreeTask(state: TimerSessionState, taskId: string, clock: ClockReading): TimerSessionState {
  // Checkpoint open segments in place so other still-running tasks never lose their open state
  const s = checkpointOpenSegments(state, clock);
  s.segments = s.segments.filter((seg) => seg.itemId !== taskId);
  const task = s.freeTasks?.find((t) => t.id === taskId);
  if (task) {
    task.status = s.activeItemId === taskId && s.status === 'running' ? 'active' : 'todo';
    if (s.activeItemId === taskId && s.status === 'running') s.segments.push(makeSegment(taskId, clock));
    event(s, clock, 'free_task_reset', `重置自由任务「${task.name}」累计用时`);
  }
  return s;
}

export function addFreeTask(state: TimerSessionState, name: string, mode: 'countup' | 'countdown', targetSeconds: number, clock: ClockReading): TimerSessionState {
  const s = clone(state);
  const id = `ft-${clock.wall}-${Math.random().toString(36).slice(2, 5)}`;
  s.freeTasks = s.freeTasks || [];
  s.freeTasks.push({ id, name: name.trim() || `自由任务 ${s.freeTasks.length + 1}`, mode, targetSeconds, status: 'todo', committedMs: 0, currentStartedWall: null });
  event(s, clock, 'free_task_add', `新增自由任务「${name}」`);
  return s;
}

export function updateAnswerCount(
  state: TimerSessionState,
  categoryId: string,
  field: 'done' | 'correct' | 'wrong' | 'unanswered',
  deltaOrValue: number,
  absolute = false,
): TimerSessionState {
  const s = clone(state);
  if (!s.answers) s.answers = {};
  const cur = s.answers[categoryId] || { done: 0, correct: 0, wrong: 0, unanswered: 0 };
  const val = Math.max(0, Math.round(absolute ? deltaOrValue : cur[field] + deltaOrValue));
  cur[field] = val;
  s.answers[categoryId] = cur;
  return s;
}

/**
 * Heartbeat checkpoint: commits monotonic elapsed time into segment.durationMs and advances anchors,
 * updates lastHeartbeatWall so crash/kill recovery only credits verifiable time up to last heartbeat.
 */
export function heartbeat(state: TimerSessionState, clock: ClockReading): TimerSessionState {
  if (state.status !== 'running') return clone(state);
  const s = clone(state);
  s.runtimeId = clock.runtimeId;
  for (const seg of s.segments) {
    if (seg.leftAt === null) {
      const { ms, clockDrift } = liveSegmentMs(seg, clock, s.runtimeId);
      if (clockDrift) {
        // record clock drift anomaly without accumulating fake wall time
        if (!s.clockAdjustmentsMs) s.clockAdjustmentsMs = 0;
        s.clockAdjustmentsMs += Math.round(Math.abs(clock.wall - (seg.anchorWall ?? seg.enteredAt)) - (clock.mono - (seg.anchorMono ?? clock.mono)));
        s.events.push({ at: clock.wall, type: 'clock_drift', note: '检测到系统时钟变化，已自动采用单调时钟继续计时' });
      }
      seg.durationMs = Math.round(ms);
      seg.anchorWall = clock.wall;
      seg.anchorMono = clock.mono;
    }
  }
  s.lastHeartbeatWall = clock.wall;
  return s;
}

/**
 * Recovery after full page reload / crash / device reboot.
 * Only time up to the last verified heartbeat is credited; the unverified gap between lastHeartbeat
 * and recovery moment is explicitly NOT counted, and session is restored in paused state.
 */
export function recoverInterruptedSession(saved: TimerSessionState, clock: ClockReading): TimerSessionState {
  const s = clone(saved);
  if (s.status !== 'running') return s;
  const lastVerifiedWall = Math.min(clock.wall, Math.max(saved.startedAt, saved.lastHeartbeatWall || saved.startedAt));
  // Cap credited heartbeat staleness to avoid crediting a huge gap after device sleep-before-kill if heartbeat froze
  for (const seg of s.segments) {
    if (seg.leftAt === null) {
      // Time already committed up to anchor is verified. Extra wall time up to lastVerifiedWall is credited only if positive and bounded by heartbeat staleness.
      const anchorWall = seg.anchorWall ?? seg.enteredAt;
      const extraWall = Math.max(0, Math.min(lastVerifiedWall, clock.wall) - anchorWall);
      seg.durationMs = Math.round(Math.max(0, seg.durationMs) + extraWall);
      seg.leftAt = Math.max(anchorWall, Math.min(lastVerifiedWall, clock.wall));
      seg.anchorMono = null;
    }
  }
  s.status = 'paused';
  s.runtimeId = null;
  s.lastHeartbeatWall = clock.wall;
  s.recoveredAfterInterruption = true;
  event(
    s,
    clock,
    'recovered_after_interruption',
    `检测到训练意外中断，已恢复至最后可验证心跳时间（${new Date(lastVerifiedWall).toLocaleTimeString()}）；中断期间无法验证的时长未计入，训练处于暂停状态，点击“继续”即可接着练。`,
  );
  return s;
}

export function editXingceCategories(
  state: TimerSessionState,
  nextCategories: XingceCategory[],
  clock: ClockReading,
): TimerSessionState {
  const closed = closeOpenSegments(state, clock);
  const s = clone(closed);
  s.categories = nextCategories.map((c) => ({ ...c }));
  if (!s.answers) s.answers = {};
  for (const c of nextCategories) {
    if (!s.answers[c.id]) s.answers[c.id] = { done: 0, correct: 0, wrong: 0, unanswered: 0 };
  }
  if (!s.activeItemId || !nextCategories.some((c) => c.id === s.activeItemId && !c.hidden)) {
    s.activeItemId = nextCategories.find((c) => !c.hidden)?.id || null;
  }
  // Reopen segment for active item only when running so paused time is never credited
  if (s.status === 'running' && s.activeItemId) {
    s.segments.push(makeSegment(s.activeItemId, clock));
  }
  return s;
}

export function editShenlunQuestions(
  state: TimerSessionState,
  nextQuestions: ShenlunQuestion[],
  clock: ClockReading,
): TimerSessionState {
  const closed = closeOpenSegments(state, clock);
  const s = clone(closed);
  s.questions = nextQuestions.map((q) => ({ ...q }));
  if (!s.activeItemId || !nextQuestions.some((q) => q.id === s.activeItemId)) {
    s.activeItemId = nextQuestions[0]?.id || null;
  }
  if (s.status === 'running' && s.activeItemId) {
    s.segments.push(makeSegment(s.activeItemId, clock));
  }
  return s;
}

/** 训练中调整整场目标考试时长（分钟秒数），不清空已累计用时；0 表示不限时。 */
export function editExamDuration(state: TimerSessionState, examDurationSec: number): TimerSessionState {
  return { ...clone(state), targetDurationMs: Math.max(0, Math.round(examDurationSec)) * 1000 };
}

// ---------------- Report Builder (shared data source with Statistics page) ----------------

export function buildTimerSessionRecord(
  state: TimerSessionState,
  endClock: ClockReading,
  history: TimerSessionRecord[],
  titleSuffix?: string,
): TimerSessionRecord {
  const closed = closeOpenSegments(state, endClock);
  const totalElapsedMs = getTotalElapsedMs(closed, endClock);
  const now = new Date(endClock.wall);
  const dateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const items: TimerSessionRecord['items'] = [];
  const anomalies: string[] = [];
  const suggestions: string[] = [];
  let hasAccuracyData = false;
  let totalDoneForAcc = 0;
  let totalCorrectForAcc = 0;

  if (state.mode === 'xingce') {
    const cats = closed.categories || [];
    const knownIds = new Set(cats.map((c) => c.id));
    let totalDone = 0;
    const withTime = cats.filter((c) => getItemElapsedMs(closed, c.id, endClock) > 0 || (closed.answers?.[c.id]?.done || 0) > 0);
    for (const c of cats) {
      const elapsedMs = getItemElapsedMs(closed, c.id, endClock);
      const ans = closed.answers?.[c.id] || { done: 0, correct: 0, wrong: 0, unanswered: 0 };
      const done = ans.done || (ans.correct + ans.wrong);
      totalDone += done;
      const avgPerQuestionMs = done > 0 ? Math.round(elapsedMs / done) : undefined;
      if (c.trackAccuracy && done > 0) {
        hasAccuracyData = true;
        totalDoneForAcc += done;
        totalCorrectForAcc += ans.correct;
      }
      items.push({
        id: c.id,
        name: c.name,
        group: c.group,
        elapsedMs,
        share: totalElapsedMs > 0 ? elapsedMs / totalElapsedMs : 0,
        done,
        correct: ans.correct,
        wrong: ans.wrong,
        unanswered: ans.unanswered,
        trackAccuracy: c.trackAccuracy,
        avgPerQuestionMs,
      });
    }
    // Include time from categories deleted mid-session so item shares sum to total elapsed
    for (const seg of closed.segments) {
      if (!knownIds.has(seg.itemId)) {
        knownIds.add(seg.itemId);
        const ms = getItemElapsedMs(closed, seg.itemId, endClock);
        if (ms > 0) items.push({ id: seg.itemId, name: '已移除题型（历史用时）', elapsedMs: ms, share: totalElapsedMs > 0 ? ms / totalElapsedMs : 0 });
      }
    }
    const timedDones = items.filter((i) => (i.done || 0) > 0);
    const overallAvg = totalDone > 0 ? totalElapsedMs / totalDone : 0;
    for (const i of timedDones) {
      if ((i.avgPerQuestionMs || 0) > 95_000) {
        anomalies.push(`「${i.name}」平均单题用时 ${((i.avgPerQuestionMs || 0) / 1000).toFixed(1)}s，明显高于行测常规节奏（建议 ≤90s）`);
      } else if (overallAvg > 0 && (i.avgPerQuestionMs || 0) > overallAvg * 1.6) {
        anomalies.push(`「${i.name}」单题用时（${((i.avgPerQuestionMs || 0) / 1000).toFixed(0)}s）高于本次均值 60% 以上`);
      }
    }
    // Group share analysis
    const groupTargets: Record<string, number> = { 言语理解: 0.28, 判断推理: 0.3, 资料分析: 0.2, 数量关系: 0.12, 常识判断: 0.08 };
    for (const [g, target] of Object.entries(groupTargets)) {
      const gShare = items.filter((i) => i.group === g).reduce((acc, i) => acc + i.share, 0);
      if (gShare > 0 && Math.abs(gShare - target) > 0.15) {
        suggestions.push(`${g}用时占比 ${(gShare * 100).toFixed(0)}%，参考目标约 ${Math.round(target * 100)}%，${gShare > target ? '可适当压缩单题犹豫时间' : '本次投入偏少，留意是否放弃过多题目'}`);
      }
    }
    if (!hasAccuracyData) suggestions.push('本次未开启正确率记录（或未完成题量录入），报告仅基于真实计时与题量分析。');
    const avgSec = totalDone > 0 ? Math.round(totalElapsedMs / totalDone / 1000) : 0;
    const summary = `整场用时 ${Math.round(totalElapsedMs / 1000)} 秒，完成题目记录 ${totalDone} 道${avgSec ? `，整体平均 ${avgSec} 秒/题` : ''}，覆盖 ${withTime.length} 个题型。`;
    return {
      id: closed.id,
      mode: closed.mode,
      title: `${closed.title}${titleSuffix ? ` · ${titleSuffix}` : ''}`,
      startedAt: closed.startedAt,
      endedAt: endClock.wall,
      totalElapsedMs,
      targetDurationMs: closed.targetDurationMs,
      dateKey,
      items: items.filter((i) => i.elapsedMs > 0 || (i.done || 0) > 0),
      report: {
        summary,
        anomalies: anomalies.length ? anomalies : ['未发现明显单题超时异常（未录入题量或各题型节奏平稳）。'],
        suggestions: suggestions.length ? suggestions : ['各模块时间分配整体均衡，建议结合弱项保持专项限时训练。'],
        totalAccuracy: hasAccuracyData && totalDoneForAcc > 0 ? totalCorrectForAcc / totalDoneForAcc : null,
        hasAccuracyData,
      },
      isFavorite: false,
    };
  }

  if (state.mode === 'shenlun') {
    const qs = closed.questions || [];
    const knownIds = new Set(qs.map((q) => q.id));
    for (const q of qs) {
      const elapsedMs = getItemElapsedMs(closed, q.id, endClock);
      const suggestedMs = q.suggestedSeconds * 1000;
      items.push({
        id: q.id,
        name: q.name,
        elapsedMs,
        share: totalElapsedMs > 0 ? elapsedMs / totalElapsedMs : 0,
        suggestedSeconds: q.suggestedSeconds,
        score: q.score,
        diffFromSuggestedMs: elapsedMs - suggestedMs,
        overtime: elapsedMs > suggestedMs * 1.1,
      });
    }
    for (const seg of closed.segments) {
      if (!knownIds.has(seg.itemId)) {
        knownIds.add(seg.itemId);
        const ms = getItemElapsedMs(closed, seg.itemId, endClock);
        if (ms > 0) items.push({ id: seg.itemId, name: '已删除题目（历史用时）', elapsedMs: ms, share: totalElapsedMs > 0 ? ms / totalElapsedMs : 0 });
      }
    }
    for (const i of items) {
      if (i.overtime) anomalies.push(`「${i.name}」用时 ${Math.round(i.elapsedMs / 60000)} 分钟，超出建议用时（${Math.round((i.suggestedSeconds || 0) / 60)} 分钟）`);
    }
    const sameModeHistory = history.filter((h) => h.mode === 'shenlun' && h.id !== closed.id).slice(0, 10);
    let comparisonNote = '暂无足够历史申论训练记录用于对比（完成 2 次及以上后自动对比）。';
    if (sameModeHistory.length >= 1) {
      const avgTotal = sameModeHistory.reduce((a, h) => a + h.totalElapsedMs, 0) / sameModeHistory.length;
      const diff = totalElapsedMs - avgTotal;
      comparisonNote = `与近 ${sameModeHistory.length} 次申论训练平均整场用时（${(avgTotal / 60000).toFixed(0)} 分钟）相比，本次${diff >= 0 ? '多用' : '少用'} ${(Math.abs(diff) / 60000).toFixed(0)} 分钟。`;
    }
    const overtimeCount = items.filter((i) => i.overtime).length;
    if (overtimeCount > 0) suggestions.push(`建议优先压缩 ${items.filter((i) => i.overtime).map((i) => i.name).join('、')} 的构思时间，为大作文预留充足成文时间。`);
    else if (totalElapsedMs > 0) suggestions.push('各题用时均在建议范围内，注意作答后留出 3～5 分钟通读检查时间。');
    return {
      id: closed.id,
      mode: closed.mode,
      title: `${closed.title}${titleSuffix ? ` · ${titleSuffix}` : ''}`,
      startedAt: closed.startedAt,
      endedAt: endClock.wall,
      totalElapsedMs,
      targetDurationMs: closed.targetDurationMs,
      dateKey,
      items: items.filter((i) => i.elapsedMs > 0),
      visits: closed.segments.map((seg) => ({
        itemId: seg.itemId,
        itemName: qs.find((q) => q.id === seg.itemId)?.name || seg.itemId,
        enteredAt: seg.enteredAt,
        leftAt: seg.leftAt,
        durationMs: seg.leftAt !== null ? seg.durationMs : seg.durationMs,
      })),
      report: {
        summary: `整场用时 ${(totalElapsedMs / 60000).toFixed(1)} 分钟，共记录 ${closed.segments.length} 次题目作答片段。`,
        anomalies: anomalies.length ? anomalies : ['无超时题目，时间分配符合建议节奏。'],
        suggestions,
        hasAccuracyData: false,
        comparisonNote,
      },
      isFavorite: false,
    };
  }

  // Free mode
  const fts = closed.freeTasks || [];
  for (const t of fts) {
    const elapsedMs = getItemElapsedMs(closed, t.id, endClock);
    items.push({
      id: t.id,
      name: t.name,
      elapsedMs,
      share: totalElapsedMs > 0 ? elapsedMs / totalElapsedMs : 0,
      suggestedSeconds: t.targetSeconds,
      overtime: t.mode === 'countdown' && elapsedMs > t.targetSeconds * 1000,
    });
  }
  return {
    id: closed.id,
    mode: 'free',
    title: `${closed.title}${titleSuffix ? ` · ${titleSuffix}` : ''}`,
    startedAt: closed.startedAt,
    endedAt: endClock.wall,
    totalElapsedMs,
    targetDurationMs: closed.targetDurationMs,
    dateKey,
    items: items.filter((i) => i.elapsedMs > 0),
    freeTasks: fts.map((t) => ({
      id: t.id,
      name: t.name,
      mode: t.mode,
      elapsedMs: getItemElapsedMs(closed, t.id, endClock),
      targetSeconds: t.targetSeconds,
      status: t.status,
    })),
    report: {
      summary: `自由计时总用时 ${(totalElapsedMs / 60000).toFixed(1)} 分钟，完成 ${fts.filter((t) => t.status === 'done').length}/${fts.length} 个任务。`,
      anomalies: items.filter((i) => i.overtime).map((i) => `「${i.name}」已超过倒计时目标时长`),
      suggestions: ['可将高频任务保存为固定组合，便于每日一键开始。'],
      hasAccuracyData: false,
    },
    isFavorite: false,
  };
}
