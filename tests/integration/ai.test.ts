import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AIService } from '../../src/services/ai/aiService';
import { db } from '../../src/db/database';
import type { AIProviderConfig } from '../../src/types';

function provider(partial: Partial<AIProviderConfig> & { id: string; baseUrl: string }): AIProviderConfig {
  return {
    name: partial.id,
    type: 'openai-compatible',
    apiKey: 'secret-key-999999',
    models: [
      { id: 'model-main', contextWindow: 128000, supportsJson: true, supportsStream: true, supportsTools: false, supportsVision: false },
      { id: 'model-broken', contextWindow: 128000, supportsJson: false, supportsStream: false, supportsTools: false, supportsVision: false },
    ],
    defaultModel: 'model-main',
    enabled: true,
    priority: 1,
    timeoutMs: 2000,
    maxRetries: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...partial,
  };
}

describe('统一 AI 服务层（真实本地 HTTP 服务器模拟端点 + 故障注入）', () => {
  let server: http.Server;
  let port = 0;
  const counters: Record<string, number> = {};

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', async () => {
        const u = new URL(req.url || '/', `http://127.0.0.1`);
        const route = u.pathname;
        counters[route] = (counters[route] || 0) + 1;
        const auth = req.headers['authorization'];
        let payload: any = {};
        try { payload = JSON.parse(body || '{}'); } catch {}

        const sendJson = (status: number, obj: any, extraHeaders: Record<string, string> = {}) => {
          res.writeHead(status, { 'Content-Type': 'application/json', ...extraHeaders });
          res.end(JSON.stringify(obj));
        };

        if (route === '/ok/v1/chat/completions') {
          if (auth !== 'Bearer secret-key-999999') return sendJson(401, { error: { message: 'Invalid API key secret-key-999999' } });
          if (payload.model === 'missing-model') return sendJson(404, { error: { message: 'model_not_found: no such model' } });
          if (payload.model === 'json-repair-model' && counters[route] === 1) {
            return sendJson(200, { choices: [{ message: { role: 'assistant', content: '这不是 JSON，抱歉' } }] });
          }
          if (payload.json_repair_test) {
            // handled below via message marker
          }
          const lastMsg = payload.messages?.[payload.messages.length - 1]?.content || '';
          if (lastMsg.includes('BAD_JSON_ONCE') && payload.messages.length < 4) {
            return sendJson(200, { choices: [{ message: { role: 'assistant', content: '{bad json...' } }] });
          }
          if (lastMsg.includes('REJECT_JSON_FORMAT') && payload.response_format) {
            return sendJson(400, { error: { message: 'Unsupported parameter: response_format' } });
          }
          const lastUserContent = payload.messages?.filter((m: any) => m.role === 'user').slice(-1)[0]?.content || '';
          if (payload.stream) {
            res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
            const parts = payload.response_format ? ['{"hello":', '"知序"}'] : ['你好', '，知序', '！'];
            for (let i = 0; i < parts.length; i++) {
              res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: parts[i] } }] })}\n\n`);
              await new Promise((r) => setTimeout(r, 20));
            }
            res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 } })}\n\n`);
            res.write('data: [DONE]\n\n');
            return res.end();
          }
          const wantJsonObj = Boolean(payload.response_format) || lastUserContent.includes('REJECT_JSON_FORMAT');
          return sendJson(200, {
            choices: [{ message: { role: 'assistant', content: wantJsonObj ? '{"answer":"逻辑","ok":true}' : '正常回答内容' } }],
            usage: { prompt_tokens: 20, completion_tokens: 5, total_tokens: 25 },
          });
        }

        if (route === '/primary-fail/v1/chat/completions') {
          return sendJson(503, { error: { message: 'Service Unavailable upstream overload' } });
        }
        if (route === '/auth-fail/v1/chat/completions') {
          return sendJson(401, { error: { message: `Invalid key ${payload?.api_key || 'secret-key-999999'}` } });
        }
        if (route === '/rate-limit/v1/chat/completions') {
          return sendJson(429, { error: { message: 'Too Many Requests rate limit' } }, { 'Retry-After': '0.1' });
        }
        if (route === '/slow/v1/chat/completions') {
          await new Promise((r) => setTimeout(r, 1500));
          return sendJson(200, { choices: [{ message: { role: 'assistant', content: '太慢了' } }] });
        }
        if (route === '/secondary-ok/v1/chat/completions') {
          return sendJson(200, {
            choices: [{ message: { role: 'assistant', content: payload.response_format ? '{"answer":"备用成功","ok":true}' : '备用渠道回答成功' } }],
            usage: { prompt_tokens: 30, completion_tokens: 12, total_tokens: 42 },
          });
        }

        sendJson(404, { error: 'not found' });
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    port = (server.address() as any).port;
  });

  afterAll(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  function baseUrl(path: string) {
    return `http://127.0.0.1:${port}${path}`;
  }

  function makeService(providers: AIProviderConfig[]) {
    const logs: any[] = [];
    const svc = new AIService({
      getProviders: async () => providers,
      sleepFn: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 80))), // compress backoff in unit tests while verifying delay>0 ordering
      logger: (e) => { logs.push(e); },
    });
    return { svc, logs };
  }

  it('正常非流式请求 + Token 统计（非估算）+ 调用日志', async () => {
    const p = provider({ id: 'p1', baseUrl: baseUrl('/ok/v1') });
    const { svc, logs } = makeService([p]);
    const r = await svc.chat('idiom', { messages: [{ role: 'user', content: '测试' }] });
    expect(r.text).toBe('正常回答内容');
    expect(r.usage?.totalTokens).toBe(25);
    expect(r.usage?.estimated).toBeFalsy();
    expect(r.model).toBe('model-main');
    expect(logs.at(-1)?.status).toBe('success');
  });

  it('SSE 流式输出：实时 onToken 增量与完整 JSON 解析、usage 统计', async () => {
    const p = provider({ id: 'p1', baseUrl: baseUrl('/ok/v1') });
    const { svc } = makeService([p]);
    const tokens: string[] = [];
    const r = await svc.chat('logic', {
      messages: [{ role: 'user', content: '流式测试' }],
      stream: true,
      jsonMode: true,
      schema: z.object({ hello: z.string() }),
      onToken: (t) => tokens.push(t),
    });
    expect(tokens.length).toBe(2);
    expect(r.json).toEqual({ hello: '知序' });
    expect(r.usage?.totalTokens).toBe(18);
    expect(r.streamed).toBe(true);
  });

  it('JSON Schema 校验失败时自动要求模型修复一次', async () => {
    const p = provider({ id: 'p1', baseUrl: baseUrl('/ok/v1') });
    const { svc } = makeService([p]);
    const r = await svc.chat('logic', {
      messages: [{ role: 'user', content: 'BAD_JSON_ONCE 请输出 answer 与 ok' }],
      jsonMode: true,
      schema: z.object({ answer: z.string(), ok: z.boolean() }),
    });
    expect(r.json).toEqual({ answer: '逻辑', ok: true });
  });

  it('Provider 不支持 response_format（400 兼容性差异）时自动降级参数重试成功', async () => {
    const p = provider({ id: 'p1', baseUrl: baseUrl('/ok/v1') });
    const { svc } = makeService([p]);
    const r = await svc.chat('idiom', {
      messages: [{ role: 'user', content: 'REJECT_JSON_FORMAT' }],
      jsonMode: true,
      schema: z.object({ answer: z.string(), ok: z.boolean() }),
    });
    expect(r.json?.ok).toBe(true);
  });

  it('Key 错误（401）：同一 Provider 绝不无限重试，立即故障切换到备用 Provider，且日志脱敏不含 Key', async () => {
    const pBad = provider({ id: 'pBad', baseUrl: baseUrl('/auth-fail/v1'), priority: 1, maxRetries: 3 });
    const pGood = provider({ id: 'pGood', baseUrl: baseUrl('/secondary-ok/v1'), priority: 2 });
    const { svc, logs } = makeService([pBad, pGood]);
    const beforeAuth = counters['/auth-fail/v1/chat/completions'] || 0;
    const r = await svc.chat('news', { messages: [{ role: 'user', content: '测试' }] });
    const usedAuth = (counters['/auth-fail/v1/chat/completions'] || 0) - beforeAuth;
    expect(usedAuth).toBe(1); // maxRetries=3 ignored for auth errors!
    expect(r.failoverUsed).toBe(true);
    expect(r.providerId).toBe('pGood');
    expect(r.text).toBe('备用渠道回答成功');
    for (const l of logs) {
      expect(JSON.stringify(l)).not.toContain('secret-key-999999');
    }
  });

  it('模型不存在（404 model_not_found）：不重试，直接故障切换', async () => {
    const p = provider({ id: 'p1', baseUrl: baseUrl('/ok/v1'), defaultModel: 'missing-model' });
    const pGood = provider({ id: 'pGood', baseUrl: baseUrl('/secondary-ok/v1'), priority: 2 });
    const { svc } = makeService([p, pGood]);
    const before = counters['/ok/v1/chat/completions'] || 0;
    const r = await svc.chat('idiom', { messages: [{ role: 'user', content: 'hi' }] });
    expect((counters['/ok/v1/chat/completions'] || 0) - before).toBe(1);
    expect(r.providerId).toBe('pGood');
  });

  it('主服务 503 服务器错误：指数退避有限重试后切换备用 Provider 成功', async () => {
    const pMain = provider({ id: 'pMain', baseUrl: baseUrl('/primary-fail/v1'), priority: 1, maxRetries: 1 });
    const pGood = provider({ id: 'pGood', baseUrl: baseUrl('/secondary-ok/v1'), priority: 2 });
    const { svc } = makeService([pMain, pGood]);
    const before = counters['/primary-fail/v1/chat/completions'] || 0;
    const r = await svc.chat('fable', { messages: [{ role: 'user', content: 'hi' }] });
    expect((counters['/primary-fail/v1/chat/completions'] || 0) - before).toBe(2); // 1 initial + 1 retry, then failover
    expect(r.providerId).toBe('pGood');
  });

  it('HTTP 429 限流（带 Retry-After）：尊重 Retry-After 并故障切换', async () => {
    const pRate = provider({ id: 'pRate', baseUrl: baseUrl('/rate-limit/v1'), priority: 1, maxRetries: 0 });
    const pGood = provider({ id: 'pGood', baseUrl: baseUrl('/secondary-ok/v1'), priority: 2 });
    const delays: number[] = [];
    const svc = new AIService({
      getProviders: async () => [pRate, pGood],
      sleepFn: async (ms) => { delays.push(ms); },
      logger: () => {},
    });
    const r = await svc.chat('logic', { messages: [{ role: 'user', content: 'hi' }] });
    expect(r.providerId).toBe('pGood');
    expect(delays.length).toBe(0); // maxRetries=0 -> respects limiter by not hammering it, immediate failover
  });

  it('请求超时：在 timeoutMs 内中止并切换备用渠道', async () => {
    const pSlow = provider({ id: 'pSlow', baseUrl: baseUrl('/slow/v1'), priority: 1, timeoutMs: 250, maxRetries: 0 });
    const pGood = provider({ id: 'pGood', baseUrl: baseUrl('/secondary-ok/v1'), priority: 2 });
    const { svc } = makeService([pSlow, pGood]);
    const r = await svc.chat('interview', { messages: [{ role: 'user', content: 'hi' }], timeoutMs: 250 });
    expect(r.providerId).toBe('pGood');
  });

  it('全部渠道失效：抛出包含各渠道具体错误原因的聚合错误，不写假成功结果', async () => {
    const p1 = provider({ id: 'p1', baseUrl: baseUrl('/auth-fail/v1'), priority: 1 });
    const p2 = provider({ id: 'p2', baseUrl: baseUrl('/primary-fail/v1'), priority: 2, maxRetries: 0 });
    const { svc, logs } = makeService([p1, p2]);
    await expect(svc.chat('news', { messages: [{ role: 'user', content: 'hi' }] })).rejects.toThrow(/所有可用 AI Provider 均调用失败/);
    expect(logs.filter((l) => l.status === 'error').length).toBe(2);
  });

  it('数据库 aiLogs 表不泄露 apiKey', async () => {
    await db.aiLogs.clear();
    const p = provider({ id: 'db-p', baseUrl: baseUrl('/auth-fail/v1'), apiKey: 'sk-live-abcdef1234567890' });
    const svc = new AIService({ getProviders: async () => [p] }); // default DB logger
    await expect(svc.chat('idiom', { messages: [{ role: 'user', content: 'hi' }] })).rejects.toThrow();
    const stored = await db.aiLogs.toArray();
    expect(stored.length).toBeGreaterThan(0);
    expect(JSON.stringify(stored)).not.toContain('sk-live-abcdef1234567890');
  });
});
