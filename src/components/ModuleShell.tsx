import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { RefreshCw, History, AlertTriangle, XCircle, Search } from 'lucide-react';
import { db } from '../db/database';
import { useApp } from '../context/AppContext';
import { PageHeader, Badge, FavoriteButton, LiveStatusPill, Modal } from '../components/Shared';
import { MODULE_NAMES, TASK_STATUS_LABELS, type DailyContentRecord, type ModuleId, type TaskRecord } from '../types';
import { localDateKey } from '../services/scheduler/capabilities';
import { toggleFavorite } from '../services/userData';
import { taskScheduler } from '../services/scheduler/taskScheduler';

export function TaskProgressBox({ task, onCancel }: { task: TaskRecord; onCancel?: () => void }) {
  const last = task.steps[task.steps.length - 1];
  return (
    <div className="surface-card p-4 mb-4 border-l-4" style={{ borderLeftColor: 'var(--accent)' }}>
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold text-sm flex items-center gap-2">
          <LiveStatusPill text={TASK_STATUS_LABELS[task.status]} />
          <span className="text-xs text-secondary">{MODULE_NAMES[task.moduleId]}</span>
        </div>
        {onCancel && (
          <button className="text-xs text-cinnabar btn-ghost px-2 py-1" onClick={onCancel}>
            取消任务
          </button>
        )}
      </div>
      <p className="text-xs text-ink mt-2">{last?.message}</p>
      {last?.detail && <p className="text-[11px] text-muted mt-1 break-words">{last.detail}</p>}
      <div className="mt-3 flex flex-wrap gap-1.5">
        {task.steps.slice(-6).map((s, idx) => (
          <span key={idx} className="text-[11px] px-2 py-0.5 rounded bg-soft text-secondary">
            {new Date(s.at).toLocaleTimeString('zh-CN', { hour12: false })} · {TASK_STATUS_LABELS[s.status]}
          </span>
        ))}
      </div>
    </div>
  );
}

export function historySummaryFor(moduleId: ModuleId, content: any): { title: string; sub: string } {
  switch (moduleId) {
    case 'idiom':
      return { title: (content?.words || []).join(' / ') || '成语辨析', sub: content?.coreDifference || '' };
    case 'fable':
      return { title: content?.concept || '概念寓言', sub: `${content?.field || ''} · ${content?.storyTitle || ''}` };
    case 'logic': {
      const stem = String(content?.stem || '');
      return { title: `${content?.type || '逻辑题'}：${stem.slice(0, 24)}${stem.length > 24 ? '…' : ''}`, sub: `难度 ${content?.difficulty || '—'} · ${content?.abilityTested || ''}` };
    }
    case 'interview':
      return { title: content?.topicTitle || '面试教学', sub: `${content?.interviewType || ''} · ${content?.question || ''}` };
    case 'news': {
      const items = content?.items || [];
      return { title: items[0]?.title ? `精选 ${items.length} 条 · ${items[0].title}` : '时政日报', sub: content?.overview || '' };
    }
    default:
      return { title: MODULE_NAMES[moduleId] || '内容', sub: '' };
  }
}

function fmtShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function HistoryPickerModal({
  open,
  moduleId,
  currentId,
  onClose,
  onPick,
}: {
  open: boolean;
  moduleId: ModuleId;
  currentId?: string;
  onClose: () => void;
  onPick: (id: string) => void;
}) {
  const [kw, setKw] = useState('');
  const [range, setRange] = useState<'all' | 'today' | 'week'>('all');
  const all = useLiveQuery(async () => {
    if (!open) return [];
    const rows = await db.dailyContents.where('moduleId').equals(moduleId).toArray();
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [open, moduleId]);

  const todayKey = localDateKey();
  const weekAgo = Date.now() - 7 * 86400 * 1000;
  const filtered = (all || []).filter((r) => {
    if (range === 'today' && r.dateKey !== todayKey) return false;
    if (range === 'week' && Date.parse(r.createdAt) < weekAgo) return false;
    const q = kw.trim().toLowerCase();
    if (!q) return true;
    const { title, sub } = historySummaryFor(moduleId, r.content);
    return title.toLowerCase().includes(q) || sub.toLowerCase().includes(q) || JSON.stringify(r.content).toLowerCase().includes(q);
  });
  const shown = filtered.slice(0, 60);

  return (
    <Modal open={open} title={`${MODULE_NAMES[moduleId]} · 历史内容`} onClose={onClose} wide>
      <div className="space-y-3">
        <div className="flex items-center gap-2 bg-soft rounded-xl px-3 py-2 border border-line">
          <Search size={15} className="text-muted shrink-0" />
          <input
            value={kw}
            onChange={(e) => setKw(e.target.value)}
            placeholder="输入关键词搜索：词语、概念、题目或主题…"
            aria-label="搜索历史内容"
            data-testid="history-search"
            className="flex-1 bg-transparent text-sm py-0.5"
          />
          {kw && (
            <button type="button" onClick={() => setKw('')} className="text-xs text-secondary px-1">清空</button>
          )}
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          {([['all', '全部'], ['today', '今天'], ['week', '近 7 天']] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setRange(id)}
              className={`px-3 py-1.5 rounded-xl font-medium ${range === id ? 'bg-accent' : 'bg-soft text-secondary'}`}
            >
              {label}
            </button>
          ))}
          <span className="ml-auto text-[11px] text-muted">{filtered.length} 条</span>
        </div>

        {!shown.length ? (
          <p className="text-center text-sm text-muted py-8">{kw ? '没有匹配关键词的历史内容' : '暂无历史内容，点击右上角刷新即可生成'}</p>
        ) : (
          <div className="space-y-2 max-h-[50dvh] overflow-y-auto pr-0.5" data-testid="history-list">
            {shown.map((r) => {
              const { title, sub } = historySummaryFor(moduleId, r.content);
              const current = r.id === currentId;
              return (
                <button
                  key={r.id}
                  type="button"
                  data-testid={`history-item-${r.id}`}
                  onClick={() => { onPick(r.id); onClose(); }}
                  className={`w-full text-left p-3 rounded-xl border transition ${current ? 'bg-accent-soft border-[var(--accent)]' : 'bg-soft border-line active:scale-[0.99]'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm text-ink truncate">{title}</span>
                    <span className="text-[11px] text-muted shrink-0 tabular-nums">{fmtShortTime(r.createdAt)}</span>
                  </div>
                  {sub && <p className="text-xs text-secondary mt-1 line-clamp-2 leading-relaxed">{sub}</p>}
                  {current && <span className="inline-block mt-1 text-[11px] text-accent font-medium">当前正在查看</span>}
                </button>
              );
            })}
          </div>
        )}
        {filtered.length > shown.length && (
          <p className="text-[11px] text-muted text-center">已显示前 {shown.length} 条，输入上方关键词可快速定位其余 {filtered.length - shown.length} 条</p>
        )}
      </div>
    </Modal>
  );
}

export function DailyModuleShell({
  moduleId,
  subtitle,
  record,
  isToday,
  activeTask,
  busy,
  failedTask,
  onRefresh,
  onGenerate,
  favoritePayload,
  favoriteTitle,
  favoriteSubtitle,
  viewTabs,
  activeView,
  onViewChange,
  historyCount = 0,
  isViewingHistory,
  onSelectHistory,
  onBackToLatest,
  prevHistoryId,
  nextHistoryId,
  onCancelTask,
  children,
}: {
  moduleId: ModuleId;
  subtitle: string;
  record?: DailyContentRecord;
  isToday?: boolean;
  activeTask?: TaskRecord;
  busy?: boolean;
  failedTask?: TaskRecord;
  onRefresh: () => void;
  onGenerate?: (opts?: { useSearch?: boolean; explicitSearchRequest?: boolean }) => void;
  favoritePayload?: any;
  favoriteTitle?: string;
  favoriteSubtitle?: string;
  viewTabs?: Array<{ id: string; label: string }>;
  activeView?: string;
  onViewChange?: (id: string) => void;
  historyCount?: number;
  isViewingHistory?: boolean;
  onSelectHistory?: (id: string) => void;
  onBackToLatest?: () => void;
  prevHistoryId?: string;
  nextHistoryId?: string;
  onCancelTask?: () => void;
  children: React.ReactNode;
}) {
  const { popRoute, toast } = useApp();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [showWarnings, setShowWarnings] = useState(false);

  const favId = record ? `${moduleId}:${record.id}` : '';
  const favRow = useLiveQuery(async () => (favId ? db.favorites.get(favId) : undefined), [favId]);
  const handleCancelTask = onCancelTask || (() => {
    taskScheduler.cancelModule(moduleId).then(() => toast('已取消当前任务'));
  });

  const handleFav = async () => {
    if (!record) return;
    const nowActive = await toggleFavorite(
      moduleId,
      record.id,
      favoriteTitle || `${MODULE_NAMES[moduleId]} · ${record.dateKey}`,
      favoriteSubtitle || record.dateKey,
      favoritePayload ?? record.content,
    );
    toast(nowActive ? '已加入收藏' : '已取消收藏');
  };

  const onPrimaryView = !viewTabs || activeView === viewTabs[0].id;

  return (
    <div className="pb-28">
      <PageHeader
        title={MODULE_NAMES[moduleId]}
        subtitle={subtitle}
        onBack={popRoute}
        right={
          <div className="flex items-center gap-1.5 shrink-0">
            {record && <FavoriteButton active={Boolean(favRow)} onClick={handleFav} />}
            <button
              onClick={onRefresh}
              disabled={busy}
              aria-label="刷新今日内容"
              className="icon-btn bg-surface border border-line"
              title="刷新并生成新内容（旧内容自动存入历史）"
            >
              <RefreshCw size={18} className={busy ? 'animate-spin' : ''} />
            </button>
          </div>
        }
      />

      <div className="px-4 pt-3">
        {/* Single clean toolbar row: time status on left, one unified history button on right */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-1.5 min-w-0 text-xs text-muted truncate">
            {record && (
              <>
                <Badge tone={isViewingHistory || !isToday ? 'gold' : 'accent'}>{isViewingHistory || !isToday ? '往期' : '今日'}</Badge>
                <span className="truncate">{record.dateKey} · 更新于 {new Date(record.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })}</span>
              </>
            )}
          </div>
          {onSelectHistory && (
            <button
              type="button"
              className="btn-ghost px-3 py-1.5 !min-h-[36px] text-xs flex items-center gap-1 shrink-0"
              data-testid="open-history-btn"
              onClick={() => setHistoryOpen(true)}
            >
              <History size={14} />历史{historyCount > 0 ? ` ${historyCount}` : ''}
            </button>
          )}
        </div>

        {viewTabs && onViewChange && (
          <div
            className={`grid gap-1.5 bg-soft p-1 rounded-2xl border border-line mb-3`}
            style={{ gridTemplateColumns: `repeat(${viewTabs.length}, minmax(0, 1fr))` }}
            role="tablist"
          >
            {viewTabs.map((t) => {
              const active = activeView === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => onViewChange(t.id)}
                  className={`py-2 rounded-xl text-xs font-semibold transition ${active ? 'bg-accent shadow-sm' : 'text-secondary'}`}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        )}

        {isViewingHistory && record && onPrimaryView && (
          <div className="mb-3 rounded-2xl bg-accent-soft px-3 py-2 flex items-center justify-between gap-2 text-xs" data-testid="history-view-banner">
            <span className="font-semibold text-accent shrink-0">正在看历史</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={!prevHistoryId}
                onClick={() => prevHistoryId && onSelectHistory?.(prevHistoryId)}
                className="px-2 py-1 rounded-lg bg-surface text-secondary font-medium disabled:opacity-40"
              >
                ‹ 上一篇
              </button>
              <button
                type="button"
                disabled={!nextHistoryId}
                onClick={() => nextHistoryId && onSelectHistory?.(nextHistoryId)}
                className="px-2 py-1 rounded-lg bg-surface text-secondary font-medium disabled:opacity-40"
              >
                下一篇 ›
              </button>
              <button
                type="button"
                data-testid="back-to-latest-btn"
                onClick={() => onBackToLatest ? onBackToLatest() : onSelectHistory?.('')}
                className="px-2.5 py-1 rounded-lg font-semibold text-accent"
              >
                回到最新
              </button>
            </div>
          </div>
        )}

        {activeTask && <TaskProgressBox task={activeTask} onCancel={handleCancelTask} />}

        {busy && !activeTask && (
          <div className="surface-card p-4 mb-4 text-xs text-accent bg-accent-soft">
            正在提交任务并连接统一调度中心…
          </div>
        )}

        {!activeTask && failedTask && (
          <div className="surface-card p-4 mb-4 bg-cinnabar-soft border-l-4" style={{ borderLeftColor: 'var(--cinnabar)' }}>
            <div className="flex items-start gap-2">
              <XCircle size={18} className="text-cinnabar shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm text-cinnabar">{record ? '最近一次刷新/生成失败（下方展示此前保存的内容）' : '最近一次任务执行失败'}</div>
                <p className="text-xs text-ink mt-1 break-words leading-relaxed">{failedTask.error || failedTask.steps.at(-1)?.detail}</p>
                <div className="mt-2 text-[11px] text-muted">共经历 {failedTask.steps.length} 个处理步骤，未使用虚假内容填充。</div>
              </div>
            </div>
          </div>
        )}

        {record?.partial && onPrimaryView && (
          <div className="surface-card p-3 mb-4 bg-gold-soft text-xs flex items-start gap-2">
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">本次为「部分完成」（存在部分核验限制或自检提示）</div>
              {record.warnings.length > 0 && <p className="mt-1 text-ink opacity-85">{record.warnings[0]}</p>}
            </div>
          </div>
        )}

        {record && record.warnings.length > 0 && onPrimaryView && (
          <div className="mb-4 text-xs">
            <button className="text-muted underline decoration-dotted" onClick={() => setShowWarnings(!showWarnings)}>
              {showWarnings ? '收起' : '查看'}本次质量与核验说明（{record.warnings.length}）
            </button>
            {showWarnings && (
              <ul className="mt-2 space-y-1 bg-soft rounded-xl p-3 text-secondary border border-line">
                {record.warnings.map((w, i) => (
                  <li key={i}>• {w}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {(!onPrimaryView || record) ? (
          children
        ) : !busy ? (
          <div className="surface-card p-8 text-center">
            <div className="text-base font-semibold">今日「{MODULE_NAMES[moduleId]}」尚未生成</div>
            <p className="text-xs text-secondary mt-2 leading-relaxed">
              {moduleId === 'news'
                ? '时政日报将真实联网检索权威新闻并核验来源，绝不凭模型记忆编造。每日内容自动生成后本地缓存。'
                : '点击生成后，将通过统一 AI 调度中心实时创作今日学习内容，并缓存到本地。'}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button className="btn-primary px-5 py-2.5 text-sm" onClick={onGenerate ? () => onGenerate() : onRefresh}>
                生成今日内容
              </button>
              {moduleId !== 'news' && onGenerate && (
                <button className="btn-accent-soft px-4 py-2.5 text-sm" onClick={() => onGenerate({ useSearch: true, explicitSearchRequest: true })}>
                  联网检索资料后生成
                </button>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {onSelectHistory && (
        <HistoryPickerModal
          open={historyOpen}
          moduleId={moduleId}
          currentId={record?.id}
          onClose={() => setHistoryOpen(false)}
          onPick={(id) => onSelectHistory(id)}
        />
      )}
    </div>
  );
}
