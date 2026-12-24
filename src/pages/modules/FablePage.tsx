import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/database';
import { useDailyModule } from '../../hooks/useDailyModule';
import { DailyModuleShell } from '../../components/ModuleShell';
import { Badge } from '../../components/Shared';
import { useApp } from '../../context/AppContext';
import { FABLE_TOPICS } from '../../services/scheduler/topicBank';
import type { FableContent } from '../../types';
import { AuthoritySources } from './IdiomPage';

export default function FablePage() {
  const m = useDailyModule('fable');
  const { toast } = useApp();
  const [tab, setTab] = useState<'today' | 'history'>('today');
  const [customConcept, setCustomConcept] = useState('');
  const [customField, setCustomField] = useState('经济学');

  const runGen = async (useSearch = false, concept?: string, field?: string) => {
    try {
      const r = await m.run({
        forceRefresh: true,
        useSearch,
        explicitSearchRequest: useSearch,
        topicOverride: concept ? { concept, field: field || customField || '经济学' } : undefined,
      });
      if (r) {
        setTab('today');
        toast(useSearch && concept ? `已联网核查资料并生成「${concept}」寓言` : '已生成今日概念寓言');
      }
    } catch (e: any) {
      toast(`生成失败：${String(e.message).slice(0, 90)}`);
    }
  };

  const c = m.record?.content as FableContent | undefined;

  return (
    <DailyModuleShell
      moduleId="fable"
      subtitle="用短篇寓言读懂经济、社会、管理与治理概念"
      record={m.record}
      isToday={m.isToday}
      activeTask={m.activeTask}
      busy={m.busy}
      failedTask={m.latestFailedTask}
      onRefresh={() => runGen()}
      onGenerate={() => runGen(false)}
      favoriteTitle={c ? `概念寓言：${c.concept}` : undefined}
      favoriteSubtitle={c?.explanation.slice(0, 40)}
      extraHeaderActions={
        <div className="ml-auto flex gap-1.5">
          <button className={`px-2.5 py-1 rounded-full text-xs ${tab === 'today' ? 'bg-accent' : 'btn-ghost'}`} onClick={() => setTab('today')}>今日寓言</button>
          <button className={`px-2.5 py-1 rounded-full text-xs ${tab === 'history' ? 'bg-accent' : 'btn-ghost'}`} onClick={() => setTab('history')}>历史</button>
        </div>
      }
    >
      {tab === 'today' && c && (
        <div className="space-y-3">
          <div className="surface-card p-5">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <Badge tone="accent">{c.field}</Badge>
              {m.record!.sourceRefs.length > 0 && <Badge>附 {m.record!.sourceRefs.length} 份专业资料核查</Badge>}
            </div>
            <h2 className="text-2xl font-serif-zh font-bold">{c.concept}</h2>
            <div className="mt-5 rounded-2xl bg-soft p-5 border border-line">
              <div className="text-center font-serif-zh font-bold text-base mb-3">寓言 · {c.storyTitle}</div>
              <p className="font-serif-zh text-[15px] leading-loose text-ink">{c.story}</p>
            </div>
          </div>

          <div className="surface-card p-5 space-y-4 text-xs leading-relaxed">
            <div>
              <div className="font-semibold text-sm text-accent mb-1">概念解释</div>
              <p className="text-secondary">{c.explanation}</p>
            </div>
            <div>
              <div className="font-semibold text-sm text-accent mb-2">故事与概念的对应关系</div>
              <div className="space-y-2">
                {c.mapping.map((mp, i) => (
                  <div key={i} className="bg-soft rounded-xl p-3 flex flex-col gap-1">
                    <span className="font-semibold text-ink">故事元素：{mp.storyElement}</span>
                    <span className="text-secondary">对应概念：{mp.conceptMeaning}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <div className="font-semibold text-accent mb-1">现实生活中的应用</div>
              <p className="text-secondary">{c.realLifeApplication}</p>
            </div>
            <div>
              <div className="font-semibold text-accent mb-1">公考价值</div>
              <p className="text-secondary">{c.examValue}</p>
            </div>
            <div className="rounded-xl bg-accent-soft p-3.5">
              <div className="font-semibold text-accent mb-1">可迁移的思考方式</div>
              <p className="text-ink">{c.transferableThinking}</p>
            </div>
          </div>

          <AuthoritySources record={m.record!} />

          {/* Custom concept generator */}
          <div className="surface-card p-4 space-y-2.5 text-xs">
            <div className="font-semibold text-sm">指定概念定制寓言（可选联网核查专业定义）</div>
            <input placeholder="输入想理解的概念，如：沉没成本、破窗效应、比例原则" value={customConcept} onChange={(e) => setCustomConcept(e.target.value)} className="w-full px-2.5 py-2" />
            <div className="flex gap-2">
              <select value={customField} onChange={(e) => setCustomField(e.target.value)} className="px-2 py-1.5">
                {['经济学', '社会学', '政治学', '管理学', '心理学', '哲学', '法学', '公共政策', '传播学', '历史学'].map((f) => <option key={f} value={f}>{f}</option>)}
              </select>
              <button className="btn-ghost px-3 py-1.5" disabled={!customConcept.trim() || m.busy} onClick={() => runGen(false, customConcept, customField)}>直接生成</button>
              <button className="btn-accent-soft px-3 py-1.5" disabled={!customConcept.trim() || m.busy} onClick={() => runGen(true, customConcept, customField)}>检索资料后生成</button>
            </div>
            <div className="flex flex-wrap gap-1 pt-1">
              {FABLE_TOPICS.slice(0, 10).map((t) => (
                <button key={t.concept} className="text-[11px] bg-soft px-2 py-1 rounded-full text-secondary" disabled={m.busy} onClick={() => runGen(false, t.concept, t.field)}>
                  {t.concept}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {tab === 'history' && (
        <SimpleContentHistory
          moduleId="fable"
          renderSummary={(content: any) => ({ title: content.concept, body: content.story, sub: `${content.field} · ${content.storyTitle}` })}
          renderDetail={(content: any) => (
            <div className="space-y-1.5 text-secondary">
              <p><strong>寓言：</strong>{content.story}</p>
              <p><strong>解释：</strong>{content.explanation}</p>
              <p><strong>现实应用：</strong>{content.realLifeApplication}</p>
              <p><strong>公考价值：</strong>{content.examValue}</p>
            </div>
          )}
        />
      )}
    </DailyModuleShell>
  );
}

export function SimpleContentHistory({ moduleId, renderSummary, renderDetail }: { moduleId: any; renderSummary: (c: any) => { title: string; body: string; sub: string }; renderDetail?: (c: any) => React.ReactNode }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const all = useLiveQuery(async () => {
    const rows = await db.dailyContents.where('moduleId').equals(moduleId).toArray();
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [moduleId]);
  return (
    <div className="space-y-2.5">
      {!all?.length ? (
        <div className="surface-card p-6 text-center text-xs text-muted">暂无历史生成记录</div>
      ) : (
        all.map((r) => {
          const s = renderSummary(r.content);
          return (
            <div key={r.id} className="surface-card p-4 text-xs cursor-pointer" onClick={() => setExpandedId(expandedId === r.id ? null : r.id)}>
              <div className="flex justify-between items-center">
                <span className="font-semibold text-sm text-ink">{s.title}</span>
                <Badge>{r.dateKey} · v{r.version}</Badge>
              </div>
              <p className="text-muted mt-1">{s.sub}</p>
              {expandedId !== r.id && <p className="text-secondary mt-2 leading-relaxed line-clamp-2">{s.body}</p>}
              {expandedId === r.id && (
                <div className="mt-3 pt-3 border-t border-line space-y-2 leading-relaxed" onClick={(e) => e.stopPropagation()}>
                  {renderDetail ? renderDetail(r.content) : <p className="text-secondary whitespace-pre-line">{s.body}</p>}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
