import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Search, CheckCircle2, XCircle } from 'lucide-react';
import { db } from '../../db/database';
import { useDailyModule } from '../../hooks/useDailyModule';
import { DailyModuleShell } from '../../components/ModuleShell';
import { Badge } from '../../components/Shared';
import { useApp } from '../../context/AppContext';
import { addWrongQuestion, recordStudy, toggleWrongMastered } from '../../services/userData';
import type { DailyContentRecord, IdiomPairContent, WrongQuestionRecord } from '../../types';

export default function IdiomPage() {
  const m = useDailyModule('idiom');
  const { toast } = useApp();
  const [tab, setTab] = useState<'today' | 'history' | 'wrong'>('today');
  const [picked, setPicked] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const onGenerate = async (opts?: { useSearch?: boolean; explicitSearchRequest?: boolean }) => {
    setPicked(null);
    setSubmitted(false);
    try {
      const r = await m.run({ forceRefresh: Boolean(m.record), ...opts });
      if (r) toast(r.fromCache ? '已加载今日本地缓存' : '今日成语辨析已生成');
    } catch (e: any) {
      toast(`生成失败：${String(e.message).slice(0, 80)}`);
    }
  };

  const content = m.record?.content as IdiomPairContent | undefined;

  return (
    <DailyModuleShell
      moduleId="idiom"
      subtitle="高频易混词 · 聚焦考试区别 · 支持权威检索核查"
      record={m.record}
      isToday={m.isToday}
      activeTask={m.activeTask}
      busy={m.busy}
      failedTask={m.latestFailedTask}
      onRefresh={() => onGenerate()}
      onGenerate={onGenerate}
      favoriteTitle={content ? `成语辨析：${content.words.join(' / ')}` : undefined}
      favoriteSubtitle={content?.coreDifference.slice(0, 40)}
      extraHeaderActions={
        <div className="ml-auto flex gap-1.5">
          <button className={`px-2.5 py-1 rounded-full text-xs ${tab === 'today' ? 'bg-accent' : 'btn-ghost'}`} onClick={() => setTab('today')}>今日辨析</button>
          <button className={`px-2.5 py-1 rounded-full text-xs ${tab === 'history' ? 'bg-accent' : 'btn-ghost'}`} onClick={() => setTab('history')}>历史查询</button>
          <button className={`px-2.5 py-1 rounded-full text-xs ${tab === 'wrong' ? 'bg-accent' : 'btn-ghost'}`} onClick={() => setTab('wrong')}>错题复习</button>
        </div>
      }
    >
      {tab === 'today' && content && (
        <div className="space-y-3">
          <div className="surface-card p-5">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <Badge tone="accent">{content.category}</Badge>
              <Badge>{content.difficulty}</Badge>
              <Badge tone={content.authorityChecked ? 'accent' : 'gold'}>{content.authorityChecked ? '已联网参考核查' : '未联网核查'}</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-3 mb-3">
              {content.words.map((w) => (
                <span key={w} className="text-2xl font-serif-zh font-bold">{w}</span>
              ))}
            </div>
            <div className="space-y-1.5 mb-4">
              {content.basicMeaning.map((bm, i) => (
                <p key={i} className="text-xs text-secondary"><strong className="text-ink">{bm.word}：</strong>{bm.meaning}</p>
              ))}
            </div>
            <div className="rounded-2xl bg-accent-soft p-3.5 mb-3">
              <div className="text-xs font-semibold text-accent mb-1">核心区别</div>
              <p className="text-sm font-medium leading-relaxed">{content.coreDifference}</p>
            </div>
            <div className="space-y-3 text-xs leading-relaxed">
              <InfoBlock title="语义侧重点" text={content.emphasis} />
              <InfoBlock title="适用场景与搭配" text={content.usageScenarios} />
              <InfoBlock title="常见误用" text={content.commonMisuse} warn />
            </div>
          </div>

          <div className="surface-card p-5">
            <h3 className="font-semibold text-sm mb-3">对比例句</h3>
            <div className="space-y-2.5">
              {content.contrastExamples.map((ex, i) => (
                <div key={i} className="bg-soft rounded-xl p-3 text-xs">
                  <p className="text-ink leading-relaxed">{ex.sentence}</p>
                  <p className="text-accent mt-1.5">辨析：{ex.note}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 pt-3 border-t border-line text-xs">
              <span className="font-semibold text-secondary">公考常见考法：</span>
              <span className="text-secondary">{content.examPatterns}</span>
            </div>
          </div>

          <div className="surface-card p-5" data-testid="idiom-quiz">
            <h3 className="font-semibold text-sm mb-2">快速辨析练习</h3>
            <p className="text-sm leading-relaxed mb-3">{content.quiz.stem}</p>
            <div className="space-y-2">
              {content.quiz.options.map((opt, i) => {
                const isPicked = picked === i;
                const isCorrect = i === content.quiz.answerIndex;
                let cls = 'bg-soft border-line';
                if (submitted && isCorrect) cls = 'bg-accent-soft border-[var(--accent)] font-semibold';
                else if (submitted && isPicked && !isCorrect) cls = 'bg-cinnabar-soft border-[var(--cinnabar)]';
                else if (isPicked) cls = 'border-[var(--accent)] bg-accent-soft';
                return (
                  <button
                    key={i}
                    disabled={submitted}
                    onClick={() => setPicked(i)}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border text-sm transition ${cls}`}
                  >
                    <span className="font-semibold mr-2">{String.fromCharCode(65 + i)}.</span>
                    {opt}
                  </button>
                );
              })}
            </div>
            {!submitted ? (
              <button
                disabled={picked === null}
                className="btn-primary mt-4 w-full py-2.5 text-sm"
                onClick={async () => {
                  if (picked === null || !m.record) return;
                  setSubmitted(true);
                  const correct = picked === content.quiz.answerIndex;
                  await recordStudy('idiom', 'quiz', m.record.id, `成语辨析练习：${content.words.join('/')}${correct ? '（答对）' : '（答错）'}`);
                  if (!correct) {
                    await addWrongQuestion({
                      moduleId: 'idiom',
                      itemKey: m.record.id,
                      title: content.words.join(' / '),
                      question: content.quiz.stem,
                      userAnswer: content.quiz.options[picked],
                      correctAnswer: content.quiz.options[content.quiz.answerIndex],
                      analysis: content.quiz.explanation,
                      payload: content,
                    });
                    toast('答错了，已自动收入「错题复习」');
                  } else {
                    toast('回答正确！');
                  }
                }}
              >
                提交答案
              </button>
            ) : (
              <div className="mt-4 rounded-xl bg-soft p-3.5 text-xs">
                <div className={`font-semibold flex items-center gap-1.5 ${picked === content.quiz.answerIndex ? 'text-accent' : 'text-cinnabar'}`}>
                  {picked === content.quiz.answerIndex ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                  {picked === content.quiz.answerIndex ? '回答正确' : `回答错误，正确答案：${content.quiz.options[content.quiz.answerIndex]}`}
                </div>
                <p className="text-secondary mt-2 leading-relaxed">{content.quiz.explanation}</p>
              </div>
            )}
          </div>

          <AuthoritySources record={m.record!} />
        </div>
      )}
      {tab === 'history' && <IdiomHistory />}
      {tab === 'wrong' && <WrongList moduleId="idiom" />}
    </DailyModuleShell>
  );
}

function InfoBlock({ title, text, warn }: { title: string; text: string; warn?: boolean }) {
  return (
    <div className={`rounded-xl p-3 ${warn ? 'bg-cinnabar-soft' : 'bg-soft'}`}>
      <div className={`font-semibold mb-1 ${warn ? 'text-cinnabar' : 'text-accent'}`}>{title}</div>
      <p className="text-secondary leading-relaxed">{text}</p>
    </div>
  );
}

export function AuthoritySources({ record }: { record: DailyContentRecord }) {
  if (!record.sourceRefs?.length) return null;
  return (
    <div className="surface-card p-4">
      <h4 className="text-xs font-semibold mb-2">本次联网核查参考资料（真实检索链接）</h4>
      <div className="space-y-1.5 text-xs">
        {record.sourceRefs.map((c) => (
          <a key={c.refId} href={c.url} target="_blank" rel="noopener noreferrer" className="block text-accent underline break-all">
            [{c.refId}] {c.title}（{c.domain}）
          </a>
        ))}
      </div>
    </div>
  );
}

function IdiomHistory() {
  const [kw, setKw] = useState('');
  const [diff, setDiff] = useState('全部');
  const [dateKey, setDateKey] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const all = useLiveQuery(async () => {
    const rows = await db.dailyContents.where('moduleId').equals('idiom').toArray();
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, []);
  const filtered = (all || []).filter((r) => {
    const c = r.content as IdiomPairContent;
    if (kw && !c.words.join(' ').includes(kw)) return false;
    if (diff !== '全部' && c.difficulty !== diff) return false;
    if (dateKey && r.dateKey !== dateKey) return false;
    return true;
  });
  const selected = filtered.find((r) => r.id === selectedId);

  return (
    <div className="space-y-3">
      <div className="surface-card p-3.5 space-y-2 text-xs">
        <div className="flex items-center gap-2">
          <Search size={15} className="text-muted" />
          <input placeholder="按词语查询（如 不以为然）" value={kw} onChange={(e) => setKw(e.target.value)} className="flex-1 px-2 py-1.5" />
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <input type="date" aria-label="按日期查询成语" value={dateKey} onChange={(e) => setDateKey(e.target.value)} className="px-2 py-1" />
          <select value={diff} onChange={(e) => setDiff(e.target.value)} className="px-2 py-1">
            <option value="全部">全部难度</option>
            <option value="基础">基础</option>
            <option value="进阶">进阶</option>
            <option value="冲刺">冲刺</option>
          </select>
        </div>
      </div>
      {!filtered.length ? (
        <div className="surface-card p-5 text-center text-xs text-muted">没有匹配的成语辨析历史记录</div>
      ) : (
        <div className="space-y-2">
          {filtered.map((r) => {
            const c = r.content as IdiomPairContent;
            return (
              <div key={r.id} className="surface-card p-3.5 text-xs cursor-pointer" onClick={() => setSelectedId(selectedId === r.id ? null : r.id)}>
                <div className="flex justify-between items-center">
                  <span className="font-semibold text-sm text-ink">{c.words.join(' / ')}</span>
                  <Badge>{r.dateKey} · {c.difficulty}</Badge>
                </div>
                {selectedId === r.id ? (
                  <div className="mt-3 pt-3 border-t border-line space-y-2 text-secondary">
                    <p className="font-semibold text-ink">{c.coreDifference}</p>
                    {c.contrastExamples.map((ex, i) => <p key={i}>• {ex.sentence}（{ex.note}）</p>)}
                  </div>
                ) : (
                  <p className="text-muted mt-1 truncate">{c.coreDifference}</p>
                )}
              </div>
            );
          })}
        </div>
      )}
      {selected && null}
    </div>
  );
}

export function WrongList({ moduleId }: { moduleId: 'idiom' | 'logic' }) {
  const wrongs = useLiveQuery(async () => db.wrongQuestions.where('moduleId').equals(moduleId).toArray(), [moduleId]);
  const sorted = (wrongs || []).sort((a, b) => b.lastWrongAt.localeCompare(a.lastWrongAt));
  if (!sorted.length) return <div className="surface-card p-6 text-center text-xs text-muted">暂无错题记录。做错今日练习后会自动收录到这里，支持随时重练。</div>;
  return (
    <div className="space-y-2.5">
      {sorted.map((w: WrongQuestionRecord) => (
        <WrongCard key={w.id} w={w} />
      ))}
    </div>
  );
}

function correctAnswerLabel(w: WrongQuestionRecord): string {
  const opts: any[] = Array.isArray(w.payload?.options) ? w.payload.options : [];
  if (opts.length) {
    const hit = opts.find((o) => (o.key || String.fromCharCode(65 + opts.indexOf(o))) === w.correctAnswer || o.key === w.correctAnswer);
    if (hit) return `${w.correctAnswer}. ${hit.text}`;
  }
  return w.correctAnswer;
}

export function WrongCard({ w }: { w: WrongQuestionRecord }) {
  const { toast } = useApp();
  const [redoing, setRedoing] = useState(false);
  const [choice, setChoice] = useState<number | null>(null);
  const [result, setResult] = useState<'right' | 'wrong' | null>(null);
  const [showRefAnswer, setShowRefAnswer] = useState(false);

  // Build option list for interactive re-answering
  const redoOptions: Array<{ key: string; text: string }> =
    w.moduleId === 'logic' && Array.isArray(w.payload?.options)
      ? w.payload.options.map((o: any) => ({ key: String(o.key), text: String(o.text) }))
      : w.payload?.quiz && Array.isArray(w.payload.quiz.options)
        ? w.payload.quiz.options.map((text: string, i: number) => ({ key: String.fromCharCode(65 + i), text: String(text) }))
        : [];

  const startRedo = () => {
    setRedoing(true);
    setChoice(null);
    setResult(null);
    setShowRefAnswer(false);
  };

  const submitRedo = async () => {
    if (choice === null) return;
    const chosenKey = redoOptions[choice].key;
    const correctKey = w.moduleId === 'idiom' && w.payload?.quiz
      ? String.fromCharCode(65 + w.payload.quiz.answerIndex)
      : String(w.correctAnswer).trim();
    const right = chosenKey.toUpperCase() === correctKey.toUpperCase();
    setResult(right ? 'right' : 'wrong');
    if (right) {
      await db.wrongQuestions.update(w.id, { mastered: true });
      toast('重做正确！已标记为掌握');
    } else {
      await db.wrongQuestions.update(w.id, {
        mastered: false,
        wrongCount: (w.wrongCount || 0) + 1,
        lastWrongAt: new Date().toISOString(),
        userAnswer: `${chosenKey}. ${redoOptions[choice].text}`,
      });
      toast('这次还没答对，已保持未掌握，可再试一次');
    }
  };

  return (
    <div className={`surface-card p-4 text-xs ${w.mastered ? 'opacity-70' : ''}`} data-testid={`wrong-card-${w.moduleId}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-sm text-ink">{w.title}</span>
        <Badge tone={w.mastered ? 'accent' : 'cinnabar'}>{w.mastered ? '已掌握' : `错 ${w.wrongCount} 次`}</Badge>
      </div>
      <p className="text-secondary mt-2 leading-relaxed whitespace-pre-line">{w.question}</p>

      {!redoing ? (
        <>
          <div className="mt-2 text-secondary">
            上次作答：{w.userAnswer}
            <span className="mx-2 text-muted">|</span>
            <span className="text-accent font-medium">正确答案：{correctAnswerLabel(w)}</span>
          </div>
          <p className="mt-2 bg-soft rounded-lg p-2.5 text-secondary leading-relaxed">{w.analysis}</p>
          <div className="mt-2 flex flex-wrap justify-end gap-2">
            {redoOptions.length > 0 && (
              <button className="btn-primary px-3 py-1.5" data-testid="redo-start-btn" onClick={startRedo}>重新作答</button>
            )}
            <button className="btn-ghost px-2.5 py-1.5" onClick={() => toggleWrongMastered(w.id, !w.mastered)}>{w.mastered ? '取消掌握' : '标记已掌握'}</button>
          </div>
        </>
      ) : (
        <div className="mt-3 pt-3 border-t border-line space-y-2">
          <div className="space-y-1.5">
            {redoOptions.map((opt, i) => (
              <label key={opt.key} className={`flex items-start gap-2 p-2 rounded-lg border cursor-pointer ${choice === i ? 'border-[var(--accent)] bg-accent-soft' : 'border-line bg-soft'}`}>
                <input type="radio" name={`redo-${w.id}`} checked={choice === i} onChange={() => setChoice(i)} disabled={result === 'right'} className="mt-0.5" />
                <span><strong className="mr-1.5">{opt.key}.</strong>{opt.text}</span>
              </label>
            ))}
          </div>
          {result && (
            <div className={`rounded-lg p-2.5 ${result === 'right' ? 'bg-accent-soft text-accent' : 'bg-cinnabar-soft text-cinnabar'}`} data-testid="redo-result">
              <div className="font-semibold">{result === 'right' ? '回答正确，已自动标记掌握！' : `回答错误，正确答案：${correctAnswerLabel(w)}`}</div>
              <p className="mt-1 text-secondary leading-relaxed">{w.analysis}</p>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 justify-end">
            {result !== 'right' && (
              <button className="btn-primary px-3 py-1.5" disabled={choice === null} data-testid="redo-submit-btn" onClick={submitRedo}>提交判分</button>
            )}
            {result === 'wrong' && <button className="btn-accent-soft px-3 py-1.5" onClick={() => { setResult(null); setChoice(null); }}>再试一次</button>}
            <button className="btn-ghost px-2.5 py-1.5" onClick={() => { setRedoing(false); setResult(null); }}>退出重做</button>
          </div>
          {showRefAnswer && <p className="text-[11px] text-muted">参考答案：{correctAnswerLabel(w)}</p>}
        </div>
      )}
    </div>
  );
}
