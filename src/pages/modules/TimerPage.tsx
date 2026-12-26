import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Play, Pause, Square, Trash2, ArrowUp, ArrowDown, Settings2, RotateCcw, CheckCircle2, Minus, Plus } from 'lucide-react';
import { db } from '../../db/database';
import { PageHeader, Modal, confirmDialog } from '../../components/Shared';
import { timerController } from '../../services/timer/timerController';
import { getItemElapsedMs, getTotalElapsedMs, nowClock } from '../../services/timer/engine';
import { DEFAULT_XINGCE_CATEGORIES, DEFAULT_SHENLUN_DURATION_SEC, DEFAULT_SHENLUN_QUESTIONS, SHENLUN_PRESET_TEMPLATES, makeExtraShenlunQuestion } from '../../services/seed';
import { useApp } from '../../context/AppContext';
import type { AnyTimerTemplate, ShenlunQuestion, XingceCategory, TimerSessionState } from '../../types';
import { formatDuration, formatHMS, TimerReportDetail, TimerReportsList } from '../timer/TimerReports';

export default function TimerPage() {
  const { popRoute, toast, stack } = useApp();
  const initialSub = useMemo(() => {
    const r = stack[stack.length - 1];
    return r && r.name === 'module' && r.autoStartMode ? r.autoStartMode : null;
  }, []);

  const didAutoStartRef = React.useRef(false);
  const [subTab, setSubTab] = useState<'xingce' | 'shenlun' | 'free' | 'reports'>(() => (initialSub === 'xingce' || initialSub === 'shenlun' ? initialSub : 'xingce'));
  const timerVersion = useSyncExternalStore(timerController.subscribe, timerController.getVersion);
  void timerVersion;
  const session = timerController.getState();

  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((x) => x + 1), 500);
    return () => clearInterval(id);
  }, []);


  const [selectedXingceTplId, setSelectedXingceTplId] = useState('tpl-xingce-default');
  const [selectedShenlunTplId, setSelectedShenlunTplId] = useState('tpl-shenlun-default');
  const [examDurSec, setExamDurSec] = useState({ xingce: 7200, shenlun: DEFAULT_SHENLUN_DURATION_SEC });
  const [cats, setCats] = useState<XingceCategory[]>(() => DEFAULT_XINGCE_CATEGORIES.map((c) => ({ ...c })));
  const [qs, setQs] = useState<ShenlunQuestion[]>(() => DEFAULT_SHENLUN_FOR_PAGE());

  // Load default templates for pre-session editing
  useEffect(() => {
    (async () => {
      const tx = await db.timerTemplates.get('tpl-xingce-default');
      const st = await db.timerTemplates.get('tpl-shenlun-default');
      if (tx && tx.mode === 'xingce') {
        setCats(tx.categories);
        setExamDurSec((s) => ({ ...s, xingce: tx.examDurationSec }));
      }
      if (st && st.mode === 'shenlun') {
        setQs(st.questions);
        setExamDurSec((s) => ({ ...s, shenlun: st.examDurationSec }));
      }
      // One-tap quick start from homepage sticker shortcuts: create if needed, and always start/resume if idle or paused
      if (initialSub && !didAutoStartRef.current) {
        didAutoStartRef.current = true;
        const existing = timerController.getState();
        if (!existing || existing.mode !== initialSub) {
          if (initialSub === 'xingce') {
            const list = tx && tx.mode === 'xingce' ? tx.categories : cats;
            timerController.startNewXingce(list, tx && tx.mode === 'xingce' ? tx.examDurationSec : 7200, '行测训练');
          } else {
            const list = st && st.mode === 'shenlun' ? st.questions : qs;
            timerController.startNewShenlun(list, st && st.mode === 'shenlun' ? st.examDurationSec : DEFAULT_SHENLUN_DURATION_SEC, '申论训练');
          }
          timerController.startOrResume();
        } else if (existing.status !== 'running') {
          timerController.startOrResume();
        }
      }
    })();
  }, [initialSub]);

  const activeSessionForTab = session && ((subTab === 'xingce' && session.mode === 'xingce') || (subTab === 'shenlun' && session.mode === 'shenlun') || (subTab === 'free' && session.mode === 'free')) ? session : null;

  const finishSession = async () => {
    const rec = await timerController.finish();
    if (rec) {
      toast('训练报告已保存（首页与统计页同步更新）');
      setReportModalId(rec.id);
    } else {
      toast('没有可保存的训练');
    }
  };

  const [reportModalId, setReportModalId] = useState<string | null>(null);
  const modalReport = useLiveQuery(async () => (reportModalId ? db.timerSessions.get(reportModalId) : undefined), [reportModalId]);

  const templates = useLiveQuery(async () => db.timerTemplates.toArray(), []);

  const onSelectXingceDuration = (dur: number) => setExamDurSec((prev) => ({ ...prev, xingce: dur }));

  const handleNewForTab = async (mode: 'xingce' | 'shenlun' | 'free') => {
    if (session) {
      const ok = await confirmDialog({
        title: '开始新训练？',
        message: '开始新训练将清空当前未结束的计时状态（已结束的报告不受影响）。',
        confirmText: '确认新建',
        cancelText: '取消',
      });
      if (!ok) return;
    }
    if (mode === 'xingce') {
      const list = cats.length ? cats : DEFAULT_XINGCE_CATEGORIES;
      const tpl = (templates || []).find((t) => t.id === selectedXingceTplId);
      timerController.startNewXingce(list, examDurSec.xingce, tpl ? tpl.name : '行测训练');
    } else if (mode === 'shenlun') {
      const list = qs.length ? qs : DEFAULT_SHENLUN_FOR_PAGE();
      const tpl = (templates || []).find((t) => t.id === selectedShenlunTplId);
      timerController.startNewShenlun(list, examDurSec.shenlun, tpl ? tpl.name : '申论训练');
    } else {
      timerController.startNewFree([]);
    }
  };

  return (
    <div className="pb-28">
      <PageHeader title="训练计时" subtitle="整场计时 + 独立分项计时 · 本地单调时钟 · 数据与统计共用" onBack={popRoute} />

      <div className="px-4 pt-3 sticky top-[60px] z-10 bg-[var(--bg)] pb-2">
        <div className="grid grid-cols-4 gap-1.5 bg-soft p-1 rounded-2xl border border-line">
          {([['xingce', '行测训练'], ['shenlun', '申论训练'], ['free', '自由计时'], ['reports', '计时报告']] as const).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setSubTab(id)}
              className={`py-2 rounded-xl text-xs font-semibold transition ${subTab === id ? 'bg-accent shadow-sm' : 'text-secondary'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Cross-mode running indicator */}
        {session && session.mode !== subTab && subTab !== 'reports' && (
          <div
            className="mt-2 surface-card p-3 flex items-center justify-between text-xs cursor-pointer bg-accent-soft"
            onClick={() => setSubTab(session.mode === 'xingce' ? 'xingce' : session.mode === 'shenlun' ? 'shenlun' : 'free')}
          >
            <span className="font-medium text-accent">
              ● 有「{session.title}」{session.status === 'running' ? '正在计时' : '处于暂停'}，点此切回工作台
            </span>
            <span className="tabular-nums font-bold">{formatHMS(timerController.getLiveElapsedMs())}</span>
          </div>
        )}
      </div>

      <div className="px-4">
        {subTab === 'reports' && <TimerReportsList onOpen={(id) => setReportModalId(id)} />}

        {subTab === 'xingce' && (
          <XingceWorkbench
            session={activeSessionForTab}
            templates={templates || []}
            categories={cats}
            onCategoriesChange={setCats}
            selectedTemplateId={selectedXingceTplId}
            onSelectTemplate={(id, catsNext, dur) => { setSelectedXingceTplId(id); setCats(catsNext); onSelectXingceDuration(dur); }}
            examDurSec={examDurSec.xingce}
            onExamDurChange={(v) => setExamDurSec((s) => ({ ...s, xingce: v }))}
            onNew={() => handleNewForTab('xingce')}
            onFinish={finishSession}
          />
        )}

        {subTab === 'shenlun' && (
          <ShenlunWorkbench
            session={activeSessionForTab}
            templates={templates || []}
            questions={qs}
            onQuestionsChange={setQs}
            selectedTemplateId={selectedShenlunTplId}
            onSelectTemplate={(id, qsNext, dur) => { setSelectedShenlunTplId(id); setQs(qsNext); setExamDurSec((prev) => ({ ...prev, shenlun: dur })); }}
            examDurSec={examDurSec.shenlun}
            onExamDurChange={(v) => setExamDurSec((s) => ({ ...s, shenlun: v }))}
            onNew={() => handleNewForTab('shenlun')}
            onFinish={finishSession}
          />
        )}

        {subTab === 'free' && <FreeWorkbench session={activeSessionForTab} onNew={() => handleNewForTab('free')} onFinish={finishSession} />}
      </div>

      <Modal open={Boolean(modalReport)} title="训练计时报告" onClose={() => setReportModalId(null)} wide>
        {modalReport && <TimerReportDetail session={modalReport} />}
      </Modal>
    </div>
  );
}

function DEFAULT_SHENLUN_FOR_PAGE(): ShenlunQuestion[] {
  return DEFAULT_SHENLUN_QUESTIONS.map((q) => ({ ...q }));
}

// ---------------- Shared Controls ----------------

function TopTimerCard({ session, onFinish }: { session: TimerSessionState; onFinish: () => void }) {
  const elapsed = getTotalElapsedMs(session, nowClock());
  const remaining = session.targetDurationMs > 0 ? Math.max(0, session.targetDurationMs - elapsed) : 0;
  const overtimeMs = session.targetDurationMs > 0 ? Math.max(0, elapsed - session.targetDurationMs) : 0;

  return (
    <div className="surface-card p-3.5 mt-2">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] text-muted">整场已用 · 本地单调时钟</div>
          <div className="text-3xl font-bold tabular-nums leading-tight mt-0.5" data-testid="total-elapsed">{formatHMS(elapsed)}</div>
          {session.targetDurationMs > 0 && (
            <div className={`text-[11px] font-medium mt-0.5 ${overtimeMs > 0 ? 'text-cinnabar' : 'text-secondary'}`}>
              {overtimeMs > 0 ? `已超时 ${formatDuration(overtimeMs)}` : `考试剩余 ${formatHMS(remaining)}`}
            </div>
          )}
        </div>
        <div className="flex flex-col gap-1.5 shrink-0">
          {session.status !== 'running' ? (
            <button className="btn-primary !min-h-[36px] px-3.5 py-1.5 text-xs flex items-center gap-1 justify-center" onClick={() => timerController.startOrResume()}>
              <Play size={13} /> {session.status === 'idle' ? '开始' : '继续'}
            </button>
          ) : (
            <button className="btn-ghost !min-h-[36px] px-3.5 py-1.5 text-xs flex items-center gap-1 justify-center" onClick={() => timerController.pause()}>
              <Pause size={13} /> 暂停整场
            </button>
          )}
          <button className="btn-ghost !min-h-[36px] px-3.5 py-1.5 text-xs flex items-center gap-1 justify-center" onClick={onFinish}>
            <Square size={12} /> 结束生成报告
          </button>
        </div>
      </div>
      {session.recoveredAfterInterruption && (
        <p className="mt-2 text-[11px] text-left bg-gold-soft rounded-lg px-2 py-1.5 leading-snug">
          已恢复上次意外中断前的可验证计时，中断未确认时长未计入；点击「继续」接着练习。
        </p>
      )}
    </div>
  );
}

/** 自由分钟数输入：支持任意分钟（不限固定下拉档），可清空重输，失焦自动夹取合法范围 */
function MinuteNumberInput({
  value,
  onChange,
  min = 1,
  max = 600,
  ariaLabel,
  testId,
  className = '',
}: {
  value: number;
  onChange: (minutes: number) => void;
  min?: number;
  max?: number;
  ariaLabel: string;
  testId?: string;
  className?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)); }, [value]);
  const commit = (raw: string) => {
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(n)) return;
    const clamped = Math.min(max, Math.max(min, Math.round(n)));
    onChange(clamped);
  };
  return (
    <input
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      aria-label={ariaLabel}
      data-testid={testId}
      value={text}
      onChange={(e) => { setText(e.target.value); commit(e.target.value); }}
      onBlur={() => {
        const n = Number(text);
        const valid = text.trim() !== '' && Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : value;
        setText(String(valid));
        onChange(valid);
      }}
      className={className}
    />
  );
}

const DURATION_PRESETS_MIN = [30, 60, 90, 120, 150, 180];

function NewSessionSetup({
  label,
  durationMin,
  onDurationChange,
  onNew,
  onOpenManager,
  extra,
}: {
  label: string;
  durationMin: number;
  onDurationChange: (sec: number) => void;
  onNew: () => void;
  onOpenManager: () => void;
  extra?: React.ReactNode;
}) {
  return (
    <div className="surface-card p-3.5 mt-3 text-center">
      <div className="font-semibold text-base">准备开始「{label}」</div>
      <p className="text-[11px] text-muted mt-0.5">时长与题数自由修改 · 本地离线计时，切后台可恢复</p>
      <div className="mt-3 bg-soft rounded-2xl p-2.5 text-left">
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-ink">考试总时长</span>
          <div className="flex items-center gap-1.5">
            <MinuteNumberInput
              value={durationMin}
              onChange={(m) => onDurationChange(m * 60)}
              ariaLabel="考试时长设置（分钟）"
              testId="exam-duration-input"
              className="w-20 px-2 py-1 text-center text-base font-semibold tabular-nums bg-surface border border-line rounded-xl"
            />
            <span className="text-xs text-secondary shrink-0">分钟</span>
          </div>
        </div>
        <div className="grid grid-cols-6 gap-1 mt-2">
          {DURATION_PRESETS_MIN.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onDurationChange(m * 60)}
              className={`py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition ${durationMin === m ? 'bg-accent-soft text-accent ring-1 ring-[var(--accent)]' : 'bg-surface text-secondary border border-line'}`}
            >
              {m}分
            </button>
          ))}
        </div>
      </div>
      {extra}
      <div className="mt-2 flex flex-col gap-1.5">
        <button className="btn-primary py-2.5 text-sm w-full" onClick={onNew}>
          新建并进入{label}工作台
        </button>
        <button className="btn-ghost py-1 !min-h-[30px] text-xs w-full flex items-center justify-center" onClick={onOpenManager}>
          <Settings2 size={13} className="mr-1" />高级编辑、载入自建模板与保存模板
        </button>
      </div>
    </div>
  );
}

// ---------------- Xingce Workbench ----------------

function XingceWorkbench({
  session,
  templates,
  categories,
  onCategoriesChange,
  selectedTemplateId,
  onSelectTemplate,
  examDurSec,
  onExamDurChange,
  onNew,
  onFinish,
}: {
  session: TimerSessionState | null;
  templates: AnyTimerTemplate[];
  categories: XingceCategory[];
  onCategoriesChange: (c: XingceCategory[]) => void;
  selectedTemplateId: string;
  onSelectTemplate: (id: string, cats: XingceCategory[], dur: number) => void;
  examDurSec: number;
  onExamDurChange: (sec: number) => void;
  onNew: () => void;
  onFinish: () => void;
}) {
  const { toast } = useApp();
  const [managerOpen, setManagerOpen] = useState(false);
  const [groupFilter, setGroupFilter] = useState('全部');

  if (!session) {
    return (
      <>
        <NewSessionSetup
          label="行测训练"
          durationMin={Math.round(examDurSec / 60)}
          onDurationChange={onExamDurChange}
          onNew={onNew}
          onOpenManager={() => setManagerOpen(true)}
          extra={
            <div className="mt-3 flex items-center justify-center gap-2 text-xs">
              <span className="text-secondary">题型模板</span>
              <select
                aria-label="行测题型模板选择"
                className="px-2 py-1.5"
                value={selectedTemplateId}
                onChange={(e) => {
                  const tpl = templates.find((t) => t.id === e.target.value);
                  if (tpl && tpl.mode === 'xingce') {
                    onSelectTemplate(tpl.id!, tpl.categories.map((c) => ({ ...c })), tpl.examDurationSec);
                  }
                }}
              >
                {templates.filter((t) => t.mode === 'xingce').map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </div>
          }
        />
        <XingceCategoryManager
          open={managerOpen}
          onClose={() => setManagerOpen(false)}
          initialCategories={categories}
          templates={templates}
          examDurSec={examDurSec}
          onSavedToSession={(next) => { onCategoriesChange(next); }}
          toast={toast}
        />
      </>
    );
  }

  const clock = nowClock();
  const currentCat = session.categories?.find((c) => c.id === session.activeItemId);
  const curElapsed = currentCat ? getItemElapsedMs(session, currentCat.id, clock) : 0;
  const curAns = session.answers?.[session.activeItemId || ''] || { done: 0, correct: 0, wrong: 0, unanswered: 0 };
  const visibleCats = (session.categories || []).filter((c) => !c.hidden);
  const groups = ['全部', ...Array.from(new Set(visibleCats.map((c) => c.group)))];
  const filtered = groupFilter === '全部' ? visibleCats : visibleCats.filter((c) => c.group === groupFilter);

  return (
    <div className="mt-2 space-y-2">
      <TopTimerCard session={session} onFinish={onFinish} />

      {/* Current category detail */}
      <div className="surface-card p-3 bg-accent-soft border-l-4" style={{ borderLeftColor: 'var(--accent)' }}>
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs text-secondary">当前题型（点击下方便捷切换）</div>
            <div className="text-lg font-bold leading-tight mt-0.5">{currentCat?.name || '请选择下方题型'}</div>
          </div>
          <div className="text-right">
            <div className="text-xl font-bold tabular-nums leading-tight">{formatHMS(curElapsed)}</div>
            <div className="text-[11px] text-accent mt-0.5">
              {session.status === 'running' ? '● 正在累计' : session.status === 'paused' ? '已暂停' : '未开始'}
            </div>
          </div>
        </div>
        <div className="mt-2 pt-2 border-t border-line flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
          <label className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={Boolean(currentCat?.trackAccuracy)}
              onChange={(e) => {
                if (!currentCat) return;
                const next = (session.categories || []).map((c) => (c.id === currentCat.id ? { ...c, trackAccuracy: e.target.checked } : c));
                timerController.editCategories(next);
              }}
            />
            记录正确率
          </label>
          <div className="flex items-center gap-1 ml-auto">
            <span className="text-secondary">完成</span>
            <input
              aria-label="当前题型完成数量"
              type="number"
              min={0}
              value={curAns.done}
              onChange={(e) => timerController.updateAnswers(currentCat?.id || '', 'done', Number(e.target.value), true)}
              className="w-14 px-1 py-0.5 text-xs text-center"
            />
          </div>
          {currentCat?.trackAccuracy && (
            <>
              <div className="flex items-center gap-1">
                <span className="text-secondary text-[11px]">对</span>
                <input type="number" min={0} aria-label="正确数量" value={curAns.correct} onChange={(e) => timerController.updateAnswers(currentCat.id, 'correct', Number(e.target.value), true)} className="w-12 px-1 py-0.5 text-xs text-center" />
              </div>
              <div className="flex items-center gap-1">
                <span className="text-secondary text-[11px]">错</span>
                <input type="number" min={0} aria-label="错误数量" value={curAns.wrong} onChange={(e) => timerController.updateAnswers(currentCat.id, 'wrong', Number(e.target.value), true)} className="w-12 px-1 py-0.5 text-xs text-center" />
              </div>
              <div className="flex items-center gap-1">
                <span className="text-secondary text-[11px]">未</span>
                <input type="number" min={0} aria-label="未作答数量" value={curAns.unanswered} onChange={(e) => timerController.updateAnswers(currentCat.id, 'unanswered', Number(e.target.value), true)} className="w-12 px-1 py-0.5 text-xs text-center" />
              </div>
            </>
          )}
          {curAns.done > 0 && <span className="text-accent font-semibold text-[11px]">均 {(curElapsed / curAns.done / 1000).toFixed(1)}s/题</span>}
        </div>
      </div>

      {/* Filter chips only needed for larger custom category sets */}
      {groups.length > 2 && visibleCats.length > 6 && (
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar py-0.5">
          {groups.map((g) => (
            <button key={g} onClick={() => setGroupFilter(g)} className={`px-2.5 py-1 rounded-full text-xs shrink-0 ${groupFilter === g ? 'bg-accent' : 'btn-ghost'}`}>
              {g}
            </button>
          ))}
        </div>
      )}

      {/* One-tap switch to 5-category layout for legacy customized sessions */}
      {visibleCats.length > 8 && (
        <div className="flex justify-end">
          <button
            className="text-[11px] text-accent underline"
            onClick={async () => {
              if (await confirmDialog({ title: '切换为五大类题型？', message: '将当前题型列表切换为五大类标准题型，累计计时将重新开始归类（已保存报告不受影响）。', confirmText: '确认切换' })) {
                timerController.editCategories(DEFAULT_XINGCE_CATEGORIES.map((c) => ({ ...c })));
                const first = DEFAULT_XINGCE_CATEGORIES[0].id;
                timerController.switchItem(first);
              }
            }}
          >
            当前为细分类（{visibleCats.length} 类）· 点此切换为五大类
          </button>
        </div>
      )}

      {/* Compact category rows: all visible without scrolling */}
      <div className="space-y-1.5">
        {filtered.map((c, idx) => {
          const isActive = session.activeItemId === c.id;
          const ms = getItemElapsedMs(session, c.id, clock);
          const done = session.answers?.[c.id]?.done || 0;
          return (
            <button
              key={c.id}
              onClick={() => timerController.switchItem(c.id)}
              data-testid={`xingce-cat-${c.id}`}
              className={`w-full text-left px-3 py-2 rounded-xl border flex items-center justify-between gap-2 transition ${
                isActive ? 'bg-accent text-white border-transparent shadow-md' : 'bg-surface border-line'
              }`}
            >
              <div className="min-w-0 flex items-center gap-2">
                <span className="text-xs font-bold opacity-70 w-5">{idx + 1}</span>
                <span className="font-semibold text-sm">{c.name}</span>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-[11px] opacity-80 tabular-nums">完成 {done} 题</span>
                <span className="font-bold tabular-nums text-base w-[76px] text-right">{formatHMS(ms)}</span>
                <span className={`w-2 h-2 rounded-full ${isActive && session.status === 'running' ? 'bg-current live-dot' : isActive ? 'bg-current opacity-60' : 'bg-current opacity-20'}`} />
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex gap-2 justify-between pt-0.5">
        <span className="text-[11px] text-muted self-center">点任一行立即切换计时</span>
        <div className="flex gap-1.5">
        <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setManagerOpen(true)}>
          <Settings2 size={12} className="inline mr-0.5" />题型管理
        </button>
        <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={onNew}>
          <RotateCcw size={12} className="inline mr-0.5" />新建训练
        </button>
        </div>
      </div>

      <XingceCategoryManager
        open={managerOpen}
        onClose={() => setManagerOpen(false)}
        initialCategories={session.categories || []}
        templates={templates}
        examDurSec={Math.round(session.targetDurationMs / 1000) || examDurSec}
        onSavedToSession={(next) => timerController.editCategories(next)}
        toast={toast}
      />
    </div>
  );
}

function XingceCategoryManager({
  open,
  onClose,
  initialCategories,
  templates,
  examDurSec,
  onSavedToSession,
  toast,
}: {
  open: boolean;
  onClose: () => void;
  initialCategories: XingceCategory[];
  templates: AnyTimerTemplate[];
  examDurSec: number;
  onSavedToSession: (cats: XingceCategory[]) => void;
  toast: (m: string) => void;
}) {
  const [list, setList] = useState<XingceCategory[]>(initialCategories);
  useEffect(() => {
    if (open) setList(JSON.parse(JSON.stringify(initialCategories)));
  }, [open]);
  const [name, setName] = useState('');
  const [group, setGroup] = useState('言语理解');
  const [tplName, setTplName] = useState('');

  const move = (idx: number, dir: -1 | 1) => {
    const ni = idx + dir;
    if (ni < 0 || ni >= list.length) return;
    const next = [...list];
    [next[idx], next[ni]] = [next[ni], next[idx]];
    setList(next);
  };

  return (
    <Modal open={open} title="题型管理与自定义模板" onClose={onClose} wide>
      <div className="space-y-3 text-xs">
        <div className="flex gap-2">
          <input placeholder="题型名称（如 篇章阅读）" value={name} onChange={(e) => setName(e.target.value)} className="flex-1 px-2.5 py-2" />
          <input placeholder="所属大类" value={group} onChange={(e) => setGroup(e.target.value)} className="w-28 px-2.5 py-2" />
          <button
            className="btn-primary px-3 py-2"
            onClick={() => {
              if (!name.trim()) return toast('请填写题型名称');
              setList([...list, { id: `cat-${Date.now()}`, name: name.trim(), group: group.trim() || '自定义', hidden: false, trackAccuracy: false }]);
              setName('');
            }}
          >
            新增
          </button>
        </div>

        <div className="max-h-64 overflow-y-auto space-y-1.5 border border-line rounded-xl p-2">
          {list.map((c, i) => (
            <div key={c.id} className={`flex items-center gap-1.5 p-2 rounded-lg ${c.hidden ? 'opacity-50 bg-soft' : 'bg-soft'}`}>
              <input
                value={c.name}
                onChange={(e) => setList(list.map((x) => (x.id === c.id ? { ...x, name: e.target.value } : x)))}
                className="flex-1 min-w-0 px-2 py-1 text-xs"
                aria-label="编辑题型名称"
              />
              <span className="text-[11px] text-muted shrink-0">{c.group}</span>
              <button className="p-1 btn-ghost" aria-label="上移题型" onClick={() => move(i, -1)}><ArrowUp size={13} /></button>
              <button className="p-1 btn-ghost" aria-label="下移题型" onClick={() => move(i, 1)}><ArrowDown size={13} /></button>
              <button
                className="px-1.5 py-1 btn-ghost text-[11px]"
                onClick={() => setList(list.map((x) => (x.id === c.id ? { ...x, hidden: !x.hidden } : x)))}
              >
                {c.hidden ? '恢复' : '隐藏'}
              </button>
              <button
                className="p-1 btn-ghost"
                aria-label="删除题型"
                onClick={() => setList(list.filter((x) => x.id !== c.id))}
              >
                <Trash2 size={13} className="text-cinnabar" />
              </button>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <input placeholder="自定义模板名称" value={tplName} onChange={(e) => setTplName(e.target.value)} className="flex-1 px-2.5 py-2" />
          <button
            className="btn-accent-soft px-3 py-2"
            onClick={async () => {
              if (!tplName.trim()) return toast('请给模板起名');
              const id = `tpl-xingce-${Date.now()}`;
              await db.timerTemplates.put({ id, mode: 'xingce', name: tplName.trim(), examDurationSec: examDurSec || 7200, categories: list, updatedAt: new Date().toISOString() });
              toast(`模板「${tplName}」已保存`);
              setTplName('');
            }}
          >
            保存为新模板
          </button>
        </div>

        {templates.filter((t) => t.mode === 'xingce').length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {templates.filter((t) => t.mode === 'xingce').map((t) => (
              <button
                key={t.id}
                className="btn-ghost px-2 py-1 text-[11px]"
                onClick={() => {
                  if (t.mode === 'xingce') setList(JSON.parse(JSON.stringify(t.categories)));
                }}
              >
                载入：{t.name}
              </button>
            ))}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button className="btn-ghost px-4 py-2" onClick={onClose}>取消</button>
          <button
            className="btn-primary px-4 py-2"
            onClick={() => {
              onSavedToSession(list);
              toast('题型结构已应用（已结束的报告不受影响）');
              onClose();
            }}
          >
            应用并返回工作台
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Shenlun Workbench ----------------

function ShenlunWorkbench({
  session,
  templates,
  questions,
  onQuestionsChange,
  selectedTemplateId,
  onSelectTemplate,
  examDurSec,
  onExamDurChange,
  onNew,
  onFinish,
}: {
  session: TimerSessionState | null;
  templates: AnyTimerTemplate[];
  questions: ShenlunQuestion[];
  onQuestionsChange: (q: ShenlunQuestion[]) => void;
  selectedTemplateId: string;
  onSelectTemplate: (id: string, qs: ShenlunQuestion[], dur: number) => void;
  examDurSec: number;
  onExamDurChange: (sec: number) => void;
  onNew: () => void;
  onFinish: () => void;
}) {
  const { toast } = useApp();
  const [managerOpen, setManagerOpen] = useState(false);

  if (!session) {
    return (
      <>
        <NewSessionSetup
          label="申论训练"
          durationMin={Math.round(examDurSec / 60)}
          onDurationChange={onExamDurChange}
          onNew={onNew}
          onOpenManager={() => setManagerOpen(true)}
          extra={
            <ShenlunSetupEditor
              templates={templates}
              questions={questions}
              onQuestionsChange={onQuestionsChange}
              examDurSec={examDurSec}
              selectedTemplateId={selectedTemplateId}
              onSelectTemplate={onSelectTemplate}
            />
          }
        />
        <ShenlunQuestionManager
          open={managerOpen}
          onClose={() => setManagerOpen(false)}
          initial={questions}
          templates={templates}
          examDurSec={examDurSec}
          onDurationApply={onExamDurChange}
          onApply={(next) => {
            onQuestionsChange(next);
            toast('申论题目配置已更新，点击下方“新建并进入申论训练工作台”开始');
          }}
          toast={toast}
        />
      </>
    );
  }

  const clock = nowClock();
  const qs = session.questions || [];
  const curQ = qs.find((q) => q.id === session.activeItemId);
  const curMs = curQ ? getItemElapsedMs(session, curQ.id, clock) : 0;
  const curVisits = session.segments.filter((s) => s.itemId === curQ?.id);

  return (
    <div className="mt-2 space-y-2" data-testid="shenlun-workbench">
      <TopTimerCard session={session} onFinish={onFinish} />

      {curQ && (
        <div className="surface-card p-3 bg-accent-soft border-l-4" style={{ borderLeftColor: 'var(--accent)' }}>
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] text-accent font-semibold">当前题目 · 建议 {Math.round(curQ.suggestedSeconds / 60)} 分钟</div>
              <div className="text-base font-bold leading-tight mt-0.5">{curQ.name}</div>
              <div className={`text-[11px] mt-0.5 ${curMs > curQ.suggestedSeconds * 1000 ? 'text-cinnabar font-semibold' : 'text-secondary'}`}>
                {curMs > curQ.suggestedSeconds * 1000 ? `超出建议 ${((curMs - curQ.suggestedSeconds * 1000) / 60000).toFixed(1)} 分钟` : `距建议还剩 ${((curQ.suggestedSeconds * 1000 - curMs) / 60000).toFixed(1)} 分钟`} · {curQ.score} 分
              </div>
            </div>
            <div className="text-right">
              <div className="text-2xl font-bold tabular-nums leading-tight">{formatHMS(curMs)}</div>
              <div className="text-[11px] text-accent mt-0.5">{session.status === 'running' ? '● 计时中' : session.status === 'paused' ? '已暂停' : '未开始'}</div>
            </div>
          </div>
          {/* Compact horizontal visit chips so multiple entries stay visible on one screen */}
          <div className="mt-2 pt-2 border-t border-line flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <span className="text-[11px] font-semibold text-secondary shrink-0">进入作答记录（共 {curVisits.length} 次）</span>
            <div className="flex items-center gap-1 shrink-0">
              {curVisits.map((seg, i) => {
                const segLive = seg.leftAt ? seg.durationMs : getItemElapsedMs({ ...session, segments: [seg] }, curQ.id, clock);
                const hm = (ms: number) => new Date(ms).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' });
                return (
                  <span key={i} title={`第 ${i + 1} 次作答：${new Date(seg.enteredAt).toLocaleTimeString('zh-CN', { hour12: false })} ~ ${seg.leftAt ? new Date(seg.leftAt).toLocaleTimeString('zh-CN', { hour12: false }) : '进行中'}`} className="text-[11px] bg-surface rounded-md px-1.5 py-0.5 tabular-nums whitespace-nowrap text-secondary">
                    #{i + 1} {hm(seg.enteredAt)}~{seg.leftAt ? hm(seg.leftAt) : '进行中'} · {formatHMS(segLive)}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Compact tap-to-switch question list: all questions visible on one screen */}
      <div className="space-y-1.5">
        {qs.map((q, idx) => {
          const active = q.id === session.activeItemId;
          const ms = getItemElapsedMs(session, q.id, clock);
          const visitCount = session.segments.filter((s) => s.itemId === q.id).length;
          const overtime = ms > q.suggestedSeconds * 1000;
          return (
            <button
              key={q.id}
              onClick={() => timerController.switchItem(q.id)}
              data-testid={`shenlun-q-${q.id}`}
              className={`w-full text-left px-3 py-2 rounded-xl border flex items-center justify-between gap-2 transition ${active ? 'bg-accent text-white border-transparent shadow' : 'bg-surface border-line'}`}
            >
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-[13px] leading-tight flex items-center gap-1.5">
                  <span className="opacity-70 text-xs w-4">{idx + 1}.</span>
                  <span className="truncate">{q.name}</span>
                </div>
                <div className="text-[11px] opacity-80 mt-0.5">
                  {q.score}分 · 建议{Math.round(q.suggestedSeconds / 60)}分 · 已进入{visitCount}次{overtime ? ' · 已超建议' : ''}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className={`font-bold tabular-nums text-base ${overtime && !active ? 'text-cinnabar' : ''}`}>{formatHMS(ms)}</div>
                <span className={`w-2 h-2 rounded-full ${active && session.status === 'running' ? 'bg-current live-dot' : active ? 'bg-current opacity-60' : 'bg-current opacity-20'}`} />
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex justify-between items-center pt-0.5">
        <span className="text-[11px] text-muted">点任一行顺手切题，累计不清零</span>
        <div className="flex gap-1.5">
        <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={() => setManagerOpen(true)}>
          <Settings2 size={12} className="inline mr-0.5" />题目/模板
        </button>
        <button className="btn-ghost px-2.5 py-1.5 text-xs" onClick={onNew}>新建训练</button>
        </div>
      </div>

      <ShenlunQuestionManager
        open={managerOpen}
        onClose={() => setManagerOpen(false)}
        initial={qs}
        templates={templates}
        examDurSec={Math.round(session.targetDurationMs / 1000) || examDurSec}
        onDurationApply={(sec) => timerController.editExamDuration(sec)}
        onApply={(next) => timerController.editQuestions(next)}
        toast={toast}
      />
    </div>
  );
}

/** 申论准备页内联编辑器：题数步进/数字输入 + 逐题名称、分值、建议分钟，不用先开弹窗 */
function ShenlunSetupEditor({
  templates,
  questions,
  onQuestionsChange,
  examDurSec,
  selectedTemplateId,
  onSelectTemplate,
}: {
  templates: AnyTimerTemplate[];
  questions: ShenlunQuestion[];
  onQuestionsChange: (q: ShenlunQuestion[]) => void;
  examDurSec: number;
  selectedTemplateId: string;
  onSelectTemplate: (id: string, qs: ShenlunQuestion[], dur: number) => void;
}) {
  const { toast } = useApp();

  const setCount = (raw: number) => {
    const n = Math.max(1, Math.min(20, Math.round(raw || 1)));
    if (n === questions.length) return;
    if (n < questions.length) {
      onQuestionsChange(questions.slice(0, n));
    } else {
      const next = [...questions];
      for (let i = questions.length; i < n; i++) {
        const q = makeExtraShenlunQuestion(i);
        q.id = `${q.id}-${i}`;
        next.push(q);
      }
      onQuestionsChange(next);
    }
  };

  const distributeTime = () => {
    const totalScore = questions.reduce((s, q) => s + Math.max(1, q.score || 1), 0);
    const totalMin = Math.max(1, Math.round(examDurSec / 60));
    const next = questions.map((q) => {
      const mins = Math.max(1, Math.round((totalMin * Math.max(1, q.score || 1)) / totalScore));
      return { ...q, suggestedSeconds: mins * 60 };
    });
    onQuestionsChange(next);
    toast(`已按分值分配 ${totalMin} 分钟`);
  };

  return (
    <div className="mt-2 space-y-1.5 text-left">
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="申论预设题数模板">
        {SHENLUN_PRESET_TEMPLATES.map((preset) => {
          const active = selectedTemplateId === preset.id;
          const durMin = Math.round(preset.examDurationSec / 60);
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`shenlun-preset-${preset.questions.length}`}
              aria-pressed={active}
              onClick={() => {
                const dbTpl = templates.find((t) => t.id === preset.id && t.mode === 'shenlun');
                const src = dbTpl && dbTpl.mode === 'shenlun' ? dbTpl : preset;
                onSelectTemplate(preset.id, src.questions.map((q) => ({ ...q })), src.examDurationSec);
              }}
              className={`rounded-xl px-2 py-1 text-center border transition ${active ? 'bg-accent-soft text-accent border-[var(--accent)]' : 'bg-soft text-ink border-line'}`}
            >
              <div className="text-xs font-semibold leading-tight">{preset.shortLabel}</div>
              <div className="text-[11px] text-muted mt-0.5">{durMin}分 · {preset.questions.length}题</div>
            </button>
          );
        })}
      </div>
      <div className="bg-soft rounded-2xl p-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-medium text-ink">题目数量</span>
          <div className="flex items-center gap-1.5">
            <button type="button" aria-label="减少题目数量" data-testid="shenlun-q-minus" className="w-8 h-8 rounded-xl bg-surface border border-line flex items-center justify-center disabled:opacity-40" disabled={questions.length <= 1} onClick={() => setCount(questions.length - 1)}>
              <Minus size={15} />
            </button>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={20}
              aria-label="申论题目数量"
              data-testid="shenlun-q-count-input"
              value={questions.length}
              onChange={(e) => setCount(Number(e.target.value))}
              className="w-14 h-8 text-center text-base font-semibold tabular-nums bg-surface border border-line rounded-xl"
            />
            <button type="button" aria-label="增加题目数量" data-testid="shenlun-q-plus" className="w-8 h-8 rounded-xl bg-surface border border-line flex items-center justify-center disabled:opacity-40" disabled={questions.length >= 20} onClick={() => setCount(questions.length + 1)}>
              <Plus size={15} />
            </button>
          </div>
        </div>

        <div className="mt-1.5 grid grid-cols-[1fr_48px_54px_30px] items-center gap-1.5 text-[11px] text-muted px-1">
          <span>题目名称（可直接改）</span>
          <span className="text-center">分值</span>
          <span className="text-center">分钟</span>
          <span />
        </div>
        <div className="mt-1 space-y-1 max-h-[232px] overflow-y-auto pr-0.5" data-testid="shenlun-setup-questions">
          {questions.map((q, i) => (
            <div key={q.id} className="grid grid-cols-[1fr_48px_54px_30px] items-center gap-1.5 bg-surface rounded-xl p-1 border border-line">
              <input
                value={q.name}
                aria-label={`第${i + 1}题名称`}
                onChange={(e) => onQuestionsChange(questions.map((x) => (x.id === q.id ? { ...x, name: e.target.value } : x)))}
                className="px-2 py-1 text-xs min-w-0 bg-transparent"
              />
              <input
                type="number"
                min={0}
                value={q.score}
                aria-label={`第${i + 1}题分值`}
                onChange={(e) => onQuestionsChange(questions.map((x) => (x.id === q.id ? { ...x, score: Math.max(0, Number(e.target.value) || 0) } : x)))}
                className="w-full px-1 py-1 text-xs text-center tabular-nums bg-transparent"
              />
              <input
                type="number"
                min={1}
                value={Math.round(q.suggestedSeconds / 60)}
                aria-label={`第${i + 1}题建议用时分钟`}
                onChange={(e) => onQuestionsChange(questions.map((x) => (x.id === q.id ? { ...x, suggestedSeconds: Math.max(1, Math.round(Number(e.target.value) || 1)) * 60 } : x)))}
                className="w-full px-1 py-1 text-xs text-center tabular-nums bg-transparent"
              />
              <button
                type="button"
                aria-label={`删除第${i + 1}题`}
                disabled={questions.length <= 1}
                onClick={() => onQuestionsChange(questions.filter((x) => x.id !== q.id))}
                className="h-8 w-[30px] flex items-center justify-center rounded-lg disabled:opacity-30 text-cinnabar"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between mt-1.5 gap-2">
          <button type="button" data-testid="shenlun-add-q" className="btn-accent-soft px-3 py-1 !min-h-[32px] text-xs" onClick={() => setCount(questions.length + 1)} disabled={questions.length >= 20}>
            + 加一题
          </button>
          <button type="button" data-testid="shenlun-distribute-time" className="btn-ghost px-2.5 py-1 !min-h-[32px] text-xs" onClick={distributeTime}>
            按分值均摊 {Math.round(examDurSec / 60)} 分钟
          </button>
        </div>
      </div>
    </div>
  );
}

function ShenlunQuestionManager({
  open,
  onClose,
  initial,
  templates,
  examDurSec,
  onDurationApply,
  onApply,
  toast,
}: {
  open: boolean;
  onClose: () => void;
  initial: ShenlunQuestion[];
  templates: AnyTimerTemplate[];
  examDurSec: number;
  onDurationApply?: (sec: number) => void;
  onApply: (qs: ShenlunQuestion[]) => void;
  toast: (m: string) => void;
}) {
  const [list, setList] = useState<ShenlunQuestion[]>([]);
  const [tplName, setTplName] = useState('');
  const [durMin, setDurMin] = useState(Math.max(1, Math.round(examDurSec / 60)));
  useEffect(() => {
    if (open) {
      setList(JSON.parse(JSON.stringify(initial)));
      setDurMin(Math.max(1, Math.min(600, Math.round(examDurSec / 60) || 90)));
    }
  }, [open]);

  const cleanDurSec = () => Math.max(1, Math.min(600, Math.round(durMin) || 1)) * 60;

  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    setList(next);
  };

  return (
    <Modal open={open} title="申论题目与模板管理" onClose={onClose} wide>
      <div className="space-y-2.5 text-xs">
        <div className="bg-soft p-3 rounded-xl flex items-center justify-between gap-2 flex-wrap">
          <span className="font-medium text-sm">整场考试时长（分钟）</span>
          <div className="flex items-center gap-1.5">
            <MinuteNumberInput value={durMin} onChange={setDurMin} ariaLabel="管理弹窗考试时长分钟" testId="manager-exam-duration" className="w-20 px-2 py-1.5 text-center bg-surface rounded-lg border border-line" />
            {[60, 90, 120, 180].map((m) => (
              <button key={m} type="button" onClick={() => setDurMin(m)} className={`px-2 py-1 rounded-lg text-[11px] ${durMin === m ? 'bg-accent-soft text-accent' : 'btn-ghost'}`}>{m}</button>
            ))}
          </div>
        </div>
        <button
          className="btn-accent-soft px-3 py-2 w-full"
          onClick={() => setList([...list, { id: `slq-${Date.now()}`, name: `第${list.length + 1}题（自定义）`, score: 15, suggestedSeconds: 1500 }])}
        >
          + 新增申论题目
        </button>
        <div className="max-h-72 overflow-y-auto space-y-2">
          {list.map((q, i) => (
            <div key={q.id} className="bg-soft p-2.5 rounded-xl space-y-1.5">
              <div className="flex items-center gap-1.5">
                <input value={q.name} onChange={(e) => setList(list.map((x) => (x.id === q.id ? { ...x, name: e.target.value } : x)))} className="flex-1 px-2 py-1 text-xs" aria-label="题目名称" />
                <button className="btn-ghost p-1" aria-label="上移题目" onClick={() => move(i, -1)}><ArrowUp size={13} /></button>
                <button className="btn-ghost p-1" aria-label="下移题目" onClick={() => move(i, 1)}><ArrowDown size={13} /></button>
                <button className="btn-ghost p-1" aria-label="删除题目" onClick={() => setList(list.filter((x) => x.id !== q.id))}><Trash2 size={13} className="text-cinnabar" /></button>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-secondary">
                <label>分值 <input type="number" value={q.score} onChange={(e) => setList(list.map((x) => (x.id === q.id ? { ...x, score: Number(e.target.value) } : x)))} className="w-14 px-1 py-0.5 ml-1" /></label>
                <label>建议用时(分钟) <input type="number" value={Math.round(q.suggestedSeconds / 60)} onChange={(e) => setList(list.map((x) => (x.id === q.id ? { ...x, suggestedSeconds: Math.max(1, Number(e.target.value)) * 60 } : x)))} className="w-16 px-1 py-0.5 ml-1" /></label>
              </div>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <input placeholder="自定义申论模板名" value={tplName} onChange={(e) => setTplName(e.target.value)} className="flex-1 px-2.5 py-2" />
          <button
            className="btn-accent-soft px-3 py-2"
            onClick={async () => {
              if (!tplName.trim()) return toast('请填写模板名称');
              await db.timerTemplates.put({ id: `tpl-shenlun-${Date.now()}`, mode: 'shenlun', name: tplName.trim(), examDurationSec: cleanDurSec(), questions: list, updatedAt: new Date().toISOString() });
              toast(`申论模板「${tplName}」已保存`);
              setTplName('');
            }}
          >
            保存模板
          </button>
        </div>
        {templates.filter((t) => t.mode === 'shenlun').length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {templates.filter((t) => t.mode === 'shenlun').map((t) => (
              <button
                key={t.id}
                className="btn-ghost px-2 py-1 text-[11px]"
                onClick={() => {
                  if (t.mode === 'shenlun') {
                    setList(JSON.parse(JSON.stringify(t.questions)));
                    setDurMin(Math.max(1, Math.round(t.examDurationSec / 60)));
                  }
                }}
              >
                载入：{t.name}
              </button>
            ))}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button className="btn-ghost px-4 py-2" onClick={onClose}>取消</button>
          <button className="btn-primary px-4 py-2" onClick={() => { onApply(list); onDurationApply?.(cleanDurSec()); onClose(); }}>应用修改</button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------- Free Workbench ----------------

function FreeWorkbench({ session, onNew, onFinish }: { session: TimerSessionState | null; onNew: () => void; onFinish: () => void }) {
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'countup' | 'countdown'>('countup');
  const [minutes, setMinutes] = useState(25);

  if (!session) {
    return (
      <div className="mt-3 surface-card p-5 text-center space-y-3">
        <div className="font-semibold">自由计时工作台</div>
        <p className="text-xs text-muted">支持正计时 / 倒计时、自定义多任务切换、任务完成与历史记录。</p>
        <button className="btn-primary w-full py-3 text-sm" onClick={onNew}>进入自由计时</button>
      </div>
    );
  }

  const clock = nowClock();
  return (
    <div className="mt-3 space-y-3">
      <TopTimerCard session={session} onFinish={onFinish} />
      <div className="surface-card p-4 space-y-2.5">
        <div className="text-xs font-semibold">添加计时任务</div>
        <div className="flex flex-wrap gap-2 text-xs">
          <input placeholder="任务名称，如 资料分析刷题" value={name} onChange={(e) => setName(e.target.value)} className="flex-1 min-w-[140px] px-2.5 py-2" />
          <select value={mode} onChange={(e) => setMode(e.target.value as any)} className="px-2 py-2">
            <option value="countup">正计时</option>
            <option value="countdown">倒计时</option>
          </select>
          {mode === 'countdown' && (
            <input type="number" min={1} value={minutes} onChange={(e) => setMinutes(Math.max(1, Number(e.target.value)))} className="w-20 px-2 py-2" aria-label="倒计时时长分钟" />
          )}
          <button className="btn-accent-soft px-3 py-2" onClick={() => { timerController.addFreeTask(name, mode, mode === 'countdown' ? minutes * 60 : 0); setName(''); }}>
            添加
          </button>
        </div>
      </div>

      <div className="space-y-2.5">
        {(session.freeTasks || []).map((t) => {
          const ms = getItemElapsedMs(session, t.id, clock);
          const targetMs = t.targetSeconds * 1000;
          const remaining = Math.max(0, targetMs - ms);
          const selected = session.activeItemId === t.id;
          return (
            <div key={t.id} className={`surface-card p-4 ${selected ? 'border-2' : ''}`} style={selected ? { borderColor: 'var(--accent)' } : {}}>
              <div className="flex items-center justify-between">
                <div>
                  <div className="font-semibold text-sm">{t.name}</div>
                  <div className="text-[11px] text-muted mt-0.5">
                    {t.mode === 'countdown' ? `倒计时目标 ${Math.round(t.targetSeconds / 60)} 分钟` : '正计时'} · {t.status === 'done' ? '已完成' : selected ? '当前任务' : '待开始/已切换'}
                  </div>
                </div>
                <div className="text-right">
                  <div className={`text-xl font-bold tabular-nums ${t.mode === 'countdown' && ms >= targetMs ? 'text-cinnabar' : ''}`}>
                    {t.mode === 'countdown' ? `剩 ${formatHMS(remaining)}` : formatHMS(ms)}
                  </div>
                  {t.mode === 'countdown' && <div className="text-[11px] text-muted">已用 {formatHMS(ms)}</div>}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                {t.status !== 'done' && (
                  <>
                    <button className="btn-accent-soft px-3 py-1.5" onClick={() => timerController.switchItem(t.id)}>切换至此任务</button>
                    <button className="btn-ghost px-3 py-1.5" onClick={() => timerController.completeFreeTask(t.id)}>
                      <CheckCircle2 size={12} className="inline mr-1" />完成任务
                    </button>
                  </>
                )}
                <button className="btn-ghost px-3 py-1.5" onClick={() => timerController.resetFreeTask(t.id)}>重置本任务</button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
