import { db } from '../../db/database';
import type {
  ExtractedPage,
  MultiSearchReport,
  SearchLogEntry,
  SearchProviderConfig,
  SearchQueryOptions,
  UnifiedSearchResult,
} from '../../types';
import { defaultTransport, redactSecrets, type TransportFn } from '../transport';
import { extractQuotaFromHeaders, getSearchPlugin } from './plugins';

export class SearchServiceError extends Error {
  constructor(
    message: string,
    public readonly details: { failedChannels: Array<{ providerId: string; name: string; reason: string }> } = { failedChannels: [] },
  ) {
    super(message);
    this.name = 'SearchServiceError';
  }
}

export function canonicalizeUrl(raw: string): string {
  try {
    const u = new URL(raw.trim());
    u.hash = '';
    const dropParams: string[] = [];
    u.searchParams.forEach((_v, k) => {
      if (/^(utm_|spm|from|ref|source|timestamp|wfr)/i.test(k)) dropParams.push(k);
    });
    dropParams.forEach((k) => u.searchParams.delete(k));
    u.hostname = u.hostname.replace(/^www\./, '').toLowerCase();
    let s = u.toString().replace(/\/$/, '');
    return s;
  } catch {
    return (raw || '').trim().toLowerCase();
  }
}

function normalizeTitle(t: string): string {
  return (t || '').replace(/[\s\-_—–_|·:：,，。！？!?（）()【】\[\]]+/g, '').toLowerCase();
}

export function titleSimilarity(a: string, b: string): number {
  const na = normalizeTitle(a);
  const nb = normalizeTitle(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length > nb.length ? na : nb;
  if (longer.includes(shorter) && shorter.length >= 8) return 0.88;
  const gramsA = new Set<string>();
  for (let i = 0; i < na.length - 1; i++) gramsA.add(na.slice(i, i + 2));
  const gramsB = new Set<string>();
  for (let i = 0; i < nb.length - 1; i++) gramsB.add(nb.slice(i, i + 2));
  let inter = 0;
  for (const g of gramsA) if (gramsB.has(g)) inter++;
  const union = gramsA.size + gramsB.size - inter;
  return union > 0 ? inter / union : 0;
}

export function dedupeResults(results: UnifiedSearchResult[]): UnifiedSearchResult[] {
  const out: UnifiedSearchResult[] = [];
  for (const r of results) {
    const cu = canonicalizeUrl(r.url);
    const existingIdx = out.findIndex((o) => canonicalizeUrl(o.url) === cu || titleSimilarity(o.title, r.title) >= 0.82);
    if (existingIdx === -1) {
      out.push(r);
    } else {
      // Keep higher-authority / richer snippet record, but merge corroborating info
      const prev = out[existingIdx];
      const score = (r.extractedText ? 20 : 0) + r.snippet.length * 0.01;
      const prevScore = (prev.extractedText ? 20 : 0) + prev.snippet.length * 0.01;
      if (score > prevScore) {
        out[existingIdx] = { ...r, snippet: r.snippet || prev.snippet, publishedAt: r.publishedAt || prev.publishedAt };
      } else if (!prev.publishedAt && r.publishedAt) {
        out[existingIdx] = { ...prev, publishedAt: r.publishedAt };
      }
    }
  }
  return out;
}

function extractQueryKeywords(query: string): string[] {
  const clean = query
    .replace(/site:[^\s]+/gi, ' ')
    .replace(/(site|OR|AND)\b/gi, ' ')
    .replace(/[()]/g, ' ');
  const tokens: string[] = [];
  const enWords = clean.match(/[A-Za-z]{3,}/g) || [];
  tokens.push(...enWords.map((w) => w.toLowerCase()));
  const cjkChunks = clean.match(/[\u4e00-\u9fa5]{2,}/g) || [];
  for (const chunk of cjkChunks) {
    // add 2-gram windows for CJK matching resilience
    for (let i = 0; i < chunk.length - 1; i += 2) tokens.push(chunk.slice(i, i + 2));
    tokens.push(chunk);
  }
  const stop = new Set(['最新', '今日', '相关', '新闻', '情况', '什么', '进行', '发布', '政策', '中国政府网']);
  return [...new Set(tokens)].filter((t) => !stop.has(t));
}

export function evaluateSearchQuality(results: UnifiedSearchResult[], query: string, domainFilter?: string[]): { ok: boolean; score: number; reason?: string } {
  if (!results.length) return { ok: false, score: 0, reason: '返回空结果' };
  let valid = 0;
  for (const r of results) {
    if (r.title.length >= 2 && /^https?:\/\//i.test(r.url) && (r.snippet.length >= 6 || Boolean(r.extractedText))) valid++;
  }
  const validRatio = valid / results.length;
  if (validRatio < 0.5) return { ok: false, score: validRatio * 0.5, reason: '有效结果比例过低（标题或链接缺失）' };
  if (domainFilter?.length) {
    const hit = results.filter((r) => domainFilter.some((d) => r.domain === d || r.domain.endsWith('.' + d))).length;
    const ratio = hit / results.length;
    if (ratio < 0.25) return { ok: false, score: ratio, reason: '结果未命中目标权威域名范围，质量不足' };
    return { ok: true, score: 0.6 + ratio * 0.4 };
  }
  const kws = extractQueryKeywords(query);
  if (!kws.length) return { ok: true, score: validRatio };
  const hitCount = results.filter((r) => {
    const hay = `${r.title} ${r.snippet}`;
    return kws.some((k) => hay.includes(k));
  }).length;
  const kwRatio = hitCount / results.length;
  if (kwRatio < 0.2) return { ok: false, score: kwRatio, reason: '结果与查询关键词相关性不足' };
  return { ok: true, score: 0.5 + kwRatio * 0.5 };
}

function refineQuery(query: string): string {
  const year = new Date().getFullYear();
  const stripped = query.replace(/site:[^\s]+/gi, ' ').replace(/\s+/g, ' ').trim();
  const shortQ = stripped.split(/\s+/).slice(0, 4).join(' ');
  return `${shortQ || stripped.slice(0, 20)} ${year}`;
}

function isAuthHttp(status: number): boolean {
  return status === 401 || status === 403;
}

export interface SearchServiceDeps {
  getProviders?: () => Promise<SearchProviderConfig[]>;
  updateProvider?: (id: string, patch: Partial<SearchProviderConfig>) => Promise<void>;
  transport?: TransportFn;
  logger?: (entry: SearchLogEntry) => Promise<void> | void;
  sleepFn?: (ms: number) => Promise<void>;
  nowFn?: () => number;
}

export class SearchService {
  private transport: TransportFn;
  private getProvidersFn: () => Promise<SearchProviderConfig[]>;
  private updateProviderFn: (id: string, patch: Partial<SearchProviderConfig>) => Promise<void>;
  private customLogger?: (entry: SearchLogEntry) => Promise<void> | void;
  private sleepFn: (ms: number) => Promise<void>;
  private nowFn: () => number;

  constructor(deps: SearchServiceDeps = {}) {
    this.transport = deps.transport || defaultTransport;
    this.getProvidersFn = deps.getProviders || (async () => db.searchProviders.orderBy('priority').toArray());
    this.updateProviderFn =
      deps.updateProvider ||
      (async (id, patch) => {
        await db.searchProviders.update(id, patch);
      });
    this.customLogger = deps.logger;
    this.sleepFn = deps.sleepFn || ((ms) => new Promise((r) => setTimeout(r, ms)));
    this.nowFn = deps.nowFn || (() => Date.now());
  }

  private async log(entry: SearchLogEntry) {
    const safe = { ...entry, errorMessage: entry.errorMessage ? redactSecrets(entry.errorMessage, []) : undefined };
    try {
      if (this.customLogger) await this.customLogger(safe);
      else await db.searchLogs.add(safe);
    } catch {
      /* ignore log failure */
    }
  }

  async getProviderOrder(opts: SearchQueryOptions, kind: 'search' | 'extract'): Promise<SearchProviderConfig[]> {
    const all = await this.getProvidersFn();
    const capKey = kind === 'search' ? 'search' : 'extract';
    let candidates = all.filter((c) => {
      try {
        const plugin = getSearchPlugin(c.pluginId);
        if (!plugin.meta.capabilities[capKey]) return false;
        if (c.pluginId === 'custom' && kind === 'extract' && !c.options?.extractUrlTemplate) return false;
        return c.enabled && !opts.excludeProviderIds?.includes(c.id);
      } catch {
        return false;
      }
    });

    // Order: preferred module channels first (by their order), then global priority
    const pref = opts.preferredProviderIds || [];
    candidates.sort((a, b) => {
      const ia = pref.indexOf(a.id);
      const ib = pref.indexOf(b.id);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.priority - b.priority;
    });

    // Circuit breaker filtering: skip open circuits unless every candidate is open (then probe soonest-expiring)
    const now = this.nowFn();
    const openUntil = (c: SearchProviderConfig) => c.circuitOpenUntil || 0;
    const available = candidates.filter((c) => openUntil(c) <= now);
    if (available.length > 0) return available;
    if (candidates.length > 0) {
      return [...candidates].sort((a, b) => openUntil(a) - openUntil(b));
    }
    return [];
  }

  private localFailures = new Map<string, number>();

  private async markFailure(c: SearchProviderConfig, reason: string, kind: string, retryAfterMs?: number) {
    const prev = this.localFailures.get(c.id) ?? c.consecutiveFailures ?? 0;
    const failures = prev + 1;
    this.localFailures.set(c.id, failures);
    const now = this.nowFn();
    let circuitOpenUntil = c.circuitOpenUntil;
    let healthStatus: SearchProviderConfig['healthStatus'] = 'degraded';

    if (kind === 'auth_missing' || kind === 'config_missing') {
      healthStatus = 'unhealthy';
      circuitOpenUntil = now + 30_000;
    } else if (kind === 'auth' || (isAuthHttp(statusFromReason(reason)) && statusFromReason(reason) !== 429)) {
      healthStatus = 'unhealthy';
      circuitOpenUntil = now + 10 * 60_000; // key invalid: 10 min cooldown
    } else if (kind === 'rate_limit') {
      healthStatus = 'degraded';
      // Respect Retry-After (support up to 30 min cooldown); default 60s cooldown on 429 without header
      const cooldown = retryAfterMs ? Math.min(Math.max(retryAfterMs, 5000), 30 * 60_000) : 60_000;
      circuitOpenUntil = now + cooldown;
    } else if (failures >= 3) {
      healthStatus = 'open';
      circuitOpenUntil = now + 90_000;
    }

    await this.updateProviderFn(c.id, {
      healthStatus,
      consecutiveFailures: failures,
      circuitOpenUntil,
      lastError: redactSecrets(reason, [c.apiKey]).slice(0, 300),
    });
  }

  private async markSuccess(c: SearchProviderConfig, latencyMs: number) {
    this.localFailures.set(c.id, 0);
    await this.updateProviderFn(c.id, {
      healthStatus: 'healthy',
      consecutiveFailures: 0,
      circuitOpenUntil: undefined,
      lastError: undefined,
      lastLatencyMs: latencyMs,
    });
  }

  private async runOneProviderSearch(
    c: SearchProviderConfig,
    query: string,
    opts: SearchQueryOptions,
  ): Promise<{ results: UnifiedSearchResult[]; qualityOk: boolean; qualityReason?: string; quotaInfo?: string; durationMs: number }> {
    const plugin = getSearchPlugin(c.pluginId);
    const limit = opts.limit || 10;
    const attempts = [query, refineQuery(query)];
    let lastError: Error | null = null;
    let lastResults: UnifiedSearchResult[] = [];
    let lastQualityReason = '';

    for (let qi = 0; qi < attempts.length; qi++) {
      if (qi === 1 && opts.skipQualityRefine) break;
      const q = attempts[qi];
      let built;
      try {
        built = plugin.buildSearch(c, q, opts);
      } catch (e: any) {
        e._builtError = true;
        throw e;
      }

      let attempt = 0;
      const maxHttpRetries = 1;
      while (attempt <= maxHttpRetries) {
        if (opts.signal?.aborted) throw new Error('搜索已取消');
        const t0 = this.nowFn();
        try {
          const res = await this.transport({
            url: built.url,
            method: built.method,
            headers: built.headers,
            body: built.body,
            timeoutMs: 18000,
            signal: opts.signal,
          });
          const durationMs = Math.max(1, this.nowFn() - t0);

          if (res.status === 429) {
            const raMs = parseRetryAfterMs(res.headers['retry-after']) ?? parseBodyRetryAfter(res.text);
            const e: any = new Error(`HTTP 429 触发限流${raMs ? `（Retry-After ${Math.round(raMs / 1000)}s）` : ''}`);
            e.kind = 'rate_limit';
            e.retryAfterMs = raMs;
            e.httpStatus = 429;
            throw e;
          }
          if (res.status === 401 || (res.status === 403 && !/^\s*</.test(res.text) && !res.headers['x-zhixu-via-proxy'])) {
            const e: any = new Error(`HTTP ${res.status} 鉴权失败：${res.text.slice(0, 120)}`);
            e.kind = 'auth';
            e.httpStatus = res.status;
            throw e;
          }
          if (res.status >= 500) {
            const e: any = new Error(`HTTP ${res.status} 服务器错误`);
            e.kind = 'server';
            e.httpStatus = res.status;
            throw e;
          }
          if (res.status < 200 || res.status >= 300) {
            const e: any = new Error(`HTTP ${res.status}：${redactSecrets(res.text.slice(0, 140), [c.apiKey])}`);
            e.kind = res.status === 400 ? 'bad_request' : 'unknown';
            e.httpStatus = res.status;
            throw e;
          }

          let parsed: UnifiedSearchResult[];
          try {
            parsed = plugin.parseSearch(res.text, c);
          } catch (pe: any) {
            const e: any = new Error(`返回格式异常：${pe.message}`);
            e.kind = 'bad_format';
            e.httpStatus = res.status;
            throw e;
          }

          await this.log({
            at: new Date().toISOString(),
            moduleId: opts.moduleId || 'unknown',
            providerId: c.id,
            pluginId: c.pluginId,
            providerName: c.name,
            query: q,
            kind: 'search',
            status: parsed.length ? 'success' : 'empty',
            resultCount: parsed.length,
            durationMs,
            httpStatus: res.status,
          });

          if (parsed.length === 0) {
            lastResults = [];
            lastQualityReason = '返回空结果';
            await this.markFailure(c, '返回空结果', 'empty');
            break; // try refined query / next provider
          }

          const qEval = evaluateSearchQuality(parsed, q, opts.domainFilter);
          if (qEval.ok) {
            await this.markSuccess(c, durationMs);
            return { results: parsed.slice(0, limit), qualityOk: true, quotaInfo: extractQuotaFromHeaders(res.headers), durationMs };
          }
          lastResults = parsed;
          lastQualityReason = qEval.reason || '搜索质量不足';
          break; // try refined query or failover to next provider on quality insufficiency
        } catch (err: any) {
          const durationMs = Math.max(1, this.nowFn() - t0);
          if (opts.signal?.aborted) throw err;
          let kind = err?.kind || 'unknown';
          if (err?.name === 'HttpTimeoutError' || /timeout|超时/i.test(err?.message || '')) kind = 'timeout';
          else if (err instanceof TypeError || /Failed to fetch|NetworkError|ECONNREFUSED|ENOTFOUND|socket/i.test(String(err?.message))) kind = 'network';

          const message = redactSecrets(String(err?.message || err), [c.apiKey]);
          err._classifiedKind = kind;

          await this.log({
            at: new Date().toISOString(),
            moduleId: opts.moduleId || 'unknown',
            providerId: c.id,
            pluginId: c.pluginId,
            providerName: c.name,
            query: q,
            kind: 'search',
            status: 'error',
            durationMs,
            httpStatus: err?.httpStatus,
            errorMessage: message,
          });

          // Retry on same provider only for transient timeout/5xx/network (once); never loop on key error
          if (!['auth', 'auth_missing', 'config_missing', 'bad_request', 'rate_limit', 'bad_format'].includes(kind) && attempt < maxHttpRetries) {
            attempt++;
            await this.sleepFn(600 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 200));
            continue;
          }
          await this.markFailure(c, message, kind, err?.retryAfterMs);
          lastError = Object.assign(new Error(message), { httpStatus: err?.httpStatus, kind, retryAfterMs: err?.retryAfterMs });
          break;
        }
      }

      // Continue outer loop (refined query attempt) if we had empty results (not a hard error like missing key)
      if (lastError && ['auth', 'auth_missing', 'config_missing', 'bad_request'].includes((lastError as any).kind)) {
        throw lastError;
      }
      if (!lastError && qi === 0) {
        // empty or quality insufficient -> try refined query
        continue;
      }
      break;
    }

    if (lastResults.length > 0) {
      return { results: lastResults.slice(0, limit), qualityOk: false, qualityReason: lastQualityReason, durationMs: 0 };
    }
    throw lastError || new Error(lastQualityReason || '无搜索结果');
  }

  /**
   * Multi-channel search with automatic failover.
   * - default strategy: returns results from the FIRST healthy channel that yields sufficient quality.
   * - fanOut = true: queries multiple channels (for cross-verification) and merges deduplicated results; throws only if ALL fail to return anything.
   */
  async search(query: string, opts: SearchQueryOptions & { fanOut?: boolean; fanOutCount?: number } = {}): Promise<MultiSearchReport> {
    const t0 = this.nowFn();
    const order = await this.getProviderOrder(opts, 'search');
    const failedChannels: Array<{ providerId: string; name: string; reason: string }> = [];
    const channelsUsed: string[] = [];
    const merged: UnifiedSearchResult[] = [];
    const maxChannels = opts.fanOut ? Math.max(1, Math.min(opts.fanOutCount || 2, order.length)) : 1;
    const qualityFallback: UnifiedSearchResult[] = [];
    const fallbackChannels: string[] = [];
    let attemptedCount = 0;
    let lastErrorMessage = '';

    for (const c of order) {
      if (opts.signal?.aborted) throw new Error('搜索已取消');
      if (opts.fanOut && channelsUsed.length >= maxChannels) break;
      attemptedCount++;
      try {
        const out = await this.runOneProviderSearch(c, query, opts);
        if (out.quotaInfo) {
          await this.updateProviderFn(c.id, { lastQuotaInfo: out.quotaInfo });
        }
        if (out.qualityOk && out.results.length > 0) {
          merged.push(...out.results);
          channelsUsed.push(c.name);
        } else if (out.results.length > 0) {
          qualityFallback.push(...out.results);
          fallbackChannels.push(c.name);
          failedChannels.push({ providerId: c.id, name: c.name, reason: out.qualityReason || '搜索质量不足' });
        }
        if (!opts.fanOut && out.qualityOk && merged.length > 0) {
          return {
            query,
            results: dedupeResults(merged),
            channelsUsed,
            failedChannels,
            attempts: attemptedCount,
            durationMs: Math.max(1, this.nowFn() - t0),
            partial: failedChannels.length > 0,
          };
        }
      } catch (e: any) {
        if (opts.signal?.aborted) throw e;
        const reason = redactSecrets(String(e?.message || e), [c.apiKey]);
        lastErrorMessage = reason;
        failedChannels.push({ providerId: c.id, name: c.name, reason });
      }
    }

    // Use quality-verified results first; only fall back to low-quality results when too few verified results exist
    let finalResults = dedupeResults(merged);
    let usedFallback = false;
    if (finalResults.length < 3 && qualityFallback.length > 0) {
      finalResults = dedupeResults([...finalResults, ...qualityFallback]);
      for (const n of fallbackChannels) if (!channelsUsed.includes(n)) channelsUsed.push(n);
      usedFallback = true;
    }
    if (finalResults.length > 0) {
      return {
        query,
        results: finalResults,
        channelsUsed,
        failedChannels,
        attempts: attemptedCount,
        durationMs: Math.max(1, this.nowFn() - t0),
        partial: usedFallback || failedChannels.length > 0,
      };
    }

    throw new SearchServiceError(
      `所有已启用搜索渠道均不可用或未返回有效结果（查询：${query.slice(0, 60)}）。未使用模型记忆冒充搜索结果。详情：${failedChannels
        .map((f) => `${f.name}: ${f.reason.slice(0, 80)}`)
        .join('；') || lastErrorMessage || '未配置启用的搜索渠道'}`,
      { failedChannels },
    );
  }

  async extract(targetUrl: string, opts: SearchQueryOptions = {}): Promise<ExtractedPage> {
    const order = await this.getProviderOrder(opts, 'extract');
    const failures: string[] = [];
    for (const c of order) {
      const plugin = getSearchPlugin(c.pluginId);
      try {
        const built = plugin.buildExtract!(c, targetUrl);
        const t0 = this.nowFn();
        const res = await this.transport({
          url: built.url,
          method: built.method,
          headers: built.headers,
          body: built.body,
          timeoutMs: 25000,
          signal: opts.signal,
        });
        const durationMs = Math.max(1, this.nowFn() - t0);
        if (res.status < 200 || res.status >= 300) {
          const kind = res.status === 429 ? 'rate_limit' : isAuthHttp(res.status) && !res.headers['x-zhixu-via-proxy'] ? 'auth' : res.status >= 500 ? 'server' : 'unknown';
          const raMs = res.status === 429 ? parseRetryAfterMs(res.headers['retry-after']) ?? parseBodyRetryAfter(res.text) : undefined;
          await this.markFailure(c, `HTTP ${res.status}`, kind, raMs);
          await this.log({
            at: new Date().toISOString(),
            moduleId: opts.moduleId || 'extract',
            providerId: c.id,
            pluginId: c.pluginId,
            providerName: c.name,
            query: targetUrl,
            kind: 'extract',
            status: 'error',
            durationMs,
            httpStatus: res.status,
            errorMessage: `HTTP ${res.status}`,
          });
          failures.push(`${c.name}: HTTP ${res.status}`);
          continue;
        }
        const page = plugin.parseExtract!(res.text, c, targetUrl);
        await this.markSuccess(c, durationMs);
        await this.log({
          at: new Date().toISOString(),
          moduleId: opts.moduleId || 'extract',
          providerId: c.id,
          pluginId: c.pluginId,
          providerName: c.name,
          query: targetUrl,
          kind: 'extract',
          status: 'success',
          durationMs,
          httpStatus: res.status,
        });
        return page;
      } catch (e: any) {
        if (opts.signal?.aborted) throw e;
        const kind = e?.kind || (e instanceof TypeError ? 'network' : 'bad_format');
        const safeMsg = redactSecrets(String(e?.message || e), [c.apiKey]);
        await this.markFailure(c, safeMsg, kind).catch(() => {});
        failures.push(`${c.name}: ${safeMsg.slice(0, 100)}`);
      }
    }
    throw new SearchServiceError(`网页提取失败（${targetUrl}）：${failures.join('；') || '没有可用的网页提取渠道'}`);
  }

  async testProvider(providerId: string, testQuery = '中国政府网 最新政策'): Promise<{ ok: boolean; message: string; resultCount?: number; latencyMs: number }> {
    const c = await db.searchProviders.get(providerId);
    if (!c) return { ok: false, message: '搜索渠道配置不存在', latencyMs: 0 };
    const plugin = getSearchPlugin(c.pluginId);
    const t0 = this.nowFn();
    try {
      if (!plugin.meta.capabilities.search && plugin.meta.capabilities.extract) {
        // Test ONLY this extract plugin directly (never silently fall back to another provider)
        const built = plugin.buildExtract!(c, 'https://example.com');
        const res = await this.transport({ url: built.url, method: built.method, headers: built.headers, body: built.body, timeoutMs: 20000 });
        const latencyMs = Math.max(1, this.nowFn() - t0);
        let ok = false;
        let message = '';
        if (res.status >= 200 && res.status < 300) {
          try {
            const page = plugin.parseExtract!(res.text, c, 'https://example.com');
            ok = page.content.length > 20;
            message = ok ? `网页提取测试成功（提取正文 ${page.content.length} 字符，耗时 ${latencyMs}ms）` : '提取内容为空';
          } catch (pe: any) {
            message = `提取返回解析失败：${pe.message}`;
          }
        } else {
          message = `HTTP ${res.status}：${redactSecrets(res.text.slice(0, 180), [c.apiKey])}`;
        }
        this.localFailures.set(providerId, ok ? 0 : 1);
        await db.searchProviders.update(providerId, {
          lastTestAt: new Date().toISOString(),
          lastTestStatus: ok ? 'ok' : 'fail',
          lastTestMessage: message,
          healthStatus: ok ? 'healthy' : 'degraded',
          consecutiveFailures: ok ? 0 : 1,
          circuitOpenUntil: undefined,
        });
        return { ok, message, latencyMs };
      }
      const built = plugin.buildSearch(c, testQuery, { limit: 5 });
      const res = await this.transport({
        url: built.url,
        method: built.method,
        headers: built.headers,
        body: built.body,
        timeoutMs: 20000,
      });
      const latencyMs = Math.max(1, this.nowFn() - t0);
      let ok = false;
      let message = '';
      let count = 0;
      if (res.status >= 200 && res.status < 300) {
        try {
          const list = plugin.parseSearch(res.text, c);
          count = list.length;
          ok = count > 0;
          message = ok ? `真实搜索测试成功（返回 ${count} 条结果，耗时 ${latencyMs}ms）` : `HTTP 200 但返回 0 条结果（耗时 ${latencyMs}ms）`;
        } catch (pe: any) {
          ok = false;
          message = `返回解析失败：${pe.message}`;
        }
      } else {
        message = `HTTP ${res.status}：${redactSecrets(res.text.slice(0, 180), [c.apiKey])}`;
      }
      const quota = extractQuotaFromHeaders(res.headers);
      await db.searchProviders.update(providerId, {
        lastTestAt: new Date().toISOString(),
        lastTestStatus: ok ? 'ok' : 'fail',
        lastTestMessage: message,
        healthStatus: ok ? 'healthy' : res.status === 401 || res.status === 403 ? 'unhealthy' : 'degraded',
        consecutiveFailures: ok ? 0 : (c.consecutiveFailures || 0) + 1,
        circuitOpenUntil: undefined, // manual test resets circuit cooldown for immediate retry after fixing key
        lastQuotaInfo: quota || c.lastQuotaInfo,
      });
      await this.log({
        at: new Date().toISOString(),
        moduleId: 'settings-test',
        providerId: c.id,
        pluginId: c.pluginId,
        providerName: c.name,
        query: testQuery,
        kind: 'test',
        status: ok ? 'success' : 'error',
        resultCount: count,
        durationMs: latencyMs,
        httpStatus: res.status,
        errorMessage: ok ? undefined : message,
      });
      return { ok, message, resultCount: count, latencyMs };
    } catch (e: any) {
      const latencyMs = Math.max(1, this.nowFn() - t0);
      const message = redactSecrets(String(e?.message || e), [c.apiKey]);
      await db.searchProviders.update(providerId, {
        lastTestAt: new Date().toISOString(),
        lastTestStatus: 'fail',
        lastTestMessage: message,
        healthStatus: 'degraded',
        circuitOpenUntil: undefined,
      });
      return { ok: false, message, latencyMs };
    }
  }
}

function statusFromReason(reason: string): number {
  const m = reason.match(/HTTP (\d{3})/);
  return m ? Number(m[1]) : 0;
}

export function parseRetryAfterMs(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const sec = Number(raw.trim());
  if (!Number.isNaN(sec) && sec >= 0) return sec * 1000;
  const t = Date.parse(raw);
  if (!Number.isNaN(t)) return Math.max(0, t - Date.now());
  return undefined;
}

function parseBodyRetryAfter(text: string): number | undefined {
  try {
    const j = JSON.parse(text);
    const sec = Number(j.retry_after_seconds ?? j.retryAfter ?? j.retry_after);
    if (!Number.isNaN(sec) && sec > 0) return sec * 1000;
  } catch {
    /* ignore non-json */
  }
  return undefined;
}

export const searchService = new SearchService();
