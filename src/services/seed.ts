import { db, kvGet, kvSet } from '../db/database';
import type {
  AIProviderConfig,
  AppSettings,
  ModelCapability,
  ModuleId,
  SearchProviderConfig,
  ShenlunQuestion,
  XingceCategory,
} from '../types';

export const DEFAULT_MODULE_IDS: ModuleId[] = ['timer', 'idiom', 'news', 'fable', 'logic', 'interview'];

export function makeModel(id: string, overrides: Partial<ModelCapability> = {}): ModelCapability {
  return {
    id,
    contextWindow: 128000,
    maxOutputTokens: 8192,
    supportsJson: true,
    supportsStream: true,
    supportsTools: false,
    supportsVision: false,
    ...overrides,
  };
}

export const DEFAULT_XINGCE_CATEGORIES: XingceCategory[] = [
  { id: 'yg', group: '言语理解', name: '言语理解', hidden: false, trackAccuracy: false },
  { id: 'pd', group: '判断推理', name: '判断推理', hidden: false, trackAccuracy: false },
  { id: 'zl', group: '资料分析', name: '资料分析', hidden: false, trackAccuracy: false },
  { id: 'sl', group: '数量关系', name: '数量关系', hidden: false, trackAccuracy: false },
  { id: 'cs', group: '常识判断', name: '常识判断', hidden: false, trackAccuracy: false },
];

export const SHENLUN_PRESET_TEMPLATES: Array<{
  id: string;
  shortLabel: string;
  name: string;
  mode: 'shenlun';
  examDurationSec: number;
  questions: ShenlunQuestion[];
}> = [
  {
    id: 'tpl-shenlun-default',
    shortLabel: '三题模板',
    name: '申论三题模板',
    mode: 'shenlun',
    examDurationSec: 90 * 60,
    questions: [
      { id: 'sl-q1', name: '第一题：归纳概括', score: 20, suggestedSeconds: 25 * 60 },
      { id: 'sl-q2', name: '第二题：综合分析', score: 30, suggestedSeconds: 30 * 60 },
      { id: 'sl-q3', name: '第三题：文章写作', score: 50, suggestedSeconds: 35 * 60 },
    ],
  },
  {
    id: 'tpl-shenlun-4q',
    shortLabel: '四题模板',
    name: '申论四题模板',
    mode: 'shenlun',
    examDurationSec: 120 * 60,
    questions: [
      { id: 'sl-q1', name: '第一题：归纳概括', score: 15, suggestedSeconds: 25 * 60 },
      { id: 'sl-q2', name: '第二题：综合分析', score: 20, suggestedSeconds: 25 * 60 },
      { id: 'sl-q3', name: '第三题：公文写作', score: 25, suggestedSeconds: 30 * 60 },
      { id: 'sl-q4', name: '第四题：文章写作', score: 40, suggestedSeconds: 40 * 60 },
    ],
  },
  {
    id: 'tpl-shenlun-5q',
    shortLabel: '五题模板',
    name: '申论五题模板',
    mode: 'shenlun',
    examDurationSec: 150 * 60,
    questions: [
      { id: 'sl-q1', name: '第一题：归纳概括', score: 10, suggestedSeconds: 20 * 60 },
      { id: 'sl-q2', name: '第二题：综合分析', score: 15, suggestedSeconds: 25 * 60 },
      { id: 'sl-q3', name: '第三题：提出对策', score: 20, suggestedSeconds: 30 * 60 },
      { id: 'sl-q4', name: '第四题：公文写作', score: 15, suggestedSeconds: 25 * 60 },
      { id: 'sl-q5', name: '第五题：文章写作', score: 40, suggestedSeconds: 50 * 60 },
    ],
  },
];

export const DEFAULT_SHENLUN_QUESTIONS: ShenlunQuestion[] = SHENLUN_PRESET_TEMPLATES[0].questions;
export const DEFAULT_SHENLUN_DURATION_SEC = SHENLUN_PRESET_TEMPLATES[0].examDurationSec;


const SHENLUN_TYPE_NAMES = ['归纳概括', '综合分析', '提出对策', '贯彻执行', '文章写作'];

export function makeExtraShenlunQuestion(indexZeroBased: number): ShenlunQuestion {
  const typeName = SHENLUN_TYPE_NAMES[indexZeroBased] || SHENLUN_TYPE_NAMES[indexZeroBased % SHENLUN_TYPE_NAMES.length];
  return {
    id: `sl-u-${Date.now().toString(36)}-${indexZeroBased}`,
    name: `第${indexZeroBased + 1}题：${typeName}`,
    score: 20,
    suggestedSeconds: 20 * 60,
  };
}

export function defaultSettings(): AppSettings {
  return {
    theme: 'system',
    defaultAIModuleModels: {
      timer: { fallbackProviderIds: [], onDemandSearch: false },
      idiom: { fallbackProviderIds: [], onDemandSearch: false },
      news: { fallbackProviderIds: [], onDemandSearch: true },
      fable: { fallbackProviderIds: [], onDemandSearch: false },
      logic: { fallbackProviderIds: [], onDemandSearch: false },
      interview: { fallbackProviderIds: [], onDemandSearch: true },
    },
    homeCardOrder: [...DEFAULT_MODULE_IDS],
    homeCardHidden: [],
    cacheTtlHours: { idiom: 24, news: 6, fable: 24, logic: 24, interview: 24 },
    corsProxyPrefix: '',
    onboardingSeen: false,
    onboardingDontRemind: false,
  };
}

function nowIso() {
  return new Date().toISOString();
}

export async function ensureSeeded(): Promise<void> {
  // Seed AI providers: local Magpie gateway (immediately usable on this machine) + common OpenAI-compatible presets (disabled until key filled)
  const aiCount = await db.aiProviders.count();
  if (aiCount === 0) {
    const presets: AIProviderConfig[] = [
      {
        id: 'ai-local-magpie',
        name: '本机 Magpie 网关（OpenAI 兼容）',
        type: 'openai-compatible',
        baseUrl: 'http://127.0.0.1:3425/v1',
        apiKey: 'magpie-local',
        models: [
          makeModel('workbuddy/deepseek-v4.1-flash', { contextWindow: 1000000, supportsTools: true }),
          makeModel('group/deepseek', { contextWindow: 1000000, supportsTools: true }),
          makeModel('group/kimi-k3.2-flash', { contextWindow: 1000000, supportsTools: true }),
        ],
        defaultModel: 'workbuddy/deepseek-v4.1-flash',
        enabled: true,
        priority: 1,
        timeoutMs: 150000,
        maxRetries: 1,
        presetNote: '预置本机已有 OpenAI 兼容网关，开箱即可真实调用；未运行网关时请改用下方云端 Provider。',
        createdAt: nowIso(),
        updatedAt: nowIso(),
      },
      {
        id: 'ai-deepseek',
        name: 'DeepSeek 官方',
        type: 'openai-compatible',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: '',
        models: [
          makeModel('deepseek-chat', { contextWindow: 65536, supportsJson: true, supportsTools: true }),
          makeModel('deepseek-reasoner', { contextWindow: 65536, supportsJson: true, supportsStream: true }),
        ],
        defaultModel: 'deepseek-chat',
        enabled: false,
        priority: 2,
        timeoutMs: 90000,
        maxRetries: 1,
        presetNote: '填入你自己的 API Key 后启用。注意第三方服务额度与计费规则。',
        createdAt: nowIso(),
        updatedAt: nowIso(),
      },
      {
        id: 'ai-openai',
        name: 'OpenAI 官方',
        type: 'openai-compatible',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: '',
        models: [
          makeModel('gpt-4o-mini', { contextWindow: 128000, supportsTools: true, supportsVision: true }),
          makeModel('gpt-4o', { contextWindow: 128000, supportsTools: true, supportsVision: true }),
        ],
        defaultModel: 'gpt-4o-mini',
        enabled: false,
        priority: 3,
        timeoutMs: 90000,
        maxRetries: 1,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      },
      {
        id: 'ai-moonshot',
        name: 'Moonshot Kimi（OpenAI 兼容）',
        type: 'openai-compatible',
        baseUrl: 'https://api.moonshot.cn/v1',
        apiKey: '',
        models: [makeModel('moonshot-v1-8k', { contextWindow: 8192, supportsTools: true })],
        defaultModel: 'moonshot-v1-8k',
        enabled: false,
        priority: 4,
        timeoutMs: 90000,
        maxRetries: 1,
        createdAt: nowIso(),
        updatedAt: nowIso(),
      },
    ];
    await db.aiProviders.bulkPut(presets);
  }

  // Upgrade untouched local Magpie preset timeout to support long JSON generation
  const magpieRow = await db.aiProviders.get('ai-local-magpie');
  if (magpieRow && magpieRow.timeoutMs === 90000) {
    await db.aiProviders.update('ai-local-magpie', { timeoutMs: 150000 });
  }

  // Seed search providers: keyless verified channels enabled by default so 时政日报 works out of the box
  const searchCount = await db.searchProviders.count();
  if (searchCount === 0) {
    const mk = (
      id: string,
      pluginId: string,
      name: string,
      enabled: boolean,
      priority: number,
      extra: Partial<SearchProviderConfig> = {},
    ): SearchProviderConfig => ({
      id,
      pluginId,
      name,
      enabled,
      priority,
      apiKey: '',
      baseUrl: '',
      options: {},
      healthStatus: 'unknown',
      consecutiveFailures: 0,
      createdAt: nowIso(),
      updatedAt: nowIso(),
      ...extra,
    });
    const rows: SearchProviderConfig[] = [
      mk('sp-firecrawl-default', 'firecrawl', 'Firecrawl（免 Key 可用）', true, 1, {
        baseUrl: 'https://api.firecrawl.dev',
        healthStatus: 'healthy',
        lastTestAt: nowIso(),
        lastTestStatus: 'ok',
        lastTestMessage: '安装种子记录：免 Key 搜索/提取端点已验证；可在设置中点击“测试连接”实时复测',
      }),
      mk('sp-bing-rss-default', 'bing-rss', 'Bing 公开 RSS 检索（免 Key）', true, 2, {
        baseUrl: 'https://cn.bing.com',
        healthStatus: 'healthy',
      }),
      mk('sp-tavily-default', 'tavily', 'Tavily Search', false, 3, { baseUrl: 'https://api.tavily.com' }),
      mk('sp-exa-default', 'exa', 'Exa Search', false, 4, { baseUrl: 'https://api.exa.ai' }),
      mk('sp-linkup-default', 'linkup', 'Linkup Search', false, 5, { baseUrl: 'https://api.linkup.so' }),
      mk('sp-youcom-default', 'youcom', 'You.com Search API', false, 6, { baseUrl: 'https://ydc-index.io' }),
      mk('sp-brave-default', 'brave', 'Brave Search API', false, 7, { baseUrl: 'https://api.search.brave.com' }),
      mk('sp-serpapi-default', 'serpapi', 'SerpAPI', false, 8, { baseUrl: 'https://serpapi.com' }),
      mk('sp-serper-default', 'serper', 'Serper (Google)', false, 9, { baseUrl: 'https://google.serper.dev' }),
      mk('sp-searxng-default', 'searxng', 'SearXNG（自建/自定义实例）', false, 10, { baseUrl: 'http://localhost:8080' }),
      mk('sp-jina-search-default', 'jina-search', 'Jina Search（联网搜索）', false, 11, { baseUrl: 'https://s.jina.ai' }),
      mk('sp-jina-default', 'jina-reader', 'Jina Reader（网页提取）', false, 12, { baseUrl: 'https://r.jina.ai' }),
    ];
    await db.searchProviders.bulkPut(rows);
  }

  // Seed timer templates
  const tplCount = await db.timerTemplates.count();
  if (tplCount === 0) {
    const ts = nowIso();
    await db.timerTemplates.bulkPut([
      {
        id: 'tpl-xingce-default',
        mode: 'xingce',
        name: '行测五大类标准模板',
        examDurationSec: 120 * 60,
        categories: DEFAULT_XINGCE_CATEGORIES.map((c) => ({ ...c })),
        updatedAt: ts,
      },
      {
        id: SHENLUN_PRESET_TEMPLATES[0].id,
        mode: 'shenlun',
        name: SHENLUN_PRESET_TEMPLATES[0].name,
        examDurationSec: SHENLUN_PRESET_TEMPLATES[0].examDurationSec,
        questions: SHENLUN_PRESET_TEMPLATES[0].questions.map((q) => ({ ...q })),
        updatedAt: ts,
      },
    ]);
  }

  // Migrate untouched legacy 19-item default template to 5-category template (preserves user custom templates)
  const defaultTpl = await db.timerTemplates.get('tpl-xingce-default');
  if (defaultTpl && defaultTpl.mode === 'xingce' && (defaultTpl.name === '国考行测标准 19 题型' || (defaultTpl.categories?.length === 19 && defaultTpl.categories.some((c) => c.id === 'yg-lt')))) {
    await db.timerTemplates.put({
      ...defaultTpl,
      mode: 'xingce',
      name: '行测五大类标准模板',
      categories: DEFAULT_XINGCE_CATEGORIES.map((c) => ({ ...c })),
      updatedAt: nowIso(),
    });
  }

  // Migrate untouched legacy 5-question / 180-minute default Shenlun template (preserves user-edited templates & active sessions)
  const defaultSl = await db.timerTemplates.get('tpl-shenlun-default');
  if (
    defaultSl &&
    defaultSl.mode === 'shenlun' &&
    defaultSl.name === '申论五题标准模板' &&
    defaultSl.examDurationSec === 180 * 60 &&
    defaultSl.questions?.length === 5 &&
    defaultSl.questions.every((q, i) => q.id === `sl-q${i + 1}`)
  ) {
    await db.timerTemplates.put({
      ...defaultSl,
      name: SHENLUN_PRESET_TEMPLATES[0].name,
      examDurationSec: DEFAULT_SHENLUN_DURATION_SEC,
      questions: DEFAULT_SHENLUN_QUESTIONS.map((q) => ({ ...q })),
      updatedAt: nowIso(),
    });
  }

  // Ensure built-in 3 / 4 / 5-question Shenlun presets exist on both fresh and upgraded installs (never overwrite custom user edits)
  for (const preset of SHENLUN_PRESET_TEMPLATES) {
    const existing = await db.timerTemplates.get(preset.id);
    if (!existing) {
      await db.timerTemplates.put({ ...preset, questions: preset.questions.map((q) => ({ ...q })), updatedAt: nowIso() });
    } else if (preset.id === 'tpl-shenlun-default' && existing.name === '申论三题默认模板') {
      await db.timerTemplates.put({ ...existing, name: preset.name, updatedAt: nowIso() });
    }
  }

  // Seed settings
  const settings = await kvGet<AppSettings | null>('app_settings', null);
  if (!settings) {
    await kvSet('app_settings', defaultSettings());
  }
}
