import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';
import { useApp } from '../context/AppContext';
import { localDateKey } from '../services/scheduler/capabilities';
import { MODULE_NAMES, type ModuleId } from '../types';
import { formatDuration } from './timer/TimerReports';

export default function StatsPage() {
  const { pushRoute } = useApp();
  const [daysRange, setDaysRange] = useState<7 | 14 | 30>(7);

  const timerSessions = useLiveQuery(async () => db.timerSessions.toArray(), []);
  const studyRecords = useLiveQuery(async () => db.studyRecords.toArray(), []);
  const wrongQuestions = useLiveQuery(async () => db.wrongQuestions.toArray(), []);
  const favorites = useLiveQuery(async () => db.favorites.toArray(), []);
  const dailyContents = useLiveQuery(async () => db.dailyContents.toArray(), []);

  const startDateStr = localDateKey(new Date(Date.now() - (daysRange - 1) * 86400000));
  const inRangeSessions = (timerSessions || []).filter((s) => s.dateKey >= startDateStr);
  const totalTrainMs = inRangeSessions.reduce((a, s) => a + s.totalElapsedMs, 0);
  const inRangeStudy = (studyRecords || []).filter((r) => localDateKey(new Date(r.createdAt)) >= startDateStr);

  // Last N days bar chart data (pure real data from timerSessions + studyRecords)
  const days = Array.from({ length: daysRange }, (_, i) => {
    const d = new Date(Date.now() - (daysRange - 1 - i) * 86400000);
    return localDateKey(d);
  });
  const dayStats = days.map((dk) => {
    const ms = (timerSessions || []).filter((s) => s.dateKey === dk).reduce((a, s) => a + s.totalElapsedMs, 0);
    const aiActions = (studyRecords || []).filter((r) => r.moduleId !== 'timer' && localDateKey(new Date(r.createdAt)) === dk).length;
    return { dk, label: dk.slice(5), minutes: Math.round(ms / 60000), aiActions };
  });
  const maxMin = Math.max(10, ...dayStats.map((d) => d.minutes));

  // Mode breakdown
  const byMode = [
    { key: 'xingce', label: '行测计时', color: 'var(--accent)' },
    { key: 'shenlun', label: '申论计时', color: 'var(--cinnabar)' },
    { key: 'free', label: '自由计时', color: 'var(--gold)' },
  ].map((m) => {
    const ms = inRangeSessions.filter((s) => s.mode === m.key).reduce((a, s) => a + s.totalElapsedMs, 0);
    return { ...m, ms };
  });
  const maxModeMs = Math.max(1, ...byMode.map((b) => b.ms));

  // Module activity distribution (from studyRecords + timer sessions)
  const moduleActivity = (['timer', 'idiom', 'news', 'fable', 'logic', 'interview'] as ModuleId[]).map((id) => {
    const count = id === 'timer'
      ? inRangeSessions.length
      : inRangeStudy.filter((r) => r.moduleId === id).length +
        new Set((dailyContents || []).filter((c) => c.moduleId === id && c.dateKey >= startDateStr).map((c) => c.dateKey)).size;
    return { id, label: MODULE_NAMES[id], count };
  });
  const maxAct = Math.max(1, ...moduleActivity.map((m) => m.count));

  return (
    <div className="px-4 pt-5 pb-28">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h1 className="text-2xl font-serif-zh font-bold">统计</h1>
          <p className="text-xs text-secondary mt-1">与训练计时共用同一数据库，绝不维护两套数据</p>
        </div>
        <div className="flex gap-1 bg-soft p-1 rounded-xl border border-line">
          {([7, 14, 30] as const).map((n) => (
            <button key={n} onClick={() => setDaysRange(n)} className={`px-2.5 py-1 rounded-lg text-xs ${daysRange === n ? 'bg-accent' : 'text-secondary'}`}>{n}天</button>
          ))}
        </div>
      </div>

      {/* Overview */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className="surface-card p-4">
          <div className="text-xs text-muted">近 {daysRange} 天训练时长</div>
          <div className="text-xl font-bold mt-1.5" data-testid="stats-total-train">{formatDuration(totalTrainMs)}</div>
          <div className="text-[11px] text-muted mt-1">共 {inRangeSessions.length} 场已结束训练</div>
        </div>
        <div className="surface-card p-4">
          <div className="text-xs text-muted">非计时学习动作</div>
          <div className="text-xl font-bold mt-1.5">{inRangeStudy.filter((r) => r.moduleId !== 'timer').length} 次</div>
          <div className="text-[11px] text-muted mt-1">答题、练习与复盘记录</div>
        </div>
      </div>

      {/* Daily bar chart */}
      <div className="surface-card p-4 mb-4">
        <div className="font-semibold text-sm mb-3">每日训练时长（分钟）</div>
        <div className="flex items-end justify-between gap-1 h-32 px-1">
          {dayStats.map((d, idx) => (
            <div key={d.dk} className="flex-1 flex flex-col items-center justify-end h-full" title={`${d.dk}: ${d.minutes} 分钟`}>
              {d.minutes > 0 && <span className="text-[11px] text-accent mb-0.5">{d.minutes}</span>}
              <div
                className="w-full max-w-[22px] rounded-t-md bg-accent transition-all"
                style={{ height: `${Math.max(3, (d.minutes / maxMin) * 90)}px`, opacity: d.minutes > 0 ? 1 : 0.25 }}
                data-testid={`stats-bar-${idx}`}
              />
            </div>
          ))}
        </div>
        <div className="flex justify-between text-[11px] text-muted mt-1.5 px-0.5">
          <span>{dayStats[0]?.label}</span>
          <span>{dayStats[dayStats.length - 1]?.label}</span>
        </div>
      </div>

      {/* Mode breakdown */}
      <div className="surface-card p-4 mb-4 space-y-3">
        <div className="font-semibold text-sm">训练模式时间分配</div>
        {byMode.map((b) => (
          <div key={b.key} className="text-xs">
            <div className="flex justify-between mb-1"><span>{b.label}</span><span className="font-medium">{formatDuration(b.ms)}</span></div>
            <div className="h-2 rounded-full bg-soft overflow-hidden"><div className="h-full rounded-full" style={{ width: `${(b.ms / maxModeMs) * 100}%`, backgroundColor: b.color }} /></div>
          </div>
        ))}
      </div>

      {/* Module activity */}
      <div className="surface-card p-4 mb-4 space-y-2.5">
        <div className="font-semibold text-sm">六大模块学习投入次数</div>
        {moduleActivity.map((m) => (
          <div key={m.id} className="flex items-center gap-3 text-xs">
            <span className="w-16 text-secondary shrink-0">{m.label}</span>
            <div className="flex-1 h-2 rounded-full bg-soft overflow-hidden">
              <div className="h-full bg-accent rounded-full" style={{ width: `${(m.count / maxAct) * 100}%` }} />
            </div>
            <span className="w-8 text-right font-semibold tabular-nums">{m.count}</span>
          </div>
        ))}
      </div>

      {/* Wrong / favorite summary */}
      <div className="grid grid-cols-3 gap-2.5 mb-4 text-center">
        <button className="surface-card p-3 text-xs" onClick={() => pushRoute({ name: 'reports' })}>
          <div className="text-lg font-bold">{timerSessions?.length || 0}</div>
          <div className="text-muted mt-0.5">累计报告</div>
        </button>
        <button className="surface-card p-3 text-xs" onClick={() => pushRoute({ name: 'wrong' })}>
          <div className="text-lg font-bold">{wrongQuestions?.filter((w) => !w.mastered).length || 0}</div>
          <div className="text-muted mt-0.5">待掌握错题</div>
        </button>
        <button className="surface-card p-3 text-xs" onClick={() => pushRoute({ name: 'favorites' })}>
          <div className="text-lg font-bold">{favorites?.length || 0}</div>
          <div className="text-muted mt-0.5">收藏内容</div>
        </button>
      </div>

      <p className="text-[11px] text-muted text-center">统计口径：训练时长与次数直接读取 timerSessions 表；学习动作读取 studyRecords；错题与收藏实时同步。样本为 0 时如实显示 0。</p>
    </div>
  );
}
