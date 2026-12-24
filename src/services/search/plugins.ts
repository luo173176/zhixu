import type {
  ExtractedPage,
  SearchPluginMeta,
  SearchProviderConfig,
  SearchQueryOptions,
  UnifiedSearchResult,
} from '../../types';

export interface BuiltHttpRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body?: string;
}

export interface SearchPlugin {
  meta: SearchPluginMeta & {
    deprecatedUntil?: string;
    retired?: boolean;
    retiredDate?: string;
  };
  buildSearch(config: SearchProviderConfig, query: string, opts: SearchQueryOptions): BuiltHttpRequest;
  parseSearch(rawText: string, config: SearchProviderConfig): UnifiedSearchResult[];
  buildExtract?(config: SearchProviderConfig, targetUrl: string): BuiltHttpRequest;
  parseExtract?(rawText: string, config: SearchProviderConfig, targetUrl: string): ExtractedPage;
}

function trimSlash(u: string): string {
  return (u || '').trim().replace(/\/+$/, '');
}

function safeDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function isHttpUrl(u: any): u is string {
  if (typeof u !== 'string') return false;
  try {
    const url = new URL(u);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function stripHtml(s: string): string {
  return String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function decodeXml(s: string): string {
  return stripHtml(
    s
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'"),
  );
}

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function toIsoDate(d: any): string | null {
  if (!d || typeof d !== 'string') return null;
  const s = d.trim();
  if (!s) return null;
  // Already ISO date or ISO datetime
  const isoMatch = s.match(/^(20\d{2})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) return `${isoMatch[1]}-${pad2(Number(isoMatch[2]))}-${pad2(Number(isoMatch[3]))}`;
  // Chinese formats: 2026年12月23日 or 23 12月 2026 (localized Bing RSS pubDate)
  const cn1 = s.match(/(20\d{2})年(\d{1,2})月(\d{1,2})日?/);
  if (cn1) return `${cn1[1]}-${pad2(Number(cn1[2]))}-${pad2(Number(cn1[3]))}`;
  const cn2 = s.match(/(\d{1,2})\s+(\d{1,2})月\s+(20\d{2})/);
  if (cn2) return `${cn2[3]}-${pad2(Number(cn2[2]))}-${pad2(Number(cn2[1]))}`;
  // Relative dates: 3天前 / 2 days ago
  const rel = s.match(/(\d+)\s*(天|日|小时|分钟|days?|hours?|minutes?)\s*(前|ago)?/i);
  if (rel && (s.includes('前') || s.toLowerCase().includes('ago'))) {
    const n = Number(rel[1]);
    const u = rel[2].toLowerCase();
    const ms = u.startsWith('天') || u.startsWith('日') || u.startsWith('day') ? n * 86400000 : u.startsWith('小时') || u.startsWith('hour') ? n * 3600000 : n * 60000;
    const dt = new Date(Date.now() - ms);
    return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
  }
  const t = Date.parse(s);
  if (!Number.isNaN(t)) {
    const dt = new Date(t);
    return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
  }
  return null;
}

function requireKey(config: SearchProviderConfig, providerLabel: string) {
  if (!config.apiKey || !config.apiKey.trim()) {
    const err = new Error(`${providerLabel} 需要填写 API Key 后才能检索（当前未配置 Key）`);
    (err as any).kind = 'auth_missing';
    throw err;
  }
}

function getByPath(obj: any, path?: string): any {
  if (!path || !path.trim()) return obj;
  const parts = path.split('.').filter(Boolean);
  let cur = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    if (Array.isArray(cur)) {
      if (p === '*') return cur;
      cur = cur[Number(p)];
    } else {
      cur = cur[p];
    }
  }
  return cur;
}

function assertNoErrorPayload(j: any) {
  if (!j || typeof j !== 'object') throw new Error('返回格式异常：非 JSON 对象');
  if (j.error) {
    throw new Error(`搜索服务返回错误：${typeof j.error === 'string' ? j.error : JSON.stringify(j.error).slice(0, 300)}`);
  }
  if (j.success === false) {
    throw new Error(`搜索服务返回失败：${j.error || j.message || 'success=false'}`);
  }
}

function contentTypeFor(url: string, kind: UnifiedSearchResult['providerKind']): UnifiedSearchResult['contentType'] {
  const d = safeDomain(url);
  if (d.endsWith('gov.cn') || d.includes('npc.gov.cn') || d.includes('stats.gov.cn')) return 'policy';
  if (/(news\.cn|xinhuanet|people\.com\.cn|cctv|chinanews|gmw\.cn)/.test(d)) return 'news';
  if (kind === 'ai-search') return 'web';
  return 'web';
}

function extractQuotaFromHeaders(headers?: Record<string, string>): string | undefined {
  if (!headers) return undefined;
  const candidates = ['x-ratelimit-remaining-requests', 'x-ratelimit-remaining', 'x-credits-remaining', 'x-tavily-credits-remaining'];
  for (const k of candidates) {
    if (headers[k] !== undefined) return `响应头 ${k}=${headers[k]}`;
  }
  return undefined;
}

export { extractQuotaFromHeaders };

// ---------------- 1. Firecrawl (Search + Scrape, keyless supported) ----------------
const firecrawl: SearchPlugin = {
  meta: {
    id: 'firecrawl',
    name: 'Firecrawl Search & Scrape',
    kind: 'ai-search',
    capabilities: { search: true, extract: true },
    requiresApiKey: false,
    keylessAvailable: true,
    status: 'keyless-verified',
    docsUrl: 'https://docs.firecrawl.dev',
    pricingNote: '免 Key 模式按 IP 每日限制请求数与积分（超额返回 429）；免费注册 API Key 赠送 1,000 积分并提高限额（以官网为准）。',
    quotaNote: '免 Key 额度按 IP 每日计算，超额返回 HTTP 429；可在下方填入 fc- 开头的 Key 提高额度。',
    setupHint: '默认即可免 Key 使用；若遇到 429 或需要更高配额，可填入 Firecrawl API Key（fc-...）。',
    statusLabel: '已实测可用（支持免 Key）',
    verifiedNote: '本机实测 /v2/search 与 /v2/scrape 无 Key 返回 HTTP 200，且允许浏览器 CORS。',
  },
  buildSearch(config, query, opts) {
    const base = trimSlash(config.baseUrl || config.options?.searchUrl || 'https://api.firecrawl.dev') || 'https://api.firecrawl.dev';
    const body: Record<string, any> = {
      query,
      limit: Math.min(Math.max(opts.limit || 8, 1), 20),
    };
    if (opts.domainFilter && opts.domainFilter.length) body.includeDomains = opts.domainFilter;
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.apiKey?.trim()) headers['Authorization'] = `Bearer ${config.apiKey.trim()}`;
    return { url: base.endsWith('/v2') ? `${base}/search` : `${base}/v2/search`, method: 'POST', headers, body: JSON.stringify(body) };
  },
  parseSearch(raw, config) {
    const j = JSON.parse(raw);
    assertNoErrorPayload(j);
    let arr: any[] = [];
    if (Array.isArray(j.data)) arr = j.data;
    else if (j.data && typeof j.data === 'object') {
      if (Array.isArray(j.data.web)) arr.push(...j.data.web);
      if (Array.isArray(j.data.news)) arr.push(...j.data.news.map((n: any) => ({ ...n, _news: true })));
      if (arr.length === 0 && Array.isArray(j.data.results)) arr = j.data.results;
    }
    if (!Array.isArray(arr) && !Array.isArray(j.data?.web)) throw new Error('Firecrawl 返回缺少 data.web 结果列表');
    const now = new Date().toISOString();
    return arr
      .map((r: any) => ({
        title: String(r.title || r.name || '').trim(),
        url: String(r.url || r.link || '').trim(),
        domain: safeDomain(r.url || r.link || ''),
        snippet: String(r.description || r.snippet || r.markdown?.slice(0, 300) || '').slice(0, 800),
        publishedAt: toIsoDate(r.publishedDate || r.published_date || r.date || r.description),
        contentType: (r._news ? 'news' : contentTypeFor(r.url || r.link || '', config.pluginId === 'firecrawl' ? 'ai-search' : 'web-search')) as UnifiedSearchResult['contentType'],
        providerId: config.id,
        pluginId: config.pluginId,
        providerName: config.name,
        providerKind: 'ai-search' as const,
        retrievedAt: now,
        rawRef: r.source || undefined,
        extractedText: typeof r.markdown === 'string' ? r.markdown.slice(0, 6000) : undefined,
      }))
      .filter((r) => r.title && isHttpUrl(r.url));
  },
  buildExtract(config, targetUrl) {
    const base = trimSlash(config.baseUrl || 'https://api.firecrawl.dev') || 'https://api.firecrawl.dev';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.apiKey?.trim()) headers['Authorization'] = `Bearer ${config.apiKey.trim()}`;
    return {
      url: base.endsWith('/v2') ? `${base}/scrape` : `${base}/v2/scrape`,
      method: 'POST',
      headers,
      body: JSON.stringify({ url: targetUrl, formats: ['markdown'], onlyMainContent: true }),
    };
  },
  parseExtract(raw, config, targetUrl) {
    const j = JSON.parse(raw);
    assertNoErrorPayload(j);
    const md = j.data?.markdown || j.data?.content || j.markdown || '';
    if (!md || typeof md !== 'string') throw new Error('Firecrawl 提取结果为空');
    const pubMeta = j.data?.metadata?.publishedTime || j.data?.metadata?.publishedDate || j.data?.metadata?.articlePublishedDate;
    return {
      url: targetUrl,
      title: j.data?.metadata?.title || undefined,
      content: md.slice(0, 30000),
      publishedAt: toIsoDate(pubMeta),
      providerId: config.id,
      pluginId: config.pluginId,
      retrievedAt: new Date().toISOString(),
    };
  },
};

// ---------------- 2. Bing RSS public feed (keyless, distinct from retired Bing Search API) ----------------
const bingRss: SearchPlugin = {
  meta: {
    id: 'bing-rss',
    name: 'Bing 公开 RSS 检索',
    kind: 'web-search',
    capabilities: { search: true, extract: false },
    requiresApiKey: false,
    keylessAvailable: true,
    status: 'keyless-verified',
    docsUrl: 'https://www.bing.com',
    pricingNote: '免 Key 公开 RSS 输出，非付费的 Bing Web Search API（该官方 API 已于 2025-08-11 退役）。结果数与字段受 Bing 公开页策略影响。',
    setupHint: '默认使用 cn.bing.com 公开 RSS 输出，无需 Key。发布时间取自 RSS pubDate（可能为收录/页面时间，日报任务会进一步核验正文发布时间）。',
    statusLabel: '已实测可用（免 Key，公开 RSS）',
    verifiedNote: '本机实测 cn.bing.com/search?format=rss 返回 HTTP 200 RSS（10 条结果）。非 CORS 时浏览器自动走本地代理或安卓原生网络。',
  },
  buildSearch(config, query, opts) {
    const base = trimSlash(config.baseUrl || 'https://cn.bing.com') || 'https://cn.bing.com';
    const count = Math.min(Math.max(opts.limit || 10, 5), 50);
    // Bing public RSS returns empty for complex site:/boolean/date operators; use clean natural Chinese keywords
    const q = query
      .replace(/site:\S+/gi, '')
      .replace(/\binurl:\S+/gi, '')
      .replace(/[()"]/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim()
      .slice(0, 48);
    return {
      url: `${base}/search?format=rss&count=${count}&setlang=zh-hans&mkt=zh-CN&q=${encodeURIComponent(q)}`,
      method: 'GET',
      headers: { Accept: 'application/rss+xml, application/xml, text/xml, */*' },
    };
  },
  parseSearch(raw, config) {
    if (!/<rss\b|<channel\b/i.test(raw)) throw new Error('Bing RSS 返回格式异常（非 RSS XML）');
    const now = new Date().toISOString();
    const out: UnifiedSearchResult[] = [];
    const re = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
    let m: RegExpExecArray | null;
    while ((m = re.exec(raw)) !== null) {
      const block = m[1];
      const tag = (name: string) => {
        const mm = block.match(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)<\\/${name}>`, 'i'));
        return mm ? decodeXml(mm[1]) : '';
      };
      const url = tag('link');
      const title = tag('title');
      if (!title || !isHttpUrl(url)) continue;
      out.push({
        title,
        url,
        domain: safeDomain(url),
        snippet: tag('description'),
        publishedAt: toIsoDate(tag('pubDate')),
        contentType: contentTypeFor(url, 'web-search'),
        providerId: config.id,
        pluginId: config.pluginId,
        providerName: config.name,
        providerKind: 'web-search',
        retrievedAt: now,
      });
    }
    return out;
  },
};

// ---------------- 3. Tavily ----------------
const tavily: SearchPlugin = {
  meta: {
    id: 'tavily',
    name: 'Tavily AI Search',
    kind: 'ai-search',
    capabilities: { search: true, extract: true },
    requiresApiKey: true,
    status: 'implemented-tested-auth',
    docsUrl: 'https://docs.tavily.com/documentation/api-reference/endpoint/search',
    pricingNote: '官方免费 Researcher 额度：每月 1,000 API credits（无需信用卡），每月 1 日重置（已从官网 pricing 页核实）。',
    setupHint: '填入 tavily.com 获取的 tvly- 开头 API Key 后启用并测试连接。',
    statusLabel: '已接入（端点与鉴权已实测，数据检索需 Key）',
    verifiedNote: '实测 api.tavily.com 连通、CORS=*、无 Key 返回 401；本机未持有真实 Tavily Key，未冒充真实数据测试。',
  },
  buildSearch(config, query, opts) {
    requireKey(config, 'Tavily');
    const base = trimSlash(config.baseUrl || 'https://api.tavily.com') || 'https://api.tavily.com';
    const body: Record<string, any> = {
      api_key: config.apiKey.trim(),
      query,
      max_results: Math.min(Math.max(opts.limit || 10, 1), 20),
      search_depth: config.options?.depth || 'basic',
      include_raw_content: false,
    };
    if (opts.domainFilter?.length) body.include_domains = opts.domainFilter;
    return { url: base.endsWith('/search') ? base : `${base}/search`, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
  },
  parseSearch(raw, config) {
    const j = JSON.parse(raw);
    assertNoErrorPayload(j);
    if (!Array.isArray(j.results)) throw new Error('Tavily 返回缺少 results 数组');
    const now = new Date().toISOString();
    return j.results
      .filter((r: any) => r && isHttpUrl(r.url))
      .map((r: any) => ({
        title: String(r.title || '').trim() || r.url,
        url: r.url,
        domain: safeDomain(r.url),
        snippet: String(r.content || '').slice(0, 1500),
        publishedAt: toIsoDate(r.published_date),
        contentType: contentTypeFor(r.url, 'ai-search'),
        providerId: config.id,
        pluginId: config.pluginId,
        providerName: config.name,
        providerKind: 'ai-search',
        retrievedAt: now,
        extractedText: typeof r.raw_content === 'string' ? r.raw_content.slice(0, 8000) : undefined,
      }));
  },
  buildExtract(config, targetUrl) {
    requireKey(config, 'Tavily');
    const base = trimSlash(config.baseUrl || 'https://api.tavily.com') || 'https://api.tavily.com';
    return {
      url: `${base}/extract`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: config.apiKey.trim(), urls: [targetUrl] }),
    };
  },
  parseExtract(raw, config, targetUrl) {
    const j = JSON.parse(raw);
    assertNoErrorPayload(j);
    const first = Array.isArray(j.results) ? j.results[0] : undefined;
    if (!first || !(first.raw_content || first.content)) throw new Error('Tavily 提取结果为空或失败');
    return {
      url: first.url || targetUrl,
      content: String(first.raw_content || first.content).slice(0, 30000),
      publishedAt: toIsoDate(first.published_date),
      providerId: config.id,
      pluginId: config.pluginId,
      retrievedAt: new Date().toISOString(),
    };
  },
};

// ---------------- 4. Exa ----------------
const exa: SearchPlugin = {
  meta: {
    id: 'exa',
    name: 'Exa Search',
    kind: 'ai-search',
    capabilities: { search: true, extract: true },
    requiresApiKey: true,
    status: 'implemented-tested-auth',
    docsUrl: 'https://docs.exa.ai',
    pricingNote: '官方 Starter 免费额度：每月 $10 免费额度（最高约 2,500 次 Lite 搜索），每月 1 日重置（已从 Exa 官方 pricing 文档核实）。',
    setupHint: '填入 dashboard.exa.ai 获取的 API Key 后启用并测试连接。',
    statusLabel: '已接入（端点与鉴权已实测，数据检索需 Key）',
    verifiedNote: '实测 api.exa.ai/search 连通并返回 401 Invalid API key；本机未持有真实 Exa Key。',
  },
  buildSearch(config, query, opts) {
    requireKey(config, 'Exa');
    const base = trimSlash(config.baseUrl || 'https://api.exa.ai') || 'https://api.exa.ai';
    const body: Record<string, any> = {
      query,
      numResults: Math.min(Math.max(opts.limit || 10, 1), 20),
      type: 'auto',
      contents: { text: { maxCharacters: 2000 } },
    };
    if (opts.domainFilter?.length) body.includeDomains = opts.domainFilter;
    return {
      url: base.endsWith('/search') ? base : `${base}/search`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': config.apiKey.trim(), Authorization: `Bearer ${config.apiKey.trim()}` },
      body: JSON.stringify(body),
    };
  },
  parseSearch(raw, config) {
    const j = JSON.parse(raw);
    assertNoErrorPayload(j);
    if (!Array.isArray(j.results)) throw new Error('Exa 返回缺少 results 数组');
    const now = new Date().toISOString();
    return j.results
      .filter((r: any) => r && isHttpUrl(r.url))
      .map((r: any) => ({
        title: String(r.title || '').trim() || r.url,
        url: r.url,
        domain: safeDomain(r.url),
        snippet: String(Array.isArray(r.highlights) && r.highlights.length ? r.highlights.join(' … ') : r.text || '').slice(0, 1500),
        publishedAt: toIsoDate(r.publishedDate),
        contentType: contentTypeFor(r.url, 'ai-search'),
        providerId: config.id,
        pluginId: config.pluginId,
        providerName: config.name,
        providerKind: 'ai-search',
        retrievedAt: now,
        extractedText: typeof r.text === 'string' ? r.text.slice(0, 8000) : undefined,
      }));
  },
  buildExtract(config, targetUrl) {
    requireKey(config, 'Exa');
    const base = trimSlash(config.baseUrl || 'https://api.exa.ai') || 'https://api.exa.ai';
    return {
      url: `${base}/contents`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': config.apiKey.trim() },
      body: JSON.stringify({ urls: [targetUrl], text: { maxCharacters: 20000 } }),
    };
  },
  parseExtract(raw, config, targetUrl) {
    const j = JSON.parse(raw);
    assertNoErrorPayload(j);
    const first = Array.isArray(j.results) ? j.results[0] : undefined;
    if (!first || !first.text) throw new Error('Exa 提取结果为空');
    return {
      url: first.url || targetUrl,
      title: first.title,
      content: String(first.text).slice(0, 30000),
      publishedAt: toIsoDate(first.publishedDate),
      providerId: config.id,
      pluginId: config.pluginId,
      retrievedAt: new Date().toISOString(),
    };
  },
};

// ---------------- 5. Linkup ----------------
const linkup: SearchPlugin = {
  meta: {
    id: 'linkup',
    name: 'Linkup Search',
    kind: 'ai-search',
    capabilities: { search: true, extract: true },
    requiresApiKey: true,
    status: 'implemented-tested-auth',
    docsUrl: 'https://docs.linkup.so/pages/documentation/endpoints/search/reference',
    pricingNote: '按成功请求计费（官方定价页说明按次扣费）；具体免费额度以账户后台为准，未在代码中虚构固定免费额度。',
    setupHint: '填入 Linkup API Key（Bearer Token），支持 includeDomains 白名单过滤与 /v1/fetch 网页提取。',
    statusLabel: '已接入（端点与鉴权已实测，数据检索需 Key）',
    verifiedNote: '按官方文档核对 POST /v1/search（q, depth, outputType）与响应 { results: [{ name, url, content }] }；实测无 Key 返回 401。',
  },
  buildSearch(config, query, opts) {
    requireKey(config, 'Linkup');
    const base = trimSlash(config.baseUrl || 'https://api.linkup.so') || 'https://api.linkup.so';
    const body: Record<string, any> = {
      q: query,
      depth: config.options?.depth || 'standard',
      outputType: 'searchResults',
    };
    if (opts.domainFilter?.length) body.includeDomains = opts.domainFilter;
    return {
      url: `${base}/v1/search`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey.trim()}` },
      body: JSON.stringify(body),
    };
  },
  parseSearch(raw, config) {
    const j = JSON.parse(raw);
    assertNoErrorPayload(j);
    const list = Array.isArray(j.results) ? j.results : Array.isArray(j.sources) ? j.sources : null;
    if (!list) throw new Error('Linkup 返回缺少 results 数组');
    const now = new Date().toISOString();
    return list
      .filter((r: any) => r && isHttpUrl(r.url))
      .map((r: any) => ({
        title: String(r.name || r.title || '').trim() || r.url,
        url: r.url,
        domain: safeDomain(r.url),
        snippet: String(r.content || r.snippet || '').slice(0, 1500),
        publishedAt: toIsoDate(r.metadata?.date || r.publishedAt || r.published_date),
        contentType: contentTypeFor(r.url, 'ai-search'),
        providerId: config.id,
        pluginId: config.pluginId,
        providerName: config.name,
        providerKind: 'ai-search',
        retrievedAt: now,
      }));
  },
  buildExtract(config, targetUrl) {
    requireKey(config, 'Linkup');
    const base = trimSlash(config.baseUrl || 'https://api.linkup.so') || 'https://api.linkup.so';
    return {
      url: `${base}/v1/fetch`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.apiKey.trim()}` },
      body: JSON.stringify({ url: targetUrl }),
    };
  },
  parseExtract(raw, config, targetUrl) {
    const j = JSON.parse(raw);
    assertNoErrorPayload(j);
    const text = typeof j.content === 'string' ? j.content : typeof j.markdown === 'string' ? j.markdown : typeof j?.data?.content === 'string' ? j.data.content : '';
    if (!text) throw new Error('Linkup Fetch 返回内容为空');
    return {
      url: j.url || targetUrl,
      title: j.name || j.title,
      content: text.slice(0, 30000),
      providerId: config.id,
      pluginId: config.pluginId,
      retrievedAt: new Date().toISOString(),
    };
  },
};

// ---------------- 6. You.com Search API (POST v1/search) ----------------
const youcom: SearchPlugin = {
  meta: {
    id: 'youcom',
    name: 'You.com Search API',
    kind: 'ai-search',
    capabilities: { search: true, extract: false },
    requiresApiKey: true,
    status: 'implemented-untested-key',
    docsUrl: 'https://documentation.you.com/api-reference/search',
    pricingNote: '需在 You.com 开发者后台获取 API Key，官方说明注册有免费测试额度，具体额度以官方后台实时展示为准。',
    setupHint: '官方新接口为 POST https://ydc-index.io/v1/search（Header: X-API-Key）。旧 GET /v1/search 官方已标注停止新功能开发，本实现使用新接口。',
    statusLabel: '已按官方文档接入（待真实 Key 验证）',
    verifiedNote: '官方 cURL 示例核对 POST https://ydc-index.io/v1/search + X-API-Key；本机探测边缘节点返回 403（鉴权层拦截），需真实 Key 验证数据。',
  },
  buildSearch(config, query, opts) {
    requireKey(config, 'You.com');
    const base = trimSlash(config.baseUrl || 'https://ydc-index.io') || 'https://ydc-index.io';
    return {
      url: `${base}/v1/search`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': config.apiKey.trim() },
      body: JSON.stringify({ query, count: Math.min(Math.max(opts.limit || 10, 1), 20) }),
    };
  },
  parseSearch(raw, config) {
    const j = JSON.parse(raw);
    assertNoErrorPayload(j);
    const list = Array.isArray(j.results) ? j.results : Array.isArray(j.results?.web) ? j.results.web : Array.isArray(j.web) ? j.web : null;
    if (!list) throw new Error('You.com 返回缺少 results 列表');
    const now = new Date().toISOString();
    return list
      .filter((r: any) => r && isHttpUrl(r.url))
      .map((r: any) => {
        const snippet = Array.isArray(r.snippets) ? r.snippets.join(' … ') : String(r.description || r.content || '');
        return {
          title: String(r.title || r.name || '').trim() || r.url,
          url: r.url,
          domain: safeDomain(r.url),
          snippet: snippet.slice(0, 1500),
          publishedAt: toIsoDate(r.page_age || r.published_date || r.date),
          contentType: contentTypeFor(r.url, 'ai-search'),
          providerId: config.id,
          pluginId: config.pluginId,
          providerName: config.name,
          providerKind: 'ai-search',
          retrievedAt: now,
        };
      });
  },
};

// ---------------- 7. Brave Search API ----------------
const brave: SearchPlugin = {
  meta: {
    id: 'brave',
    name: 'Brave Search API',
    kind: 'web-search',
    capabilities: { search: true, extract: false },
    requiresApiKey: true,
    status: 'implemented-untested-key',
    docsUrl: 'https://brave.com/search/api/',
    pricingNote: '官方已取消永久免费档，需绑定信用卡后按套餐/用量计费（常见为每月 $5 抵扣额度，具体以 Brave 结算页实时展示为准）。',
    setupHint: '填入 Brave Search API Key（Header: X-Subscription-Token）。本机所在网络探测 api.search.brave.com 超时，请确认你的网络可访问该域名。',
    statusLabel: '已按官方文档接入（本机网络超时，待 Key/网络验证）',
  },
  buildSearch(config, query, opts) {
    requireKey(config, 'Brave');
    const base = trimSlash(config.baseUrl || 'https://api.search.brave.com') || 'https://api.search.brave.com';
    const q = opts.domainFilter?.length ? `${query} (${opts.domainFilter.map((d) => `site:${d}`).join(' OR ')})` : query;
    return {
      url: `${base}/res/v1/web/search?q=${encodeURIComponent(q)}&count=${Math.min(Math.max(opts.limit || 10, 1), 20)}&country=CN&search_lang=zh-hans`,
      method: 'GET',
      headers: { Accept: 'application/json', 'X-Subscription-Token': config.apiKey.trim() },
    };
  },
  parseSearch(raw, config) {
    const j = JSON.parse(raw);
    if (j.error || j.message && !j.web) throw new Error(`Brave 返回错误：${JSON.stringify(j.error || j.message).slice(0, 200)}`);
    const list = j.web?.results;
    if (!Array.isArray(list)) throw new Error('Brave 返回缺少 web.results 数组');
    const now = new Date().toISOString();
    return list
      .filter((r: any) => r && isHttpUrl(r.url))
      .map((r: any) => ({
        title: stripHtml(r.title || ''),
        url: r.url,
        domain: safeDomain(r.url),
        snippet: stripHtml(r.description || ''),
        publishedAt: toIsoDate(r.page_age || r.age),
        contentType: contentTypeFor(r.url, 'web-search'),
        providerId: config.id,
        pluginId: config.pluginId,
        providerName: config.name,
        providerKind: 'web-search',
        retrievedAt: now,
      }));
  },
};

// ---------------- 8. SerpAPI ----------------
const serpapi: SearchPlugin = {
  meta: {
    id: 'serpapi',
    name: 'SerpAPI',
    kind: 'web-search',
    capabilities: { search: true, extract: false },
    requiresApiKey: true,
    status: 'implemented-tested-auth',
    docsUrl: 'https://serpapi.com/search-api',
    pricingNote: '付费 API（提供开发者月度免费查询额度，具体次数以 serpapi.com/pricing 为准）。注意无 Key 访问 q=test 返回的是公开演示缓存，不是真实 Key 权限。',
    setupHint: '填入 serpapi.com/manage-api-key 的 Key。可在高级选项 searchEngine 中切换 google / baidu / google_news 等引擎。',
    statusLabel: '已接入（端点与 401 鉴权已实测，数据检索需 Key）',
    verifiedNote: '实测 api_key 无效时返回 HTTP 401 Invalid API key。',
  },
  buildSearch(config, query, opts) {
    requireKey(config, 'SerpAPI');
    const base = trimSlash(config.baseUrl || 'https://serpapi.com') || 'https://serpapi.com';
    const engine = config.options?.searchEngine || 'google';
    const params = new URLSearchParams({
      engine,
      q: query,
      num: String(Math.min(Math.max(opts.limit || 10, 1), 20)),
      api_key: config.apiKey.trim(),
      hl: config.options?.hl || 'zh-cn',
    });
    if (engine === 'google') params.set('gl', config.options?.gl || 'cn');
    return { url: `${base}/search.json?${params.toString()}`, method: 'GET', headers: { Accept: 'application/json' } };
  },
  parseSearch(raw, config) {
    const j = JSON.parse(raw);
    if (j.error) throw new Error(`SerpAPI 错误：${String(j.error).slice(0, 200)}`);
    const list = Array.isArray(j.organic_results) ? j.organic_results : Array.isArray(j.news_results) ? j.news_results : null;
    if (!list) throw new Error('SerpAPI 返回缺少 organic_results');
    const now = new Date().toISOString();
    return list
      .filter((r: any) => r && isHttpUrl(r.link || r.url))
      .map((r: any) => {
        const u = r.link || r.url;
        return {
          title: stripHtml(r.title || ''),
          url: u,
          domain: safeDomain(u),
          snippet: stripHtml(Array.isArray(r.snippet_highlighted_words) && !r.snippet ? r.snippet_highlighted_words.join(' ') : r.snippet || r.title || ''),
          publishedAt: toIsoDate(r.date || r.published_date),
          contentType: contentTypeFor(u, 'web-search'),
          providerId: config.id,
          pluginId: config.pluginId,
          providerName: config.name,
          providerKind: 'web-search',
          retrievedAt: now,
        };
      });
  },
};

// ---------------- 9. Serper ----------------
const serper: SearchPlugin = {
  meta: {
    id: 'serper',
    name: 'Serper (Google Search API)',
    kind: 'web-search',
    capabilities: { search: true, extract: false },
    requiresApiKey: true,
    status: 'implemented-tested-auth',
    docsUrl: 'https://serper.dev',
    pricingNote: '按积分计费（新账号注册通常赠送一次性免费积分，以官网实时政策为准）。',
    setupHint: '填入 serper.dev 的 API Key（Header: X-API-KEY）。',
    statusLabel: '已接入（端点与鉴权错误已实测，数据检索需 Key）',
    verifiedNote: '实测无效 Key 返回 HTTP 403 Unauthorized（与本机网络连通）。',
  },
  buildSearch(config, query, opts) {
    requireKey(config, 'Serper');
    const base = trimSlash(config.baseUrl || 'https://google.serper.dev') || 'https://google.serper.dev';
    return {
      url: `${base}/search`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-KEY': config.apiKey.trim() },
      body: JSON.stringify({
        q: query,
        num: Math.min(Math.max(opts.limit || 10, 1), 20),
        gl: config.options?.gl || 'cn',
        hl: config.options?.hl || 'zh-cn',
      }),
    };
  },
  parseSearch(raw, config) {
    const j = JSON.parse(raw);
    if (j.message && !j.organic) throw new Error(`Serper 错误：${j.message}`);
    if (!Array.isArray(j.organic)) throw new Error('Serper 返回缺少 organic 数组');
    const now = new Date().toISOString();
    return j.organic
      .filter((r: any) => r && isHttpUrl(r.link))
      .map((r: any) => ({
        title: String(r.title || '').trim(),
        url: r.link,
        domain: safeDomain(r.link),
        snippet: String(r.snippet || '').slice(0, 1500),
        publishedAt: toIsoDate(r.date),
        contentType: contentTypeFor(r.link, 'web-search'),
        providerId: config.id,
        pluginId: config.pluginId,
        providerName: config.name,
        providerKind: 'web-search',
        retrievedAt: now,
      }));
  },
};

// ---------------- 10. SearXNG ----------------
const searxng: SearchPlugin = {
  meta: {
    id: 'searxng',
    name: 'SearXNG 聚合搜索（自建/自定义）',
    kind: 'meta-search',
    capabilities: { search: true, extract: false },
    requiresApiKey: false,
    needsBaseUrl: true,
    defaultBaseUrl: 'http://localhost:8080',
    status: 'implemented-untested-key',
    docsUrl: 'https://docs.searxng.org/dev/search_api.html',
    pricingNote: '开源免费（AGPL），自托管成本自负；公共实例可能限制 JSON 输出或频繁 429。',
    setupHint: '填写你自己的 SearXNG 地址（需开启 search.format=json）。可在高级选项 headersJson 中配置鉴权头。',
    statusLabel: '已接入标准 JSON 协议（需用户提供实例）',
  },
  buildSearch(config, query, _opts) {
    const base = trimSlash(config.baseUrl || config.options?.searchUrl || '');
    if (!base) {
      const e = new Error('SearXNG 需要配置实例 Base URL');
      (e as any).kind = 'config_missing';
      throw e;
    }
    let headers: Record<string, string> = { Accept: 'application/json' };
    if (config.options?.headersJson) {
      try {
        headers = { ...headers, ...JSON.parse(config.options.headersJson.replace(/\{\{apiKey\}\}/g, config.apiKey || '')) };
      } catch {
        throw new Error('自定义 headersJson 不是合法 JSON');
      }
    }
    const url = base.includes('{{query}}')
      ? base.replace(/\{\{query\}\}/g, encodeURIComponent(query))
      : `${base}/search?q=${encodeURIComponent(query)}&format=json&language=zh-CN`;
    return { url, method: 'GET', headers };
  },
  parseSearch(raw, config) {
    const j = JSON.parse(raw);
    assertNoErrorPayload(j);
    if (!Array.isArray(j.results)) throw new Error('SearXNG 返回缺少 results 数组（请确认实例开启 format=json）');
    const now = new Date().toISOString();
    return j.results
      .filter((r: any) => r && isHttpUrl(r.url))
      .map((r: any) => ({
        title: String(r.title || '').trim(),
        url: r.url,
        domain: safeDomain(r.url),
        snippet: String(r.content || '').slice(0, 1500),
        publishedAt: toIsoDate(r.publishedDate),
        contentType: contentTypeFor(r.url, 'meta-search'),
        providerId: config.id,
        pluginId: config.pluginId,
        providerName: config.name,
        providerKind: 'meta-search',
        retrievedAt: now,
      }));
  },
};

// ---------------- 11. Jina Search & Jina Reader (separate search vs extract modeling) ----------------
const jinaSearch: SearchPlugin = {
  meta: {
    id: 'jina-search',
    name: 'Jina Search API (s.jina.ai)',
    kind: 'ai-search',
    capabilities: { search: true, extract: false },
    requiresApiKey: true,
    status: 'implemented-untested-key',
    docsUrl: 'https://jina.ai/reader/',
    pricingNote: 'Jina 搜索接口当前需要 API Key，具体免费令牌与计费以 Jina 控制台为准。',
    setupHint: '填入 Jina API Key。本机所在网络探测 s.jina.ai 超时，请确认你的网络可访问。',
    statusLabel: '已接入（本机网络超时，待 Key/网络验证）',
  },
  buildSearch(config, query, opts) {
    requireKey(config, 'Jina Search');
    const base = trimSlash(config.baseUrl || 'https://s.jina.ai') || 'https://s.jina.ai';
    return {
      url: `${base}/${encodeURIComponent(query)}${opts.domainFilter?.length ? `?domains=${encodeURIComponent(opts.domainFilter.join(','))}` : ''}`,
      method: 'GET',
      headers: { Authorization: `Bearer ${config.apiKey.trim()}`, Accept: 'application/json' },
    };
  },
  parseSearch(raw, config) {
    const j = JSON.parse(raw);
    assertNoErrorPayload(j);
    const list = Array.isArray(j.data) ? j.data : Array.isArray(j) ? j : null;
    if (!list) throw new Error('Jina Search 返回缺少 data 数组');
    const now = new Date().toISOString();
    return list
      .filter((r: any) => r && isHttpUrl(r.url))
      .map((r: any) => ({
        title: String(r.title || '').trim() || r.url,
        url: r.url,
        domain: safeDomain(r.url),
        snippet: String(r.description || r.content || '').slice(0, 1500),
        contentType: contentTypeFor(r.url, 'ai-search'),
        providerId: config.id,
        pluginId: config.pluginId,
        providerName: config.name,
        providerKind: 'ai-search' as const,
        retrievedAt: now,
        extractedText: typeof r.content === 'string' ? r.content.slice(0, 6000) : undefined,
      }));
  },
};

const jinaReader: SearchPlugin = {
  meta: {
    id: 'jina-reader',
    name: 'Jina Reader 网页提取（r.jina.ai）',
    kind: 'page-extract',
    capabilities: { search: false, extract: true },
    requiresApiKey: false, // keyless with low rate limits per docs, API key improves limits; our network timed out so mark untested
    keylessAvailable: true,
    status: 'implemented-untested-key',
    docsUrl: 'https://jina.ai/reader/',
    pricingNote: 'Reader 无 Key 有较低限速，配置 API Key 可提升限额与稳定性（以 Jina 官方限速页为准）。本机网络探测 r.jina.ai 超时。',
    setupHint: '这是网页内容提取渠道（只参与链接正文提取，不参与关键词搜索）。Base URL 默认 https://r.jina.ai。',
    statusLabel: '提取插件（本机网络超时，未实测成功）',
  },
  buildSearch() {
    throw new Error('Jina Reader 是网页提取服务，不支持关键词搜索');
  },
  parseSearch() {
    throw new Error('Jina Reader 不支持关键词搜索');
  },
  buildExtract(config, targetUrl) {
    const base = trimSlash(config.baseUrl || 'https://r.jina.ai') || 'https://r.jina.ai';
    const headers: Record<string, string> = { 'X-Return-Format': 'markdown' };
    if (config.apiKey?.trim()) headers['Authorization'] = `Bearer ${config.apiKey.trim()}`;
    return { url: `${base}/${targetUrl}`, method: 'GET', headers };
  },
  parseExtract(raw, config, targetUrl) {
    if (!raw || raw.trim().length < 40) throw new Error('Jina Reader 提取内容过短');
    return {
      url: targetUrl,
      content: raw.slice(0, 30000),
      providerId: config.id,
      pluginId: config.pluginId,
      retrievedAt: new Date().toISOString(),
    };
  },
};

// ---------------- 12. Custom user-defined Search API ----------------
const customApi: SearchPlugin = {
  meta: {
    id: 'custom',
    name: '自定义搜索 API',
    kind: 'web-search',
    capabilities: { search: true, extract: true },
    requiresApiKey: false,
    status: 'implemented-untested-key',
    docsUrl: 'https://example.com',
    pricingNote: '由用户自行对接任意合法搜索接口，配额与费用取决于该接口提供方。',
    setupHint: '在高级设置中配置 searchUrl（支持 {{query}}）、请求方法、结果数组路径与各字段映射；可选配置 extractUrlTemplate 支持网页提取。',
    statusLabel: '用户自定义模板（配置并测试后可用）',
  },
  buildSearch(config, query, opts) {
    void opts;
    const template = config.options?.searchUrl || config.baseUrl;
    if (!template) {
      const e = new Error('自定义 API 未配置 searchUrl');
      (e as any).kind = 'config_missing';
      throw e;
    }
    const method = (config.options?.method || 'GET').toUpperCase();
    let headers: Record<string, string> = {};
    if (config.options?.headersJson) {
      try {
        headers = JSON.parse(config.options.headersJson.replace(/\{\{apiKey\}\}/g, config.apiKey || ''));
      } catch {
        throw new Error('自定义 headersJson 不是合法 JSON');
      }
    } else {
      headers = { 'Content-Type': 'application/json' };
    }
    const limit = String(opts.limit || 10);
    const qParam = config.options?.queryParam || 'q';
    let url = template.replace(/\{\{query\}\}/g, encodeURIComponent(query)).replace(/\{\{limit\}\}/g, limit);
    let body: string | undefined;
    if (method === 'GET' && !template.includes('{{query}}')) {
      url = `${url}${url.includes('?') ? '&' : '?'}${encodeURIComponent(qParam)}=${encodeURIComponent(query)}`;
    }
    if (method === 'POST') {
      const tpl = config.options?.bodyTemplate || `{"${qParam}": {{queryJson}}, "limit": {{limit}}}`;
      body = tpl
        .replace(/\{\{queryJson\}\}/g, JSON.stringify(query))
        .replace(/\{\{query\}\}/g, encodeURIComponent(query))
        .replace(/\{\{limit\}\}/g, limit);
    }
    return { url, method, headers, body };
  },
  parseSearch(raw, config) {
    const j = JSON.parse(raw);
    const list = getByPath(j, config.options?.resultsPath || 'results');
    const arr = Array.isArray(list) ? list : Array.isArray(j) ? j : null;
    if (!arr) throw new Error(`自定义 API 返回在路径「${config.options?.resultsPath || 'results'}」处未找到结果数组`);
    const now = new Date().toISOString();
    const tKey = config.options?.titleField || 'title';
    const uKey = config.options?.urlField || 'url';
    const sKey = config.options?.snippetField || 'description';
    const dKey = config.options?.dateField || '';
    return arr
      .map((r: any) => {
        const u = String(getByPath(r, uKey) || '').trim();
        const t = String(getByPath(r, tKey) || '').trim();
        return {
          title: t,
          url: u,
          domain: safeDomain(u),
          snippet: String(getByPath(r, sKey) || '').slice(0, 1500),
          publishedAt: dKey ? toIsoDate(getByPath(r, dKey)) : null,
          contentType: contentTypeFor(u, 'web-search'),
          providerId: config.id,
          pluginId: config.pluginId,
          providerName: config.name,
          providerKind: 'web-search' as const,
          retrievedAt: now,
        };
      })
      .filter((r) => r.title && isHttpUrl(r.url));
  },
  buildExtract(config, targetUrl) {
    const tpl = config.options?.extractUrlTemplate;
    if (!tpl) throw new Error('自定义 API 未配置 extractUrlTemplate，不能执行网页提取');
    let headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (config.options?.headersJson) {
      try {
        headers = { ...headers, ...JSON.parse(config.options.headersJson.replace(/\{\{apiKey\}\}/g, config.apiKey || '')) };
      } catch {
        throw new Error('自定义 headersJson 不是合法 JSON');
      }
    } else if (config.apiKey) {
      headers['Authorization'] = `Bearer ${config.apiKey}`;
    }
    return {
      url: tpl.replace(/\{\{url\}\}/g, encodeURIComponent(targetUrl)),
      method: config.options?.method === 'POST' ? 'POST' : 'GET',
      headers,
      body: config.options?.method === 'POST' ? JSON.stringify({ url: targetUrl }) : undefined,
    };
  },
  parseExtract(raw, config, targetUrl) {
    try {
      const j = JSON.parse(raw);
      const content = getByPath(j, config.options?.extractContentPath || 'content');
      if (content && String(content).trim()) {
        return { url: targetUrl, content: String(content).slice(0, 30000), providerId: config.id, pluginId: config.pluginId, retrievedAt: new Date().toISOString() };
      }
      throw new Error('路径下内容为空');
    } catch (e: any) {
      if (e instanceof SyntaxError && raw.trim().length > 40) {
        return { url: targetUrl, content: raw.slice(0, 30000), providerId: config.id, pluginId: config.pluginId, retrievedAt: new Date().toISOString() };
      }
      throw e;
    }
  },
};

// ---------------- 13. Google Programmable Search Engine (deprecated transition adapter for existing customers) ----------------
const googlePse: SearchPlugin = {
  meta: {
    id: 'google-pse',
    name: 'Google Programmable Search (Custom Search JSON API)',
    kind: 'web-search',
    capabilities: { search: true, extract: false },
    requiresApiKey: true,
    status: 'deprecated',
    docsUrl: 'https://developers.google.com/custom-search/json-api/v1/overview',
    pricingNote: '存量客户原政策为每日 100 次免费查询；该接口已停止新客户开通，并计划于 2027-01-01 停止服务（以 Google 官方公告为准）。',
    setupHint: '仅供 2026 年初前已开通的老客户过渡期使用，需在 options.searchUrl 填 Custom Search Engine ID (cx)。新客户请选用 Tavily / Firecrawl / Exa / Brave 等。',
    statusLabel: '即将停服 · 仅限存量客户过渡（2027-01-01 停服）',
  },
  buildSearch(config, query, opts) {
    requireKey(config, 'Google PSE');
    const cx = config.options?.searchUrl || config.baseUrl;
    if (!cx) throw new Error('Google PSE 需要搜索引擎 ID (cx)，请填在高级选项 searchUrl 中');
    const base = trimSlash(config.baseUrl && config.baseUrl.startsWith('http') ? config.baseUrl : 'https://www.googleapis.com/customsearch/v1');
    return {
      url: `${base.includes('googleapis.com') ? base : 'https://www.googleapis.com/customsearch/v1'}?key=${encodeURIComponent(config.apiKey.trim())}&cx=${encodeURIComponent(cx)}&q=${encodeURIComponent(query)}&num=${Math.min(opts.limit || 10, 10)}`,
      method: 'GET',
      headers: { Accept: 'application/json' },
    };
  },
  parseSearch(raw, config) {
    const j = JSON.parse(raw);
    if (j.error) throw new Error(`Google PSE 错误：${j.error.message || JSON.stringify(j.error)}`);
    const list = Array.isArray(j.items) ? j.items : [];
    const now = new Date().toISOString();
    return list
      .filter((r: any) => r && isHttpUrl(r.link))
      .map((r: any) => ({
        title: String(r.title || '').trim(),
        url: r.link,
        domain: safeDomain(r.link),
        snippet: String(r.snippet || '').slice(0, 1500),
        contentType: contentTypeFor(r.link, 'web-search'),
        providerId: config.id,
        pluginId: config.pluginId,
        providerName: config.name,
        providerKind: 'web-search',
        retrievedAt: now,
      }));
  },
};

export const ALL_SEARCH_PLUGINS: SearchPlugin[] = [
  firecrawl,
  bingRss,
  tavily,
  exa,
  linkup,
  youcom,
  brave,
  serpapi,
  serper,
  searxng,
  jinaSearch,
  jinaReader,
  customApi,
  googlePse,
];

export function getSearchPlugin(pluginId: string): SearchPlugin {
  const p = ALL_SEARCH_PLUGINS.find((x) => x.meta.id === pluginId);
  if (!p) throw new Error(`未注册的搜索插件：${pluginId}`);
  return p;
}

/** Catalog of services explicitly NOT offered as active providers, shown honestly in UI & docs. */
export const UNAVAILABLE_SERVICES = [
  {
    id: 'bing-web-search-api-retired',
    name: 'Bing Web Search API（微软官方搜索 API）',
    status: '已退役（不可接入）',
    date: '2025-08-11',
    note: '微软官方已停用 Bing Search APIs（含 v7），迁移方向为 Azure Agent 内的 Grounding with Bing。本应用明确不将其伪装为可用服务；免 Key 检索可使用上方「Bing 公开 RSS 检索」。',
    reference: 'https://learn.microsoft.com/lifecycle/announcements/bing-search-api-retirement',
  },
];
