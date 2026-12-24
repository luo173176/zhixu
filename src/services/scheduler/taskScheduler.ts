import { db, kvGet } from '../../db/database';
import type {
  AppSettings,
  DailyContentRecord,
  LogicQuestionContent,
  ModuleId,
  NewsItemContent,
  NewsReportContent,
  SourceCitation,
  TaskRecord,
  TaskStatus,
  UnifiedSearchResult,
} from '../../types';
import {
  FableSchema,
  IdiomPairSchema,
  InterviewSchema,
  LogicQuestionSchema,
  LogicSelfCheckSchema,
  NewsItemSchema,
} from '../../types';

// Transport-level schema for news allows item-level filtering in groundNewsOutput so one malformed item doesn't discard a whole valid batch
const NewsReportTransportSchema = z.object({
  overview: z.preprocess((v) => String(v ?? ''), z.string()),
  items: z.array(z.any()).min(1),
});
import { z } from 'zod';
import { redactSecrets, setRuntimeCorsProxyPrefix } from '../transport';
import { aiService, AIService } from '../ai/aiService';
import { canonicalizeUrl, dedupeResults, searchService, SearchService, titleSimilarity } from '../search/searchService';
import {
  authorityScore,
  extractDateFromArticleUrl,
  isAuthorityNewsDomain,
  localDateKey,
  MODULE_CAPABILITIES,
  sourceNameForDomain,
} from './capabilities';
import {
  FABLE_TOPICS,
  IDIOM_TOPICS,
  INTERVIEW_TOPICS,
  LOGIC_TOPICS,
  pickTopicIndex,
  type FableTopicSeed,
  type InterviewTopicSeed,
} from './topicBank';

export class TaskExecutionError extends Error {
  constructor(
    message: string,
    public readonly task: TaskRecord,
  ) {
    super(message);
    this.name = 'TaskExecutionError';
  }
}

export interface RunDailyOptions {
  forceRefresh?: boolean;
  useSearch?: boolean; // explicit toggle for on-demand modules
  explicitSearchRequest?: boolean; // true = user clicked "联网核查生成", fail loudly if search fails
  customQuery?: string;
  extraInstruction?: string;
  topicOverride?: { topicTitle?: string; concept?: string; field?: string; interviewType?: string; question?: string; searchHint?: string };
  signal?: AbortSignal;
  onProgress?: (task: TaskRecord) => void;
}

interface MaterialEntry {
  citation: SourceCitation;
  fullText: string;
  qualityFlags: string[];
}

function uid(): string {
  return `task-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeAnswer(a: string): string {
  return String(a || '')
    .trim()
    .toUpperCase()
    .replace(/[.、\s]/g, '')
    .replace(/^([A-D]).*$/, '$1');
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const idx = next++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}

export function extractPublishDateFromText(text: string, fallback: string | null | undefined): { publishedAt: string | null; matched: boolean } {
  const head = (text || '').slice(0, 1500).split(/版权所有|ICP备案|主办：|Copyright/i)[0];
  // Prefer explicit "发布时间/发布日期/来源时间" labels first, then date patterns
  const labelled = head.match(/(?:发布时间|發布時間|发布日期|成文日期|发文日期|更新时间|时间)\s*[:：]?\s*(20\d{2})[-年](\d{1,2})[-月](\d{1,2})日?/);
  const plain = labelled || head.match(/(20\d{2})[-年](\d{1,2})[-月](\d{1,2})日?/);
  if (plain) {
    const y = Number(plain[1]);
    const m = Number(plain[2]);
    const d = Number(plain[3]);
    if (y >= 2020 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const dt = new Date(iso + 'T12:00:00+08:00');
      if (!Number.isNaN(dt.getTime()) && dt.getTime() <= Date.now() + 24 * 3600 * 1000) {
        return { publishedAt: iso, matched: true };
      }
    }
  }
  return { publishedAt: fallback || null, matched: false };
}

/** Reject homepages, portal roots, search pages and mirror wrappers — only concrete news/policy articles. */
export function isNewsArticleCandidate(url: string, title: string): { ok: boolean; reason?: string } {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    const p = u.pathname;
    if (host.startsWith('big5.')) return { ok: false, reason: '繁体镜像包装页' };
    if (host.startsWith('sousuo.')) return { ok: false, reason: '搜索页而非新闻页' };
    if (!title || title.trim().toLowerCase() === 'untitled' || title.trim().startsWith('http')) return { ok: false, reason: '标题缺失或为未命名页面' };
    const segs = p.split('/').filter(Boolean);
    if (segs.length === 0 || (p === '/' && (u.search || u.hash))) return { ok: false, reason: '网站首页非单篇新闻' };
    if (segs.length === 0) return { ok: false, reason: '网站首页' };
    // Shallow section/category index pages (e.g. /zhengce/, /politics/) are not articles
    const hasArticleSignature =
      /(content_\d+|[tT]20\d{6,7}_\d+|20\d{6}\/|\/20\d{2}\/\d{1,2}\/\d{1,2}\/|\/20\d{6}\/|(?:\.htm|\.html|\.shtml)$|c\.html$|VIDE\w+\.shtml$|\.aspx$|id=\d{4,})/i.test(p);
    if (!hasArticleSignature && segs.length <= 2) return { ok: false, reason: '栏目列表页非具体文章' };
    if (/(IssueIndex|index\.html?)$/i.test(p)) return { ok: false, reason: '报纸期次索引页' };
    // Chinese portal section index pages often titled "栏目名_网站名" with directory-style URL
    const strictArticleId = /(content_\d+|content_[a-zA-Z0-9]+|[tT]20\d{6,7}_\d+|20\d{6}\/|\/20\d{2}\/\d{1,2}\/\d{1,2}\/)/i.test(p);
    if (!strictArticleId && /^[^_]{2,32}_[^_]{2,32}$/.test(title)) return { ok: false, reason: '标题呈“栏目名_网站名”的栏目导航页特征' };
    if (p.endsWith('/') && /^[a-z]+_?\d{3,}$/i.test(segs[segs.length - 1])) return { ok: false, reason: '栏目录结尾页而非文章页' };
    return { ok: true };
  } catch {
    return { ok: false, reason: 'URL 无效' };
  }
}

function firstHeadingFromMarkdown(md: string): string | undefined {
  const m = md.match(/^#{1,3}\s+(.+)$/m);
  return m ? m[1].replace(/!\[[^\]]*\]\([^)]*\)/g, '').trim() : undefined;
}

export class TaskScheduler {
  private ai: AIService;
  private search: SearchService;
  private listeners = new Set<() => void>();
  private aborts = new Map<ModuleId, AbortController>();
  private taskCache = new Map<string, TaskRecord>();

  constructor(deps: { ai?: AIService; search?: SearchService } = {}) {
    this.ai = deps.ai || aiService;
    this.search = deps.search || searchService;
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  private emit(task?: TaskRecord) {
    if (task) this.taskCache.set(task.id, JSON.parse(JSON.stringify(task)));
    this.listeners.forEach((fn) => fn());
  }

  getLiveTasks(): TaskRecord[] {
    return [...this.taskCache.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async cancelModule(moduleId: ModuleId): Promise<void> {
    const ac = this.aborts.get(moduleId);
    if (ac) ac.abort();
    const now = new Date().toISOString();
    const running = await db.tasks.where('moduleId').equals(moduleId).toArray();
    for (const t of running) {
      if (['pending', 'searching', 'verifying', 'generating', 'reviewing'].includes(t.status)) {
        t.status = 'failed';
        t.error = '任务已被用户取消';
        t.updatedAt = now;
        t.steps.push({ status: 'failed', at: now, message: '用户取消了任务' });
        await db.tasks.put(t);
        this.emit(t);
      }
    }
  }

  /** Clean up stale non-terminal task rows left by a killed process or page reload so they never lock modules. */
  async recoverStaleTasks(maxAgeMs = 3 * 60 * 1000): Promise<number> {
    const cutoff = Date.now() - maxAgeMs;
    const now = new Date().toISOString();
    const all = await db.tasks.toArray();
    let count = 0;
    for (const t of all) {
      if (!['pending', 'searching', 'verifying', 'generating', 'reviewing'].includes(t.status)) continue;
      const hasLiveMemoryRun = [...this.taskCache.values()].some((lt) => lt.id === t.id && !['completed', 'partial', 'failed'].includes(lt.status));
      if (!hasLiveMemoryRun && (Date.parse(t.updatedAt) < cutoff || this.aborts.size === 0)) {
        t.status = 'failed';
        t.error = '上次任务因页面重载或应用中断未正常结束（已自动清理锁死状态，可手动重新生成）';
        t.updatedAt = now;
        t.steps.push({ status: 'failed', at: now, message: '标记中断任务为已结束（进程重启恢复）' });
        await db.tasks.put(t);
        this.emit(t);
        count++;
      }
    }
    return count;
  }

  async getCurrent(moduleId: ModuleId, dateKey = localDateKey()): Promise<DailyContentRecord | undefined> {
    const list = await db.dailyContents.where('[moduleId+dateKey]').equals([moduleId, dateKey]).filter((r) => r.isCurrent).toArray();
    if (list.length) return list.sort((a, b) => b.version - a.version)[0];
    // Fallback to most recent current record if today not generated yet (used by homepage to show latest with date badge)
    return undefined;
  }

  async getLatestAnyDate(moduleId: ModuleId): Promise<DailyContentRecord | undefined> {
    const all = await db.dailyContents.where('moduleId').equals(moduleId).filter((r) => r.isCurrent).toArray();
    return all.sort((a, b) => b.dateKey.localeCompare(a.dateKey) || b.version - a.version)[0];
  }

  async getHistory(moduleId: ModuleId, dateKey?: string, limit = 60): Promise<DailyContentRecord[]> {
    const q = db.dailyContents.orderBy('updatedAt').reverse();
    if (dateKey) {
      const list = await db.dailyContents.where('[moduleId+dateKey]').equals([moduleId, dateKey]).toArray();
      return list.sort((a, b) => b.version - a.version).slice(0, limit);
    }
    const all = await q.toArray();
    return all.filter((r) => r.moduleId === moduleId).slice(0, limit);
  }

  private inFlight = new Map<ModuleId, Promise<{ content: DailyContentRecord; task: TaskRecord; fromCache: boolean }>>();

  async runDaily(moduleId: ModuleId, opts: RunDailyOptions = {}): Promise<{ content: DailyContentRecord; task: TaskRecord; fromCache: boolean }> {
    // Coalesce concurrent runs of the same module so simultaneous taps never duplicate AI calls or version ids
    const runningPromise = this.inFlight.get(moduleId);
    if (runningPromise) return runningPromise;
    const p = this.runDailyInternal(moduleId, opts).finally(() => {
      if (this.inFlight.get(moduleId) === p) this.inFlight.delete(moduleId);
    });
    this.inFlight.set(moduleId, p);
    return p;
  }

  private async runDailyInternal(moduleId: ModuleId, opts: RunDailyOptions = {}): Promise<{ content: DailyContentRecord; task: TaskRecord; fromCache: boolean }> {
    if (moduleId === 'timer') throw new Error('训练计时不使用 AI 调度中心，请在本地训练工作台使用。');

    const settings = await kvGet<AppSettings | null>('app_settings', null);
    const moduleSettings = settings?.defaultAIModuleModels?.[moduleId] || { fallbackProviderIds: [], onDemandSearch: false };
    const prefix = settings?.corsProxyPrefix || '';
    setRuntimeCorsProxyPrefix(prefix);

    const dateKey = localDateKey();
    const cap = MODULE_CAPABILITIES[moduleId];
    const existing = await this.getCurrent(moduleId, dateKey);
    const cacheTtlHours = settings?.cacheTtlHours?.[moduleId] ?? 24;
    const cacheFresh =
      existing && Date.now() - new Date(existing.updatedAt).getTime() <= Math.max(1, cacheTtlHours) * 3600 * 1000;

    if (cap.allowCache && !opts.forceRefresh && existing && cacheFresh) {
      return { content: existing, fromCache: true, task: await db.tasks.get(existing.taskId) || this.syntheticCachedTask(moduleId, dateKey, existing.id) };
    }

    const task: TaskRecord = {
      id: uid(),
      moduleId,
      dateKey,
      forceRefresh: Boolean(opts.forceRefresh),
      status: 'pending',
      steps: [{ status: 'pending', at: new Date().toISOString(), message: '创建任务，读取模块能力声明与缓存策略', detail: `缓存策略：${cap.allowCache ? '允许每日缓存' : '不缓存'}；强制联网：${cap.forceOnline ? '是' : '否'}` }],
      citations: [],
      warnings: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await db.tasks.put(task);
    this.emit(task);

    const controller = new AbortController();
    this.aborts.set(moduleId, controller);
    const onExternalAbort = () => controller.abort();
    if (opts.signal) {
      if (opts.signal.aborted) controller.abort();
      else opts.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const externalSignal = controller.signal;

    const transition = async (status: TaskStatus, message: string, detail?: string, persistDb = true) => {
      task.status = status;
      task.updatedAt = new Date().toISOString();
      task.steps.push({ status, at: task.updatedAt, message, detail });
      if (persistDb) await db.tasks.put(task);
      opts.onProgress?.(task);
      this.emit(task);
    };

    try {
      // Topic planning (exclude recent topics from last 12 days to keep daily learning fresh)
      const recent = (await this.getHistory(moduleId, undefined, 40))
        .map((r) => r.metadata?.topicKey || r.content?.concept || (Array.isArray(r.content?.words) ? r.content.words.join('/') : r.content?.type || ''))
        .filter(Boolean);
      const seed = `${moduleId}:${dateKey}:${Date.now()}`;
      let topicKey = '';
      let chosenIdiom: string[] = [];
      let chosenFable: FableTopicSeed | undefined;
      let chosenLogic = LOGIC_TOPICS[0];
      let chosenInterview: InterviewTopicSeed | undefined;

      if (moduleId === 'idiom') {
        for (let i = 0; i < IDIOM_TOPICS.length; i++) {
          const cand = IDIOM_TOPICS[(pickTopicIndex(seed, IDIOM_TOPICS.length) + i) % IDIOM_TOPICS.length];
          const key = cand.join(' / ');
          if (!recent.includes(key) || i === IDIOM_TOPICS.length - 1) {
            chosenIdiom = cand;
            topicKey = key;
            break;
          }
        }
      } else if (moduleId === 'fable') {
        if (opts.topicOverride?.concept) {
          chosenFable = { concept: opts.topicOverride.concept, field: opts.topicOverride.field || '社会科学' };
          topicKey = chosenFable.concept;
        } else
        for (let i = 0; i < FABLE_TOPICS.length; i++) {
          const cand = FABLE_TOPICS[(pickTopicIndex(seed, FABLE_TOPICS.length) + i) % FABLE_TOPICS.length];
          if (!recent.includes(cand.concept) || i === FABLE_TOPICS.length - 1) {
            chosenFable = cand;
            topicKey = cand.concept;
            break;
          }
        }
      } else if (moduleId === 'logic') {
        chosenLogic = LOGIC_TOPICS[pickTopicIndex(seed, LOGIC_TOPICS.length)];
        topicKey = `${chosenLogic.type}:${chosenLogic.focus}`;
      } else if (moduleId === 'interview') {
        if (opts.topicOverride?.question) {
          chosenInterview = {
            topicTitle: opts.topicOverride.topicTitle || '定制面试题',
            interviewType: opts.topicOverride.interviewType || '综合分析',
            question: opts.topicOverride.question,
            searchHint: opts.topicOverride.searchHint || '',
          };
          topicKey = chosenInterview.topicTitle;
        } else
        for (let i = 0; i < INTERVIEW_TOPICS.length; i++) {
          const cand = INTERVIEW_TOPICS[(pickTopicIndex(seed, INTERVIEW_TOPICS.length) + i) % INTERVIEW_TOPICS.length];
          if (!recent.includes(cand.topicTitle) || i === INTERVIEW_TOPICS.length - 1) {
            chosenInterview = cand;
            topicKey = cand.topicTitle;
            break;
          }
        }
      }

      // ---------------- Search & Verification ----------------
      const needSearch =
        cap.search === 'yes' ||
        (cap.search === 'on-demand' && (opts.useSearch ?? moduleSettings.onDemandSearch) === true);

      const materials = new Map<number, MaterialEntry>();
      const searchFailedReasons: string[] = [];

      if (needSearch) {
        await transition('searching', '开始通过统一搜索服务联网检索真实资料', `首选渠道优先级来自用户配置；任务搜索类型：${cap.searchKind}`);
        const allResults: UnifiedSearchResult[] = [];

        if (moduleId === 'news') {
          const now = new Date();
          const y = now.getFullYear();
          const m = now.getMonth() + 1;
          // Plain keyword queries work reliably on BOTH Firecrawl and Bing RSS (complex site:/inurl operators return 0 on Bing RSS)
          const queries = [
            { q: `时政要闻 ${y}年${m}月`, domains: undefined as string[] | undefined },
            { q: '国务院 最新政策 通知', domains: undefined as string[] | undefined },
            { q: '新华社 今日要闻', domains: undefined as string[] | undefined },
            { q: '经济 民生 数据 国家统计局', domains: undefined as string[] | undefined },
            { q: '科技创新 法治 生态 人民日报', domains: undefined as string[] | undefined },
          ];
          if (opts.customQuery?.trim()) queries.unshift({ q: opts.customQuery.trim(), domains: undefined });
          const preferred = moduleSettings.searchProviderIds;
          const reports = await Promise.all(
            queries.map(async (item) => {
              try {
                const r = await this.search.search(item.q, {
                  moduleId: 'news',
                  limit: 10,
                  fanOut: true,
                  fanOutCount: 2,
                  domainFilter: item.domains,
                  preferredProviderIds: preferred,
                  signal: externalSignal,
                });
                for (const f of r.failedChannels) searchFailedReasons.push(`${f.name}: ${f.reason.slice(0, 60)}`);
                return r.results;
              } catch (e: any) {
                searchFailedReasons.push(`「${item.q.slice(0, 16)}…」检索失败：${String(e.message).slice(0, 80)}`);
                return [] as UnifiedSearchResult[];
              }
            }),
          );
          for (const arr of reports) allResults.push(...arr);
        } else {
          let query = opts.customQuery?.trim() || '';
          if (!query) {
            if (moduleId === 'idiom') query = `${chosenIdiom.join(' ')} 成语 释义 区别 例句`;
            else if (moduleId === 'fable') query = `${chosenFable?.concept || ''} ${chosenFable?.field || ''} 概念 定义 解释`;
            else if (moduleId === 'interview') query = chosenInterview?.searchHint || chosenInterview?.topicTitle || '';
            else query = `${topicKey} 公考`;
          }
          try {
            const r = await this.search.search(query, {
              moduleId,
              limit: 8,
              fanOut: moduleId === 'interview',
              fanOutCount: 2,
              preferredProviderIds: moduleSettings.searchProviderIds,
              signal: externalSignal,
            });
            for (const f of r.failedChannels) searchFailedReasons.push(`${f.name}: ${f.reason.slice(0, 60)}`);
            allResults.push(...r.results);
          } catch (e: any) {
            searchFailedReasons.push(String(e.message).slice(0, 200));
          }
        }

        if (externalSignal.aborted) throw new Error('任务已被用户取消');

        if (allResults.length === 0) {
          const msg = cap.forceOnline
            ? `联网搜索失败：全部已启用搜索渠道均未返回真实检索结果。已严格阻止使用 AI 记忆冒充今日时政。原因：${searchFailedReasons.slice(0, 4).join('；')}。请前往「我的 → 搜索渠道管理」检查渠道状态、点击“测试连接”或补充 API Key。`
            : `按需联网检索未返回结果（${searchFailedReasons.slice(0, 3).join('；')}）。`;
          if (cap.forceOnline || opts.explicitSearchRequest) {
            await transition('failed', '搜索失败，已阻止生成内容', msg);
            task.error = msg;
            await db.tasks.put(task);
            throw new TaskExecutionError(msg, task);
          }
          task.warnings.push(msg + '（本模块为非强制联网模块，将仅由 AI 生成教学内容，并明确标注未经在线核查。）');
        } else {
          await transition('verifying', '核查来源权威性、发布时间与链接匹配度并去重', `检索原始结果 ${allResults.length} 条，开始清洗与核验`);
          const deduped = dedupeResults(allResults);

          if (moduleId === 'news') {
            const articleCandidates = deduped.filter((r) => {
              const check = isNewsArticleCandidate(r.url, r.title);
              return check.ok && r.title.length >= 6;
            });
            const authorityOnly = articleCandidates.filter((r) => isAuthorityNewsDomain(r.domain));
            const basePool = authorityOnly.length >= 4 ? authorityOnly : articleCandidates;
            const pool = basePool
              .map((r) => ({ ...r, _auth: authorityScore(r.domain), _urlDate: extractDateFromArticleUrl(r.url) }))
              .sort((a, b) => {
                const ta = Date.parse(a._urlDate || a.publishedAt || '2000-01-01') || 0;
                const tb = Date.parse(b._urlDate || b.publishedAt || '2000-01-01') || 0;
                if (Math.abs(tb - ta) > 3 * 86400000) return tb - ta;
                return b._auth - a._auth;
              })
              .slice(0, 18);

            if (authorityOnly.length < 4) {
              task.warnings.push('高权威白名单域名结果不足，已保留其他检索结果，请结合下方来源域名审慎参考。');
            }

            // Verify top 14 candidates via real page extraction (link<->title match, real publish date & freshness)
            const topCandidates = pool.slice(0, 14);
            let unverifiedExtracts = 0;
            const checked = await mapWithConcurrency(topCandidates, 3, async (item) => {
              let extractedText = item.extractedText || '';
              let verifiedTitle: string | undefined;
              let publishedAt: string | null = null;
              let linkChecked = false;
              let mismatch = false;
              try {
                const page = await this.search.extract(item.url, { moduleId: 'news', signal: externalSignal });
                extractedText = page.content.slice(0, 10000);
                verifiedTitle = page.title || firstHeadingFromMarkdown(page.content);
                linkChecked = true;
                const pageDate = page.publishedAt && /^\d{4}-\d{2}-\d{2}/.test(page.publishedAt) ? String(page.publishedAt).slice(0, 10) : null;
                const dateInfo = extractPublishDateFromText(page.content, item.publishedAt || item._urlDate || pageDate);
                if (dateInfo.matched && dateInfo.publishedAt) publishedAt = dateInfo.publishedAt;
                else publishedAt = item._urlDate || pageDate || item.publishedAt || null;
                const refTitle = verifiedTitle || item.title;
                if (refTitle) {
                  const sim = titleSimilarity(item.title, refTitle);
                  if (sim < 0.18 && !item.title.includes(refTitle.slice(0, 8)) && !refTitle.includes(item.title.slice(0, 8))) {
                    mismatch = true;
                  }
                }
              } catch {
                unverifiedExtracts++;
                publishedAt = item._urlDate || item.publishedAt || null;
              }
              return { item, extractedText, verifiedTitle, publishedAt, linkChecked, mismatch };
            });

            // Freshness filter: prefer last 7 days; exclude items provably older than 45 days (homepages/old policies)
            const dayMs = 86400000;
            const todayTs = Date.parse(dateKey + 'T00:00:00+08:00');
            const withAge = checked.map((c) => {
              const pDate = c.publishedAt && /^\d{4}-\d{2}-\d{2}$/.test(c.publishedAt) ? c.publishedAt : null;
              const ageDays = pDate ? Math.round((todayTs - Date.parse(pDate + 'T00:00:00+08:00')) / dayMs) : null;
              return { ...c, pDate, ageDays };
            });
            let freshFiltered = withAge.filter((c) => c.ageDays === null || (c.ageDays >= -1 && c.ageDays <= 45));
            const droppedStale = withAge.length - freshFiltered.length;
            if (droppedStale > 0) {
              task.warnings.push(`时效性核验剔除 ${droppedStale} 条发布日期超过 45 天（或日期异常）的旧闻/页面，避免将历史旧政策误当今日新闻。`);
            }
            if (freshFiltered.length < 4) {
              freshFiltered = withAge.filter((c) => c.ageDays === null || c.ageDays <= 120);
              if (freshFiltered.length > 0) {
                task.warnings.push('近 45 天新发布的高权威独立文章不足，已放宽补充近 120 天内真实检索报道并明确标注真实发布日期。');
              }
            }
            freshFiltered.sort((a, b) => {
              const score = (x: typeof a) =>
                (x.ageDays !== null && x.ageDays >= -1 && x.ageDays <= 3 ? 50 : x.ageDays !== null && x.ageDays <= 7 ? 30 : x.ageDays !== null && x.ageDays <= 20 ? 12 : 0) +
                (x.linkChecked ? 15 : 0) +
                authorityScore(x.item.domain) * 0.3;
              return score(b) - score(a);
            });

            const datedAvailable = freshFiltered.filter((c) => c.pDate !== null);
            let finalPool = freshFiltered;
            if (datedAvailable.length >= 3) {
              finalPool = freshFiltered.filter((c) => c.pDate !== null).concat(freshFiltered.filter((c) => c.pDate === null).slice(0, 1));
            }

            let refCounter = 1;
            const kept: MaterialEntry[] = [];
            for (const c of finalPool.slice(0, 10)) {
              if (c.mismatch) {
                task.warnings.push(`核验剔除链接与标题不匹配的来源：「${c.item.title.slice(0, 28)}」(${c.item.domain})`);
                continue;
              }
              const bestTitle = (c.verifiedTitle && c.verifiedTitle.length >= 6 && c.verifiedTitle.length < 90 ? c.verifiedTitle : c.item.title).trim();
              const artCheck = isNewsArticleCandidate(c.item.url, bestTitle);
              if (!artCheck.ok) {
                task.warnings.push(`核验剔除「${c.item.title.slice(0, 24)}」：${artCheck.reason}`);
                continue;
              }
              const shareText = (c.extractedText || c.item.snippet || '').replace(/\s+/g, ' ').trim();
              if (shareText.length < 30 && c.item.snippet.length < 30) {
                task.warnings.push(`核验剔除正文信息不足的来源：「${c.item.title.slice(0, 28)}」`);
                continue;
              }
              // Dedupe against already-kept items by final title / URL
              if (kept.some((k) => titleSimilarity(k.citation.title, bestTitle) > 0.72 || canonicalizeUrl(k.citation.url) === canonicalizeUrl(c.item.url))) continue;
              // Corroboration across independent root domains
              const peers = allResults.filter(
                (other) =>
                  canonicalizeUrl(other.url) !== canonicalizeUrl(c.item.url) &&
                  other.domain &&
                  other.domain !== c.item.domain &&
                  (titleSimilarity(bestTitle, other.title) >= 0.32 || this.topicOverlap(bestTitle, other.title) >= 0.45),
              );
              const verifiedByDomains = [...new Set(peers.map((p) => p.domain))].slice(0, 5);
              const citation: SourceCitation = {
                refId: refCounter++,
                title: bestTitle,
                url: c.item.url,
                domain: c.item.domain,
                sourceName: sourceNameForDomain(c.item.domain),
                publishedAt: c.pDate,
                eventTimeText: null,
                snippet: c.item.snippet.slice(0, 500),
                retrievedAt: c.item.retrievedAt,
                verifiedByDomains,
                linkChecked: c.linkChecked,
              };
              const fullText = (c.extractedText || c.item.snippet).slice(0, 3500);
              kept.push({ citation, fullText, qualityFlags: c.linkChecked ? ['正文已抓取核验'] : ['仅检索摘要（正文抓取未成功）'] });
              materials.set(citation.refId, kept[kept.length - 1]);
            }

            // Attach cross-verification info to extractedText block via qualityFlags? Keep clean in prompt.
            if (unverifiedExtracts > 0) {
              task.warnings.push(`有 ${unverifiedExtracts} 条候选来源的正文页面提取未完成（可能触发免 Key 限速），这些条目仅依据搜索摘要整理并标记未核验正文。`);
            }
            if (searchFailedReasons.length > 0) {
              task.warnings.push(`部分检索请求未成功（已切换备用渠道或跳过该分组）：${searchFailedReasons.slice(0, 2).join('；')}`);
            }
            if (kept.length === 0) {
              const msg = '所有检索候选在来源核验阶段均未通过（无可用权威正文/摘要或链接不匹配），已阻止生成今日时政日报。';
              await transition('failed', '来源核验未通过，已阻止伪时政生成', msg);
              task.error = msg;
              await db.tasks.put(task);
              throw new TaskExecutionError(msg, task);
            }
            task.citations = kept.map((m) => m.citation);
            await db.tasks.put(task);
          } else {
            // On-demand verification materials (non-forceOnline)
            let ref = 1;
            for (const r of deduped.slice(0, 6)) {
              const c: SourceCitation = {
                refId: ref++,
                title: r.title,
                url: r.url,
                domain: r.domain,
                sourceName: sourceNameForDomain(r.domain),
                publishedAt: r.publishedAt ? String(r.publishedAt).slice(0, 10) : null,
                snippet: r.snippet.slice(0, 600),
                retrievedAt: r.retrievedAt,
                verifiedByDomains: [],
                linkChecked: Boolean(r.extractedText),
              };
              const m: MaterialEntry = { citation: c, fullText: (r.extractedText || r.snippet).slice(0, 3000), qualityFlags: [] };
              materials.set(c.refId, m);
            }
            task.citations = [...materials.values()].map((m) => m.citation);
            await db.tasks.put(task);
          }
        }
      }

      // ---------------- AI Generation + Quality Review ----------------
      const binding = {
        providerId: moduleSettings.providerId,
        model: moduleSettings.model,
        fallbackProviderIds: moduleSettings.fallbackProviderIds,
        signal: externalSignal,
      };

      const materialBlock = this.formatMaterials([...materials.values()]);
      let finalPayload: any;
      let warnings = task.warnings;
      let partial = false;

      if (moduleId === 'news') {
        if (materials.size === 0) throw new Error('时政日报强制要求联网检索资料，当前没有可用检索资料，拒绝调用 AI。');
        await transition('generating', '将真实检索资料传入 AI 整理生成', `共传入 ${materials.size} 份核验后的资料摘要/正文摘录，要求逐条标注 sourceRefIds 引用编号。`);
        let aiOut = await this.callJsonWithStreamLog(moduleId, this.buildNewsPrompt(materialBlock, materials.size, opts.extraInstruction), NewsReportTransportSchema, binding, task);

        await transition('reviewing', '审核新闻引用真实性、发布时间与事实/解读分离', '过滤无有效来源引用或摘要过短的条目，URL 与来源名称强制取自检索资料而非模型文本。');
        let reviewed = this.groundNewsOutput(aiOut.items, materials);
        if (reviewed.items.length === 0) {
          await transition('generating', '首轮生成未通过引用审核，携带审核意见重新生成', '所有条目必须引用真实存在的 refId。');
          aiOut = await this.callJsonWithStreamLog(
            moduleId,
            this.buildNewsPrompt(materialBlock, materials.size, `【重要纠错】上次生成的条目因缺少有效 sourceRefIds 引用或内容不完整被全部剔除。sourceRefIds 必须填下方资料编号（1 到 ${materials.size} 的整数）。`),
            NewsReportTransportSchema,
            binding,
            task,
          );
          await transition('reviewing', '重新审核新闻引用与来源绑定', undefined);
          reviewed = this.groundNewsOutput(aiOut.items, materials);
        }

        if (reviewed.items.length === 0) {
          const msg = 'AI 生成内容未能通过来源引用质检（存在无真实来源对应的内容），已拒绝发布本次时政日报。';
          await transition('failed', '质量检查未通过，已拒绝发布', msg);
          task.error = msg;
          await db.tasks.put(task);
          throw new TaskExecutionError(msg, task);
        }
        if (reviewed.droppedCount > 0) {
          warnings.push(`质量审核剔除 ${reviewed.droppedCount} 条无真实来源对应的生成条目，未予发布。`);
        }
        const linkUnverifiedCount = reviewed.items.filter((it: any) => !it._linkChecked).length;
        if (linkUnverifiedCount > 0) {
          warnings.push(`${linkUnverifiedCount} 条新闻的正文页未能在本机抓取复核，已明确标注「仅据检索摘要」；客观摘要均来自对应检索资料。`);
        }
        partial = reviewed.droppedCount > 0 || linkUnverifiedCount > reviewed.items.length / 2 || searchFailedReasons.length >= 3;
        const report: NewsReportContent = { overview: aiOut.overview, items: reviewed.items.map(({ _linkChecked, _url, ...rest }: any) => rest) };
        finalPayload = report;
        var itemVerificationMap = reviewed.items.map((it: any) => it._linkChecked);
        (task as any)._itemLinkChecked = itemVerificationMap;
      } else if (moduleId === 'idiom') {
        await transition('generating', '调用 AI 生成成语/实词辨析内容', `今日辨析主题：${topicKey}${needSearch && materials.size ? `（附带 ${materials.size} 份检索核查资料）` : '（未联网核查）'}`);
        const prompt = this.buildIdiomPrompt(topicKey, materialBlock, opts.extraInstruction);
        let out = await this.callJsonWithStreamLog(moduleId, prompt, IdiomPairSchema, binding, task);
        await transition('reviewing', '检查释义完整性、例句与四选一练习答案合法性', '不编造词典出处；核查标记由系统根据真实检索结果写入。');
        if (new Set(out.quiz.options).size !== 4 || out.contrastExamples.length < 2) {
          await transition('generating', '练习选项重复或例句不足，重新生成一次');
          out = await this.callJsonWithStreamLog(moduleId, prompt + '\n注意：四个选项必须互不相同！', IdiomPairSchema, binding, task);
          await transition('reviewing', '复查辨析练习选项唯一性');
        }
        if (new Set(out.quiz.options).size !== 4) {
          warnings.push('练习选项存在近似项，做题时请结合核心区别判断。');
          partial = true;
        }
        out.authorityChecked = needSearch && materials.size > 0;
        out.authorityNote = out.authorityChecked
          ? `已联网检索 ${materials.size} 份参考资料辅助核查（引用见底部真实来源）。`
          : '本次未进行联网词典核查，释义为 AI 教学整理，未虚构任何词典出处。';
        finalPayload = out;
      } else if (moduleId === 'fable') {
        await transition('generating', '调用 AI 创作原创概念寓言', `概念：${topicKey}（${chosenFable?.field}）`);
        const prompt = this.buildFablePrompt(chosenFable!, materialBlock, opts.extraInstruction);
        let out = await this.callJsonWithStreamLog(moduleId, prompt, FableSchema, binding, task);
        await transition('reviewing', '审核概念准确性与篇幅控制（防过度文学化/歪曲概念）');
        if (out.story.length < 80 || out.story.length > 1200) {
          warnings.push(out.story.length < 80 ? '故事篇幅较短，建议结合下方概念解释阅读。' : '故事篇幅偏长。');
        }
        out.concept = opts.topicOverride?.concept || out.concept || chosenFable!.concept;
        if (opts.topicOverride?.field) out.field = opts.topicOverride.field;
        finalPayload = out;
      } else if (moduleId === 'logic') {
        let attemptNo = 0;
        let passed = false;
        let out: LogicQuestionContent | undefined;
        let lastCheck: any = null;
        let critique = '';
        const maxRounds = 2;
        while (attemptNo < maxRounds) {
          attemptNo++;
          await transition('generating', attemptNo === 1 ? '调用 AI 生成高质量逻辑训练题' : '自检发现歧义/答案分歧，携带批评意见重新命题', `题型：${chosenLogic.type} · ${chosenLogic.focus}`);
          out = (await this.callJsonWithStreamLog(moduleId, this.buildLogicPrompt(chosenLogic, materialBlock, critique || opts.extraInstruction), LogicQuestionSchema, binding, task)) as LogicQuestionContent;
          // Deterministic option key normalization
          const keys = out.options.map((o) => o.key.trim().toUpperCase());
          out.options = out.options.map((o, i) => ({ ...o, key: keys[i] || String.fromCharCode(65 + i) }));
          const normAns = normalizeAnswer(out.correctAnswer);
          const matchedKey = out.options.find((o) => normalizeAnswer(o.key) === normAns)?.key;
          if (matchedKey && out.answerType !== 'open') out.correctAnswer = matchedKey;

          await transition('reviewing', '执行确定性结构检查 + 独立 AI 二次解题自检', '独立求解器在不知答案情况下重新作答，检查题目与答案是否矛盾或存在多解。');
          const optionKeys = out.options.map((o) => o.key);
          const answerInOptions = optionKeys.includes(out.correctAnswer) || optionKeys.map(normalizeAnswer).includes(normAns);
          try {
            const checkRes = await this.ai.chat(moduleId, {
              messages: [
                { role: 'system', content: '你是一名严谨的公考逻辑命题审核员。请独立解答下面的题目，只输出 JSON，字段为 independentAnswer（选项字母如 A/B/C/D，若为问答题给简短结论）、reasoningConsistent（题干与解析是否自洽）、uniqueOrScopeClear（答案是否唯一，或合理范围是否明确无歧义）、contradictionFound（是否存在条件矛盾或无解题）、comment。不要参考给定答案，独立推导。' },
                { role: 'user', content: `【题目】${out.stem}\n【题型】${out.type}\n【选项】${out.options.map((o) => `${o.key}. ${o.text}`).join('\n')}` },
              ],
              jsonMode: true,
              schema: LogicSelfCheckSchema,
              ...binding,
            });
            lastCheck = checkRes.json;
            const checkAns = normalizeAnswer(String(lastCheck.independentAnswer || ''));
            const consistent = answerInOptions && (out.answerType !== 'unique' || checkAns === normAns || normalizeAnswer(String(lastCheck.independentAnswer)) === normAns) && !lastCheck.contradictionFound && lastCheck.reasoningConsistent;
            if (consistent && (out.answerType !== 'unique' || lastCheck.uniqueOrScopeClear)) {
              passed = true;
              break;
            }
            critique = `上次命题未通过独立审核：审核员独立答案为「${lastCheck.independentAnswer}」，与本题给定答案「${out.correctAnswer}」不一致，或判定答案不唯一/存在矛盾（审核意见：${lastCheck.comment}）。请重新设计一道条件更严密、答案唯一无争议的题目，或若为多解开放题必须明确标注 answerType 和合理范围说明。`;
          } catch (e: any) {
            warnings.push(`独立 AI 自检调用未完成：${String(e.message).slice(0, 120)}（已执行本地结构检查${answerInOptions ? '通过' : '未通过'}）`);
            if (answerInOptions) {
              partial = true;
              break;
            }
            critique = '上次题目选项与答案键无法对应，请确保 correctAnswer 精确填写选项字母（如 A）。';
          }
        }
        const meta = passed
          ? { passed: true, independentAnswer: lastCheck?.independentAnswer || out!.correctAnswer, comment: lastCheck?.comment || '独立解题自检一致。', attempts: attemptNo }
          : { passed: false, independentAnswer: lastCheck?.independentAnswer || '', comment: lastCheck?.comment || '自检未完成或未完全一致', attempts: attemptNo };
        if (!passed) {
          partial = true;
          warnings.push(`逻辑自检未完全一致（独立求解答案「${meta.independentAnswer}」 vs 命题答案「${out!.correctAnswer}」），已如实标注，请审慎参考解析。`);
        }
        (out as any).selfCheck = meta;
        finalPayload = out!;
      } else if (moduleId === 'interview') {
        await transition('generating', '调用 AI 生成面试表达教学内容', `主题：${topicKey}${materials.size ? `（结合 ${materials.size} 份联网检索的真实政策/资料）` : ''}`);
        const prompt = this.buildInterviewPrompt(chosenInterview!, materialBlock, opts.extraInstruction);
        let out = await this.callJsonWithStreamLog(moduleId, prompt, InterviewSchema, binding, task);
        await transition('reviewing', '审核教学结构完整性与政策案例来源', '参考答案链接仅保留真实检索到的政策链接，剔除 AI 可能虚构的 URL。');
        if (opts.topicOverride?.question) out.question = opts.topicOverride.question;
        if (opts.topicOverride?.topicTitle) out.topicTitle = opts.topicOverride.topicTitle;
        if (opts.topicOverride?.interviewType) out.interviewType = opts.topicOverride.interviewType;
        if (out.fullSampleAnswer.length < 200) {
          await transition('generating', '参考答案过于简短，要求扩充为完整自然表达示范');
          out = await this.callJsonWithStreamLog(moduleId, prompt + '\n注意：完整参考答案必须充实具体（至少 400 字），自然口语化，避免空话套话！', InterviewSchema, binding, task);
          await transition('reviewing', '复查扩充后的参考答案');
        }
        if (materials.size) {
          // Only allow policy URLs that actually appeared in search results
          out.policySources = (out.policySources || []).filter((p: any) => task.citations.some((c) => canonicalizeUrl(c.url) === canonicalizeUrl(p.url)));
          if (out.policySources.length < Math.min(2, materials.size)) {
            out.policySources = task.citations.slice(0, 3).map((c) => ({ title: c.title, url: c.url }));
          }
        } else {
          delete (out as any).policySources;
        }
        finalPayload = out;
      }

      // Persist versioned record (never overwrite older refresh versions!)
      let nextVersion = 1;
      await db.transaction('rw', db.dailyContents, async () => {
        const priorVersions = await db.dailyContents.where('[moduleId+dateKey]').equals([moduleId, dateKey]).toArray();
        nextVersion = priorVersions.reduce((max, r) => Math.max(max, r.version), 0) + 1;
        await db.dailyContents.where('[moduleId+dateKey]').equals([moduleId, dateKey]).modify({ isCurrent: false });
      });

      const id = `${moduleId}:${dateKey}:v${nextVersion}`;
      const nowIso = new Date().toISOString();
      const record: DailyContentRecord = {
        id,
        moduleId,
        dateKey,
        version: nextVersion,
        createdAt: nowIso,
        updatedAt: nowIso,
        content: finalPayload,
        sourceRefs: task.citations,
        taskId: task.id,
        warnings,
        partial,
        isCurrent: true,
        metadata: {
          topicKey,
          itemLinkChecked: moduleId === 'news' ? (task as any)._itemLinkChecked : undefined,
          fromSearch: needSearch,
          aiModel: undefined,
        },
      };
      await db.transaction('rw', db.dailyContents, async () => {
        const stillMax = await db.dailyContents.where('[moduleId+dateKey]').equals([moduleId, dateKey]).toArray();
        const expectedMax = stillMax.reduce((m, r) => Math.max(m, r.version), 0) + 1;
        if (expectedMax !== nextVersion) {
          nextVersion = expectedMax;
          record.version = expectedMax;
          record.id = `${moduleId}:${dateKey}:v${expectedMax}`;
        }
        await db.dailyContents.where('[moduleId+dateKey]').equals([moduleId, dateKey]).modify({ isCurrent: false });
        await db.dailyContents.put(record);
      });

      task.contentId = id;
      task.warnings = warnings;
      task.status = partial ? 'partial' : 'completed';
      task.updatedAt = nowIso;
      task.steps.push({
        status: task.status,
        at: nowIso,
        message: partial ? '部分完成：已保存可追溯内容并附质量提示' : '已完成：内容已通过审核并本地缓存',
        detail: warnings.length ? warnings.slice(0, 2).join('；') : undefined,
      });
      await db.tasks.put(task);
      opts.onProgress?.(task);
      this.emit(task);
      return { content: record, task, fromCache: false };
    } catch (e: any) {
      const aborted = controller.signal.aborted;
      const rawMsg = String(e?.message || e);
      const msg = redactSecrets(rawMsg).slice(0, 1200);
      if (task.status !== 'failed') {
        task.status = 'failed';
        task.updatedAt = new Date().toISOString();
        task.error = msg;
        task.steps.push({
          status: 'failed',
          at: task.updatedAt,
          message: aborted ? '任务已取消' : '执行失败',
          detail: msg,
        });
        try {
          await db.tasks.put(task);
        } catch {
          /* ignore */
        }
        opts.onProgress?.(task);
        this.emit(task);
      }
      if (e instanceof TaskExecutionError) throw e;
      throw new TaskExecutionError(msg, task);
    } finally {
      opts.signal?.removeEventListener('abort', onExternalAbort);
      if (this.aborts.get(moduleId) === controller) this.aborts.delete(moduleId);
    }
  }

  private syntheticCachedTask(moduleId: ModuleId, dateKey: string, contentId: string): TaskRecord {
    const now = new Date().toISOString();
    return {
      id: `cache-${moduleId}-${dateKey}`,
      moduleId,
      dateKey,
      forceRefresh: false,
      status: 'completed',
      steps: [{ status: 'completed', at: now, message: '命中今日本地缓存，未重复调用 AI 或搜索' }],
      citations: [],
      contentId,
      warnings: [],
      createdAt: now,
      updatedAt: now,
    };
  }

  private topicOverlap(a: string, b: string): number {
    const charsA = new Set((a.match(/[\u4e00-\u9fa5]{2,}/g) || []).join('').match(/.{2}/g) || []);
    const charsB = new Set((b.match(/[\u4e00-\u9fa5]{2,}/g) || []).join('').match(/.{2}/g) || []);
    if (!charsA.size || !charsB.size) return 0;
    let inter = 0;
    for (const c of charsA) if (charsB.has(c)) inter++;
    return inter / Math.min(charsA.size, charsB.size);
  }

  private formatMaterials(entries: MaterialEntry[]): string {
    return entries
      .map((m) => {
        const c = m.citation;
        const corroborate = c.verifiedByDomains.length ? `\n其他独立来源提及相近主题：${c.verifiedByDomains.join(', ')}` : '';
        return `[资料 ${c.refId}] 标题：${c.title}\n来源：${c.sourceName}（${c.domain}）\n检索/核查到的时间：${c.publishedAt || '未在页面显式找到发布日期（请从正文事件时间谨慎表述，不可编造日期）'}\n链接：${c.url}${corroborate}\n正文/摘要资料：\n${m.fullText.slice(0, 2600)}`;
      })
      .join('\n\n================\n\n');
  }

  private async callJsonWithStreamLog(
    moduleId: ModuleId,
    userPrompt: string,
    schema: any,
    binding: { providerId?: string; model?: string; fallbackProviderIds?: string[]; signal?: AbortSignal },
    activeTask: TaskRecord,
  ) {
    let lastPersist = 0;
    const res = await this.ai.chat(moduleId, {
      messages: [
        {
          role: 'system',
          content: '你是公考教研专家。严格遵守用户给定的 JSON 字段结构输出，只输出一个合法 JSON 对象（不要 Markdown 代码围栏、不要解释）。所有字符串使用中文，布尔值使用 true/false。',
        },
        { role: 'user', content: userPrompt },
      ],
      jsonMode: true,
      schema,
      stream: true,
      ...binding,
      onToken: (_t, full) => {
        const now = Date.now();
        if (activeTask && now - lastPersist > 1200) {
          lastPersist = now;
          const idx = activeTask.steps.length - 1;
          if (idx >= 0) activeTask.steps[idx].detail = `AI 正在流式输出，已生成约 ${full.length} 字符…`;
          activeTask.updatedAt = new Date().toISOString();
          this.emit(activeTask);
        }
      },
    });
    return res.json as any;
  }

  private buildNewsPrompt(materialBlock: string, count: number, extra?: string): string {
    const today = localDateKey();
    return `你是公务员考试「时政日报」教研编辑。今天是 ${today}。
以下是刚刚从互联网真实检索并核验的资料（共 ${count} 份，编号 1 至 ${count}）。请仅依据这些真实资料整理今日公考时政日报，严禁使用你自己的记忆编造新闻、政策、会议、统计数字或人物表态，严禁编造链接。

【输出 JSON 结构】（严格字段名与类型）：
{
  "overview": "今日时政整体脉络概述（80-150字，仅基于下方资料）",
  "items": [
    {
      "title": "新闻标题（以资料原标题为基础，可适当精炼）",
      "publishedAt": "资料中的发布日期 YYYY-MM-DD（没有明确发布日期则填空字符串，绝不编造）",
      "eventTime": "事件发生或会议举行时间（根据资料正文填写，区分于发布日期；无则填未明确）",
      "sourceRefIds": [资料编号整数，如 2],
      "summary": "事件概述（客观事实，100字内，含时间/主体/事件）",
      "coreContent": "核心内容要点（客观事实整理，150-250字，具体政策点或数据）",
      "policySignificance": "政策意义（AI 分析解读，100-150字）",
      "examPoints": ["公考常识/政治理论考点1", "考点2", "考点3"],
      "essayMaterial": "申论素材运用角度（80-120字）",
      "interviewUsage": "面试答题应用示例（80-120字）",
      "category": "从[重要时政/重大政策/重要会议/社会热点/民生保障/经济发展/科技创新/法治建设/生态文明/国际视野]中选一"
    }
  ]
}

要求：
1. 挑选 5～10 条对公考最有价值的真实新闻，合并同源重复事件（同一事件只保留一条，sourceRefIds 可填多个相关资料编号）。
2. 每条 sourceRefIds 必须非空且是下方真实存在的资料编号整数（整数数组！）。
3. summary、coreContent 写客观事实；policySignificance、examPoints、essayMaterial、interviewUsage 属于教学分析，请写得有深度、不空泛。
4. 日期若资料中没有明确依据，就填空字符串或写“资料未明确”，禁止编造具体日期或数字。
5. 优先挑选权威政府域名（gov.cn 及各部委）与新华社、人民日报、央视等来源资料。

【真实检索资料如下】
${materialBlock}

${extra ? `【额外要求】\n${extra}` : ''}`;
  }

  private groundNewsOutput(aiItems: any[], materials: Map<number, MaterialEntry>): { items: Array<NewsItemContent & { _linkChecked: boolean }>; droppedCount: number } {
    const items: Array<NewsItemContent & { _linkChecked: boolean }> = [];
    let dropped = 0;
    for (const raw of aiItems || []) {
      const itemParsed = NewsItemSchema.safeParse(raw);
      if (!itemParsed.success) {
        dropped++;
        continue;
      }
      const parsed = itemParsed.data;
      const validRefIds: number[] = [...new Set<number>((parsed.sourceRefIds || []).map((n: any) => Number(n)).filter((n: number) => materials.has(n)))];
      if (validRefIds.length === 0 || !parsed.summary || String(parsed.summary).trim().length < 15) {
        dropped++;
        continue;
      }
      // Primary material = first valid ref; URL, domain, sourceName always from real retrieval data!
      const primary = materials.get(validRefIds[0])!;
      // Avoid duplicate stories across items
      if (items.some((it) => titleSimilarity(it.title, parsed.title) > 0.78 || ((it as any)._url && (it as any)._url === primary.citation.url))) {
        continue;
      }
      const pub = primary.citation.publishedAt || (parsed.publishedAt && /^\d{4}-\d{2}-\d{2}$/.test(parsed.publishedAt) ? parsed.publishedAt : '');
      items.push({
        title: String(parsed.title || primary.citation.title).trim(),
        sourceName: primary.citation.sourceName,
        publishedAt: pub,
        eventTime: String(parsed.eventTime || '以正文资料为准'),
        sourceRefIds: validRefIds,
        summary: String(parsed.summary).trim(),
        coreContent: String(parsed.coreContent || parsed.summary).trim(),
        policySignificance: String(parsed.policySignificance || '').trim(),
        examPoints: Array.isArray(parsed.examPoints) ? parsed.examPoints.map((s: any) => String(s)).filter(Boolean).slice(0, 5) : [],
        essayMaterial: String(parsed.essayMaterial || '').trim(),
        interviewUsage: String(parsed.interviewUsage || '').trim(),
        category: String(parsed.category || '重要时政'),
        _linkChecked: primary.citation.linkChecked,
        _url: primary.citation.url, // internal temporary for dedupe, stripped below
      } as any);
    }
    return { items, droppedCount: dropped };
  }

  private buildIdiomPrompt(topicKey: string, materialBlock: string, extra?: string): string {
    return `你是公务员考试言语理解教研专家。请针对易混词组「${topicKey}」生成一组精炼、实战导向的成语/实词辨析内容。
要求：
1. 释义准确，不写长篇辞典式考据，严禁编造具体词典名称、页码或引用出处；如附了参考检索资料，可参考其释义。
2. 重点突出公考逻辑填空中的辨析方法（语义侧重点、搭配对象、感情色彩、程度轻重、适用语境）。
3. 例句自然贴合现代汉语与公考语境。
4. 快速辨析练习为一道高质量四选一逻辑填空题，唯一正确答案，四个选项为四个互不相同的词语（可将本组词作为正确项，干扰项为其他易混词）。

【严格 JSON 结构】
{
  "words": ${JSON.stringify(topicKey.split(' / '))},
  "category": "成语辨析" 或 "实词辨析",
  "difficulty": "基础" 或 "进阶" 或 "冲刺",
  "basicMeaning": [{"word": "词1", "meaning": "简明核心释义（30-60字）"}, {"word": "词2", "meaning": "简明核心释义"}],
  "coreDifference": "核心区别一句话点透（60-100字）",
  "emphasis": "语义侧重点对比（80-120字）",
  "usageScenarios": "适用场景与搭配对象对比（80-120字）",
  "commonMisuse": "公考常见误用类型（60-100字）",
  "contrastExamples": [{"sentence": "使用词1的例句（句中把词1用【】标出）", "note": "为什么用这个词（30字内）"}, {"sentence": "使用词2的例句", "note": "辨析说明"}],
  "examPatterns": "公考常见考法与秒杀提示（60-100字）",
  "quiz": {
    "stem": "一段100-150字的逻辑填空题干，留一个空用「____」表示，语境线索足够推出答案",
    "options": ["选项A词", "选项B词", "选项C词", "选项D词"],
    "answerIndex": 0到3的整数（正确选项在 options 中的下标，从0开始）,
    "explanation": "解析：指出题干线索，逐项说明对在哪里错在哪里（100-150字）"
  },
  "authorityChecked": false
}
${materialBlock ? `\n【联网检索到的参考资料（仅作释义核查参考，不编造出处）】\n${materialBlock.slice(0, 8000)}\n` : ''}
${extra ? `【补充要求】${extra}` : ''}`;
  }

  private buildFablePrompt(topic: FableTopicSeed, materialBlock: string, extra?: string): string {
    return `你是社会科学通识教研专家。请用一则简短、原创的寓言故事帮助公考考生理解概念「${topic.concept}」（所属领域：${topic.field}）。
要求：
1. 故事必须原创（不得照搬伊索寓言、庄子故事原文等现成受保护或固定文本），情境贴近现代生活、基层治理或机关工作场景，篇幅 220-380 字，生动但不说教。
2. 专业知识必须准确，绝不为追求故事反转而歪曲概念；明确写出故事角色/事件与概念要素的对应关系。
3. 给出公考常识、申论分析或面试答题中的真实应用价值与可迁移思考方式。
${materialBlock ? `\n【参考检索资料（用于核对概念定义）】\n${materialBlock.slice(0, 6000)}\n` : ''}
【严格 JSON 结构】
{
  "concept": "${topic.concept}",
  "field": "${topic.field}",
  "storyTitle": "寓言标题（10字内，有画面感）",
  "story": "原创寓言故事正文（220-380字）",
  "explanation": "概念的专业准确解释（120-180字）",
  "mapping": [{"storyElement": "故事中的角色/事件元素1", "conceptMeaning": "对应的概念要素与机制"}, {"storyElement": "元素2", "conceptMeaning": "对应概念要素"}],
  "realLifeApplication": "现实生活或社会治理中的真实应用场景（100-150字）",
  "examValue": "公考价值（对应行测常识、申论概括/分析或面试考点，80-120字）",
  "transferableThinking": "可迁移的思考方式（如何用这个概念框架分析新问题，80-120字）"
}
${extra ? `【补充要求】${extra}` : ''}`;
  }

  private buildLogicPrompt(topic: { type: string; focus: string }, materialBlock: string, extra?: string): string {
    return `你是公务员考试判断推理命题专家。请命制一道高质量原创逻辑训练题。
题型范围：${topic.type}（考查重点：${topic.focus}）。
硬性质量要求：
1. 题干条件必须完整、自洽，所有必要信息在题干中给出（不要依赖未给出的常识假设）。
2. 若为选择题，options 为 4 个选项（key 分别为 "A"、"B"、"C"、"D"），正确答案必须唯一，correctAnswer 精确填写正确选项的 key（如 "B"），answerType 填 "unique"。
3. 若题目本身属于开放分析且存在合理答案范围，可填 answerType 为 "range" 或 "open" 并在 acceptableRangeNote 中清楚说明范围，但优先设计答案唯一的题目。
4. wrongOptionAnalysis 必须逐一分析每一个错误选项为什么错（具体到逻辑错误类型，不得只写“不符合题意”）。
5. 难度控制在真实公考中等偏上水平，不要出显而易见一眼秒的弱智题。

【严格 JSON 结构】
{
  "stem": "完整题干（120-250字，条件清晰）",
  "type": "${topic.type}",
  "difficulty": "简单" 或 "中等" 或 "困难",
  "abilityTested": "考查能力说明（20-40字）",
  "options": [{"key": "A", "text": "选项内容"}, {"key": "B", "text": "选项内容"}, {"key": "C", "text": "选项内容"}, {"key": "D", "text": "选项内容"}],
  "correctAnswer": "正确选项字母（如 B）",
  "reasoning": "完整分步推理过程（200-350字，步骤清晰，从条件逐步推出结论）",
  "wrongOptionAnalysis": [{"key": "A", "reason": "错误原因"}, {"key": "C", "reason": "错误原因"}, {"key": "D", "reason": "错误原因"}],
  "tip": "考场快速破题技巧（60-100字）",
  "transferMethod": "类似题目的迁移解题方法（80-120字）",
  "answerType": "unique",
  "acceptableRangeNote": ""
}
${materialBlock ? `\n【参考资料】\n${materialBlock.slice(0, 4000)}\n` : ''}
${extra ? `\n【命题修正/补充要求】\n${extra}` : ''}`;
  }

  private buildInterviewPrompt(topic: InterviewTopicSeed, materialBlock: string, extra?: string): string {
    return `你是一名资深公务员面试教研老师，擅长文字拆解、启发考生搭建自己的答题思路，而不是让考生背模板。
今日教学主题：${topic.topicTitle}（题型：${topic.interviewType}）
面试真题模拟题：${topic.question}

教学要求：
1. 核心是教会考生“如何开口、如何找内容、如何展开观点、如何组织逻辑、如何具体自然表达”，拒绝机械三段式套话和空洞口号。
2. 提供 3 个不同的分析角度/切入点（例如主体分析法、矛盾焦点法、政策目标-执行偏差法等），写清每个角度的价值和一句自然的开头示范。
3. expansionAngles 写 3-4 个可展开的内容方向，每个给出具体的“观点扩展示范”（展示如何把一句抽象观点扩展成有血有肉的一段话，给出具体做法、场景细节或因果推演）。
4. paragraphTransitions 给出自然的口语衔接句示例（不要“第一第二第三”的僵硬罗列，用因果、递进、转折等自然过渡）。
5. fullSampleAnswer 写一篇完整、自然、有交流感的参考作答（500-700字），像优秀考生在考场真实说出来的一段话，具体、有细节、符合机关工作实际。若下方附了真实政策检索资料，可自然融入真实政策名称与方向（不要杜撰政策名和数字！）。
6. structureBreakdown 对这篇参考答案逐段做结构拆解，说明每一段用了什么思考动作。

【严格 JSON 结构】
{
  "topicTitle": "${topic.topicTitle}",
  "interviewType": "${topic.interviewType}",
  "question": ${JSON.stringify(topic.question)},
  "questionAnalysis": "题意分析：这道题真正考什么、考官想听什么（120-180字）",
  "entryPoints": [{"angle": "切入角度1", "value": "为什么这个角度好答/有亮点", "openingDemo": "示范开口第一句（40-70字，自然破冰）"}, {"angle": "切入角度2", "value": "...", "openingDemo": "..."}, {"angle": "切入角度3", "value": "...", "openingDemo": "..."}],
  "expansionAngles": [{"angle": "展开维度1", "value": "这个角度的论证价值", "demo": "观点扩展示范（100-150字）"}, {"angle": "展开维度2", "value": "...", "demo": "..."}, {"angle": "展开维度3", "value": "...", "demo": "..."}],
  "paragraphTransitions": ["自然的过渡衔接句示例1", "自然的过渡衔接句示例2", "自然的过渡衔接句示例3"],
  "fullSampleAnswer": "完整参考答案正文（500-700字，自然口语表达风格）",
  "structureBreakdown": [{"part": "第一部分（如破题表态）", "content": "这一段在做什么思考动作、怎么组织的（60-100字）"}, {"part": "第二部分", "content": "..."}, {"part": "第三部分", "content": "..."}, {"part": "第四部分", "content": "..."}],
  "transferableMethod": "可迁移到同类题型的答题思考方法（100-150字）",
  "skillTip": "本节重点表达技巧一句话总结（40-60字）",
  "policySources": []
}
${materialBlock ? `\n【联网检索到的真实政策/资料（可自然引用其中政策名称与方向）】\n${materialBlock.slice(0, 7000)}\n` : ''}
${extra ? `【补充要求】${extra}` : ''}`;
  }
}

export const taskScheduler = new TaskScheduler();
