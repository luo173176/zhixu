import { z } from 'zod';
import { db } from '../../db/database';
import type {
  AIChatOptions,
  AIChatResult,
  AIErrorKind,
  AIMessage,
  AIProviderConfig,
  AIUsage,
  ModelCapability,
  ModuleId,
} from '../../types';
import { defaultTransport, HttpTimeoutError, redactSecrets, type TransportFn } from '../transport';

export class AIServiceError extends Error {
  kind: AIErrorKind;
  status?: number;
  providerId?: string;
  providerName?: string;
  attemptsSummary?: string[];

  constructor(kind: AIErrorKind, message: string, opts: { status?: number; providerId?: string; providerName?: string; attemptsSummary?: string[] } = {}) {
    super(message);
    this.name = 'AIServiceError';
    this.kind = kind;
    this.status = opts.status;
    this.providerId = opts.providerId;
    this.providerName = opts.providerName;
    this.attemptsSummary = opts.attemptsSummary;
  }
}

function normalizeBaseUrl(url: string): string {
  return (url || '').trim().replace(/\/+$/, '');
}

export function buildChatUrl(baseUrl: string): string {
  const b = normalizeBaseUrl(baseUrl);
  if (b.endsWith('/chat/completions')) return b;
  return `${b}/chat/completions`;
}

export function classifyHttpError(status: number, bodyText: string): { kind: AIErrorKind; noRetryOnProvider: boolean; retryAfterMs?: number } {
  const lower = bodyText.toLowerCase();
  const looksLikeHtml = /^\s*<(!doctype|html)/i.test(bodyText);
  if (status === 401 || (status === 403 && !looksLikeHtml && /key|auth|forbidden|unauthorized|token|credential/i.test(lower))) {
    return { kind: 'auth', noRetryOnProvider: true };
  }
  if (status === 403) {
    // Cloudflare/proxy HTML 403 or ambiguous 403: do not permanently blacklist provider key as invalid
    return { kind: 'server', noRetryOnProvider: false };
  }
  if (status === 404 || lower.includes('model_not_found') || (lower.includes('model') && lower.includes('does not exist'))) {
    if (status === 404 && lower.includes('url') && !lower.includes('model')) return { kind: 'server', noRetryOnProvider: false };
    return { kind: 'model_not_found', noRetryOnProvider: true };
  }
  if (status === 429) {
    return { kind: 'rate_limit', noRetryOnProvider: false };
  }
  if (status >= 500) {
    return { kind: 'server', noRetryOnProvider: false };
  }
  return { kind: 'unknown', noRetryOnProvider: status >= 400 && status < 500 };
}

function parseRetryAfter(headers: Record<string, string>): number | undefined {
  const raw = headers['retry-after'] || headers['Retry-After'];
  if (!raw) return undefined;
  const sec = Number(raw);
  if (!Number.isNaN(sec)) return Math.min(Math.max(sec * 1000, 0), 20000);
  const dateMs = Date.parse(raw);
  if (!Number.isNaN(dateMs)) return Math.min(Math.max(dateMs - Date.now(), 0), 20000);
  return undefined;
}

export function parseSSEResponse(raw: string): { content: string; usage?: AIUsage; finishReason?: string } {
  let content = '';
  let usage: AIUsage | undefined;
  let finishReason: string | undefined;
  // Handle both SSE framing (\n\n or \r\n\r\n) and plain NDJSON-ish fallback
  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const obj = JSON.parse(payload);
      const choice = obj.choices?.[0];
      const delta = choice?.delta?.content ?? choice?.message?.content ?? '';
      if (typeof delta === 'string') content += delta;
      if (choice?.finish_reason) finishReason = choice.finish_reason;
      if (obj.usage && typeof obj.usage === 'object') {
        const u = obj.usage;
        usage = {
          promptTokens: Number(u.prompt_tokens ?? 0),
          completionTokens: Number(u.completion_tokens ?? 0),
          totalTokens: Number(u.total_tokens ?? (u.prompt_tokens || 0) + (u.completion_tokens || 0)),
        };
      }
    } catch {
      // ignore non-JSON keepalive lines
    }
  }
  return { content, usage, finishReason };
}

export function extractJsonFromText(text: string): any {
  const cleaned = text.replace(/^\uFEFF/, '').trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenceMatch ? fenceMatch[1].trim() : null, cleaned];
  // Balanced-brace scan fallback
  const start = cleaned.indexOf('{');
  if (start !== -1) {
    let depth = 0;
    let inStr = false;
    let esc = false;
    for (let i = start; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') inStr = false;
      } else {
        if (ch === '"') inStr = true;
        else if (ch === '{') depth++;
        else if (ch === '}') {
          depth--;
          if (depth === 0) {
            candidates.push(cleaned.slice(start, i + 1));
            break;
          }
        }
      }
    }
  }
  const arrStart = cleaned.indexOf('[');
  if (arrStart !== -1) candidates.push(cleaned.slice(arrStart, cleaned.lastIndexOf(']') + 1));
  for (const c of candidates) {
    if (!c) continue;
    try {
      return JSON.parse(c);
    } catch {
      // next
    }
  }
  throw new Error('AI 返回内容不是有效 JSON');
}

export function findModelCapability(provider: AIProviderConfig, modelId: string): ModelCapability | undefined {
  return provider.models.find((m) => m.id === modelId);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AIServiceError('aborted', '任务已被用户取消'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AIServiceError('aborted', '任务已被用户取消'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function estimateTokens(text: string): number {
  // Rough CJK-aware estimate used only when provider returns no usage, always flagged estimated:true
  const cjk = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  return Math.ceil(cjk + (text.length - cjk) / 4);
}

export interface AIServiceDeps {
  getProviders?: () => Promise<AIProviderConfig[]>;
  transport?: TransportFn;
  logger?: (entry: any) => Promise<void> | void;
  sleepFn?: (ms: number) => Promise<void>;
}

export class AIService {
  private transport: TransportFn;
  private getProvidersFn: () => Promise<AIProviderConfig[]>;
  private sleepFn: (ms: number) => Promise<void>;
  private customLogger?: (entry: any) => Promise<void> | void;

  constructor(deps: AIServiceDeps = {}) {
    this.transport = deps.transport || defaultTransport;
    this.getProvidersFn = deps.getProviders || (async () => db.aiProviders.orderBy('priority').toArray());
    this.sleepFn = deps.sleepFn || sleep;
    this.customLogger = deps.logger;
  }

  private async log(entry: any) {
    const safe = { ...entry };
    if (safe.errorMessage) safe.errorMessage = redactSecrets(String(safe.errorMessage));
    try {
      if (this.customLogger) await this.customLogger(safe);
      else await db.aiLogs.add(safe);
    } catch {
      // logging must never crash generation
    }
  }

  async resolveProviderOrder(options: {
    providerId?: string;
    model?: string;
    fallbackProviderIds?: string[];
  }): Promise<Array<{ provider: AIProviderConfig; model: string }>> {
    const all = (await this.getProvidersFn()).filter((p) => p.enabled);
    const sorted = [...all].sort((a, b) => a.priority - b.priority);
    const result: Array<{ provider: AIProviderConfig; model: string }> = [];
    const seen = new Set<string>();

    const pushProvider = (p: AIProviderConfig | undefined, forcedModel?: string) => {
      if (!p || !p.enabled || seen.has(p.id)) return;
      seen.add(p.id);
      const model = forcedModel || p.defaultModel || p.models[0]?.id;
      if (!model) return;
      result.push({ provider: p, model });
    };

    if (options.providerId) {
      pushProvider(sorted.find((p) => p.id === options.providerId), options.model);
      for (const id of options.fallbackProviderIds || []) pushProvider(sorted.find((p) => p.id === id));
      // Remaining enabled providers as last-resort automatic failover
      for (const p of sorted) pushProvider(p);
      return result;
    }

    // When model is specified without a pinned provider, prefer providers declaring that model
    if (options.model) {
      const withModel = sorted.filter((p) => p.models.some((m) => m.id === options.model));
      const others = sorted.filter((p) => !p.models.some((m) => m.id === options.model));
      for (const p of withModel) pushProvider(p, options.model);
      for (const p of others) pushProvider(p);
      return result;
    }

    for (const p of sorted) pushProvider(p);
    return result;
  }

  private async singleAttempt(
    provider: AIProviderConfig,
    model: string,
    messages: AIMessage[],
    options: AIChatOptions,
    paramsOverride?: { omitJsonFormat?: boolean; omitStreamOptions?: boolean; omitTemperature?: boolean },
  ): Promise<{ text: string; usage?: AIUsage; durationMs: number; streamed: boolean }> {
    const cap = findModelCapability(provider, model);
    const wantStream = Boolean(options.stream && (cap ? cap.supportsStream !== false : true));
    const supportsJsonParam = cap ? cap.supportsJson !== false : true;
    const omitTemp = paramsOverride?.omitTemperature || /(^|\/)(o1|o3|reasoner)/i.test(model);
    const omitJsonParam = Boolean(paramsOverride?.omitJsonFormat) || !supportsJsonParam;

    const finalMessages: AIMessage[] = [...messages];
    // When native response_format JSON mode is unavailable/unsupported, enforce JSON via explicit prompt instruction
    if (options.jsonMode && omitJsonParam) {
      const hint = '【输出格式要求】只输出一个合法 JSON 对象（json object），不要使用 Markdown 代码围栏，不要输出 JSON 以外的任何说明文字。';
      if (finalMessages.length && finalMessages[0].role === 'system') {
        finalMessages[0] = { ...finalMessages[0], content: `${finalMessages[0].content}\n${hint}` };
      } else {
        finalMessages.unshift({ role: 'system', content: hint });
      }
    }

    const body: Record<string, any> = {
      model,
      messages: finalMessages,
      stream: wantStream,
    };
    if (!omitTemp) body.temperature = options.temperature ?? 0.7;
    if (options.maxTokens) body.max_tokens = options.maxTokens;
    if (options.jsonMode && supportsJsonParam && !paramsOverride?.omitJsonFormat) {
      body.response_format = { type: 'json_object' };
    }
    if (wantStream && !paramsOverride?.omitStreamOptions) {
      body.stream_options = { include_usage: true };
    }
    if (provider.extraHeaders && Object.keys(provider.extraHeaders).length) {
      // merged into headers below
    }

    const url = buildChatUrl(provider.baseUrl);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {}),
      ...(provider.extraHeaders || {}),
    };

    const start = performance.now();
    let sseLineBuf = '';
    let sseDataLines: string[] = [];
    let streamedToken = '';
    const flushEvent = () => {
      if (!sseDataLines.length) return;
      const payload = sseDataLines.join('\n').trim();
      sseDataLines = [];
      if (!payload || payload === '[DONE]') return;
      try {
        const j = JSON.parse(payload);
        const d = j.choices?.[0]?.delta?.content || '';
        if (d) {
          streamedToken += d;
          options.onToken?.(d, streamedToken);
        }
      } catch {
        /* ignore malformed keepalive */
      }
    };
    const onSseChunk = (chunk: string) => {
      sseLineBuf += chunk.replace(/\r\n/g, '\n');
      const lines = sseLineBuf.split('\n');
      sseLineBuf = lines.pop() || '';
      for (const line of lines) {
        if (line.trim() === '') flushEvent();
        else if (line.startsWith('data:')) sseDataLines.push(line.slice(5).trimStart());
      }
    };
    const res = await this.transport({
      url,
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      timeoutMs: options.timeoutMs ?? provider.timeoutMs ?? 60000,
      signal: options.signal,
      stream: wantStream,
      onData: wantStream ? onSseChunk : undefined,
    });
    if (wantStream) {
      if (sseLineBuf.startsWith('data:')) sseDataLines.push(sseLineBuf.slice(5).trimStart());
      flushEvent();
    }
    const durationMs = Math.round(performance.now() - start);

    if (res.status < 200 || res.status >= 300) {
      const cls = classifyHttpError(res.status, res.text);
      const err = new AIServiceError(cls.kind, redactSecrets(`HTTP ${res.status}: ${res.text.slice(0, 500)}`, [provider.apiKey]), {
        status: res.status,
        providerId: provider.id,
        providerName: provider.name,
      });
      (err as any).retryAfterMs = parseRetryAfter(res.headers);
      (err as any).noRetryOnProvider = cls.noRetryOnProvider;
      throw err;
    }

    let text = '';
    let usage: AIUsage | undefined;
    if (wantStream) {
      const parsed = parseSSEResponse(res.text);
      text = parsed.content || streamedToken;
      usage = parsed.usage;
    } else {
      let json: any;
      try {
        json = JSON.parse(res.text);
      } catch {
        throw new AIServiceError('bad_format', `Provider 返回非 JSON 响应: ${redactSecrets(res.text.slice(0, 200), [provider.apiKey])}`, {
          providerId: provider.id,
          providerName: provider.name,
        });
      }
      if (json.error) {
        const msg = String(json.error.message || JSON.stringify(json.error));
        const kind = classifyHttpError(400, msg).kind;
        const e = new AIServiceError(kind, redactSecrets(msg, [provider.apiKey]), { providerId: provider.id, providerName: provider.name });
        (e as any).noRetryOnProvider = kind === 'auth' || kind === 'model_not_found';
        throw e;
      }
      text = json.choices?.[0]?.message?.content ?? '';
      if (json.usage) {
        usage = {
          promptTokens: Number(json.usage.prompt_tokens ?? 0),
          completionTokens: Number(json.usage.completion_tokens ?? 0),
          totalTokens: Number(json.usage.total_tokens ?? 0),
        };
      }
    }
    if (!text || !text.trim()) {
      throw new AIServiceError('bad_format', '模型返回内容为空', { providerId: provider.id, providerName: provider.name });
    }
    if (!usage) {
      const pTok = estimateTokens(messages.map((m) => m.content).join('\n'));
      const cTok = estimateTokens(text);
      usage = { promptTokens: pTok, completionTokens: cTok, totalTokens: pTok + cTok, estimated: true };
    }
    return { text, usage, durationMs, streamed: wantStream };
  }

  async chat(moduleId: ModuleId | string, options: AIChatOptions): Promise<AIChatResult> {
    const order = await this.resolveProviderOrder({
      providerId: options.providerId,
      model: options.model,
      fallbackProviderIds: options.fallbackProviderIds,
    });
    if (order.length === 0) {
      throw new AIServiceError('unknown', '没有已启用的 AI Provider。请前往「我的 → AI 渠道管理」添加并启用 Provider、填写 API Key 或启动本机兼容网关。');
    }

    const attempts: AIChatResult['attempts'] = [];
    const errors: string[] = [];
    const tStart = performance.now();

    for (let pi = 0; pi < order.length; pi++) {
      const { provider, model } = order[pi];
      const maxRetries = Math.min(Math.max(provider.maxRetries ?? 1, 0), 3);
      const omitFlags = { omitJsonFormat: false, omitStreamOptions: false, omitTemperature: false };
      let currentMessages = [...options.messages];
      let jsonRepairDone = false;
      let transportAttempt = 0;

      while (true) {
        if (options.signal?.aborted) throw new AIServiceError('aborted', '任务已被用户取消', { providerId: provider.id });
        const paramsOverride = omitFlags.omitJsonFormat || omitFlags.omitStreamOptions || omitFlags.omitTemperature ? { ...omitFlags } : undefined;
        try {
          const out = await this.singleAttempt(provider, model, currentMessages, options, paramsOverride);
          let parsedJson: any;
          if (options.jsonMode || options.schema) {
            try {
              parsedJson = extractJsonFromText(out.text);
              if (options.schema) {
                const vr = options.schema.safeParse(parsedJson);
                if (!vr.success) {
                  const issue = vr.error.issues.slice(0, 4).map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
                  throw new Error(`Schema 校验失败: ${issue}`);
                }
                parsedJson = vr.data;
              }
            } catch (je: any) {
              if (!jsonRepairDone) {
                jsonRepairDone = true;
                currentMessages = [
                  ...currentMessages,
                  { role: 'assistant', content: out.text.slice(0, 6000) },
                  {
                    role: 'user',
                    content: `你上次的 JSON 未通过格式校验（${String(je.message).slice(0, 300)}）。请只输出符合要求的合法 JSON 对象，不要 Markdown 代码围栏或多余解释。`,
                  },
                ];
                continue;
              }
              throw new AIServiceError('bad_format', `JSON 校验未通过: ${je.message}`, { providerId: provider.id, providerName: provider.name });
            }
          }

          attempts.push({ providerId: provider.id, model, status: 'ok', attempt: transportAttempt });
          await this.log({
            at: new Date().toISOString(),
            moduleId,
            providerId: provider.id,
            providerName: provider.name,
            model,
            status: 'success',
            durationMs: out.durationMs,
            promptTokens: out.usage?.promptTokens,
            completionTokens: out.usage?.completionTokens,
            totalTokens: out.usage?.totalTokens,
            usageEstimated: Boolean(out.usage?.estimated),
            attempt: transportAttempt,
            streamed: out.streamed,
          });

          return {
            text: out.text,
            json: parsedJson,
            providerId: provider.id,
            providerName: provider.name,
            model,
            usage: out.usage,
            durationMs: Math.round(performance.now() - tStart),
            attempts,
            streamed: out.streamed,
            failoverUsed: pi > 0 || transportAttempt > 0,
          };
        } catch (e: any) {
          if (options.signal?.aborted || e?.kind === 'aborted' || (e?.name === 'AbortError' && options.signal?.aborted)) {
            throw new AIServiceError('aborted', '任务已被用户取消', { providerId: provider.id });
          }
          let kind: AIErrorKind = e?.kind || (e instanceof HttpTimeoutError || e?.name === 'HttpTimeoutError' ? 'timeout' : 'unknown');
          if (e instanceof TypeError || /fetch|ECONNREFUSED|ENOTFOUND|network|socket/i.test(String(e?.message || ''))) {
            if (!e?.status && kind === 'unknown') kind = 'network';
          }
          const msg = redactSecrets(String(e?.message || e), [provider.apiKey]);
          attempts.push({ providerId: provider.id, model, status: 'failed', error: msg.slice(0, 220), attempt: transportAttempt });
          await this.log({
            at: new Date().toISOString(),
            moduleId,
            providerId: provider.id,
            providerName: provider.name,
            model,
            status: 'error',
            durationMs: Math.round(performance.now() - tStart),
            attempt: transportAttempt,
            errorKind: kind,
            errorMessage: msg,
            streamed: Boolean(options.stream),
          });
          errors.push(`[${provider.name} / ${model}] 第 ${transportAttempt + 1} 次失败（${kind}）：${msg.slice(0, 160)}`);

          // 400 compatibility repair — merge omit flags independently, does not consume transport retry budget
          if (e?.status === 400) {
            const lower = msg.toLowerCase();
            if (lower.includes('response_format') && !omitFlags.omitJsonFormat) {
              omitFlags.omitJsonFormat = true;
              continue;
            }
            if (lower.includes('temperature') && !omitFlags.omitTemperature) {
              omitFlags.omitTemperature = true;
              continue;
            }
            if (lower.includes('stream_options') && !omitFlags.omitStreamOptions) {
              omitFlags.omitStreamOptions = true;
              continue;
            }
          }

          const noRetry = Boolean(e?.noRetryOnProvider) || kind === 'auth' || kind === 'model_not_found' || kind === 'bad_format';
          if (noRetry) break; // immediately move to next provider

          if (transportAttempt < maxRetries && !options.signal?.aborted) {
            transportAttempt++;
            const retryAfterMs = e?.retryAfterMs;
            const backoff = retryAfterMs ?? Math.min(800 * Math.pow(2, transportAttempt - 1) + Math.floor(Math.random() * 300), 8000);
            if (options.signal) await sleepAbortable(backoff, options.signal);
            else await this.sleepFn(backoff);
            continue;
          }
          break; // exhausted retries on this provider -> failover to next provider
        }
      }
    }

    throw new AIServiceError('unknown', `所有可用 AI Provider 均调用失败：\n${errors.join('\n')}`, {
      attemptsSummary: errors,
    });
  }

  async testConnection(providerId: string, modelOverride?: string): Promise<{ ok: boolean; message: string; latencyMs: number }> {
    const provider = await db.aiProviders.get(providerId);
    if (!provider) return { ok: false, message: 'Provider 不存在', latencyMs: 0 };
    const model = modelOverride || provider.defaultModel || provider.models[0]?.id;
    if (!model) return { ok: false, message: '未配置模型名称', latencyMs: 0 };
    const t0 = performance.now();
    try {
      const url = buildChatUrl(provider.baseUrl);
      const res = await this.transport({
        url,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {}),
          ...(provider.extraHeaders || {}),
        },
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: '连通测试：请只回复 OK 两个字母，不要任何其他内容。' }],
          max_tokens: 32,
          stream: false,
        }),
        timeoutMs: 25000,
      });
      const latencyMs = Math.round(performance.now() - t0);
      if (res.status < 200 || res.status >= 300) {
        const msg = `HTTP ${res.status}：${redactSecrets(res.text.slice(0, 200), [provider.apiKey])}`;
        await db.aiProviders.update(providerId, { lastTestAt: new Date().toISOString(), lastTestStatus: 'fail', lastTestMessage: msg });
        return { ok: false, message: msg, latencyMs };
      }
      let reply = '';
      try {
        const j = JSON.parse(res.text);
        reply = String(j.choices?.[0]?.message?.content || '').slice(0, 60);
      } catch {
        reply = res.text.slice(0, 60);
      }
      const ok = reply.length > 0;
      const message = ok ? `连接成功（模型 ${model} 回复：${reply}，耗时 ${latencyMs}ms）` : `返回为空（HTTP 200）`;
      await db.aiProviders.update(providerId, {
        lastTestAt: new Date().toISOString(),
        lastTestStatus: ok ? 'ok' : 'fail',
        lastTestMessage: message,
      });
      await this.log({
        at: new Date().toISOString(),
        moduleId: 'settings-test',
        providerId,
        providerName: provider.name,
        model,
        status: ok ? 'success' : 'error',
        durationMs: latencyMs,
        attempt: 0,
        errorMessage: ok ? undefined : message,
      });
      return { ok, message, latencyMs };
    } catch (e: any) {
      const latencyMs = Math.round(performance.now() - t0);
      const msg = redactSecrets(String(e?.message || e), [provider.apiKey]);
      await db.aiProviders.update(providerId, { lastTestAt: new Date().toISOString(), lastTestStatus: 'fail', lastTestMessage: msg });
      return { ok: false, message: msg, latencyMs };
    }
  }
}

export const aiService = new AIService();

export const JsonObjectSchema = z.record(z.any());
