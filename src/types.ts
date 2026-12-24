import { z } from 'zod';

export type ModuleId = 'timer' | 'idiom' | 'news' | 'fable' | 'logic' | 'interview';

export const MODULE_NAMES: Record<ModuleId, string> = {
  timer: '训练计时',
  idiom: '成语辨析',
  news: '时政日报',
  fable: '概念寓言',
  logic: '逻辑训练',
  interview: '面试表达',
};

export const BRAND_NAME = '知序';
export const BRAND_SLOGAN = '知其理，明其序。';

// ---------------- AI Service Types ----------------

export interface ModelCapability {
  id: string;
  label?: string;
  contextWindow: number;
  maxOutputTokens?: number;
  supportsJson: boolean;
  supportsStream: boolean;
  supportsTools: boolean;
  supportsVision: boolean;
}

export interface AIProviderConfig {
  id: string;
  name: string;
  type: 'openai-compatible';
  baseUrl: string;
  apiKey: string;
  models: ModelCapability[];
  defaultModel: string;
  enabled: boolean;
  priority: number; // smaller = higher priority
  timeoutMs: number;
  maxRetries: number; // per provider retries on transient errors
  extraHeaders?: Record<string, string>;
  presetNote?: string;
  lastTestAt?: string;
  lastTestStatus?: 'ok' | 'fail';
  lastTestMessage?: string;
  createdAt: string;
  updatedAt: string;
}

export type AIErrorKind =
  | 'auth'
  | 'model_not_found'
  | 'rate_limit'
  | 'server'
  | 'timeout'
  | 'network'
  | 'bad_format'
  | 'aborted'
  | 'unknown';

export interface AIUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimated?: boolean;
}

export interface AIMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AIChatOptions {
  messages: AIMessage[];
  model?: string;
  providerId?: string; // pin a specific provider (e.g. module binding)
  fallbackProviderIds?: string[];
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
  jsonMode?: boolean;
  stream?: boolean;
  onToken?: (token: string, fullText: string) => void;
  schema?: z.ZodTypeAny;
  schemaName?: string;
  signal?: AbortSignal;
}

export interface AIChatResult {
  text: string;
  json?: any;
  providerId: string;
  providerName: string;
  model: string;
  usage?: AIUsage;
  durationMs: number;
  attempts: Array<{ providerId: string; model: string; status: 'ok' | 'failed'; error?: string; attempt: number }>;
  streamed: boolean;
  failoverUsed: boolean;
}

export interface AILogEntry {
  id?: number;
  at: string;
  moduleId: string;
  providerId: string;
  providerName: string;
  model: string;
  status: 'success' | 'error';
  durationMs: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  usageEstimated?: boolean;
  attempt: number;
  streamed?: boolean;
  errorKind?: AIErrorKind;
  errorMessage?: string;
}

// ---------------- Search Service Types ----------------

export type SearchKind = 'ai-search' | 'web-search' | 'meta-search' | 'page-extract';

export type SearchPluginStatus =
  | 'keyless-verified'       // 本机免 Key 实测成功
  | 'implemented-tested-auth' // 端点连通与鉴权错误码已实测，真实数据需用户 Key
  | 'implemented-untested-key' // 代码已按官方文档接入，需有效 Key / 网络验证
  | 'deprecated'              // 官方即将停服或仅存量可用
  | 'pending';                // 待接入（不伪装为可用）

export interface SearchPluginMeta {
  id: string;
  name: string;
  kind: SearchKind;
  capabilities: { search: boolean; extract: boolean };
  requiresApiKey: boolean; // true = 必须 Key 才能真实查询
  keylessAvailable?: boolean; // true = 无 Key 也可真实查询
  status: SearchPluginStatus;
  docsUrl: string;
  pricingNote: string;
  quotaNote?: string;
  setupHint: string;
  statusLabel: string;
  verifiedNote?: string;
  needsBaseUrl?: boolean;
  defaultBaseUrl?: string;
  supportsDomainFilter?: boolean;
}

export interface SearchProviderConfig {
  id: string; // instance id (allows multiple instances of same plugin)
  pluginId: string;
  name: string;
  enabled: boolean;
  priority: number;
  apiKey: string;
  baseUrl: string;
  options: {
    searchUrl?: string;
    method?: 'GET' | 'POST';
    queryParam?: string;
    bodyTemplate?: string; // JSON string with {{query}}, {{limit}} placeholders
    headersJson?: string;
    resultsPath?: string;
    titleField?: string;
    urlField?: string;
    snippetField?: string;
    dateField?: string;
    extractUrlTemplate?: string; // {{url}} placeholder
    extractContentPath?: string;
    gl?: string;
    hl?: string;
    searchEngine?: string;
    depth?: string;
  };
  // Runtime health & circuit breaker state
  healthStatus: 'unknown' | 'healthy' | 'degraded' | 'unhealthy' | 'open';
  consecutiveFailures: number;
  circuitOpenUntil?: number;
  lastError?: string;
  lastLatencyMs?: number;
  lastTestAt?: string;
  lastTestStatus?: 'ok' | 'fail';
  lastTestMessage?: string;
  lastQuotaInfo?: string; // only populated if provider response/headers actually report quota
  createdAt: string;
  updatedAt: string;
}

export interface UnifiedSearchResult {
  title: string;
  url: string;
  domain: string;
  snippet: string;
  publishedAt?: string | null;
  contentType: 'web' | 'news' | 'academic' | 'policy';
  providerId: string;
  pluginId: string;
  providerName: string;
  providerKind: SearchKind;
  retrievedAt: string;
  rawRef?: string;
  extractedText?: string;
}

export interface ExtractedPage {
  url: string;
  title?: string;
  content: string;
  publishedAt?: string | null;
  providerId: string;
  pluginId: string;
  retrievedAt: string;
}

export interface SearchQueryOptions {
  limit?: number;
  moduleId?: ModuleId | string;
  preferredProviderIds?: string[];
  excludeProviderIds?: string[];
  domainFilter?: string[]; // e.g. ['gov.cn', 'news.cn']
  timeRange?: string;
  kind?: 'search' | 'extract';
  signal?: AbortSignal;
  skipQualityRefine?: boolean;
}

export interface MultiSearchReport {
  query: string;
  results: UnifiedSearchResult[];
  channelsUsed: string[];
  failedChannels: Array<{ providerId: string; name: string; reason: string }>;
  attempts: number;
  durationMs: number;
  partial: boolean;
}

export interface SearchLogEntry {
  id?: number;
  at: string;
  moduleId: string;
  providerId: string;
  pluginId: string;
  providerName: string;
  query: string;
  kind: 'search' | 'extract' | 'test';
  status: 'success' | 'empty' | 'error';
  resultCount?: number;
  durationMs: number;
  httpStatus?: number;
  errorMessage?: string;
}

// ---------------- Task Scheduler Types ----------------

export const TASK_STATUSES = [
  'pending',
  'searching',
  'verifying',
  'generating',
  'reviewing',
  'completed',
  'partial',
  'failed',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  pending: '等待执行',
  searching: '搜索中',
  verifying: '来源核验中',
  generating: 'AI 生成中',
  reviewing: '质量检查中',
  completed: '已完成',
  partial: '部分完成',
  failed: '执行失败',
};

export interface ModuleCapabilityDecl {
  moduleId: ModuleId;
  ai: boolean;
  search: 'no' | 'on-demand' | 'yes';
  forceOnline: boolean;
  searchKind: string;
  sourceVerify: boolean;
  multiSource: boolean;
  qualityRequirements: string[];
  allowCache: boolean;
  cacheTtlMs: number;
}

export interface TaskStepLog {
  status: TaskStatus;
  at: string;
  message: string;
  detail?: string;
}

export interface SourceCitation {
  refId: number;
  title: string;
  url: string;
  domain: string;
  sourceName: string;
  publishedAt?: string | null;
  eventTimeText?: string | null;
  snippet: string;
  retrievedAt: string;
  verifiedByDomains: string[]; // other independent domains corroborating topic
  linkChecked: boolean;
}

export interface TaskRecord {
  id: string;
  moduleId: ModuleId;
  dateKey: string;
  forceRefresh: boolean;
  status: TaskStatus;
  steps: TaskStepLog[];
  citations: SourceCitation[];
  contentId?: string;
  error?: string;
  warnings: string[];
  createdAt: string;
  updatedAt: string;
}

// ---------------- Business Content Schemas ----------------

export const IdiomPairSchema = z.object({
  words: z.array(z.string()).min(2).max(4),
  category: z.string().default('成语辨析'),
  difficulty: z.enum(['基础', '进阶', '冲刺']).default('进阶'),
  basicMeaning: z.array(z.object({ word: z.string(), meaning: z.string() })).min(2),
  coreDifference: z.string(),
  emphasis: z.string(),
  usageScenarios: z.string(),
  commonMisuse: z.string(),
  contrastExamples: z.array(z.object({ sentence: z.string(), note: z.string() })).min(2),
  examPatterns: z.string(),
  quiz: z.object({
    stem: z.string(),
    options: z.array(z.string()).length(4),
    answerIndex: z.number().int().min(0).max(3),
    explanation: z.string(),
  }),
  authorityChecked: z.boolean().default(false),
  authorityNote: z.string().optional(),
});

export const NewsItemSchema = z.object({
  title: z.string(),
  sourceName: z.string().optional(),
  publishedAt: z.preprocess((v) => (v == null ? '' : String(v)), z.string()),
  eventTime: z.preprocess((v) => (v == null ? '' : String(v)), z.string()),
  sourceRefIds: z.array(z.coerce.number().int()).min(1),
  summary: z.string(),
  coreContent: z.string(),
  policySignificance: z.string(),
  examPoints: z.array(z.preprocess((v) => String(v), z.string())).min(1),
  essayMaterial: z.string(),
  interviewUsage: z.string(),
  category: z.string(),
});

export const NewsReportSchema = z.object({
  overview: z.string(),
  items: z.array(NewsItemSchema).min(1).max(20),
});

export const FableSchema = z.object({
  concept: z.string(),
  field: z.string(),
  storyTitle: z.string(),
  story: z.string(),
  explanation: z.string(),
  mapping: z.array(z.object({ storyElement: z.string(), conceptMeaning: z.string() })).min(2),
  realLifeApplication: z.string(),
  examValue: z.string(),
  transferableThinking: z.string(),
});

export const LogicQuestionSchema = z.object({
  stem: z.string(),
  type: z.string(),
  difficulty: z.enum(['简单', '中等', '困难']),
  abilityTested: z.string(),
  options: z.array(z.object({ key: z.string(), text: z.string() })).min(2),
  correctAnswer: z.string(),
  reasoning: z.string(),
  wrongOptionAnalysis: z.array(z.object({ key: z.string(), reason: z.string() })),
  tip: z.string(),
  transferMethod: z.string(),
  acceptableRangeNote: z.string().optional(),
  answerType: z.enum(['unique', 'range', 'open']).default('unique'),
});

const boolCoerce = z.preprocess((v) => {
  if (typeof v === 'string') return /^(true|yes|1|是)$/i.test(v.trim());
  return Boolean(v);
}, z.boolean());

export const LogicSelfCheckSchema = z.object({
  independentAnswer: z.preprocess((v) => String(v ?? '').trim(), z.string()),
  reasoningConsistent: boolCoerce,
  uniqueOrScopeClear: boolCoerce,
  contradictionFound: boolCoerce,
  comment: z.preprocess((v) => String(v ?? ''), z.string()),
});

export const InterviewSchema = z.object({
  topicTitle: z.string(),
  interviewType: z.string(),
  question: z.string(),
  questionAnalysis: z.string(),
  entryPoints: z.array(z.object({ angle: z.string(), value: z.string(), openingDemo: z.string() })).min(2),
  expansionAngles: z.array(z.object({ angle: z.string(), value: z.string(), demo: z.string() })).min(3),
  paragraphTransitions: z.array(z.string()).min(2),
  fullSampleAnswer: z.string(),
  structureBreakdown: z.array(z.object({ part: z.string(), content: z.string() })).min(3),
  transferableMethod: z.string(),
  skillTip: z.string(),
  policySources: z.array(z.object({ title: z.string(), url: z.string() })).optional(),
});

export type IdiomPairContent = z.infer<typeof IdiomPairSchema>;
export type NewsItemContent = z.infer<typeof NewsItemSchema>;
export type NewsReportContent = z.infer<typeof NewsReportSchema>;
export type FableContent = z.infer<typeof FableSchema>;
export type LogicQuestionContent = z.infer<typeof LogicQuestionSchema>;
export type InterviewContent = z.infer<typeof InterviewSchema>;

export type ModuleContentPayload =
  | IdiomPairContent
  | NewsReportContent
  | FableContent
  | (LogicQuestionContent & { selfCheck?: { passed: boolean; independentAnswer: string; comment: string; attempts: number } })
  | InterviewContent;

export interface DailyContentRecord<T = any> {
  id: string; // `${moduleId}:${dateKey}:v${version}`
  moduleId: ModuleId;
  dateKey: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  content: T;
  sourceRefs: SourceCitation[];
  taskId: string;
  warnings: string[];
  partial: boolean;
  isCurrent: boolean;
  metadata?: Record<string, any>;
}

// ---------------- User Content Records ----------------

export interface FavoriteRecord {
  id: string; // `${moduleId}:${itemKey}`
  moduleId: ModuleId;
  itemKey: string;
  title: string;
  subtitle: string;
  payload: any;
  createdAt: string;
}

export interface WrongQuestionRecord {
  id: string; // `${moduleId}:${itemKey}`
  moduleId: ModuleId;
  itemKey: string;
  title: string;
  question: string;
  userAnswer: string;
  correctAnswer: string;
  analysis: string;
  payload: any;
  wrongCount: number;
  lastWrongAt: string;
  mastered: boolean;
}

export interface StudyRecord {
  id?: number;
  moduleId: ModuleId;
  type: string;
  refId: string;
  summary: string;
  detail?: string;
  durationSec?: number;
  createdAt: string;
}

// ---------------- Settings & Module Bindings ----------------

export interface ModuleAISetting {
  providerId?: string; // optional pin
  model?: string;
  fallbackProviderIds: string[];
  searchProviderIds?: string[]; // preferred search channels
  onDemandSearch: boolean; // for idiom/fable/logic/interview
}

export interface AppSettings {
  theme: 'light' | 'dark' | 'system';
  defaultAIModuleModels: Record<ModuleId, ModuleAISetting>;
  homeCardOrder: ModuleId[];
  homeCardHidden: ModuleId[];
  cacheTtlHours: Partial<Record<ModuleId, number>>;
  corsProxyPrefix: string; // optional custom CORS proxy for static web hosting
  onboardingSeen: boolean;
  onboardingDontRemind: boolean;
}

// ---------------- Timer Types ----------------

export interface XingceCategory {
  id: string;
  name: string; // 题型名，如 逻辑填空
  group: string; // 大类，如 言语理解
  hidden: boolean;
  trackAccuracy: boolean; // false 时仅计时与题量，不计正确率
}

export interface XingceTemplate {
  id?: string;
  mode: 'xingce';
  name: string;
  examDurationSec: number;
  categories: XingceCategory[];
  updatedAt: string;
}

export interface ShenlunQuestion {
  id: string;
  name: string;
  score: number;
  suggestedSeconds: number;
}

export interface ShenlunTemplate {
  id?: string;
  mode: 'shenlun';
  name: string;
  examDurationSec: number;
  questions: ShenlunQuestion[];
  updatedAt: string;
}

export type AnyTimerTemplate = XingceTemplate | ShenlunTemplate;

export interface TimerSegment {
  itemId: string; // categoryId or questionId or freeTaskId
  enteredAt: number; // wall ms when this visit/segment started
  leftAt: number | null; // null = still open (only when running)
  durationMs: number; // committed ms accumulated before the current anchor
  anchorWall?: number; // wall clock at last checkpoint
  anchorMono?: number | null; // monotonic clock at last checkpoint
}

export interface FreeTaskItem {
  id: string;
  name: string;
  mode: 'countup' | 'countdown';
  targetSeconds: number;
  status: 'todo' | 'active' | 'done';
  committedMs: number;
  currentStartedWall: number | null;
}

export interface TimerSessionState {
  id: string;
  mode: 'xingce' | 'shenlun' | 'free';
  title: string;
  status: 'idle' | 'running' | 'paused';
  startedAt: number;
  targetDurationMs: number; // 0 = 不限时
  runtimeId: string | null; // process runtime id when currently running
  lastHeartbeatWall: number;
  activeItemId: string | null;
  segments: TimerSegment[];
  categories?: XingceCategory[]; // xingce snapshot
  questions?: ShenlunQuestion[]; // shenlun snapshot
  answers?: Record<string, { done: number; correct: number; wrong: number; unanswered: number }>;
  freeTasks?: FreeTaskItem[];
  freeSelectedTaskId?: string | null;
  events: Array<{ at: number; type: string; note: string }>;
  clockAdjustmentsMs?: number;
  recoveredAfterInterruption?: boolean;
}

export interface TimerSessionRecord {
  id: string;
  mode: 'xingce' | 'shenlun' | 'free';
  title: string;
  startedAt: number;
  endedAt: number;
  totalElapsedMs: number;
  targetDurationMs: number;
  dateKey: string;
  // Snapshot of item times for report & shared stats
  items: Array<{
    id: string;
    name: string;
    group?: string;
    elapsedMs: number;
    share: number;
    suggestedSeconds?: number;
    score?: number;
    diffFromSuggestedMs?: number;
    overtime?: boolean;
    done?: number;
    correct?: number;
    wrong?: number;
    unanswered?: number;
    trackAccuracy?: boolean;
    avgPerQuestionMs?: number;
  }>;
  visits?: Array<{ itemId: string; itemName: string; enteredAt: number; leftAt: number | null; durationMs: number }>;
  freeTasks?: Array<{ id: string; name: string; mode: string; elapsedMs: number; targetSeconds: number; status: string }>;
  report: {
    summary: string;
    anomalies: string[];
    suggestions: string[];
    totalAccuracy?: number | null;
    hasAccuracyData: boolean;
    comparisonNote?: string;
  };
  isFavorite: boolean;
}
