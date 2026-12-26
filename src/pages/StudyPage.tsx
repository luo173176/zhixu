import { useLiveQuery } from 'dexie-react-hooks';
import { Timer, BookOpen, Newspaper, Lightbulb, BrainCircuit, Mic, Heart, AlertCircle, History, FileText, ChevronRight } from 'lucide-react';
import { db } from '../db/database';
import { useApp } from '../context/AppContext';
import { MODULE_NAMES, type ModuleId } from '../types';
import { localDateKey } from '../services/scheduler/capabilities';
import { Badge } from '../components/Shared';

const MODULE_META: Array<{ id: ModuleId; desc: string; icon: any }> = [
  { id: 'timer', desc: '行测整场+题型独立计时 · 申论逐题计时 · 自由计时', icon: Timer },
  { id: 'idiom', desc: '高频易混词对比、例句辨析与四选一快练', icon: BookOpen },
  { id: 'news', desc: '真实联网检索权威时政，核验时间与来源', icon: Newspaper },
  { id: 'fable', desc: '用原创短寓言读懂社科与公共治理概念', icon: Lightbulb },
  { id: 'logic', desc: '每日高质量逻辑题，独立自检与错题复盘', icon: BrainCircuit },
  { id: 'interview', desc: '文字拆解开口、拓展与表达，拒绝背模板', icon: Mic },
];

export default function StudyPage() {
  const { pushRoute } = useApp();
  const dateKey = localDateKey();
  const todayContents = useLiveQuery(async () => {
    const all = await db.dailyContents.toArray();
    return all.filter((c) => c.isCurrent && c.dateKey === dateKey);
  }, [dateKey]);
  const wrongCount = useLiveQuery(async () => db.wrongQuestions.filter((w) => !w.mastered).count(), []);
  const favCount = useLiveQuery(async () => db.favorites.count(), []);
  const reportsCount = useLiveQuery(async () => db.timerSessions.count(), []);
  const records = useLiveQuery(async () => {
    const all = await db.studyRecords.toArray();
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 12);
  }, []);

  return (
    <div className="px-4 pt-5 pb-28">
      <div className="mb-4">
        <h1 className="text-2xl font-serif-zh font-bold">学习</h1>
        <p className="text-xs text-secondary mt-1">六大模块独立业务逻辑，统一经由数据层、AI 与搜索调度中心协作</p>
      </div>

      {/* Quick study management */}
      <div className="grid grid-cols-2 gap-3 mb-5">
        <button className="surface-card p-3.5 text-left" onClick={() => pushRoute({ name: 'favorites' })}>
          <div className="flex items-center justify-between"><Heart size={17} className="text-cinnabar" /><span className="text-lg font-bold">{favCount || 0}</span></div>
          <div className="text-xs font-medium mt-2">我的收藏</div>
        </button>
        <button className="surface-card p-3.5 text-left" onClick={() => pushRoute({ name: 'wrong' })}>
          <div className="flex items-center justify-between"><AlertCircle size={17} className="text-accent" /><span className="text-lg font-bold">{wrongCount || 0}</span></div>
          <div className="text-xs font-medium mt-2">错题管理（未掌握）</div>
        </button>
        <button className="surface-card p-3.5 text-left" onClick={() => pushRoute({ name: 'reports' })}>
          <div className="flex items-center justify-between"><FileText size={17} className="text-accent" /><span className="text-lg font-bold">{reportsCount || 0}</span></div>
          <div className="text-xs font-medium mt-2">训练计时报告</div>
        </button>
        <button className="surface-card p-3.5 text-left" onClick={() => pushRoute({ name: 'history' })}>
          <div className="flex items-center justify-between"><History size={17} className="text-accent" /><span className="text-xs font-semibold">明细</span></div>
          <div className="text-xs font-medium mt-2">学习历史记录</div>
        </button>
      </div>

      {/* Module list */}
      <div className="space-y-3 mb-6">
        {MODULE_META.map((m) => {
          const Icon = m.icon;
          const hasToday = m.id === 'timer' ? true : (todayContents || []).some((c) => c.moduleId === m.id);
          return (
            <button
              key={m.id}
              data-testid={`study-module-${m.id}`}
              onClick={() => pushRoute({ name: 'module', moduleId: m.id })}
              className="surface-card w-full p-4 text-left flex items-center gap-3.5 hover:shadow-md transition"
            >
              <div className="p-3 rounded-2xl bg-accent-soft text-accent shrink-0"><Icon size={20} /></div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-base">{MODULE_NAMES[m.id]}</span>
                  <Badge tone={m.id === 'news' ? 'cinnabar' : hasToday ? 'accent' : 'soft'}>
                    {m.id === 'news' ? '强制联网' : m.id === 'timer' ? '纯本地' : hasToday ? '今日已缓存' : '按需生成'}
                  </Badge>
                </div>
                <p className="text-xs text-secondary mt-1">{m.desc}</p>
              </div>
              <ChevronRight size={18} className="text-muted shrink-0" />
            </button>
          );
        })}
      </div>

      {/* Recent study records */}
      <h2 className="font-semibold text-sm mb-2.5">最近学习动作</h2>
      <div className="surface-card p-4">
        {!records?.length ? (
          <p className="text-xs text-muted text-center py-2">还没有练习或计时记录，点上方任一模块开始今天的第一练。</p>
        ) : (
          <div className="space-y-2.5">
            {records.map((r) => (
              <div key={r.id} className="flex items-start justify-between gap-3 text-xs border-b border-line last:border-0 pb-2.5 last:pb-0">
                <div className="min-w-0">
                  <Badge tone="soft">{MODULE_NAMES[r.moduleId]}</Badge>
                  <p className="text-ink mt-1">{r.summary}</p>
                </div>
                <span className="text-[11px] text-muted shrink-0">{new Date(r.createdAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
