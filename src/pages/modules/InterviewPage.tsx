import React, { useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { useDailyModule } from '../../hooks/useDailyModule';
import { DailyModuleShell } from '../../components/ModuleShell';
import { Badge } from '../../components/Shared';
import { useApp } from '../../context/AppContext';
import { INTERVIEW_TOPICS } from '../../services/scheduler/topicBank';
import type { InterviewContent } from '../../types';
import { SimpleContentHistory } from './FablePage';

export default function InterviewPage() {
  const m = useDailyModule('interview');
  const { toast, pushRoute } = useApp();
  const [tab, setTab] = useState<'today' | 'types' | 'history'>('today');
  const [notesOpen, setNotesOpen] = useState(false);
  const [notes, setNotes] = useState('');
  const { kvGet, kvSet } = requireDbKv();
  React.useEffect(() => {
    const conceptKey = m.record?.content?.topicTitle;
    if (!conceptKey || !notesOpen) return;
    kvGet<string>('interview_notes_' + conceptKey, '').then(setNotes);
  }, [m.record?.content?.topicTitle, notesOpen]);

  const runGen = async (useSearch: boolean, topicOverride?: { topicTitle: string; interviewType: string; question: string }) => {
    try {
      const r = await m.run({
        forceRefresh: true,
        useSearch,
        explicitSearchRequest: false,
        topicOverride: topicOverride
          ? { question: topicOverride.question, topicTitle: topicOverride.topicTitle, interviewType: topicOverride.interviewType }
          : undefined,
      });
      if (r) {
        setTab('today');
        setNotes((await kvGet<string>('interview_notes_' + r.content.content.topicTitle, '')) || '');
        toast(useSearch ? '已结合联网检索的真实政策资料生成面试教学' : '面试教学已生成');
      }
    } catch (e: any) {
      toast(`面试内容生成失败：${String(e.message).slice(0, 90)}`);
    }
  };

  const c = m.record?.content as InterviewContent | undefined;

  return (
    <DailyModuleShell
      moduleId="interview"
      subtitle="以文字教学教会开口与展开 · 拒绝模板背诵与空洞打分"
      record={m.record}
      isToday={m.isToday}
      activeTask={m.activeTask}
      busy={m.busy}
      failedTask={m.latestFailedTask}
      onRefresh={() => runGen(true)}
      onGenerate={() => runGen(true)}
      favoriteTitle={c ? `面试教学：${c.topicTitle}` : undefined}
      favoriteSubtitle={c?.skillTip}
      extraHeaderActions={
        <div className="ml-auto flex gap-1.5">
          <button className={`px-2.5 py-1 rounded-full text-xs ${tab === 'today' ? 'bg-accent' : 'btn-ghost'}`} onClick={() => setTab('today')}>今日教学</button>
          <button className={`px-2.5 py-1 rounded-full text-xs ${tab === 'types' ? 'bg-accent' : 'btn-ghost'}`} onClick={() => setTab('types')}>六大题型</button>
          <button className={`px-2.5 py-1 rounded-full text-xs ${tab === 'history' ? 'bg-accent' : 'btn-ghost'}`} onClick={() => setTab('history')}>历史</button>
        </div>
      }
    >
      {tab === 'today' && c && (
        <div className="space-y-4">
          {/* Anchor navigation for long-form reading */}
          <div className="surface-card p-2.5 flex gap-1.5 overflow-x-auto no-scrollbar text-[11px]">
            {[['q', '题目'], ['ana', '破题'], ['entry', '切入点'], ['angles', '思路拓展'], ['trans', '衔接'], ['full', '参考答案'], ['struct', '结构拆解'], ['transfer', '迁移']].map(([id, label]) => (
              <a key={id} href={`#iv-${id}`} className="px-2.5 py-1.5 rounded-lg bg-soft text-secondary shrink-0">{label}</a>
            ))}
          </div>

          {/* 1. Question */}
          <section id="iv-q" className="surface-card p-5 scroll-mt-28">
            <Badge tone="accent">{c.interviewType}</Badge>
            <h2 className="text-lg font-bold mt-2.5 leading-relaxed">{c.question}</h2>
            <div className="flex gap-2 mt-3 flex-wrap">
              <button className="btn-ghost px-3 py-1.5 text-xs" onClick={() => pushRoute({ name: 'module', moduleId: 'timer' })}>去开计时练一遍</button>
              <button className="btn-ghost px-3 py-1.5 text-xs" onClick={async () => { setNotes(await kvGet<string>('interview_notes_' + c.topicTitle, '')); setNotesOpen(!notesOpen); }}>
                {notesOpen ? '收起练习提纲' : '写下我的开口提纲（本地保存）'}
              </button>
            </div>
            {notesOpen && (
              <textarea
                value={notes}
                onChange={(e) => {
                  setNotes(e.target.value);
                  kvSet('interview_notes_' + c.topicTitle, e.target.value);
                }}
                placeholder="先不看参考答案，写下你的核心观点、2-3 个分析角度和具体例子提纲…"
                className="w-full mt-3 p-3 text-xs h-28"
              />
            )}
          </section>

          {/* 2. Analysis */}
          <section id="iv-ana" className="surface-card p-5 scroll-mt-28">
            <h3 className="font-semibold text-base text-accent mb-2">题意分析 · 如何理解题目</h3>
            <p className="text-sm text-secondary leading-relaxed">{c.questionAnalysis}</p>
          </section>

          {/* 3. Entry points */}
          <section id="iv-entry" className="surface-card p-5 scroll-mt-28 space-y-3">
            <h3 className="font-semibold text-base text-accent">破题切入点 · 怎么开口</h3>
            {c.entryPoints.map((ep, i) => (
              <div key={i} className="bg-soft rounded-2xl p-4 space-y-1.5">
                <div className="font-semibold text-sm">角度 {i + 1}：{ep.angle}</div>
                <p className="text-xs text-muted">价值：{ep.value}</p>
                <p className="text-xs text-ink bg-surface rounded-xl p-3 border-l-2 mt-2" style={{ borderColor: 'var(--accent)' }}>「{ep.openingDemo}」</p>
              </div>
            ))}
          </section>

          {/* 4-6. Angles + value + expansion demos */}
          <section id="iv-angles" className="surface-card p-5 scroll-mt-28 space-y-3">
            <div>
              <h3 className="font-semibold text-base text-accent">思路拓展与观点扩展示范</h3>
              <p className="text-xs text-muted mt-1">展示如何把简单观点扩展为具体、自然、有说服力的论述</p>
            </div>
            {c.expansionAngles.map((ea, i) => (
              <div key={i} className="bg-soft rounded-2xl p-4 space-y-2">
                <div className="font-semibold text-sm">{ea.angle}</div>
                <p className="text-xs text-accent">角度价值：{ea.value}</p>
                <p className="text-xs text-secondary leading-relaxed border-t border-line pt-2">扩展示范：{ea.demo}</p>
              </div>
            ))}
          </section>

          {/* 7. Transitions */}
          <section id="iv-trans" className="surface-card p-5 scroll-mt-28">
            <h3 className="font-semibold text-base text-accent mb-3">段落衔接方式（自然过渡，不背序号）</h3>
            <div className="space-y-2">
              {c.paragraphTransitions.map((t, i) => (
                <div key={i} className="text-xs bg-soft rounded-xl px-3.5 py-2.5 text-ink">「{t}」</div>
              ))}
            </div>
          </section>

          {/* 8. Full sample */}
          <section id="iv-full" className="surface-card p-5 scroll-mt-28">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-base text-accent">完整参考答案</h3>
              <button
                className="btn-ghost px-2.5 py-1 text-xs flex items-center gap-1"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(c.fullSampleAnswer);
                    toast('参考答案已复制到剪贴板');
                  } catch {
                    toast('浏览器限制剪贴板访问，可长按文字复制');
                  }
                }}
              >
                <Copy size={13} /> 复制
              </button>
            </div>
            <div className="space-y-3 text-[15px] leading-loose font-serif-zh text-ink bg-soft rounded-2xl p-5">
              {c.fullSampleAnswer.split(/\n+/).filter(Boolean).map((para, i) => <p key={i}>{para}</p>)}
            </div>
          </section>

          {/* 9. Breakdown */}
          <section id="iv-struct" className="surface-card p-5 scroll-mt-28 space-y-3">
            <h3 className="font-semibold text-base text-accent">答案结构拆解</h3>
            {c.structureBreakdown.map((sb, i) => (
              <div key={i} className="bg-soft rounded-xl p-3.5 text-xs">
                <div className="font-semibold text-ink mb-1">{sb.part}</div>
                <p className="text-secondary leading-relaxed">{sb.content}</p>
              </div>
            ))}
          </section>

          {/* 10. Transferable method */}
          <section id="iv-transfer" className="surface-card p-5 scroll-mt-28 space-y-3">
            <h3 className="font-semibold text-base text-accent">可迁移的答题方法</h3>
            <p className="text-sm text-secondary leading-relaxed">{c.transferableMethod}</p>
            <div className="bg-accent-soft rounded-xl p-3 text-xs text-accent font-medium">本节表达技巧：{c.skillTip}</div>
          </section>

          {/* Real policy citations */}
          {(recordSources(m.record).length > 0 || (c.policySources && c.policySources.length > 0)) && (
            <div className="surface-card p-4">
              <h4 className="text-xs font-semibold mb-2">本课参考的真实政策/资料链接（全部来自联网检索）</h4>
              <div className="space-y-2 text-xs">
                {(c.policySources?.length ? c.policySources : recordSources(m.record).map((s) => ({ title: s.title, url: s.url }))).map((s, i) => (
                  <a key={i} href={s.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-accent underline break-all">
                    <ExternalLink size={12} className="shrink-0" /> {s.title}
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'types' && (
        <div className="space-y-4">
          <div className="surface-card p-4 text-xs text-secondary leading-relaxed">
            六大题型实战教学（破题切入、思路拓展、逻辑组织、语言表达）。「联网检索生成」会先搜索真实政策与案例资料再交给 AI 整理，避免虚构政策数据。
          </div>
          {Array.from(new Set(INTERVIEW_TOPICS.map((t) => t.interviewType))).map((type) => (
            <div key={type} className="surface-card p-4">
              <h3 className="font-semibold text-sm mb-2.5">{type}</h3>
              <div className="space-y-2">
                {INTERVIEW_TOPICS.filter((t) => t.interviewType === type).map((t) => (
                  <div key={t.topicTitle} className="bg-soft rounded-xl p-3 text-xs">
                    <p className="font-medium text-ink">{t.question}</p>
                    <div className="flex gap-2 mt-2">
                      <button className="btn-ghost px-2.5 py-1 text-[11px]" disabled={m.busy} onClick={() => runGen(false, t)}>直接生成教学</button>
                      {t.searchHint && (
                        <button className="btn-accent-soft px-2.5 py-1 text-[11px]" disabled={m.busy} onClick={() => runGen(true, t)}>检索政策后生成</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
          {/* Teaching method cards */}
          <div className="surface-card p-4 text-xs space-y-2">
            <h3 className="font-semibold text-sm">五大表达技巧速览</h3>
            {[
              ['破题切入', '先用自己的话复述矛盾核心，再给一句有温度的判断，避免“意义重大、高度重视”式万能开头。'],
              ['思路拓展', '从主体、原因、影响、对策、正反对比中挑最贴题的 3 个维度深挖，宁可少讲一个点也要讲透。'],
              ['逻辑组织', '并列讲广度、递进讲深度、因果讲根源、总分讲框架、问题-对策讲落地，按题意选结构而非套模板。'],
              ['语言表达', '把抽象词替换为“谁、在什么场景、做什么具体动作、带来什么可感知变化”。'],
              ['题型实战', '综合分析重观点深度，组织管理重流程细节，人际应急重身份权限与轻重缓急，情景模拟重称呼语气与对象感。'],
            ].map(([t, d]) => (
              <p key={t} className="text-secondary leading-relaxed"><strong className="text-ink">{t}：</strong>{d}</p>
            ))}
          </div>
        </div>
      )}
      {tab === 'history' && (
        <SimpleContentHistory
          moduleId="interview"
          renderSummary={(content: any) => ({ title: content.topicTitle, body: content.question, sub: content.interviewType })}
          renderDetail={(content: any) => (
            <div className="space-y-2 text-secondary">
              <p><strong>题意分析：</strong>{content.questionAnalysis}</p>
              <p><strong>破题示范：</strong>{(content.entryPoints || []).map((e: any) => e.openingDemo).join(' / ')}</p>
              <p><strong>完整参考答案：</strong>{content.fullSampleAnswer}</p>
              <p><strong>迁移方法：</strong>{content.transferableMethod}</p>
            </div>
          )}
        />
      )}
    </DailyModuleShell>
  );
}

function requireDbKv() {
  // Lazy require via module namespace kept simple with dynamic import helpers below
  return { kvGet: asyncKvGet, kvSet: asyncKvSet };
}
import { kvGet as asyncKvGet, kvSet as asyncKvSet } from '../../db/database';

function recordSources(r: any) {
  return (r?.sourceRefs || []) as Array<{ title: string; url: string }>;
}
