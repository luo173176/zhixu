import { describe, expect, it, beforeEach } from 'vitest';
import { db, kvSet } from '../../src/db/database';
import { defaultSettings, ensureSeeded } from '../../src/services/seed';
import { TaskScheduler, TaskExecutionError } from '../../src/services/scheduler/taskScheduler';
import { AIService } from '../../src/services/ai/aiService';
import { SearchService } from '../../src/services/search/searchService';
import { buildBackup, restoreBackup, sanitizeProviderSecrets } from '../../src/services/data/backup';
import {
  createXingceSession,
  editXingceCategories,
  getActiveOpenItemIds,
  getItemElapsedMs,
  getTotalElapsedMs,
  buildTimerSessionRecord,
  startSession,
  type ClockReading,
} from '../../src/services/timer/engine';
import type { AIProviderConfig } from '../../src/types';

describe('代码审查缺陷修复回归测试', () => {
  beforeEach(async () => {
    await ensureSeeded();
    await kvSet('app_settings', defaultSettings());
    await Promise.all([db.dailyContents.clear(), db.tasks.clear()]);
  });

  function makeMockAI(transport: (req: any) => any, overrides: Partial<AIProviderConfig> = {}) {
    const provider: AIProviderConfig = {
      id: 'mock-p',
      name: 'MockP',
      type: 'openai-compatible',
      baseUrl: 'http://mock/v1',
      apiKey: '',
      models: [{ id: 'model-x', contextWindow: 32000, supportsJson: true, supportsStream: false, supportsTools: false, supportsVision: false }],
      defaultModel: 'model-x',
      enabled: true,
      priority: 1,
      timeoutMs: 5000,
      maxRetries: 0,
      createdAt: '',
      updatedAt: '',
      ...overrides,
    };
    const svc = new AIService({ getProviders: async () => [provider], transport, logger: () => {} });
    return { svc, provider };
  }

  it('P0：同一模块并发 runDaily 合并为单次执行，不重复调用 AI、不覆盖版本', async () => {
    let aiCalls = 0;
    const { svc } = makeMockAI(async () => {
      aiCalls++;
      await new Promise((r) => setTimeout(r, 120));
      return {
        status: 200,
        headers: {},
        text: JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ concept: '机会成本', field: '经济学', storyTitle: '并发测试寓言', story: '原创寓言故事内容长度足够用于并发去重测试的合法篇幅要求。'.repeat(6), explanation: '概念解释内容。', mapping: [{ storyElement: '甲', conceptMeaning: '要素一' }, { storyElement: '乙', conceptMeaning: '要素二' }], realLifeApplication: '应用说明', examValue: '考试价值', transferableThinking: '迁移思考' }) } }],
          usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 },
        }),
      };
    });
    const search = new SearchService({ getProviders: async () => [], logger: () => {} });
    const sched = new TaskScheduler({ ai: svc, search });
    const [r1, r2] = await Promise.all([sched.runDaily('fable', { forceRefresh: true }), sched.runDaily('fable', { forceRefresh: true })]);
    expect(aiCalls).toBe(1); // only ONE real AI generation!
    expect(r1.content.id).toBe(r2.content.id);
    expect((await db.dailyContents.where('moduleId').equals('fable').count())).toBe(1);
  });

  it('P1：僵尸非终态任务可由 recoverStaleTasks 清理，取消任务立即落库并释放锁', async () => {
    const stale = {
      id: 'zombie-task-1',
      moduleId: 'idiom',
      dateKey: '2026-12-24',
      forceRefresh: false,
      status: 'generating',
      steps: [],
      citations: [],
      warnings: [],
      createdAt: new Date(Date.now() - 3600000).toISOString(),
      updatedAt: new Date(Date.now() - 3600000).toISOString(),
    } as any;
    await db.tasks.put(stale);
    const cleaned = await new TaskScheduler().recoverStaleTasks();
    expect(cleaned).toBe(1);
    expect((await db.tasks.get('zombie-task-1'))?.status).toBe('failed');

    // Cancel running task updates DB immediately and aborts AI transport signal
    let transportSawAbort = false;
    const { svc } = makeMockAI(async (req: any) => {
      return new Promise((resolve, reject) => {
        req.signal?.addEventListener('abort', () => {
          transportSawAbort = true;
          reject(new Error('aborted'));
        });
      });
    });
    const search = new SearchService({ getProviders: async () => [], logger: () => {} });
    const sched = new TaskScheduler({ ai: svc, search });
    const runPromise = sched.runDaily('fable', { forceRefresh: true }).catch((e) => e);
    await new Promise((r) => setTimeout(r, 60));
    await sched.cancelModule('fable');
    const err = await runPromise;
    expect(err).toBeInstanceOf(TaskExecutionError);
    expect(transportSawAbort).toBe(true);
    const tasks = await db.tasks.where('moduleId').equals('fable').toArray();
    expect(tasks.every((t) => t.status === 'failed')).toBe(true);
  });

  it('P1：备份默认脱敏清理 options.headersJson 中的认证头，replace 清空空表且保留本机已有 Key', async () => {
    const rawRow = {
      id: 'sp-hdr-test',
      pluginId: 'custom',
      name: '自定义带头',
      apiKey: 'secret-key-123',
      options: { headersJson: JSON.stringify({ Authorization: 'Bearer {{apiKey}}', 'X-Api-Key': 'raw-key-here', 'X-Trace': 'keep-me' }) },
    } as any;
    const clean = sanitizeProviderSecrets(rawRow);
    expect(clean.apiKey).toBe('');
    const parsedHeaders = JSON.parse(clean.options.headersJson || '{}');
    expect(parsedHeaders.Authorization).toBeUndefined();
    expect(parsedHeaders['X-Api-Key']).toBeUndefined();
    expect(parsedHeaders['X-Trace']).toBe('keep-me');

    // Set known key in DB and build no-key backup, then replace
    await db.searchProviders.put({ ...rawRow, options: { ...rawRow.options, headersJson: '' } });
    await db.aiProviders.put({
      id: 'ai-key-preserve-test', name: 'P', type: 'openai-compatible', baseUrl: 'http://x', apiKey: 'keep-this-key',
      models: [], defaultModel: 'm', enabled: true, priority: 1, timeoutMs: 5000, maxRetries: 1, createdAt: '', updatedAt: '',
    });
    const b = await buildBackup(false);
    // Inject a provider with empty apiKey into backup & add an empty-table replace test on favorites
    const providerInB = b.tables.aiProviders.find((p) => p.id === 'ai-key-preserve-test')!;
    expect(providerInB.apiKey).toBe('');
    await db.favorites.clear();
    await db.favorites.add({ id: 'fav-old-leftover', moduleId: 'idiom', itemKey: 'x', title: '旧收藏', subtitle: '', payload: {}, createdAt: '' });
    b.tables.favorites = []; // empty table in backup under replace mode must clear local favorites

    await restoreBackup(b, 'replace');
    expect(await db.favorites.count()).toBe(0); // cleared even though rows empty!
    expect((await db.aiProviders.get('ai-key-preserve-test'))?.apiKey).toBe('keep-this-key'); // preserved key!
    await db.aiProviders.delete('ai-key-preserve-test');
    await db.searchProviders.delete('sp-hdr-test');
  });

  it('P1：计时运行中删除/隐藏当前题型关闭旧片段并为新题型开启，报告分项和等于总用时', () => {
    const clock = (sec: number): ClockReading => ({ wall: 1_700_000_000_000 + sec * 1000, mono: sec * 1000, runtimeId: 'rt-test' });
    const cats = [
      { id: 'a', group: '言语理解', name: '言语理解', hidden: false, trackAccuracy: false },
      { id: 'b', group: '判断推理', name: '判断推理', hidden: false, trackAccuracy: false },
    ];
    let s = createXingceSession({ categories: cats, examDurationSec: 3600, clock: clock(0) });
    s = startSession(s, clock(0));
    // At t=10s delete 'a' and add 'c'
    const edited = editXingceCategories(s, [{ ...cats[1] }, { id: 'c', group: '资料分析', name: '资料分析', hidden: false, trackAccuracy: false }], clock(10));
    expect(getActiveOpenItemIds(edited)).toEqual(['b']);
    expect(getItemElapsedMs(edited, 'b', clock(20))).toBe(10 * 1000);
    expect(getItemElapsedMs(edited, 'a', clock(20))).toBe(10 * 1000); // deleted category no longer runs past t=10

    const rep = buildTimerSessionRecord(edited, clock(20), []);
    const sumItems = rep.items.reduce((acc, i) => acc + i.elapsedMs, 0);
    expect(sumItems).toBe(rep.totalElapsedMs); // exact conservation including removed-item historical time
  });

  it('P1：AI 未指定 providerId 但指定 model 时优先选含该模型的渠道；多个 400 参数不支持时合并降级', async () => {
    const orderRes = await makeMockAI(async () => ({}));
    const order = await orderRes.svc.resolveProviderOrder({ model: 'model-x' });
    expect(order[0].model).toBe('model-x');

    // Server rejects response_format then temperature sequentially (2 separate 400s)
    const bodies: any[] = [];
    let attempts = 0;
    const { svc } = makeMockAI(async (req: any) => {
      attempts++;
      const b = JSON.parse(req.body);
      bodies.push(b);
      if (b.response_format) return { status: 400, headers: {}, text: '{"error":{"message":"Unsupported parameter: response_format"}}' };
      if (b.temperature !== undefined) return { status: 400, headers: {}, text: '{"error":{"message":"Unsupported parameter: temperature"}}' };
      return { status: 200, headers: {}, text: JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 5, completion_tokens: 5, total_tokens: 10 } }) };
    });
    const res = await svc.chat('idiom', { messages: [{ role: 'user', content: '测试' }], jsonMode: true });
    expect(res.json).toEqual({ ok: true });
    expect(attempts).toBe(3);
    expect(bodies[2].response_format).toBeUndefined();
    expect(bodies[2].temperature).toBeUndefined();
  });

  it('P1：AI 退避期间取消不再发送下一次计费请求', async () => {
    let calls = 0;
    const { svc } = makeMockAI(async () => {
      calls++;
      return { status: 503, headers: {}, text: 'upstream error' };
    }, { maxRetries: 3 });
    const ac = new AbortController();
    const p = svc.chat('idiom', { messages: [{ role: 'user', content: '测试' }], signal: ac.signal }).catch((e) => e);
    setTimeout(() => ac.abort(), 40);
    const err = await p;
    expect(err.kind).toBe('aborted');
    await new Promise((r) => setTimeout(r, 1000));
    expect(calls).toBe(1); // never fired second request after abort
  });

  it('P1：纯网页提取插件测试只调用自身，且 429 无 Retry-After 时也会进入冷却', async () => {
    await db.searchProviders.put({
      id: 'sp-extract-only-review', pluginId: 'jina-reader', name: 'Jina Reader 测试', enabled: true, priority: 1, apiKey: '',
      baseUrl: 'https://r.jina.ai', options: {}, healthStatus: 'unknown', consecutiveFailures: 0, createdAt: '', updatedAt: '',
    });
    let calledUrls: string[] = [];
    const realSvc = new SearchService({
      transport: async (req) => {
        calledUrls.push(req.url);
        return { status: 429, headers: {}, text: 'rate limited' };
      },
    });
    const r = await realSvc.testProvider('sp-extract-only-review');
    expect(r.ok).toBe(false);
    expect(r.message).toContain('HTTP 429'); // real error reason, not "提取内容为空"
    expect(calledUrls.length).toBe(1);
    expect(calledUrls[0]).toContain('r.jina.ai');

    const spRow = {
      id: 'sp-429-nohdr', pluginId: 'tavily', name: 'T', enabled: true, priority: 1, apiKey: 'k', baseUrl: '', options: {},
      healthStatus: 'healthy', consecutiveFailures: 0, createdAt: '', updatedAt: '',
    } as any;
    const state = new Map<string, any>([[spRow.id, spRow]]);
    const svc429 = new SearchService({
      getProviders: async () => [spRow],
      updateProvider: async (id, patch) => { Object.assign(state.get(id), patch); },
      transport: async () => ({ status: 429, headers: {}, text: '{}' }),
      logger: () => {},
      sleepFn: async () => {},
    });
    await expect(svc429.search('政策')).rejects.toThrow();
    expect(state.get(spRow.id)!.circuitOpenUntil!).toBeGreaterThan(Date.now() + 10000); // cooldown active even without Retry-After
    await db.searchProviders.delete('sp-extract-only-review');
  });
});
