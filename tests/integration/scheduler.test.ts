import { describe, expect, it, beforeEach } from 'vitest';
import { TaskScheduler, TaskExecutionError } from '../../src/services/scheduler/taskScheduler';
import { localDateKey } from '../../src/services/scheduler/capabilities';
import { AIService } from '../../src/services/ai/aiService';
import { SearchService } from '../../src/services/search/searchService';
import { db } from '../../src/db/database';
import { kvSet } from '../../src/db/database';
import { defaultSettings } from '../../src/services/seed';
import type { SearchProviderConfig, AIProviderConfig } from '../../src/types';

function fakeProviderCfg(): AIProviderConfig {
  return {
    id: 'fake-ai',
    name: 'FakeAI',
    type: 'openai-compatible',
    baseUrl: 'http://fake-ai.test/v1',
    apiKey: 'fake',
    models: [{ id: 'm1', contextWindow: 32000, supportsJson: true, supportsStream: false, supportsTools: false, supportsVision: false }],
    defaultModel: 'm1',
    enabled: true,
    priority: 1,
    timeoutMs: 5000,
    maxRetries: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function fakeSearchCfg(): SearchProviderConfig {
  return {
    id: 'fake-sp',
    pluginId: 'tavily',
    name: 'FakeSearch',
    enabled: true,
    priority: 1,
    apiKey: 'k',
    baseUrl: 'https://search.test',
    options: {},
    healthStatus: 'healthy',
    consecutiveFailures: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

describe('统一任务调度中心 · 端到端联动与质量闸门测试', () => {
  beforeEach(async () => {
    await Promise.all([
      db.tasks.clear(),
      db.dailyContents.clear(),
      db.aiLogs.clear(),
      db.searchLogs.clear(),
    ]);
    await kvSet('app_settings', defaultSettings());
  });

  function buildEnv(opts: {
    searchTransport: (url: string, body?: string) => Promise<{ status: number; text: string }>;
    aiResponder: (userPrompt: string, systemPrompt: string, callIndex: number) => any;
    aiProviders?: AIProviderConfig[];
  }) {
    const aiCalls: string[] = [];
    const searchCalls: string[] = [];
    const aiTransport = async (req: any) => {
      const body = JSON.parse(req.body || '{}');
      const userPrompt = body.messages[body.messages.length - 1]?.content || '';
      const sysPrompt = body.messages[0]?.content || '';
      aiCalls.push(userPrompt);
      const reply = opts.aiResponder(userPrompt, sysPrompt, aiCalls.length);
      return {
        status: 200,
        headers: {},
        text: JSON.stringify({
          choices: [{ message: { role: 'assistant', content: JSON.stringify(reply) } }],
          usage: { prompt_tokens: 100, completion_tokens: 200, total_tokens: 300 },
        }),
      };
    };
    const wrappedSearchTransport = async (req: any) => {
      searchCalls.push(req.url + (req.body || ''));
      const r = await opts.searchTransport(req.url, req.body);
      return { status: r.status, headers: {}, text: r.text };
    };
    const ai = new AIService({
      getProviders: async () => opts.aiProviders || [fakeProviderCfg()],
      transport: aiTransport,
      logger: () => {},
    });
    const search = new SearchService({
      getProviders: async () => [fakeSearchCfg()],
      updateProvider: async () => {},
      transport: wrappedSearchTransport,
      logger: () => {},
    });
    const scheduler = new TaskScheduler({ ai, search });
    return { scheduler, aiCalls, searchCalls };
  }

  const validNewsSearchResponse = (futureDate = false) => {
    const pubDate = futureDate ? '2099-01-01T00:00:00Z' : '2026-12-23T08:00:00Z';
    return JSON.stringify({
      results: [
        { title: '国务院印发关于推进数字政府建设的意见', url: 'https://www.gov.cn/zhengce/content_1.htm', content: '国务院印发意见部署数字政府建设重点任务，提出数据共享与政务服务改革目标。', published_date: pubDate },
        { title: '国家统计局发布11月份国民经济运行情况', url: 'https://www.stats.gov.cn/sj/zxfb/202612/t20261223_1.html', content: '国家统计局公布11月工业生产、消费和投资等主要经济指标运行情况。', published_date: pubDate },
        { title: '全国人大常委会举行立法工作会议', url: 'http://www.npc.gov.cn/npc/c2/c30834/202612/t20261223_2.html', content: '会议总结年度立法工作进展，部署明年重点领域立法任务。', published_date: pubDate },
        { title: '我国重大科技创新项目取得新进展', url: 'https://www.news.cn/tech/20261223/c.html', content: '科研团队公布最新实验成果，相关指标达到国际先进水平。', published_date: pubDate },
      ],
    });
  };

  it('时政日报端到端链路：先搜索→核验→去重→资料真实传入AI→引用质检→保存来源与版本', async () => {
    const { scheduler, aiCalls, searchCalls } = buildEnv({
      searchTransport: async (url, body) => {
        if (url.includes('/extract')) {
          const target = JSON.parse(body || '{}').urls?.[0] || '';
          return {
            status: 200,
            text: JSON.stringify({ results: [{ url: target, raw_content: `发布时间：2026-12-23\n来源：中国政府网\n${target.includes('content_1') ? '国务院印发关于推进数字政府建设的意见，提出2027年前实现政务数据共享目标。' : '权威媒体正文详细报道内容，包含会议时间、政策要点与部署安排。'}` }] }),
          };
        }
        return { status: 200, text: validNewsSearchResponse() };
      },
      aiResponder: (userPrompt) => {
        // Verify real search materials made it into the AI prompt
        expect(userPrompt).toContain('[资料 1]');
        expect(userPrompt).toContain('国务院');
        return {
          overview: '今日围绕数字政府与经济运行发布多项权威信息。',
          items: [
            {
              title: '国务院印发关于推进数字政府建设的意见（编辑整理）',
              publishedAt: '2099-12-31', // AI tries to invent future publish date -> must be overridden by verified material date!
              eventTime: '2026年12月23日',
              sourceRefIds: [1],
              summary: '国务院印发推进数字政府建设意见，部署数据共享与政务服务改革重点任务。',
              coreContent: '意见提出加快政务数据共享、优化政务服务流程、强化安全保障等任务。',
              policySignificance: '有助于提升政府治理数字化水平（AI 解读）。',
              examPoints: ['数字政府建设目标', '政务数据共享'],
              essayMaterial: '可用于数字治理主题申论论证。',
              interviewUsage: '组织管理题或综合分析题的政策背景素材。',
              category: '重大政策',
            },
            {
              title: 'AI 凭空编造的新闻',
              publishedAt: '2026-12-23',
              eventTime: '2026-12-23',
              sourceRefIds: [999], // fabricated citation ID -> must be dropped!
              summary: '这是一条完全没有检索依据的编造新闻，内容足够长但引用编号为999。',
              coreContent: '虚构核心内容',
              policySignificance: '虚构政策意义',
              examPoints: ['虚构考点'],
              essayMaterial: '虚构素材',
              interviewUsage: '虚构面试用法',
              category: '重大政策',
            },
          ],
        };
      },
    });

    const { content, task } = await scheduler.runDaily('news');
    expect(searchCalls.length).toBeGreaterThan(0); // really called search
    expect(aiCalls.length).toBe(1); // 1 generation call (second fake item dropped, first kept)
    const statuses = task.steps.map((s) => s.status);
    for (const st of ['pending', 'searching', 'verifying', 'generating', 'reviewing']) {
      expect(statuses).toContain(st);
    }
    // One fabricated item (sourceRefIds=999) was dropped while valid items published -> partial completion is exact & honest
    expect(task.status).toBe('partial');
    expect(task.warnings.some((w) => w.includes('剔除'))).toBe(true);
    const news = content.content.items[0];
    expect(news.sourceRefIds).toEqual([1]);
    expect(news.publishedAt).toBe('2026-12-23'); // overridden from verified source, NOT 2099-12-31!
    expect(news.sourceName).toBe('中国政府网');
    // Stored sourceRefs contain REAL URLs from search
    expect(content.sourceRefs.length).toBeGreaterThan(0);
    expect(content.sourceRefs[0].url).toContain('gov.cn');
    expect(JSON.stringify(content.content)).not.toContain('ai-fake-url');
    // Dropped item not in output
    expect(content.content.items.some((i: any) => i.title.includes('凭空编造'))).toBe(false);
    expect(task.citations.length).toBe(content.sourceRefs.length);
  });

  it('全部搜索失败：严格阻止调用 AI 生成伪时政，任务标记失败并说明原因', async () => {
    const { scheduler, aiCalls } = buildEnv({
      searchTransport: async () => ({ status: 500, text: 'Internal Server Error' }),
      aiResponder: () => ({ overview: '不应该被调用', items: [] }),
    });
    let caught: any;
    try {
      await scheduler.runDaily('news', { forceRefresh: true });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(TaskExecutionError);
    expect(caught.message).toContain('联网搜索失败');
    expect(aiCalls.length).toBe(0); // AI never called for fake news!
    const tasks = await db.tasks.where('moduleId').equals('news').toArray();
    expect(tasks[0].status).toBe('failed');
    const savedContents = await db.dailyContents.where('moduleId').equals('news').toArray();
    expect(savedContents.length).toBe(0);
  });

  it('缓存命中不重复调用 AI/搜索；手动刷新保留历史版本不覆盖原日报', async () => {
    let round = 1;
    const { scheduler, aiCalls, searchCalls } = buildEnv({
      searchTransport: async (url) => {
        if (url.includes('/extract')) return { status: 200, text: JSON.stringify({ results: [{ url: 'https://www.gov.cn/a', raw_content: '发布时间：2026-12-23\n权威正文内容，足够长以通过字数门槛校验，包含政策细节。' }] }) };
        return {
          status: 200,
          text: JSON.stringify({ results: [{ title: `第${round}版政策新闻标题`, url: `https://www.gov.cn/policy_v${round}.htm`, content: `第${round}版政策新闻摘要详情内容说明`, published_date: '2026-12-24T01:00:00Z' }] }),
        };
      },
      aiResponder: () => ({
        overview: `第${round}版概览`,
        items: [{
          title: `第${round}版政策新闻标题`,
          publishedAt: '2026-12-24',
          eventTime: '2026-12-24',
          sourceRefIds: [1],
          summary: '国务院发布第' + round + '版重要政策内容，旨在推动高质量发展与民生改善。',
          coreContent: '核心内容涵盖改革目标、实施步骤与保障措施。',
          policySignificance: '政策意义重大（AI分析）。',
          examPoints: ['考点一'],
          essayMaterial: '申论素材示例内容。',
          interviewUsage: '面试应用示例内容。',
          category: '重大政策',
        }],
      }),
    });

    const r1 = await scheduler.runDaily('news');
    expect(r1.fromCache).toBe(false);
    const v1 = r1.content.version;
    const aiAfterFirst = aiCalls.length;
    const searchAfterFirst = searchCalls.length;

    // Second visit same day without refresh -> cache hit, zero new AI/search calls
    const r2 = await scheduler.runDaily('news');
    expect(r2.fromCache).toBe(true);
    expect(r2.content.id).toBe(r1.content.id);
    expect(aiCalls.length).toBe(aiAfterFirst);
    expect(searchCalls.length).toBe(searchAfterFirst);

    // Manual refresh -> new version v2, old v1 preserved
    round = 2;
    const r3 = await scheduler.runDaily('news', { forceRefresh: true });
    expect(r3.fromCache).toBe(false);
    expect(r3.content.version).toBe(v1 + 1);
    const history = await scheduler.getHistory('news', localDateKey());
    expect(history.length).toBe(2);
    const v1Record = history.find((h) => h.version === v1);
    expect(v1Record).toBeDefined();
    expect(v1Record!.isCurrent).toBe(false);
    expect(v1Record!.content.items[0].title).toContain('第1版');
  });

  it('AI 全部编造引用且重试后仍不合格：拒绝发布，状态为失败', async () => {
    const { scheduler } = buildEnv({
      searchTransport: async (url) => {
        if (url.includes('/extract')) return { status: 200, text: JSON.stringify({ results: [{ url: 'https://www.gov.cn/a', raw_content: '发布时间：2026-12-23\n真实正文内容足够长度供核验使用。' }] }) };
        return { status: 200, text: JSON.stringify({ results: [{ title: '真实政府政策新闻标题', url: 'https://www.gov.cn/real.htm', content: '真实政府政策新闻摘要内容详情', published_date: '2026-12-24' }] }) };
      },
      aiResponder: () => ({
        overview: 'bad',
        items: [{
          title: '幻觉新闻',
          sourceRefIds: [888],
          summary: '这是一条纯幻觉编造的新闻内容，没有任何真实检索资料支持，长度足够但引用是假的。',
          coreContent: '虚构核心内容',
          policySignificance: '虚构政策意义',
          examPoints: ['虚构考点'],
          essayMaterial: '虚构素材',
          interviewUsage: '虚构面试应用',
          category: '重大政策',
        }],
      }),
    });
    await expect(scheduler.runDaily('news', { forceRefresh: true })).rejects.toThrow(/未能通过来源引用质检/);
    expect((await db.dailyContents.where('moduleId').equals('news').count())).toBe(0);
  });

  it('逻辑训练：独立解题自检发现答案矛盾后自动重新命题并验证通过', async () => {
    const { scheduler, aiCalls } = buildEnv({
      searchTransport: async () => ({ status: 200, text: '{}' }),
      aiResponder: (prompt) => {
        // Self-check calls have system prompt with 审核员
        if (prompt.includes('【选项】')) {
          // Round 1: stem tells all A true... independent solver says B (mismatch)
          return { independentAnswer: prompt.includes('v2-stem-marker') ? 'B' : 'C', reasoningConsistent: true, uniqueOrScopeClear: true, contradictionFound: false, comment: '独立推导' };
        }
        const v2 = prompt.includes('自检发现') || prompt.includes('未通过独立审核');
        return {
          stem: (v2 ? 'v2-stem-marker：' : '') + '已知甲、乙、丙三人中只有一人说了真话。甲说：“乙做了此事”。乙说：“不是我做的”。丙说：“不是我做的”。已知乙与丙的话相互矛盾，据此可以推出谁做了此事？',
          type: '真假话推理',
          difficulty: '中等',
          abilityTested: '矛盾关系分析',
          options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }, { key: 'C', text: '丙' }, { key: 'D', text: '无法确定' }],
          correctAnswer: v2 ? 'B' : 'A',
          reasoning: '乙与丙的话为矛盾关系必有一真一假，而题干说只有一人说真话，因此甲说假话，即乙没有做……根据条件进一步推导可得答案。',
          wrongOptionAnalysis: [{ key: 'A', reason: '甲不是作案主体' }, { key: 'C', reason: '丙说真话但非作案者' }, { key: 'D', reason: '可以唯一确定' }],
          tip: '先找矛盾关系缩小真话范围。',
          transferMethod: '真假话题优先找矛盾与反对关系。',
          answerType: 'unique',
          acceptableRangeNote: '',
        };
      },
    });
    // Logic onDemandSearch default false -> no search call needed
    const { content } = await scheduler.runDaily('logic', { forceRefresh: true });
    const c: any = content.content;
    expect(c.selfCheck).toBeDefined();
    expect(c.selfCheck.passed).toBe(true);
    expect(c.selfCheck.attempts).toBe(2);
    expect(content.partial).toBe(false);
  });

  it('成语辨析：未联网时严格标记 authorityChecked=false，不冒充权威核查；开启联网检索后如实标记', async () => {
    const { scheduler } = buildEnv({
      searchTransport: async () => ({
        status: 200,
        text: JSON.stringify({ results: [{ title: '不以为然与不以为意的用法辨析', url: 'https://example.com/idiom1', content: '不以为然指不认为是对的；不以为意指不放在心上，两者含义完全不同。' }] }),
      }),
      aiResponder: () => ({
        words: ['不以为然', '不以为意'],
        category: '成语辨析',
        difficulty: '进阶',
        basicMeaning: [{ word: '不以为然', meaning: '不认为是对的，表示不同意' }, { word: '不以为意', meaning: '不放在心上，表示不重视' }],
        coreDifference: '前者针对观点表态不同意，后者针对事物态度不重视。',
        emphasis: '前者侧重是非判断，后者侧重重视程度。',
        usageScenarios: '对言论观点用不以为然；对风险隐患用不以为意。',
        commonMisuse: '误把“不以为然”当作“不放在心上”。',
        contrastExamples: [{ sentence: '他对这种【不以为然】的观点提出了反驳。', note: '注意此例句有误则换' }, { sentence: '他对安全隐患【不以为意】，最终酿成大错。', note: '表示不重视' }],
        examPatterns: '通过语境中“观点态度”还是“重视程度”判断。',
        quiz: { stem: '面对潜在的安全隐患，个别企业负责人竟然____，认为小概率事故绝不会落到自己头上，最终酿成惨剧。', options: ['不以为然', '不以为意', '不屑一顾', '嗤之以鼻'], answerIndex: 1, explanation: '语境强调对隐患不重视、不放在心上，故选“不以为意”。' },
        authorityChecked: true, // AI falsely claims true on non-searched run — system MUST override to false!
      }),
    });
    const r1 = await scheduler.runDaily('idiom', { forceRefresh: true });
    expect(r1.content.content.authorityChecked).toBe(false); // overridden to ground truth!

    const r2 = await scheduler.runDaily('idiom', { forceRefresh: true, useSearch: true, explicitSearchRequest: true });
    expect(r2.content.content.authorityChecked).toBe(true);
    expect(r2.content.sourceRefs.length).toBeGreaterThan(0);
  });
});
