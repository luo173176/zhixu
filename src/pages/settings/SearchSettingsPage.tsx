import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Trash2, Edit3, CheckCircle2, XCircle, ShieldAlert } from 'lucide-react';
import { db } from '../../db/database';
import { PageHeader, Badge, Modal, confirmDialog } from '../../components/Shared';
import { useApp } from '../../context/AppContext';
import { searchService } from '../../services/search/searchService';
import { ALL_SEARCH_PLUGINS, getSearchPlugin, UNAVAILABLE_SERVICES } from '../../services/search/plugins';
import type { SearchProviderConfig } from '../../types';
import { Field } from './AISettingsPage';

function makeInstance(pluginId: string): SearchProviderConfig {
  const meta = getSearchPlugin(pluginId).meta;
  return {
    id: `sp-${pluginId}-${Date.now()}`,
    pluginId,
    name: meta.name,
    enabled: false, // require explicit enable after user reviews/fills key (or enable keyless immediately on demand)
    priority: 5,
    apiKey: '',
    baseUrl: meta.defaultBaseUrl || '',
    options: { method: 'GET', queryParam: 'q' },
    healthStatus: 'unknown',
    consecutiveFailures: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

const KIND_LABELS: Record<string, string> = {
  'ai-search': 'AI 搜索',
  'web-search': '通用网页搜索',
  'meta-search': '聚合/自建搜索',
  'page-extract': '网页内容提取',
};

export default function SearchSettingsPage() {
  const { popRoute, toast } = useApp();
  const list = useLiveQuery(async () => (await db.searchProviders.toArray()).sort((a, b) => a.priority - b.priority), []);
  const logs = useLiveQuery(async () => (await db.searchLogs.toArray()).sort((a, b) => (b.id || 0) - (a.id || 0)).slice(0, 40), []);
  const [editing, setEditing] = useState<SearchProviderConfig | null>(null);
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; message: string }>>({});
  const [showLogs, setShowLogs] = useState(false);

  const runTest = async (id: string) => {
    setTestingId(id);
    try {
      const r = await searchService.testProvider(id);
      setTestResults((s) => ({ ...s, [id]: { ok: r.ok, message: r.message } }));
      toast(r.ok ? '搜索渠道真实测试通过' : '搜索测试未通过（查看具体原因）');
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="pb-28">
      <PageHeader
        title="搜索渠道管理"
        subtitle="搜索与网页提取分开建模 · 插件化扩展 · 熔断与自动切换"
        onBack={popRoute}
        right={<button className="btn-primary px-3 py-1.5 text-xs flex items-center gap-1" onClick={() => setCatalogOpen(true)}><Plus size={14} />添加渠道</button>}
      />

      <div className="px-4 pt-3 space-y-3">
        <div className="surface-card p-3.5 text-xs text-secondary leading-relaxed">
          「可用」状态只授予本机真实测试通过或已验证的免 Key 渠道；其余如实标注「待 Key 验证 / 网络超时 / 待接入」。超时、连接失败、5xx、429、Key 失效、空结果或质量不足时按优先级自动切换下一渠道。Key 失效不无限重试，429 尊重 Retry-After 并进入冷却。
        </div>

        {(list || []).map((c) => {
          const meta = getSearchPlugin(c.pluginId).meta;
          const tr = testResults[c.id];
          const circuitLeftSec = c.circuitOpenUntil && c.circuitOpenUntil > Date.now() ? Math.ceil((c.circuitOpenUntil - Date.now()) / 1000) : 0;
          return (
            <div key={c.id} className="surface-card p-4 space-y-2.5" data-testid={`search-provider-${c.id}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-semibold text-sm">{c.name}</span>
                    <Badge tone="soft">{KIND_LABELS[meta.kind]}</Badge>
                  </div>
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    <Badge tone={c.enabled ? 'accent' : 'soft'}>{c.enabled ? '已启用' : '已停用'}</Badge>
                    {meta.capabilities.search && <Badge>搜索</Badge>}
                    {meta.capabilities.extract && <Badge tone="accent">网页提取</Badge>}
                    <Badge tone={c.healthStatus === 'healthy' ? 'accent' : c.healthStatus === 'open' || c.healthStatus === 'unhealthy' ? 'cinnabar' : 'gold'}>
                      {c.healthStatus === 'healthy' ? '健康' : c.healthStatus === 'open' ? `熔断中(${circuitLeftSec}s)` : c.healthStatus === 'degraded' ? '降级' : c.healthStatus === 'unhealthy' ? '不健康/鉴权异常' : '未测试'}
                    </Badge>
                  </div>
                </div>
                <label className="flex items-center gap-1 text-xs shrink-0">
                  <input type="checkbox" checked={c.enabled} onChange={() => db.searchProviders.update(c.id, { enabled: !c.enabled })} aria-label={`启用搜索渠道${c.name}`} />启用
                </label>
              </div>

              <p className="text-[11px] text-secondary">状态说明：{meta.statusLabel} · 优先级 {c.priority}</p>
              {meta.capabilities.extract && !meta.capabilities.search && <p className="text-[11px] text-muted">该插件是网页内容提取服务，只负责抓取链接正文，不会被用于关键词搜索。</p>}
              {c.lastQuotaInfo && <p className="text-[11px] text-accent">额度/限速响应头信息：{c.lastQuotaInfo}</p>}
              {c.lastError && <p className="text-[11px] text-cinnabar break-all">最近错误：{c.lastError}</p>}

              {(tr || (c.lastTestMessage && c.lastTestStatus)) && (
                <div className={`rounded-xl p-2.5 text-xs flex items-start gap-1.5 ${(tr?.ok ?? c.lastTestStatus === 'ok') ? 'bg-accent-soft text-accent' : 'bg-cinnabar-soft text-cinnabar'}`}>
                  {(tr?.ok ?? c.lastTestStatus === 'ok') ? <CheckCircle2 size={14} className="shrink-0 mt-0.5" /> : <XCircle size={14} className="shrink-0 mt-0.5" />}
                  <span className="break-all">{tr?.message || c.lastTestMessage}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button className="btn-accent-soft px-3 py-1.5" disabled={testingId === c.id} onClick={() => runTest(c.id)}>{testingId === c.id ? '真实请求测试中…' : '单独测试'}</button>
                <button className="btn-ghost px-3 py-1.5 flex items-center gap-1" onClick={() => setEditing(JSON.parse(JSON.stringify(c)))}><Edit3 size={12} />配置</button>
                <button
                  className="btn-ghost px-2.5 py-1.5 ml-auto"
                  aria-label={`删除${c.name}`}
                  onClick={async () => { if (await confirmDialog({ title: '删除搜索渠道？', message: `确定删除搜索渠道「${c.name}」吗？`, confirmText: '删除', destructive: true })) await db.searchProviders.delete(c.id); }}
                >
                  <Trash2 size={13} className="text-cinnabar" />
                </button>
              </div>
            </div>
          );
        })}

        <button className="btn-ghost w-full py-2.5 text-xs" onClick={() => setShowLogs(!showLogs)}>{showLogs ? '收起' : '查看'} 搜索调用记录与错误（最近 40 条）</button>
        {showLogs && (
          <div className="surface-card p-3 space-y-2 max-h-80 overflow-y-auto">
            <button className="text-[11px] text-cinnabar underline" onClick={() => db.searchLogs.clear()}>清空日志</button>
            {!logs?.length ? <p className="text-xs text-muted">暂无搜索调用日志</p> : logs.map((l) => (
              <div key={l.id} className="text-[11px] border-b border-line pb-2">
                <div className="flex justify-between gap-2">
                  <span className="font-medium truncate">{l.providerName} · {l.kind}</span>
                  <span className={l.status === 'success' ? 'text-accent' : l.status === 'empty' ? 'text-gold' : 'text-cinnabar'}>{l.status === 'success' ? `${l.resultCount} 条` : l.status === 'empty' ? '空结果' : '失败'}</span>
                </div>
                <div className="text-muted mt-0.5 break-all">{l.at.slice(11, 19)} · {l.durationMs}ms · {l.query.slice(0, 50)}</div>
                {l.errorMessage && <p className="text-cinnabar mt-1 break-all">{l.errorMessage}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

      {editing && <SearchProviderEditModal config={editing} onClose={() => setEditing(null)} />}

      <Modal open={catalogOpen} title="添加搜索渠道（候选服务目录）" onClose={() => setCatalogOpen(false)} wide>
        <div className="space-y-3 text-xs">
          {ALL_SEARCH_PLUGINS.map((p) => {
            const m = p.meta;
            return (
              <div key={m.id} className="surface-card p-3.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-sm">{m.name}</div>
                  <Badge tone={m.kind === 'page-extract' ? 'accent' : 'soft'}>{KIND_LABELS[m.kind]}</Badge>
                </div>
                <div className="text-[11px] text-muted">能力：{m.capabilities.search ? '关键词搜索 ' : ''}{m.capabilities.extract ? '网页内容提取' : ''} · 状态：{m.statusLabel}</div>
                <p className="text-[11px] text-secondary">价格/免费额度：{m.pricingNote}</p>
                <p className="text-[11px] text-muted">接入说明：{m.setupHint}</p>
                <div className="flex items-center justify-between pt-1">
                  <a href={m.docsUrl} target="_blank" rel="noopener noreferrer" className="text-accent underline text-[11px]">官方文档</a>
                  <button
                    className="btn-primary px-3 py-1.5 text-xs"
                    onClick={async () => {
                      const inst = makeInstance(m.id);
                      inst.enabled = Boolean(m.keylessAvailable && m.capabilities.search);
                      await db.searchProviders.put(inst);
                      setCatalogOpen(false);
                      setEditing(inst);
                      toast(`已添加「${m.name}」，请确认配置并启用`);
                    }}
                  >
                    添加此渠道
                  </button>
                </div>
              </div>
            );
          })}

          {UNAVAILABLE_SERVICES.map((u) => (
            <div key={u.id} className="surface-card p-3.5 bg-cinnabar-soft space-y-1.5">
              <div className="flex items-center justify-between">
                <div className="font-semibold text-sm text-cinnabar">{u.name}</div>
                <Badge tone="cinnabar"><ShieldAlert size={11} /> {u.status}</Badge>
              </div>
              <p className="text-[11px] text-ink">{u.note}</p>
              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-muted">退役日期：{u.date}</span>
                <button className="btn-ghost px-3 py-1 text-xs opacity-50" disabled>已退役不可添加</button>
              </div>
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
}

function SearchProviderEditModal({ config, onClose }: { config: SearchProviderConfig; onClose: () => void }) {
  const { toast } = useApp();
  const [c, setC] = useState<SearchProviderConfig>(config);
  const meta = getSearchPlugin(c.pluginId).meta;
  const isCustom = c.pluginId === 'custom';

  const save = async () => {
    if (c.pluginId === 'searxng' && !c.baseUrl.trim()) return toast('SearXNG 必须填写实例 Base URL');
    if (isCustom && !c.options.searchUrl && !c.baseUrl.trim()) return toast('自定义 API 必须配置 searchUrl');
    await db.searchProviders.put({ ...c, updatedAt: new Date().toISOString() });
    toast('搜索渠道配置已保存');
    onClose();
  };

  return (
    <Modal open={true} title={`配置搜索渠道 · ${c.name}`} onClose={onClose} wide>
      <div className="space-y-3 text-xs">
        <Field label="显示名称"><input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} className="w-full px-2.5 py-2" /></Field>
        <Field label={`Base URL${c.pluginId === 'searxng' ? '（自建 SearXNG 实例地址）' : '（留空用官方默认地址）'}`}>
          <input value={c.baseUrl} onChange={(e) => setC({ ...c, baseUrl: e.target.value })} className="w-full px-2.5 py-2 font-mono" placeholder={meta.defaultBaseUrl || 'https://api.example.com'} />
        </Field>
        <Field label={meta.requiresApiKey ? 'API Key（此服务必须配置 Key）' : 'API Key（免 Key 服务可留空，填入 Key 可提高配额）'}>
          <input type="password" value={c.apiKey} onChange={(e) => setC({ ...c, apiKey: e.target.value })} className="w-full px-2.5 py-2 font-mono" autoComplete="off" />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="优先级（小者优先）"><input type="number" value={c.priority} onChange={(e) => setC({ ...c, priority: Number(e.target.value) })} className="w-full px-2 py-2" /></Field>
          <label className="flex items-end pb-2 gap-2"><input type="checkbox" checked={c.enabled} onChange={(e) => setC({ ...c, enabled: e.target.checked })} />保存后立即启用</label>
        </div>

        {(c.pluginId === 'tavily' || c.pluginId === 'linkup') && (
          <Field label="搜索深度（Tavily: basic/advanced；Linkup: standard/deep）">
            <input value={c.options.depth || 'basic'} onChange={(e) => setC({ ...c, options: { ...c.options, depth: e.target.value } })} className="w-full px-2 py-2" />
          </Field>
        )}
        {c.pluginId === 'serpapi' && (
          <Field label="搜索引擎（google / baidu / google_news 等）">
            <input value={c.options.searchEngine || 'google'} onChange={(e) => setC({ ...c, options: { ...c.options, searchEngine: e.target.value } })} className="w-full px-2 py-2" />
          </Field>
        )}

        <details className="bg-soft rounded-xl p-3">
          <summary className="cursor-pointer font-semibold">高级选项（自定义 API 映射 / 请求头）</summary>
          <div className="space-y-2 mt-3">
            {isCustom && (
              <>
                <Field label="searchUrl（支持 {{query}} 占位）"><input value={c.options.searchUrl || ''} onChange={(e) => setC({ ...c, options: { ...c.options, searchUrl: e.target.value } })} className="w-full px-2 py-1.5 font-mono" /></Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="请求方法"><select value={c.options.method || 'GET'} onChange={(e) => setC({ ...c, options: { ...c.options, method: e.target.value as any } })} className="w-full px-2 py-1.5"><option value="GET">GET</option><option value="POST">POST</option></select></Field>
                  <Field label="查询参数名"><input value={c.options.queryParam || 'q'} onChange={(e) => setC({ ...c, options: { ...c.options, queryParam: e.target.value } })} className="w-full px-2 py-1.5" /></Field>
                  <Field label="结果数组路径"><input value={c.options.resultsPath || 'results'} onChange={(e) => setC({ ...c, options: { ...c.options, resultsPath: e.target.value } })} className="w-full px-2 py-1.5" /></Field>
                  <Field label="标题字段名"><input value={c.options.titleField || 'title'} onChange={(e) => setC({ ...c, options: { ...c.options, titleField: e.target.value } })} className="w-full px-2 py-1.5" /></Field>
                  <Field label="URL 字段名"><input value={c.options.urlField || 'url'} onChange={(e) => setC({ ...c, options: { ...c.options, urlField: e.target.value } })} className="w-full px-2 py-1.5" /></Field>
                  <Field label="摘要字段名"><input value={c.options.snippetField || 'description'} onChange={(e) => setC({ ...c, options: { ...c.options, snippetField: e.target.value } })} className="w-full px-2 py-1.5" /></Field>
                  <Field label="日期字段名（可选）"><input value={c.options.dateField || ''} onChange={(e) => setC({ ...c, options: { ...c.options, dateField: e.target.value } })} className="w-full px-2 py-1.5" /></Field>
                </div>
                <Field label="POST body 模板（{{queryJson}} 与 {{limit}}）"><input value={c.options.bodyTemplate || ''} onChange={(e) => setC({ ...c, options: { ...c.options, bodyTemplate: e.target.value } })} className="w-full px-2 py-1.5 font-mono" placeholder='{"q":{{queryJson}},"limit":{{limit}}}' /></Field>
                <Field label="网页提取 URL 模板（可选，{{url}} 占位）"><input value={c.options.extractUrlTemplate || ''} onChange={(e) => setC({ ...c, options: { ...c.options, extractUrlTemplate: e.target.value } })} className="w-full px-2 py-1.5 font-mono" /></Field>
                <Field label="提取正文字段路径（可选，默认 content，纯文本响应留空自动处理）"><input value={c.options.extractContentPath || ''} onChange={(e) => setC({ ...c, options: { ...c.options, extractContentPath: e.target.value } })} className="w-full px-2 py-1.5 font-mono" /></Field>
              </>
            )}
            <Field label="自定义请求头 JSON（{{apiKey}} 占位）">
              <textarea value={c.options.headersJson || ''} onChange={(e) => setC({ ...c, options: { ...c.options, headersJson: e.target.value } })} className="w-full px-2 py-1.5 font-mono h-20" placeholder='{"Authorization":"Bearer {{apiKey}}"}' />
            </Field>
          </div>
        </details>

        <div className="flex justify-end gap-2 pt-2">
          <button className="btn-ghost px-4 py-2" onClick={onClose}>取消</button>
          <button className="btn-primary px-4 py-2" onClick={save}>保存</button>
        </div>
      </div>
    </Modal>
  );
}
