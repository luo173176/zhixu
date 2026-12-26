import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Timer, BookOpen, Newspaper, Lightbulb, BrainCircuit, Mic,
  RefreshCw, Heart, ArrowUp, ArrowDown, EyeOff, Eye, Moon, Sun, Sparkles,
} from 'lucide-react';
import { db } from '../db/database';
import { useApp } from '../context/AppContext';
import { MODULE_NAMES, type DailyContentRecord, type IdiomPairContent, type InterviewContent, type LogicQuestionContent, type ModuleId, type NewsReportContent, type FableContent } from '../types';
import { DEFAULT_MODULE_IDS } from '../services/seed';
import { localDateKey, MODULE_CAPABILITIES } from '../services/scheduler/capabilities';
import { taskScheduler } from '../services/scheduler/taskScheduler';
import { toggleFavorite } from '../services/userData';
import { timerController } from '../services/timer/timerController';
import { getTotalElapsedMs, nowClock } from '../services/timer/engine';
import { formatDuration, formatHMS } from './timer/TimerReports';
import { LiveStatusPill } from '../components/Shared';

const MODULE_ICONS: Record<ModuleId, any> = {
  timer: Timer,
  idiom: BookOpen,
  news: Newspaper,
  fable: Lightbulb,
  logic: BrainCircuit,
  interview: Mic,
};

const STYLE_CLASSES = ['sticker-s1', 'sticker-s2', 'sticker-s3', 'sticker-s4', 'sticker-s5', 'sticker-s6'];

export default function HomePage() {
  const { settings, updateSettings, pushRoute, resolvedTheme, toggleTheme, toast } = useApp();
  const [editMode, setEditMode] = useState(false);
  const [busyModules, setBusyModules] = useState<Set<ModuleId>>(new Set());
  const dateKey = localDateKey();

  const timerVer = useSyncExternalStore(timerController.subscribe, timerController.getVersion);
  void timerVer;

  // All persisted data from single unified sources
  const timerSessions = useLiveQuery(async () => db.timerSessions.where('dateKey').equals(dateKey).toArray(), [dateKey]);
  const todayContents = useLiveQuery(async () => {
    const all = await db.dailyContents.toArray();
    return all.filter((r) => r.isCurrent);
  }, []);
  const todayStudy = useLiveQuery(async () => {
    const all = await db.studyRecords.toArray();
    return all.filter((r) => localDateKey(new Date(r.createdAt)) === dateKey);
  }, [dateKey]);
  const activeTasks = useLiveQuery(async () => {
    const all = await db.tasks.toArray();
    return all.filter((t) => ['pending', 'searching', 'verifying', 'generating', 'reviewing'].includes(t.status));
  }, []);

  const order = useMemo(() => {
    const base = (settings.homeCardOrder || []).filter((id) => DEFAULT_MODULE_IDS.includes(id));
    for (const id of DEFAULT_MODULE_IDS) if (!base.includes(id)) base.push(id);
    return base;
  }, [settings.homeCardOrder]);
  const hidden = settings.homeCardHidden || [];
  const visibleOrder = order.filter((id) => !hidden.includes(id) || editMode);

  const todayMs = (timerSessions || []).reduce((s, r) => s + r.totalElapsedMs, 0);
  const todayCount = (timerSessions || []).length;
  const todayDoneModules = new Set([
    ...(todayContents || []).filter((c) => c.dateKey === dateKey).map((c) => c.moduleId),
    ...(todayStudy || []).map((s) => s.moduleId),
  ]).size;

  const contentByModule = (id: ModuleId) => {
    const all = (todayContents || []).filter((c) => c.moduleId === id).sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.version - a.version);
    const today = all.find((c) => c.dateKey === dateKey);
    return { rec: today || all[0], isToday: Boolean(today) };
  };

  const moveCard = async (id: ModuleId, dir: -1 | 1) => {
    const idx = order.indexOf(id);
    const ni = idx + dir;
    if (ni < 0 || ni >= order.length) return;
    const next = [...order];
    [next[idx], next[ni]] = [next[ni], next[idx]];
    await updateSettings({ homeCardOrder: next });
  };

  const hideCard = async (id: ModuleId) => {
    await updateSettings({ homeCardHidden: [...hidden, id] });
  };

  const restoreCard = async (id: ModuleId) => {
    await updateSettings({ homeCardHidden: hidden.filter((x) => x !== id) });
  };

  const refreshModule = async (id: ModuleId, e: React.MouseEvent) => {
    e.stopPropagation();
    if (busyModules.has(id)) return;
    setBusyModules((s) => new Set(s).add(id));
    toast(`正在更新「${MODULE_NAMES[id]}」…`);
    try {
      await taskScheduler.runDaily(id, { forceRefresh: true });
      toast(`「${MODULE_NAMES[id]}」已更新`);
    } catch (err: any) {
      toast(`「${MODULE_NAMES[id]}」更新失败：${String(err.message).slice(0, 80)}`);
    } finally {
      setBusyModules((s) => {
        const next = new Set(s);
        next.delete(id);
        return next;
      });
    }
  };

  const openModule = (id: ModuleId, autoMode?: 'xingce' | 'shenlun') => {
    if (editMode) return;
    pushRoute({ name: 'module', moduleId: id, autoStartMode: autoMode });
  };

  const quickStartTimer = async (mode: 'xingce' | 'shenlun', e: React.MouseEvent) => {
    e.stopPropagation();
    pushRoute({ name: 'module', moduleId: 'timer', autoStartMode: mode });
  };

  const activeTimer = timerController.getState();
  const liveTimerMs = activeTimer ? getTotalElapsedMs(activeTimer, nowClock()) : 0;

  return (
    <div className="px-4 pt-5 pb-28">
      {/* Brand header */}
      <header className="flex items-start justify-between gap-3 mb-5">
        <div>
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-3xl font-serif-zh font-bold tracking-wider">知序</h1>
            <span className="text-xs text-secondary font-serif-zh">知其理，明其序。</span>
          </div>
          <p className="text-xs text-muted mt-1.5">
            {new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' })} · 公考 AI 综合学习
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setEditMode(!editMode)} className={`px-3 py-1.5 rounded-full text-xs font-medium ${editMode ? 'bg-accent' : 'btn-ghost'}`} data-testid="home-edit-toggle">
            {editMode ? '完成' : '调整卡片'}
          </button>
          <button onClick={toggleTheme} aria-label="切换深浅色模式" className="icon-btn bg-surface border border-line" data-testid="theme-toggle">
            {resolvedTheme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>
      </header>

      {/* Daily learning progress strip */}
      <div className="surface-card p-4 mb-5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold flex items-center gap-1.5 text-ink"><Sparkles size={15} className="text-secondary" /> 今日学习进度</span>
          <span className="text-accent font-semibold">{todayDoneModules}/6 模块今日已学</span>
        </div>
        <div className="h-1.5 rounded-full bg-soft mt-2.5 overflow-hidden">
          <div className="h-full rounded-full bg-accent transition-all duration-500" style={{ width: `${Math.min(100, (todayDoneModules / 6) * 100)}%` }} data-testid="daily-progress-bar" />
        </div>
        <div className="grid grid-cols-3 gap-2 mt-3 text-center">
          <div className="bg-soft rounded-xl py-2">
            <div className="text-xs text-muted">今日训练时长</div>
            <div className="text-sm font-bold mt-0.5" data-testid="home-timer-minutes">{todayMs > 0 ? formatDuration(todayMs) : '0 分钟'}</div>
          </div>
          <div className="bg-soft rounded-xl py-2">
            <div className="text-xs text-muted">今日训练次数</div>
            <div className="text-sm font-bold mt-0.5">{todayCount} 次</div>
          </div>
          <div className="bg-soft rounded-xl py-2">
            <div className="text-xs text-muted">今日学习动作</div>
            <div className="text-sm font-bold mt-0.5">{todayStudy?.length || 0} 次</div>
          </div>
        </div>
      </div>

      {/* Sticker mosaic */}
      <div className={`sticker-grid ${editMode ? 'editing' : ''}`} data-testid="sticker-grid">
        {visibleOrder.map((id, idx) => {
          const pos = order.indexOf(id);
          const styleCls = STYLE_CLASSES[pos % STYLE_CLASSES.length];
          const Icon = MODULE_ICONS[id];
          const { rec, isToday } = contentByModule(id);
          const activeTask = (activeTasks || []).find((t) => t.moduleId === id);
          const isHiddenCard = hidden.includes(id);
          const isBusy = busyModules.has(id) || Boolean(activeTask);

          return (
            <article
              key={id}
              className={`sticker ${styleCls} ${isHiddenCard ? 'opacity-45 border-dashed' : ''}`}
              onClick={() => openModule(id)}
              data-testid={`sticker-${id}`}
              role="button"
              tabIndex={0}
              aria-label={MODULE_NAMES[id]}
              onKeyDown={(e) => { if (e.key === 'Enter') openModule(id); }}
            >
              <div className="flex items-start justify-between gap-1.5 mb-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="p-1.5 rounded-xl bg-soft text-ink shrink-0"><Icon size={16} strokeWidth={2.1} /></span>
                  <div className="min-w-0">
                    <h2 className="font-bold text-[15px] leading-tight whitespace-nowrap">{MODULE_NAMES[id]}</h2>
                    {id !== 'timer' && (
                      <div className="text-[11px] text-muted mt-0.5 whitespace-nowrap">
                        {rec ? (isToday ? '今日内容' : `最近 ${rec.dateKey.slice(5)}`) : '今日未生成'}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                  {editMode && (
                    <>
                      <button aria-label={`上移${MODULE_NAMES[id]}`} className="btn-ghost p-1 rounded-lg" onClick={() => moveCard(id, -1)}><ArrowUp size={13} /></button>
                      <button aria-label={`下移${MODULE_NAMES[id]}`} className="btn-ghost p-1 rounded-lg" onClick={() => moveCard(id, 1)}><ArrowDown size={13} /></button>
                      <button
                        aria-label={`隐藏${MODULE_NAMES[id]}`}
                        className="btn-ghost p-1 rounded-lg"
                        onClick={() => (isHiddenCard ? restoreCard(id) : hideCard(id))}
                      >
                        {isHiddenCard ? <Eye size={13} /> : <EyeOff size={13} />}
                      </button>
                    </>
                  )}
                </div>
              </div>
              {activeTask && (
                <div className="mb-2">
                  <LiveStatusPill text={`${activeTask.status === 'searching' ? '搜索中' : activeTask.status === 'verifying' ? '核验来源' : activeTask.status === 'generating' ? 'AI 生成中' : activeTask.status === 'reviewing' ? '质量审核' : '排队中'}`} />
                </div>
              )}

              <StickerBody
                id={id}
                rec={rec}
                isBusy={isBusy}
                todayMs={todayMs}
                todayCount={todayCount}
                activeTimer={activeTimer}
                liveTimerMs={liveTimerMs}
                logicStudyDone={id === 'logic' ? (todayStudy || []).filter((r) => r.moduleId === 'logic' && rec && r.refId === rec.id).map((r) => r.summary).join(' ') : ''}
                onQuickStart={quickStartTimer}
              />

              {!editMode && id !== 'timer' && MODULE_CAPABILITIES[id].ai && (
                <div className="sticker-footer text-xs" onClick={(e) => e.stopPropagation()}>
                  <button
                    aria-label={`刷新${MODULE_NAMES[id]}`}
                    className="inline-flex items-center gap-1.5 text-accent font-medium min-h-[40px] px-2 rounded-xl disabled:opacity-50"
                    disabled={isBusy}
                    onClick={(e) => refreshModule(id, e)}
                  >
                    <RefreshCw size={14} className={isBusy ? 'animate-spin' : ''} />
                    刷新
                  </button>
                  {rec && <StickerFav moduleId={id} record={rec} />}
                </div>
              )}
            </article>
          );
        })}
      </div>

      {editMode && hidden.length > 0 && (
        <div className="surface-card p-3.5 mt-4 text-xs">
          <div className="text-secondary mb-2">已隐藏的卡片（点击恢复）：</div>
          <div className="flex flex-wrap gap-2">
            {hidden.map((id) => (
              <button key={id} className="btn-accent-soft px-3 py-1.5" onClick={() => restoreCard(id)}>+ {MODULE_NAMES[id]}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function StickerFav({ moduleId, record }: { moduleId: ModuleId; record: DailyContentRecord }) {
  const { toast } = useApp();
  const fav = useLiveQuery(async () => db.favorites.get(`${moduleId}:${record.id}`), [moduleId, record.id]);
  return (
    <button
      aria-label={`收藏${MODULE_NAMES[moduleId]}卡片`}
      className={`inline-flex items-center gap-1 min-h-[40px] px-2.5 rounded-xl text-xs font-medium ${fav ? 'text-cinnabar bg-cinnabar-soft' : 'text-secondary bg-soft'}`}
      onClick={async () => {
        const nowFav = await toggleFavorite(moduleId, record.id, `${MODULE_NAMES[moduleId]} · ${record.dateKey}`, record.dateKey, record.content);
        toast(nowFav ? '已收藏今日卡片内容' : '已取消收藏');
      }}
    >
      <Heart size={14} fill={fav ? 'currentColor' : 'none'} />
      {fav ? '已收藏' : '收藏'}
    </button>
  );
}

function EmptySticker({ hint }: { hint: string; actionLabel?: string }) {
  return (
    <div className="flex-1 flex flex-col justify-between mt-1 pb-1">
      <p className="text-xs text-muted leading-relaxed">{hint}</p>
    </div>
  );
}

function StickerBody({
  id,
  rec,
  isBusy,
  todayMs,
  todayCount,
  activeTimer,
  liveTimerMs,
  logicStudyDone,
  onQuickStart,
}: {
  id: ModuleId;
  rec?: DailyContentRecord;
  isBusy: boolean;
  todayMs: number;
  todayCount: number;
  activeTimer: any;
  liveTimerMs: number;
  logicStudyDone?: string;
  onQuickStart: (mode: 'xingce' | 'shenlun', e: React.MouseEvent) => void;
}) {
  if (id === 'timer') {
    return (
      <div className="flex-1 flex flex-col justify-between">
        <div className="text-xs text-secondary leading-relaxed">
          {activeTimer ? (
            <span className="font-semibold text-accent">● 有{activeTimer.status === 'running' ? '正在计时' : '已暂停待继续'}的训练：{formatHMS(liveTimerMs)}</span>
          ) : (
            <>今日已专注 <strong className="text-ink text-lg tabular-nums">{Math.round(todayMs / 60000)}</strong> 分钟，完成 <strong className="text-ink text-lg tabular-nums">{todayCount}</strong> 场训练。</>
          )}
          <p className="text-[11px] text-muted mt-1">行测题型独立计时 / 申论逐题独立计时 / 自由计时</p>
        </div>
        <div className="flex flex-col gap-2 mt-3" onClick={(e) => e.stopPropagation()}>
          <button className="btn-primary w-full !min-h-[40px] py-1.5 text-xs" data-testid="quick-start-xingce" onClick={(e) => onQuickStart('xingce', e)}>开始行测</button>
          <button className="btn-accent-soft w-full !min-h-[40px] py-1.5 text-xs" data-testid="quick-start-shenlun" onClick={(e) => onQuickStart('shenlun', e)}>开始申论</button>
        </div>
      </div>
    );
  }

  if (isBusy) {
    return <p className="text-xs text-secondary mt-2">统一任务中心正在处理今日内容，完成后自动更新贴纸…</p>;
  }

  if (!rec) {
    return <EmptySticker hint="今日内容尚未生成，进入后可一键调用 AI 生成并缓存。" actionLabel="去生成" />;
  }

  if (id === 'idiom') {
    const c = rec.content as IdiomPairContent;
    return (
      <div className="flex-1 flex flex-col justify-between">
        <div>
          <div className="font-serif-zh font-bold text-base leading-snug">{c.words.slice(0, 2).join(' · ')}</div>
          <p className="text-[11px] text-secondary mt-1.5 leading-relaxed line-clamp-2" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{c.coreDifference}</p>
        </div>
        <div className="text-[11px] text-accent bg-accent-soft rounded-lg px-2 py-1 mt-2 truncate pr-14">快练：{c.quiz.stem.slice(0, 22)}…</div>
      </div>
    );
  }

  if (id === 'news') {
    const c = rec.content as NewsReportContent;
    return (
      <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <div className="text-[11px] text-accent font-semibold mb-1">今日精选 {c.items.length} 条</div>
          {c.items.slice(0, 2).map((n, i) => (
            <p key={i} className={`text-xs font-medium leading-snug ${i === 0 ? 'text-ink text-sm font-bold' : 'text-secondary mt-1.5'}`} style={{ display: '-webkit-box', WebkitLineClamp: i === 0 ? 2 : 1, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              {i === 0 ? n.title : `· ${n.title}`}
            </p>
          ))}
        </div>
        <div className="text-[11px] text-muted self-end flex flex-wrap gap-x-3">
          <span>最近更新：{new Date(rec.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
          <span>真实来源 {rec.sourceRefs.length} 个</span>
        </div>
      </div>
    );
  }

  if (id === 'fable') {
    const c = rec.content as FableContent;
    return (
      <div className="flex-1 flex flex-col justify-between">
        <div>
          <div className="text-xs text-accent font-medium">{c.storyTitle}</div>
          <div className="font-bold text-base mt-0.5">{c.concept}</div>
          <p className="text-xs text-secondary mt-1 leading-relaxed" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{c.explanation.slice(0, 56)}…</p>
        </div>
        <span className="text-[11px] text-muted mt-2">读寓言 · 懂概念 →</span>
      </div>
    );
  }

  if (id === 'logic') {
    const c = rec.content as LogicQuestionContent;
    return (
      <div className="flex-1 flex flex-col justify-between">
        <div>
          <div className="flex gap-1.5 text-[11px] text-accent mb-1"><span>{c.type}</span>·<span>{c.difficulty}</span></div>
          <p className="text-xs font-medium leading-relaxed text-ink" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{c.stem}</p>
        </div>
        <span className={`text-[11px] mt-2 font-medium ${logicStudyDone ? 'text-accent' : 'text-muted'}`}>
          {logicStudyDone ? `完成状态：${logicStudyDone.includes('答对') ? '已作答（答对）' : '已作答（答错，待复习）'} · 查看解析 →` : '完成状态：未作答 · 去挑战 →'}
        </span>
      </div>
    );
  }

  const c = rec.content as InterviewContent;
  return (
    <div className="flex items-center justify-between gap-4 flex-wrap">
      <div className="flex-1 min-w-[200px]">
        <div className="text-xs font-bold text-ink">主题：{c.topicTitle} <span className="text-[11px] font-normal text-muted">（{c.interviewType}）</span></div>
        <p className="text-xs text-secondary mt-1 leading-relaxed" style={{ display: '-webkit-box', WebkitLineClamp: 1, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{c.questionAnalysis}</p>
      </div>
      <div className="text-[11px] text-accent bg-accent-soft rounded-xl px-3 py-2">技巧：{c.skillTip.slice(0, 24)}</div>
    </div>
  );
}
