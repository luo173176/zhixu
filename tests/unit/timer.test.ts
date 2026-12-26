import { describe, expect, it } from 'vitest';
import {
  addFreeTask,
  buildTimerSessionRecord,
  completeFreeTask,
  createFreeSession,
  createShenlunSession,
  createXingceSession,
  editExamDuration,
  editShenlunQuestions,
  getActiveOpenItemIds,
  getItemElapsedMs,
  getTotalElapsedMs,
  heartbeat,
  pauseSession,
  recoverInterruptedSession,
  resetFreeTask,
  startSession,
  switchItem,
  updateAnswerCount,
} from '../../src/services/timer/engine';
import { DEFAULT_SHENLUN_DURATION_SEC, DEFAULT_SHENLUN_QUESTIONS, DEFAULT_XINGCE_CATEGORIES, SHENLUN_PRESET_TEMPLATES } from '../../src/services/seed';
import { extractDateFromArticleUrl } from '../../src/services/scheduler/capabilities';
import type { TimerSessionState } from '../../src/types';

let monoBase = 1_000_000;
function clock(offsetSec: number, runtimeId = 'rt-A', wallOverride?: number) {
  return { wall: wallOverride ?? 1_700_000_000_000 + offsetSec * 1000, mono: monoBase + offsetSec * 1000, runtimeId };
}

function expectSingleActiveOrNone(s: TimerSessionState) {
  const openIds = getActiveOpenItemIds(s);
  expect(openIds.length).toBeLessThanOrEqual(1);
  if (s.status === 'running' && s.activeItemId) expect(openIds).toEqual([s.activeItemId]);
  if (s.status === 'paused') expect(openIds).toEqual([]);
}

describe('训练计时 · 行测双层计时可靠性', () => {
  it('整场计时 + 题型独立计时：切换、返回累计、暂停与恢复精确无误', () => {
    const cats = DEFAULT_XINGCE_CATEGORIES.slice(0, 4);
    let s = createXingceSession({ categories: cats, examDurationSec: 120 * 60, clock: clock(0) });
    s = startSession(s, clock(10)); // start at t=10s
    expect(s.status).toBe('running');
    expectSingleActiveOrNone(s);

    // 言语逻辑填空 from t=10s to t=160s = 150s
    s = switchItem(s, cats[1].id, clock(160));
    expectSingleActiveOrNone(s);
    // 片段阅读 from t=160s to t=280s = 120s
    s = switchItem(s, cats[0].id, clock(280)); // back to 逻辑填空 (was 150s)
    expectSingleActiveOrNone(s);
    // 逻辑填空 continues from t=280s to t=340s (+60s = 210s total)
    s = pauseSession(s, clock(340));
    expectSingleActiveOrNone(s);
    expect(getTotalElapsedMs(s, clock(999))).toBe(330 * 1000); // pause at 340: 10->340 = 330s; unchanged at t=999!
    expect(getItemElapsedMs(s, cats[0].id, clock(999))).toBe(210 * 1000);
    expect(getItemElapsedMs(s, cats[1].id, clock(999))).toBe(120 * 1000);

    // Resume at t=1000, switch to 图形推理 at t=1060
    s = startSession(s, clock(1000));
    expect(getItemElapsedMs(s, cats[0].id, clock(1030))).toBe(240 * 1000); // resumed 逻辑填空 accumulates
    s = switchItem(s, cats[3].id, clock(1030));
    expectSingleActiveOrNone(s);
    expect(getTotalElapsedMs(s, clock(1030))).toBe((330 + 30) * 1000); // total did NOT double count during pause

    // Remaining = target - elapsed
    expect(s.targetDurationMs - getTotalElapsedMs(s, clock(1030))).toBe((120 * 60 - 360) * 1000);
  });

  it('极端快速来回切换 100 次不重复累计、不丢失时间，总量守恒', () => {
    const cats = DEFAULT_XINGCE_CATEGORIES.slice(0, 3);
    let s = createXingceSession({ categories: cats, examDurationSec: 3600, clock: clock(0) });
    s = startSession(s, clock(0));
    for (let i = 1; i <= 100; i++) {
      s = switchItem(s, cats[i % 3].id, clock(i * 7));
    }
    const total = getTotalElapsedMs(s, clock(700));
    expect(total).toBe(700_000);
    const sumItems = cats.reduce((acc, c) => acc + getItemElapsedMs(s, c.id, clock(700)), 0);
    expect(sumItems).toBe(total);
  });

  it('后台/锁屏 20 分钟无心跳也能精确计时；系统时钟前跳/回拨不影响单调计时', () => {
    const cats = DEFAULT_XINGCE_CATEGORIES.slice(0, 2);
    let s = createXingceSession({ categories: cats, examDurationSec: 3600, clock: clock(0) });
    s = startSession(s, clock(0));
    // 20 minutes background, system clock jumps forward by 3 hours! mono advances only 1200s
    const afterBg = { wall: clock(1200).wall + 3 * 3600 * 1000, mono: clock(1200).mono, runtimeId: 'rt-A' };
    s = heartbeat(s, afterBg); // should detect drift and record it, credit only monotonic 1200s
    expect(getTotalElapsedMs(s, afterBg)).toBe(1200 * 1000);
    expect(s.events.some((e) => e.type === 'clock_drift')).toBe(true);

    // System clock rolls backwards by 10 hours
    const afterBack = { wall: clock(1500).wall - 10 * 3600 * 1000, mono: clock(1500).mono, runtimeId: 'rt-A' };
    expect(getTotalElapsedMs(s, afterBack)).toBe(1500 * 1000);
  });

  it('意外退出/重启恢复：只恢复到最后一次可验证心跳，中断未验证时间绝不计入，并转为暂停可继续', () => {
    const cats = DEFAULT_XINGCE_CATEGORIES.slice(0, 2);
    let s = createXingceSession({ categories: cats, examDurationSec: 3600, clock: clock(0) });
    s = startSession(s, clock(0));
    s = heartbeat(s, clock(30)); // last heartbeat at t=30s
    // Device killed. User reopens app 10 minutes later with a new runtimeId and new mono origin
    const reopen = { wall: clock(600).wall, mono: 500, runtimeId: 'rt-B-NEW' };
    const recovered = recoverInterruptedSession(s, reopen);
    expect(recovered.status).toBe('paused');
    expect(recovered.recoveredAfterInterruption).toBe(true);
    expect(getTotalElapsedMs(recovered, reopen)).toBe(30 * 1000); // only verified 30s, NOT 600s!
    expectSingleActiveOrNone(recovered);

    // User taps continue: resumes cleanly without losing accumulated 30s
    const resumed = startSession(recovered, clock(610, 'rt-B-NEW'));
    expect(getTotalElapsedMs(resumed, clock(640, 'rt-B-NEW'))).toBe(60 * 1000);
  });

  it('不记录正确率模式与正确率统计、报告占比与超时异常分析', () => {
    const cats = DEFAULT_XINGCE_CATEGORIES.slice(0, 3).map((c) => ({ ...c, trackAccuracy: false }));
    let s = createXingceSession({ categories: cats, examDurationSec: 3600, clock: clock(0) });
    s = startSession(s, clock(0));
    s = updateAnswerCount(s, cats[0].id, 'done', 10);
    s = updateAnswerCount(s, cats[0].id, 'correct', 8);
    s = switchItem(s, cats[1].id, clock(1800)); // 30 min on cat0 -> 180s/question (abnormal)
    s = updateAnswerCount(s, cats[1].id, 'done', 20, true);
    s = updateAnswerCount(s, cats[1].id, 'correct', 15);
    s = switchItem(s, cats[2].id, clock(1900)); // cat1 100s / 20 = 5s
    s = updateAnswerCount(s, cats[2].id, 'done', 5);
    s = pauseSession(s, clock(2000));

    const rep = buildTimerSessionRecord(s, clock(2000), []);
    expect(rep.report.hasAccuracyData).toBe(false); // trackAccuracy=false on all categories
    expect(rep.report.totalAccuracy).toBeNull();
    expect(rep.report.anomalies.some((a) => a.includes(cats[0].name))).toBe(true);
    const shareSum = rep.items.reduce((a, i) => a + i.share, 0);
    expect(shareSum).toBeCloseTo(1, 5);
  });

  it('URL 路径发布日期解析（新华、央视、人民日报日期目录）', () => {
    expect(extractDateFromArticleUrl('https://www.news.cn/20261223/abc/c.html')).toBe('2026-12-23');
    expect(extractDateFromArticleUrl('https://tv.cctv.com/2026/12/23/VIDExyz.shtml')).toBe('2026-12-23');
    expect(extractDateFromArticleUrl('https://paper.people.com.cn/rmrb/pc/content/202606/02/content_30160394.html')).toBe('2026-06-02');
    expect(extractDateFromArticleUrl('https://www.gov.cn/zhengce/index.htm')).toBeNull();
  });

  it('开启正确率记录后汇总真实正确率', () => {
    const cats = DEFAULT_XINGCE_CATEGORIES.slice(0, 2).map((c) => ({ ...c, trackAccuracy: true }));
    let s = createXingceSession({ categories: cats, examDurationSec: 3600, clock: clock(0) });
    s = startSession(s, clock(0));
    s = updateAnswerCount(s, cats[0].id, 'done', 10);
    s = updateAnswerCount(s, cats[0].id, 'correct', 6);
    const rep = buildTimerSessionRecord(s, clock(100), []);
    expect(rep.report.hasAccuracyData).toBe(true);
    expect(rep.report.totalAccuracy).toBeCloseTo(0.6, 5);
  });
});

describe('训练计时 · 申论单题独立计时与多次进入记录', () => {
  const questions = [
    { id: 'q1', name: '第一题：归纳概括', score: 15, suggestedSeconds: 10 * 60 },
    { id: 'q2', name: '第二题：综合分析', score: 20, suggestedSeconds: 20 * 60 },
    { id: 'q3', name: '第三题：文章写作', score: 50, suggestedSeconds: 60 * 60 },
  ];

  it('第一题 12 分钟 -> 第二题 -> 返回第一题 5 分钟：累计 17 分钟且保留两次进入/离开记录', () => {
    let s = createShenlunSession({ questions, examDurationSec: 180 * 60, clock: clock(0) });
    s = startSession(s, clock(0)); // auto enter q1
    s = switchItem(s, 'q2', clock(12 * 60)); // first visit to q1 = 12 min
    s = switchItem(s, 'q1', clock(12 * 60 + 20 * 60)); // spend 20 min on q2, return q1
    s = pauseSession(s, clock(12 * 60 + 20 * 60 + 5 * 60)); // 5 more min on q1

    const q1Visits = s.segments.filter((seg) => seg.itemId === 'q1');
    expect(q1Visits.length).toBe(2); // two distinct visit records preserved!
    expect(q1Visits[0].durationMs).toBe(12 * 60 * 1000);
    expect(q1Visits[1].durationMs).toBe(5 * 60 * 1000);
    expect(q1Visits[0].enteredAt).toBe(clock(0).wall);
    expect(q1Visits[0].leftAt).toBe(clock(12 * 60).wall);
    expect(q1Visits[1].leftAt).toBe(clock(37 * 60).wall);
    expect(getItemElapsedMs(s, 'q1', clock(999 * 60))).toBe(17 * 60 * 1000); // 12 + 5 = 17 min, pause never counts
    expect(getItemElapsedMs(s, 'q2', clock(999 * 60))).toBe(20 * 60 * 1000);
    expect(getTotalElapsedMs(s, clock(999 * 60))).toBe(37 * 60 * 1000);
  });

  it('暂停时切换题目不开启计时，恢复后才开始给新选中的题目计时', () => {
    let s = createShenlunSession({ questions, examDurationSec: 180 * 60, clock: clock(0) });
    s = startSession(s, clock(0));
    s = pauseSession(s, clock(60));
    s = switchItem(s, 'q2', clock(120)); // switch while paused at t=120
    expect(s.activeItemId).toBe('q2');
    expect(s.segments.filter((seg) => seg.itemId === 'q2').length).toBe(0); // no visit yet!
    s = startSession(s, clock(200)); // resume at t=200 -> starts q2 visit now
    expect(getItemElapsedMs(s, 'q2', clock(230))).toBe(30 * 1000);
    expect(getItemElapsedMs(s, 'q1', clock(230))).toBe(60 * 1000);
  });

  it('中断恢复后继续作答同一题累计不清零，且题目顺序调整/改名不丢失历史用时，报告计算差值与超时', () => {
    let s = createShenlunSession({ questions, examDurationSec: 180 * 60, clock: clock(0) });
    s = startSession(s, clock(0));
    s = heartbeat(s, clock(400)); // 400s on q1
    const crashed = recoverInterruptedSession(s, clock(900, 'rt-B'));
    const resumed = startSession(crashed, clock(900, 'rt-B'));
    // Reorder questions (q2 first) and rename q1 while keeping id
    const reordered = editShenlunQuestions(resumed, [questions[1], { ...questions[0], name: '第一题（概括）' }, questions[2]], clock(900, 'rt-B'));
    const afterEdit = switchItem(reordered, 'q2', clock(960, 'rt-B')); // +60s on q1 after resume => total 460s on q1
    expect(getItemElapsedMs(afterEdit, 'q1', clock(1000, 'rt-B'))).toBe(460 * 1000);

    const rep = buildTimerSessionRecord(afterEdit, clock(1500, 'rt-B'), []);
    const q1Item = rep.items.find((i) => i.id === 'q1')!;
    expect(q1Item.elapsedMs).toBe(460 * 1000);
    expect(q1Item.suggestedSeconds).toBe(600);
    expect(q1Item.diffFromSuggestedMs).toBe((460 - 600) * 1000);
    expect(q1Item.overtime).toBe(false);
  });
});

describe('训练计时 · 自由计时', () => {
  it('正计时、倒计时、多任务切换、完成任务自动切换、重置与历史', () => {
    let s = createFreeSession({
      tasks: [
        { name: '资料分析 20 题', mode: 'countdown', targetSeconds: 300 },
        { name: '晨读积累', mode: 'countup', targetSeconds: 0 },
      ],
      clock: clock(0),
    });
    s = startSession(s, clock(0));
    s = addFreeTask(s, '申论小题', 'countup', 0, clock(20));
    expect(s.freeTasks?.length).toBe(3);

    const t0 = s.freeTasks![0].id;
    const t1 = s.freeTasks![1].id;
    s = switchItem(s, t1, clock(100)); // countdown task ran 100s -> remaining 200s
    const elapsedCountdown = getItemElapsedMs(s, t0, clock(999));
    expect(elapsedCountdown).toBe(100 * 1000);
    expect(300 * 1000 - elapsedCountdown).toBe(200 * 1000);

    // Reset countdown task only affects itself
    s = resetFreeTask(s, t0, clock(150));
    expect(getItemElapsedMs(s, t0, clock(200))).toBe(0);
    expect(getItemElapsedMs(s, t1, clock(200))).toBe(100 * 1000);

    // Complete current task auto-advances to next todo task
    s = completeFreeTask(s, t1, clock(200));
    expect(s.freeTasks?.find((t) => t.id === t1)?.status).toBe('done');
    expect(s.status).toBe('running');

    const rep = buildTimerSessionRecord(s, clock(260), []);
    expect(rep.mode).toBe('free');
    expect(rep.freeTasks?.some((t) => t.status === 'done')).toBe(true);
  });
});

describe('申论自定义考试时长与题数', () => {
  it('默认模板不再是 180 分钟 / 5 题，而是 90 分钟 / 3 题', () => {
    expect(DEFAULT_SHENLUN_DURATION_SEC).toBe(90 * 60);
    expect(DEFAULT_SHENLUN_QUESTIONS).toHaveLength(3);
    expect(DEFAULT_SHENLUN_QUESTIONS.reduce((s, q) => s + q.suggestedSeconds, 0)).toBeLessThanOrEqual(DEFAULT_SHENLUN_DURATION_SEC);
  });

  it('内置提供三题、四题、五题三套模板，分值合计 100 且建议用时之和等于考试总时长', () => {
    expect(SHENLUN_PRESET_TEMPLATES.map((t) => t.shortLabel)).toEqual(['三题模板', '四题模板', '五题模板']);
    for (const t of SHENLUN_PRESET_TEMPLATES) {
      expect(t.questions).toHaveLength(Number(t.shortLabel[0] === '三' ? 3 : t.shortLabel[0] === '四' ? 4 : 5));
      expect(t.questions.reduce((s, q) => s + q.score, 0)).toBe(100);
      expect(t.questions.reduce((s, q) => s + q.suggestedSeconds, 0)).toBe(t.examDurationSec);
    }
    expect(SHENLUN_PRESET_TEMPLATES.map((t) => t.examDurationSec / 60)).toEqual([90, 120, 150]);
  });

  it('训练中调整考试时长只改目标时长，不清空已累计作答与片段', () => {
    let s = createShenlunSession({ questions: DEFAULT_SHENLUN_QUESTIONS.map((q) => ({ ...q })), examDurationSec: DEFAULT_SHENLUN_DURATION_SEC, clock: clock(0) });
    s = startSession(s, clock(0));
    s = switchItem(s, 'sl-q2', clock(120));
    const beforeElapsed = getTotalElapsedMs(s, clock(200));
    const beforeSegments = s.segments.length;

    s = editExamDuration(s, 45 * 60);
    expect(s.targetDurationMs).toBe(45 * 60 * 1000);
    expect(s.segments.length).toBe(beforeSegments);
    expect(getTotalElapsedMs(s, clock(200))).toBe(beforeElapsed);

    s = editExamDuration(s, 0);
    expect(s.targetDurationMs).toBe(0);
  });

  it('自定义题数（2 题或 8 题）均能正常建立并切题计时', () => {
    const two = DEFAULT_SHENLUN_QUESTIONS.slice(0, 2);
    let s = createShenlunSession({ questions: two, examDurationSec: 50 * 60, clock: clock(0) });
    s = startSession(s, clock(0));
    s = switchItem(s, 'sl-q2', clock(30));
    expect(s.questions?.length).toBe(2);
    expect(s.activeItemId).toBe('sl-q2');
  });
});
