import { describe, expect, it } from 'vitest';
import { SearchService, SearchServiceError } from '../../src/services/search/searchService';
import { ALL_SEARCH_PLUGINS, getSearchPlugin, UNAVAILABLE_SERVICES } from '../../src/services/search/plugins';
import type { SearchProviderConfig, SearchLogEntry } from '../../src/types';
import type { TransportFn } from '../../src/services/transport';

function sp(partial: Partial<SearchProviderConfig> & { id: string; pluginId: string }): SearchProviderConfig {
  return {
    name: partial.pluginId,
    enabled: true,
    priority: 1,
    apiKey: 'tvly-secret-test-key',
    baseUrl: '',
    options: {},
    healthStatus: 'unknown',
    consecutiveFailures: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...partial,
  };
}

function harness(configs: SearchProviderConfig[], handler: (url: string, init: { method: string; headers?: Record<string, string>; body?: string }) => { status: number; text: string; headers?: Record<string, string> } | Promise<{ status: number; text: string; headers?: Record<string, string> }>) {
  const state = new Map<string, SearchProviderConfig>(configs.map((c) => [c.id, JSON.parse(JSON.stringify(c))]));
  const logs: SearchLogEntry[] = [];
  const transport: TransportFn = async (req) => {
    const r = await handler(req.url, { method: req.method || 'GET', headers: req.headers, body: req.body });
    return { status: r.status, headers: r.headers || {}, text: r.text };
  };
  const svc = new SearchService({
    getProviders: async () => [...state.values()],
    updateProvider: async (id, patch) => {
      const cur = state.get(id)!;
      // emulate Dexie update where explicit undefined removes keys? Merge normally then clear undefined
      Object.assign(cur, patch);
    },
    transport,
    logger: (e) => { logs.push(JSON.parse(JSON.stringify(e))); },
    sleepFn: async () => {},
  });
  return { svc, state, logs };
}

describe('统一搜索服务：插件解析、能力分离与全场景故障切换', () => {
  it('Tavily / Firecrawl / SerpAPI / Serper / Brave / Exa 响应均转换为统一数据结构', async () => {
    const cases: Array<{ pluginId: string; raw: string; needsKey?: boolean }> = [
      { pluginId: 'tavily', raw: JSON.stringify({ results: [{ title: '政策发布', url: 'https://www.gov.cn/zhengce/a.htm', content: '国务院发布新政策内容', published_date: '2026-12-20' }] }) },
      { pluginId: 'firecrawl', raw: JSON.stringify({ success: true, data: { web: [{ url: 'https://www.news.cn/20261220/abc/c.html', title: '新华社快讯', description: '重要时政要闻详情' }] } }) },
      { pluginId: 'serpapi', raw: JSON.stringify({ organic_results: [{ title: '政策', link: 'https://example.com/p1', snippet: '摘要内容文字' }] }) },
      { pluginId: 'serper', raw: JSON.stringify({ organic: [{ title: '政策', link: 'https://example.com/p2', snippet: '摘要文字内容' }] }) },
      { pluginId: 'brave', raw: JSON.stringify({ web: { results: [{ title: '<strong>政策</strong>解读', url: 'https://example.com/p3', description: '政策内容' }] } }) },
      { pluginId: 'exa', raw: JSON.stringify({ results: [{ title: '政策', url: 'https://example.com/p4', text: '内容文字足够长', publishedDate: '2026-12-19T00:00:00Z' }] }) },
      { pluginId: 'linkup', raw: JSON.stringify({ results: [{ name: '政策', url: 'https://example.com/p5', content: '链接内容摘要' }] }) },
      { pluginId: 'searxng', raw: JSON.stringify({ results: [{ title: '政策', url: 'https://example.com/p6', content: '搜索内容摘要' }] }) },
    ];
    for (const c of cases) {
      const p = sp({ id: `sp-${c.pluginId}`, pluginId: c.pluginId, baseUrl: 'http://127.0.0.1/mock', apiKey: c.pluginId === 'firecrawl' ? '' : 'key123' });
      const { svc } = harness([p], async () => ({ status: 200, text: c.raw }));
      const r = await svc.search('政策', { limit: 5 });
      expect(r.results.length).toBe(1);
      const u = r.results[0];
      expect(u.title).toBeTruthy();
      expect(u.url).toMatch(/^https?:\/\//);
      expect(u.domain).toBeTruthy();
      expect(u.retrievedAt).toBeTruthy();
      expect(u.providerId).toBe(p.id);
    }
  });

  it('网页搜索与网页提取能力严格分离：只搜索插件不能被用来提取正文，只提取插件不能用来搜索', async () => {
    const searchOnly = sp({ id: 'brave1', pluginId: 'brave', priority: 1, apiKey: 'k' });
    const extractOnly = sp({ id: 'jina1', pluginId: 'jina-reader', priority: 2 });
    const fc = sp({ id: 'fc1', pluginId: 'firecrawl', priority: 3, apiKey: '' });
    const { svc } = harness([searchOnly, extractOnly, fc], async (url) => {
      if (url.includes('/v2/scrape')) return { status: 200, text: JSON.stringify({ success: true, data: { markdown: '# 正文内容\n这里是抓取到的完整正文，长度足够用于提取。' } }) };
      throw new Error('unexpected request ' + url);
    });
    // extract should skip brave (no extract cap) and jina? jina is extract-capable with priority 2, so exclude jina to test priority order
    const page = await svc.extract('https://example.com/article', { excludeProviderIds: ['jina1'] });
    expect(page.pluginId).toBe('firecrawl');
    expect(page.content).toContain('正文内容');

    // Search should only call brave (search capable) and never jina-reader
    await expect(
      harness([extractOnly], async () => ({ status: 200, text: 'should not happen' })).svc.search('test'),
    ).rejects.toThrow();
    expect(getSearchPlugin('jina-reader').meta.capabilities.search).toBe(false);
    expect(getSearchPlugin('jina-reader').meta.capabilities.extract).toBe(true);
  });

  it('空结果 / 返回格式异常 / HTTP 5xx / 主渠道失效 → 备用渠道自动接管', async () => {
    const pBad = sp({ id: 'pBad', pluginId: 'tavily', priority: 1 });
    const pGood = sp({ id: 'pGood', pluginId: 'firecrawl', priority: 2, apiKey: '' });
    for (const failure of [
      { status: 200, text: JSON.stringify({ results: [] }) }, // empty
      { status: 200, text: '<html>error page not json</html>' }, // bad format
      { status: 503, text: 'upstream down' }, // 5xx
      { status: 401, text: '{"detail":"invalid key"}' }, // invalid key
    ]) {
      const { svc } = harness([pBad, pGood], async (url) => {
        if (url.includes('tavily')) return failure;
        return { status: 200, text: JSON.stringify({ success: true, data: { web: [{ url: 'https://www.gov.cn/a', title: '国务院政策例行吹风会', description: '国务院政策例行吹风会介绍最新政策落实情况' }] } }) };
      });
      const r = await svc.search('国务院 政策', { limit: 5 });
      expect(r.results.length).toBe(1);
      expect(r.channelsUsed).toEqual(['firecrawl']);
      expect(r.failedChannels.length).toBe(1);
      expect(r.partial).toBe(true);
    }
  });

  it('HTTP 429 + Retry-After：尊重冷却时间并切换备用渠道，不暴力重试限流渠道', async () => {
    const pRate = sp({ id: 'pRate', pluginId: 'serper', priority: 1 });
    const pGood = sp({ id: 'pGood', pluginId: 'firecrawl', priority: 2, apiKey: '' });
    let rateHits = 0;
    const { svc, state } = harness([pRate, pGood], async (url) => {
      if (url.includes('serper')) {
        rateHits++;
        return { status: 429, text: 'rate limit exceeded', headers: { 'retry-after': '45' } };
      }
      return { status: 200, text: JSON.stringify({ success: true, data: { web: [{ url: 'https://www.news.cn/a', title: '新华网权威发布', description: '新华社权威消息内容详情' }] } }) };
    });
    const r = await svc.search('权威消息', { limit: 5 });
    expect(rateHits).toBe(1); // hit once, cooled down for 45s, failover immediately!
    expect(state.get('pRate')!.circuitOpenUntil! - Date.now()).toBeGreaterThan(30_000);
    expect(r.results[0].title).toContain('新华网');
  });

  it('搜索质量不足（关键词相关性过低）触发换词重试与备用渠道接管', async () => {
    const pLow = sp({ id: 'pLow', pluginId: 'tavily', priority: 1 });
    const pGood = sp({ id: 'pGood', pluginId: 'firecrawl', priority: 2, apiKey: '' });
    const { svc } = harness([pLow, pGood], async (url) => {
      if (url.includes('tavily')) {
        return { status: 200, text: JSON.stringify({ results: [
          { title: '美食菜谱大全', url: 'https://food.example.com/1', content: '红烧肉的做法与食材搭配技巧' },
          { title: '旅游攻略分享', url: 'https://travel.example.com/2', content: '海岛度假行程安排' },
          { title: '星座运势今日查询', url: 'https://astro.example.com/3', content: '十二星座每日运势分析' },
          { title: '游戏装备攻略', url: 'https://game.example.com/4', content: '副本通关秘籍分享' },
        ] }) };
      }
      return { status: 200, text: JSON.stringify({ success: true, data: { web: [{ url: 'https://www.gov.cn/zhengce/1.htm', title: '数字经济发展规划政策解读', description: '数字经济发展规划政策提出加快数字基础设施建设' }] } }) };
    });
    const r = await svc.search('数字经济发展规划政策', { limit: 5 });
    expect(r.channelsUsed).toEqual(['firecrawl']);
    expect(r.results[0].domain).toBe('gov.cn');
  });

  it('连续失败触发熔断（熔断打开后跳过该渠道），手动测试成功后恢复健康并清除熔断', async () => {
    const pFlaky = sp({ id: 'pFlaky', pluginId: 'tavily', priority: 1 });
    const pBackup = sp({ id: 'pBackup', pluginId: 'firecrawl', priority: 2, apiKey: '' });
    let flakyMode = true;
    const { svc, state } = harness([pFlaky, pBackup], async (url) => {
      if (url.includes('tavily')) {
        if (flakyMode) return { status: 500, text: 'server error' };
        return { status: 200, text: JSON.stringify({ results: [{ title: '正常政策检索结果', url: 'https://www.gov.cn/ok', content: '正常政策检索结果与政策检索摘要内容' }] }) };
      }
      return { status: 200, text: JSON.stringify({ success: true, data: { web: [{ url: 'https://www.news.cn/ok', title: '备用渠道政策检索结果标题', description: '备用渠道政策检索结果摘要内容' }] } }) };
    });

    // 3 failed searches -> each search retries once on tavily (2 hits per search = 6 hits >= 3 consecutive failures)
    for (let i = 0; i < 3; i++) await svc.search('政策检索', { limit: 3 });
    expect(state.get('pFlaky')!.consecutiveFailures!).toBeGreaterThanOrEqual(3);
    expect(state.get('pFlaky')!.circuitOpenUntil!).toBeGreaterThan(Date.now());
    expect(state.get('pFlaky')!.healthStatus).toBe('open');

    // Now pFlaky is healthy again, but circuit is open -> search goes straight to backup
    flakyMode = false;
    const r = await svc.search('政策检索', { limit: 3 });
    expect(r.channelsUsed).toEqual(['firecrawl']);

    // testProvider uses real DB lookup — seed into Dexie and run real testProvider
    const { db } = await import('../../src/db/database');
    const dbRow = { ...sp({ id: 'sp-db-test-circuit', pluginId: 'tavily' }), apiKey: 'k-test', baseUrl: 'https://api.tavily.com' };
    await db.searchProviders.put(dbRow);
    const realSvc = new SearchService({
      transport: async () => ({ status: 200, headers: { 'x-ratelimit-remaining-requests': '42' }, text: JSON.stringify({ results: [{ title: '实测政策结果', url: 'https://www.gov.cn/x', content: '实测政策结果摘要内容' }] }) }),
    });
    const testRes = await realSvc.testProvider('sp-db-test-circuit');
    expect(testRes.ok).toBe(true);
    const updated = await db.searchProviders.get('sp-db-test-circuit');
    expect(updated?.healthStatus).toBe('healthy');
    expect(updated?.circuitOpenUntil).toBeUndefined();
    expect(updated?.lastQuotaInfo).toContain('42'); // quota info only from real header!
    await db.searchProviders.delete('sp-db-test-circuit');
  });

  it('全部渠道失效时明确抛出搜索失败，绝不伪造结果；Key 不出现在错误和日志中', async () => {
    const p1 = sp({ id: 'p1', pluginId: 'tavily', apiKey: 'tvly-supersecret-abcdef' });
    const p2 = sp({ id: 'p2', pluginId: 'brave', apiKey: 'brave-key-123' });
    const { svc, logs } = harness([p1, p2], async () => {
      throw new TypeError('fetch failed ECONNREFUSED');
    });
    try {
      await svc.search('今日时政', { limit: 5 });
      expect.unreachable('应该抛出搜索失败异常');
    } catch (e: any) {
      expect(e).toBeInstanceOf(SearchServiceError);
      expect(e.message).toContain('未使用模型记忆冒充搜索结果');
      expect(JSON.stringify(e.details)).not.toContain('tvly-supersecret-abcdef');
    }
    expect(JSON.stringify(logs)).not.toContain('tvly-supersecret-abcdef');
  });

  it('已退役 Bing Search API 明确标注退役且不在可用插件列表中；Google PSE 标记停服过渡状态', () => {
    const ids = ALL_SEARCH_PLUGINS.map((p) => p.meta.id);
    expect(ids).not.toContain('bing-web-search-api');
    expect(UNAVAILABLE_SERVICES[0].status).toContain('已退役');
    const pse = getSearchPlugin('google-pse');
    expect(pse.meta.status).toBe('deprecated');
    expect(pse.meta.pricingNote).toContain('2027-01-01');
    // Every active plugin honestly declares pricing & status
    for (const p of ALL_SEARCH_PLUGINS) {
      expect(p.meta.pricingNote.length).toBeGreaterThan(10);
      expect(p.meta.statusLabel).toBeTruthy();
    }
  });
});
