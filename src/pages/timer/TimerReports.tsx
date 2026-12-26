import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Star, Trash2, ChevronRight } from 'lucide-react';
import { db } from '../../db/database';
import type { TimerSessionRecord } from '../../types';
import { Badge, confirmDialog } from '../../components/Shared';

export function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${h}小时${String(m).padStart(2, '0')}分${String(s).padStart(2, '0')}秒`;
  return `${String(m).padStart(2, '0')}分${String(s).padStart(2, '0')}秒`;
}

export function formatHMS(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function TimerReportsList({ compact = false, onOpen }: { compact?: boolean; onOpen?: (id: string) => void }) {
  const [dateFilter, setDateFilter] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | 'xingce' | 'shenlun' | 'free'>('all');
  const sessions = useLiveQuery(
    async () => {
      const all = await db.timerSessions.orderBy('startedAt').reverse().toArray();
      return all
        .filter((s) => (dateFilter ? s.dateKey === dateFilter : true))
        .filter((s) => (modeFilter !== 'all' ? s.mode === modeFilter : true));
    },
    [dateFilter, modeFilter],
  );

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input
          type="date"
          aria-label="按日期查询训练报告"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="px-2.5 py-1.5 text-xs"
        />
        {dateFilter && (
          <button className="text-xs text-accent underline" onClick={() => setDateFilter('')}>
            清除日期
          </button>
        )}
        <div className="flex gap-1 ml-auto">
          {([['all', '全部'], ['xingce', '行测'], ['shenlun', '申论'], ['free', '自由']] as const).map(([v, l]) => (
            <button
              key={v}
              onClick={() => setModeFilter(v)}
              className={`px-2.5 py-1 rounded-full text-xs ${modeFilter === v ? 'bg-accent' : 'btn-ghost'}`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>

      {!sessions?.length ? (
        <div className="surface-card p-6 text-center text-xs text-muted">
          {dateFilter ? '该日期暂无训练记录' : '还没有已结束的训练记录。完成一次行测、申论或自由计时并点击“结束”后，报告将自动保存在这里。'}
        </div>
      ) : (
        <div className="space-y-2.5">
          {sessions.slice(0, compact ? 5 : 100).map((s) => (
            <div key={s.id} className="surface-card p-4 flex items-center gap-3 cursor-pointer" onClick={() => onOpen?.(s.id)}>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm">{s.title}</span>
                  <Badge tone={s.mode === 'xingce' ? 'accent' : s.mode === 'shenlun' ? 'cinnabar' : 'soft'}>
                    {s.mode === 'xingce' ? '行测' : s.mode === 'shenlun' ? '申论' : '自由'}
                  </Badge>
                </div>
                <p className="text-xs text-secondary mt-1 truncate">{s.report.summary}</p>
                <p className="text-[11px] text-muted mt-1">
                  {new Date(s.startedAt).toLocaleString('zh-CN', { hour12: false })} · 总用时 {formatHMS(s.totalElapsedMs)}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                <button
                  aria-label="收藏报告"
                  className="p-1.5 rounded-full btn-ghost"
                  onClick={async () => {
                    await db.timerSessions.update(s.id, { isFavorite: !s.isFavorite });
                  }}
                >
                  <Star size={15} fill={s.isFavorite ? 'currentColor' : 'none'} className={s.isFavorite ? 'text-gold' : ''} style={s.isFavorite ? { color: 'var(--gold)' } : {}} />
                </button>
                <button
                  aria-label="删除训练记录"
                  className="p-1.5 rounded-full btn-ghost"
                  onClick={async () => {
                    if (await confirmDialog({ title: '删除训练记录？', message: '确定删除这条训练记录吗？关联的学习记录也会同步移除，此操作不可撤销。', confirmText: '删除', destructive: true })) {
                      await db.transaction('rw', db.timerSessions, db.studyRecords, async () => {
                        await db.timerSessions.delete(s.id);
                        await db.studyRecords.filter((r) => r.refId === s.id).delete();
                      });
                    }
                  }}
                >
                  <Trash2 size={15} className="text-cinnabar" />
                </button>
              </div>
              <ChevronRight size={16} className="text-muted shrink-0" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function TimerReportDetail({ session }: { session: TimerSessionRecord }) {
  const [showVisits, setShowVisits] = useState(false);
  return (
    <div className="space-y-4">
      <div className="surface-card p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold">{session.title}</h2>
            <p className="text-xs text-muted mt-1">{new Date(session.startedAt).toLocaleString('zh-CN', { hour12: false })}</p>
          </div>
          <Badge tone="accent">共用统计数据源</Badge>
        </div>
        <div className="grid grid-cols-2 gap-3 mt-4">
          <div className="rounded-2xl bg-soft p-3">
            <div className="text-xs text-muted">整场用时</div>
            <div className="text-2xl font-bold tabular-nums mt-1">{formatHMS(session.totalElapsedMs)}</div>
          </div>
          <div className="rounded-2xl bg-soft p-3">
            <div className="text-xs text-muted">设定考试时长</div>
            <div className="text-2xl font-bold tabular-nums mt-1">{session.targetDurationMs ? formatHMS(session.targetDurationMs) : '不限时'}</div>
          </div>
        </div>
        <p className="text-xs text-secondary mt-3">{session.report.summary}</p>
        {session.report.hasAccuracyData && session.report.totalAccuracy !== null && (
          <p className="text-xs mt-2 font-medium text-accent">已记录题量综合正确率：{(session.report.totalAccuracy! * 100).toFixed(1)}%</p>
        )}
      </div>

      <div className="surface-card p-5">
        <h3 className="font-semibold text-sm mb-3">{session.mode === 'xingce' ? '各题型用时与占比' : session.mode === 'shenlun' ? '各题建议与实际用时对比' : '自由任务用时明细'}</h3>
        <div className="space-y-3">
          {session.items.map((it) => (
            <div key={it.id} className="border-b border-line last:border-0 pb-3 last:pb-0">
              <div className="flex items-center justify-between text-xs gap-2">
                <span className="font-medium text-ink">
                  {it.group ? `${it.group} · ` : ''}{it.name}
                </span>
                <span className="tabular-nums font-semibold">{(it.elapsedMs / 60000).toFixed(1)} 分钟 · {(it.share * 100).toFixed(1)}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-soft mt-1.5 overflow-hidden">
                <div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, it.share * 100)}%` }} />
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted mt-1.5">
                {it.done !== undefined && it.done > 0 && (
                  <>
                    <span>完成 {it.done} 题</span>
                    {it.avgPerQuestionMs !== undefined && <span>平均 {(it.avgPerQuestionMs / 1000).toFixed(1)}s/题</span>}
                    {it.trackAccuracy && it.correct !== undefined && <span>正确 {it.correct} / 错 {it.wrong} / 未答 {it.unanswered}</span>}
                  </>
                )}
                {it.suggestedSeconds !== undefined && (
                  <>
                    <span>建议 {(it.suggestedSeconds / 60).toFixed(0)} 分钟</span>
                    {it.diffFromSuggestedMs !== undefined && (
                      <span className={it.diffFromSuggestedMs > 0 ? 'text-cinnabar' : ''}>
                        差值 {it.diffFromSuggestedMs > 0 ? '+' : ''}{(it.diffFromSuggestedMs / 60000).toFixed(1)} 分钟
                      </span>
                    )}
                    {it.overtime && <span className="text-cinnabar font-semibold">超时</span>}
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="surface-card p-5 space-y-3 text-xs">
        <div>
          <h4 className="font-semibold text-cinnabar mb-1">用时异常分析</h4>
          <ul className="space-y-1 text-secondary">
            {session.report.anomalies.map((a, i) => <li key={i}>• {a}</li>)}
          </ul>
        </div>
        <div>
          <h4 className="font-semibold text-accent mb-1">时间分配建议</h4>
          <ul className="space-y-1 text-secondary">
            {session.report.suggestions.map((s, i) => <li key={i}>• {s}</li>)}
          </ul>
        </div>
        {session.report.comparisonNote && <p className="text-secondary pt-2 border-t border-line">{session.report.comparisonNote}</p>}
      </div>

      {session.visits && session.visits.length > 0 && (
        <div className="surface-card p-4">
          <button className="text-xs font-semibold text-accent flex items-center gap-1" onClick={() => setShowVisits(!showVisits)}>
            {showVisits ? '收起' : '展开'}每次进入与离开时间记录（共 {session.visits.length} 段）
          </button>
          {showVisits && (
            <div className="mt-3 space-y-1.5 text-[11px] text-secondary">
              {session.visits.map((v, i) => (
                <div key={i} className="flex flex-wrap justify-between gap-1 bg-soft rounded-lg px-2.5 py-1.5">
                  <span>{v.itemName} · 第 {session.visits!.slice(0, i + 1).filter((x) => x.itemId === v.itemId).length} 次</span>
                  <span className="tabular-nums">
                    {new Date(v.enteredAt).toLocaleTimeString('zh-CN', { hour12: false })} ~ {v.leftAt ? new Date(v.leftAt).toLocaleTimeString('zh-CN', { hour12: false }) : '未结束'} · {(v.durationMs / 60000).toFixed(1)}分
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
