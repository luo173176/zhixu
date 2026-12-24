import { useState } from 'react';
import { CheckCircle2, XCircle, ShieldCheck, AlertTriangle } from 'lucide-react';
import { useDailyModule } from '../../hooks/useDailyModule';
import { DailyModuleShell } from '../../components/ModuleShell';
import { Badge } from '../../components/Shared';
import { useApp } from '../../context/AppContext';
import { addWrongQuestion, recordStudy } from '../../services/userData';
import type { LogicQuestionContent } from '../../types';
import { WrongList } from './IdiomPage';
import { SimpleContentHistory } from './FablePage';

function HistoryLogicDetail({ content: c }: { content: any }) {
  const [reveal, setReveal] = useState(false);
  return (
    <div className="space-y-2">
      <p className="text-ink leading-relaxed">{c.stem}</p>
      <div className="space-y-1">
        {(c.options || []).map((o: any) => (
          <div key={o.key} className="bg-soft rounded-lg p-2"><strong className="mr-2">{o.key}.</strong>{o.text}</div>
        ))}
      </div>
      {!reveal ? (
        <button className="btn-accent-soft px-3 py-1.5" onClick={() => setReveal(true)}>查看正确答案与解析</button>
      ) : (
        <div className="space-y-2 bg-soft rounded-lg p-3">
          <div className="font-semibold text-accent">正确答案：{c.correctAnswer}</div>
          <p className="text-secondary">{c.reasoning}</p>
          <p className="text-muted">技巧：{c.tip}</p>
        </div>
      )}
    </div>
  );
}

type LogicWithCheck = LogicQuestionContent & { selfCheck?: { passed: boolean; independentAnswer: string; comment: string; attempts: number } };

export default function LogicPage() {
  const m = useDailyModule('logic');
  const { toast } = useApp();
  const [tab, setTab] = useState<'today' | 'wrong' | 'history'>('today');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const runGen = async () => {
    setSelectedKey(null);
    setSubmitted(false);
    try {
      const r = await m.run({ forceRefresh: Boolean(m.record) });
      if (r) toast('今日逻辑训练题已生成并完成答案自检');
    } catch (e: any) {
      toast(`逻辑题生成失败：${String(e.message).slice(0, 90)}`);
    }
  };

  const c = m.record?.content as LogicWithCheck | undefined;

  return (
    <DailyModuleShell
      moduleId="logic"
      subtitle="每日一道高质量逻辑题 · 独立解题自检 · 错题追踪"
      record={m.record}
      isToday={m.isToday}
      activeTask={m.activeTask}
      busy={m.busy}
      failedTask={m.latestFailedTask}
      onRefresh={runGen}
      onGenerate={runGen}
      favoriteTitle={c ? `逻辑题：${c.type}（${c.difficulty}）` : undefined}
      favoriteSubtitle={c?.stem.slice(0, 40)}
      extraHeaderActions={
        <div className="ml-auto flex gap-1.5">
          <button className={`px-2.5 py-1 rounded-full text-xs ${tab === 'today' ? 'bg-accent' : 'btn-ghost'}`} onClick={() => setTab('today')}>今日一题</button>
          <button className={`px-2.5 py-1 rounded-full text-xs ${tab === 'wrong' ? 'bg-accent' : 'btn-ghost'}`} onClick={() => setTab('wrong')}>错题本</button>
          <button className={`px-2.5 py-1 rounded-full text-xs ${tab === 'history' ? 'bg-accent' : 'btn-ghost'}`} onClick={() => setTab('history')}>历史</button>
        </div>
      }
    >
      {tab === 'today' && c && m.record && (
        <div className="space-y-3">
          <div className="surface-card p-5">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <Badge tone="accent">{c.type}</Badge>
              <Badge tone={c.difficulty === '困难' ? 'cinnabar' : c.difficulty === '中等' ? 'gold' : 'soft'}>难度：{c.difficulty}</Badge>
              <Badge>{c.abilityTested}</Badge>
            </div>
            <div className="mb-4">
              {c.selfCheck?.passed ? (
                <span className="inline-flex items-center gap-1 text-[11px] text-accent"><ShieldCheck size={13} /> 独立 AI 二次解题自检一致（{c.selfCheck.attempts} 轮）</span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[11px] text-cinnabar"><AlertTriangle size={13} /> 自检未完全一致，请审慎参考解析</span>
              )}
            </div>
            <p className="text-[15px] leading-loose text-ink font-medium" data-testid="logic-stem">{c.stem}</p>

            <div className="mt-5 space-y-2.5">
              {c.options.map((opt) => {
                const isPicked = selectedKey === opt.key;
                const isCorrect = opt.key === c.correctAnswer;
                let cls = 'bg-soft border-line';
                if (submitted && isCorrect) cls = 'bg-accent-soft border-[var(--accent)]';
                else if (submitted && isPicked && !isCorrect) cls = 'bg-cinnabar-soft border-[var(--cinnabar)]';
                else if (isPicked) cls = 'border-[var(--accent)] bg-accent-soft';
                return (
                  <button
                    key={opt.key}
                    disabled={submitted}
                    onClick={() => setSelectedKey(opt.key)}
                    className={`w-full text-left p-3.5 rounded-xl border text-sm flex gap-3 items-start transition ${cls}`}
                  >
                    <span className="font-bold text-accent shrink-0">{opt.key}</span>
                    <span className="leading-relaxed">{opt.text}</span>
                  </button>
                );
              })}
            </div>

            {!submitted ? (
              <button
                disabled={!selectedKey}
                className="btn-primary w-full py-3 text-sm mt-4"
                onClick={async () => {
                  if (!selectedKey || !m.record) return;
                  setSubmitted(true);
                  const right = selectedKey === c.correctAnswer;
                  await recordStudy('logic', 'quiz', m.record.id, `逻辑训练（${c.type}）：${right ? '答对' : '答错'}`);
                  if (!right) {
                    await addWrongQuestion({
                      moduleId: 'logic',
                      itemKey: m.record.id,
                      title: `${c.type} · ${c.difficulty}`,
                      question: c.stem,
                      userAnswer: selectedKey,
                      correctAnswer: c.correctAnswer,
                      analysis: c.reasoning,
                      payload: c,
                    });
                    toast('已自动加入错题本');
                  } else toast('回答正确！推理过程如下');
                }}
              >
                提交作答并查看完整推理
              </button>
            ) : (
              <div className={`mt-4 rounded-2xl p-4 text-sm flex items-center gap-2 ${selectedKey === c.correctAnswer ? 'bg-accent-soft text-accent' : 'bg-cinnabar-soft text-cinnabar'}`}>
                {selectedKey === c.correctAnswer ? <CheckCircle2 size={20} /> : <XCircle size={20} />}
                <span className="font-semibold">
                  {selectedKey === c.correctAnswer ? '回答正确' : `回答错误（你选了 ${selectedKey}）`} · 正确答案：{c.correctAnswer}
                </span>
              </div>
            )}
          </div>

          {submitted && (
            <>
              <div className="surface-card p-5">
                <h3 className="font-semibold text-sm text-accent mb-2">完整推理过程</h3>
                <p className="text-sm text-secondary leading-relaxed whitespace-pre-line">{c.reasoning}</p>
              </div>
              <div className="surface-card p-5">
                <h3 className="font-semibold text-sm text-cinnabar mb-2.5">错误选项解析</h3>
                <div className="space-y-2 text-xs">
                  {c.wrongOptionAnalysis.map((w, i) => (
                    <div key={i} className="bg-soft rounded-xl p-3">
                      <span className="font-bold text-cinnabar mr-2">选项 {w.key}</span>
                      <span className="text-secondary leading-relaxed">{w.reason}</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="surface-card p-5 space-y-3 text-xs leading-relaxed">
                <div><strong className="text-accent">解题技巧：</strong><p className="text-secondary mt-1">{c.tip}</p></div>
                <div><strong className="text-accent">类似题目迁移方法：</strong><p className="text-secondary mt-1">{c.transferMethod}</p></div>
                {c.acceptableRangeNote && <div><strong className="text-secondary">答案范围说明：</strong><p className="text-secondary mt-1">{c.acceptableRangeNote}</p></div>}
                {c.selfCheck && <p className="text-[11px] text-muted border-t border-line pt-2">自检记录：命题答案 {c.correctAnswer}，独立求解答案 {c.selfCheck.independentAnswer}（{c.selfCheck.comment}）</p>}
              </div>
            </>
          )}
        </div>
      )}
      {tab === 'wrong' && <WrongList moduleId="logic" />}
      {tab === 'history' && (
        <SimpleContentHistory
          moduleId="logic"
          renderSummary={(content: any) => ({ title: `${content.type}（${content.difficulty}）`, body: content.stem, sub: content.abilityTested })}
          renderDetail={(content: any) => <HistoryLogicDetail content={content} />}
        />
      )}
    </DailyModuleShell>
  );
}
