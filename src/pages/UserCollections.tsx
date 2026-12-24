import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Trash2 } from 'lucide-react';
import { db } from '../db/database';
import { PageHeader, Badge, Modal } from '../components/Shared';
import { useApp } from '../context/AppContext';
import { MODULE_NAMES, type ModuleId } from '../types';
import { toggleWrongMastered, deleteWrongQuestion } from '../services/userData';
import { TimerReportDetail, TimerReportsList } from './timer/TimerReports';

export function ReportsPage() {
  const { popRoute } = useApp();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const rec = useLiveQuery(async () => (selectedId ? db.timerSessions.get(selectedId) : undefined), [selectedId]);
  return (
    <div className="pb-28">
      <PageHeader title="训练计时报告" subtitle="与统计页共用 timerSessions 数据源" onBack={popRoute} />
      <div className="px-4 pt-3">
        <TimerReportsList onOpen={setSelectedId} />
      </div>
      <Modal open={Boolean(rec)} title="训练报告详情" onClose={() => setSelectedId(null)} wide>
        {rec && <TimerReportDetail session={rec} />}
      </Modal>
    </div>
  );
}

export function ReportDetailPage({ id }: { id: string }) {
  const { popRoute } = useApp();
  const rec = useLiveQuery(async () => db.timerSessions.get(id), [id]);
  return (
    <div className="pb-28">
      <PageHeader title="训练报告详情" onBack={popRoute} />
      <div className="px-4 pt-3">{rec ? <TimerReportDetail session={rec} /> : <p className="text-xs text-muted">记录不存在或已删除</p>}</div>
    </div>
  );
}

export function FavoritesPage() {
  const { popRoute, toast } = useApp();
  const favs = useLiveQuery(async () => {
    const all = await db.favorites.toArray();
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, []);
  return (
    <div className="pb-28">
      <PageHeader title="收藏管理" subtitle="各模块卡片与每日内容收藏" onBack={popRoute} />
      <div className="px-4 pt-3 space-y-3">
        {!favs?.length ? (
          <div className="surface-card p-8 text-center text-xs text-muted">还没有收藏内容。在首页贴纸或各模块右上角点击爱心即可收藏。</div>
        ) : (
          favs.map((f) => (
            <div key={f.id} className="surface-card p-4 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <Badge tone="soft">{MODULE_NAMES[f.moduleId]}</Badge>
                  <div className="font-semibold text-sm mt-2">{f.title}</div>
                  <p className="text-muted mt-1">{f.subtitle} · {new Date(f.createdAt).toLocaleDateString('zh-CN')}</p>
                </div>
                <button
                  className="btn-ghost p-2 rounded-full"
                  aria-label="删除收藏"
                  onClick={async () => {
                    await db.favorites.delete(f.id);
                    toast('已取消收藏');
                  }}
                >
                  <Trash2 size={14} className="text-cinnabar" />
                </button>
              </div>
              <div className="mt-3 bg-soft rounded-xl p-3 text-secondary whitespace-pre-wrap leading-relaxed max-h-44 overflow-y-auto">
                {typeof f.payload === 'string' ? f.payload : JSON.stringify(f.payload, null, 2).slice(0, 1200)}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function WrongQuestionsPage() {
  const { popRoute } = useApp();
  const wrongs = useLiveQuery(async () => {
    const all = await db.wrongQuestions.toArray();
    return all.sort((a, b) => b.lastWrongAt.localeCompare(a.lastWrongAt));
  }, []);
  return (
    <div className="pb-28">
      <PageHeader title="错题管理" subtitle="答题错误自动收录 · 支持掌握标记与删除" onBack={popRoute} />
      <div className="px-4 pt-3 space-y-3">
        {!wrongs?.length ? (
          <div className="surface-card p-8 text-center text-xs text-muted">暂无错题。完成成语辨析或逻辑训练并提交答案后，答错的题会自动出现在这里。</div>
        ) : (
          wrongs.map((w) => (
            <div key={w.id} className={`surface-card p-4 text-xs space-y-2 ${w.mastered ? 'opacity-60' : ''}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2"><Badge>{MODULE_NAMES[w.moduleId]}</Badge><span className="font-semibold">{w.title}</span></div>
                <Badge tone={w.mastered ? 'accent' : 'cinnabar'}>{w.mastered ? '已掌握' : `错 ${w.wrongCount} 次`}</Badge>
              </div>
              <p className="text-ink leading-relaxed">{w.question}</p>
              <p className="text-cinnabar">你的答案：{w.userAnswer} <span className="text-muted mx-1">|</span> <span className="text-accent">正确答案：{correctLabel(w)}</span></p>
              <p className="bg-soft rounded-xl p-2.5 text-secondary leading-relaxed">{w.analysis}</p>
              <div className="flex justify-end gap-2 pt-1">
                <button className="btn-ghost px-3 py-1" onClick={() => toggleWrongMastered(w.id, !w.mastered)}>{w.mastered ? '恢复未掌握' : '标记已掌握'}</button>
                <button className="btn-ghost px-3 py-1 text-cinnabar" onClick={() => deleteWrongQuestion(w.id)}>删除</button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function correctLabel(w: any): string {
  const opts = Array.isArray(w.payload?.options) ? w.payload.options : [];
  const hit = opts.find((o: any) => o.key === w.correctAnswer);
  return hit ? `${w.correctAnswer}. ${hit.text}` : w.correctAnswer;
}

export function StudyHistoryPage() {
  const { popRoute } = useApp();
  const [filterModule, setFilterModule] = useState<string>('all');
  const records = useLiveQuery(async () => {
    const all = await db.studyRecords.toArray();
    return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 200);
  }, []);
  const filtered = (records || []).filter((r) => (filterModule === 'all' ? true : r.moduleId === filterModule));

  return (
    <div className="pb-28">
      <PageHeader title="学习历史记录" subtitle="每一次答题、复盘与训练的持久化轨迹" onBack={popRoute} />
      <div className="px-4 pt-3">
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar mb-3">
          {['all', 'timer', 'idiom', 'news', 'fable', 'logic', 'interview'].map((m) => (
            <button key={m} onClick={() => setFilterModule(m)} className={`px-3 py-1 rounded-full text-xs shrink-0 ${filterModule === m ? 'bg-accent' : 'btn-ghost'}`}>
              {m === 'all' ? '全部' : MODULE_NAMES[m as ModuleId]}
            </button>
          ))}
        </div>
        {!filtered.length ? (
          <div className="surface-card p-8 text-center text-xs text-muted">暂无该模块的学习记录</div>
        ) : (
          <div className="space-y-2">
            {filtered.map((r) => (
              <div key={r.id} className="surface-card p-3.5 text-xs">
                <div className="flex justify-between items-center">
                  <Badge tone="soft">{MODULE_NAMES[r.moduleId]}</Badge>
                  <span className="text-[11px] text-muted">{new Date(r.createdAt).toLocaleString('zh-CN', { hour12: false })}</span>
                </div>
                <p className="font-medium mt-2 text-ink">{r.summary}</p>
                {r.detail && <p className="text-secondary mt-1 leading-relaxed">{r.detail}</p>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
