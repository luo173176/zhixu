import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { RefreshCw, History, AlertTriangle, ChevronDown, ChevronUp, XCircle } from 'lucide-react';
import { db } from '../db/database';
import { useApp } from '../context/AppContext';
import { PageHeader, Badge, FavoriteButton, LiveStatusPill } from '../components/Shared';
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
  extraHeaderActions,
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
  extraHeaderActions?: React.ReactNode;
  onCancelTask?: () => void;
  children: React.ReactNode;
}) {
  const { popRoute, toast } = useApp();
  const [showHistory, setShowHistory] = useState(false);
  const [showWarnings, setShowWarnings] = useState(true);
  const dateKey = localDateKey();

  const favId = record ? `${moduleId}:${record.id}` : '';
  const favRow = useLiveQuery(async () => (favId ? db.favorites.get(favId) : undefined), [favId]);
  const versions = useLiveQuery(async () => {
    if (!showHistory) return [];
    return (await db.dailyContents.where('moduleId').equals(moduleId).toArray()).sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.version - a.version);
  }, [showHistory, moduleId, dateKey, record?.id]);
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

  return (
    <div className="pb-28">
      <PageHeader
        title={MODULE_NAMES[moduleId]}
        subtitle={subtitle}
        onBack={popRoute}
        right={
          <div className="flex items-center gap-1.5">
            {record && <FavoriteButton active={Boolean(favRow)} onClick={handleFav} />}
            <button
              onClick={onRefresh}
              disabled={busy}
              aria-label="刷新每日内容"
              className="btn-ghost p-2 rounded-full"
              title="主动刷新今日内容（保留历史版本）"
            >
              <RefreshCw size={17} className={busy ? 'animate-spin' : ''} />
            </button>
          </div>
        }
      />

      <div className="px-4 pt-4">
        {/* Metadata strip */}
        <div className="flex flex-wrap items-center gap-2 mb-3 text-xs">
          {record && (
            <Badge tone={isToday ? 'accent' : 'gold'}>
              {isToday ? '今日缓存' : `历史日期 ${record.dateKey}`} · 第 {record.version} 版 · 更新于{' '}
              {new Date(record.updatedAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
            </Badge>
          )}
          <button className="btn-ghost px-2.5 py-1 text-xs flex items-center gap-1" onClick={() => setShowHistory(!showHistory)}>
            <History size={13} /> 历史版本 {showHistory ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
          {extraHeaderActions}
        </div>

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

        {record?.partial && (
          <div className="surface-card p-3 mb-4 bg-gold-soft text-xs flex items-start gap-2">
            <AlertTriangle size={16} className="shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">本次为「部分完成」（存在部分核验限制或自检提示）</div>
              {record.warnings.length > 0 && <p className="mt-1 text-ink opacity-85">{record.warnings[0]}</p>}
            </div>
          </div>
        )}

        {record && record.warnings.length > 0 && (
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

        {showHistory && (
          <div className="surface-card p-4 mb-4">
            <div className="font-semibold text-sm mb-2">历史生成版本（刷新不会覆盖旧版本）</div>
            {!versions?.length ? (
              <p className="text-xs text-muted">暂无历史版本</p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {versions.map((v) => (
                  <VersionRow key={v.id} v={v} currentId={record?.id} currentDateKey={record?.dateKey} />
                ))}
              </div>
            )}
          </div>
        )}

        {record ? (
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
    </div>
  );
}

function VersionRow({ v, currentId, currentDateKey }: { v: DailyContentRecord; currentId?: string; currentDateKey?: string }) {
  const isDisplayed = currentId === v.id;
  const sameDayAsDisplayed = currentDateKey === v.dateKey;
  return (
    <div className="flex items-center justify-between gap-2 text-xs border-b border-line pb-2">
      <div>
        <span className="font-medium">{v.dateKey} · 第 {v.version} 版</span>
        {isDisplayed && <span className="ml-2 text-accent">（当前展示）</span>}
        {v.isCurrent && !isDisplayed && <span className="ml-2 text-muted">（该日期默认版）</span>}
        <div className="text-[11px] text-muted">{new Date(v.createdAt).toLocaleString('zh-CN', { hour12: false })}</div>
      </div>
      {!isDisplayed && sameDayAsDisplayed && (
        <button
          className="btn-ghost px-2 py-1 text-[11px]"
          onClick={async () => {
            // Switch display version within the same day WITHOUT touching updatedAt (keep cache TTL intact)
            await db.transaction('rw', db.dailyContents, async () => {
              await db.dailyContents.where('[moduleId+dateKey]').equals([v.moduleId, v.dateKey]).modify({ isCurrent: false });
              await db.dailyContents.update(v.id, { isCurrent: true });
            });
          }}
        >
          设为展示版本
        </button>
      )}
    </div>
  );
}
