import React, { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Trash2, Edit3, Eye, EyeOff, CheckCircle2, XCircle } from 'lucide-react';
import { db } from '../../db/database';
import { PageHeader, Badge, Modal, confirmDialog } from '../../components/Shared';
import { useApp } from '../../context/AppContext';
import { aiService } from '../../services/ai/aiService';
import { makeModel } from '../../services/seed';
import type { AIProviderConfig } from '../../types';

const TEMPLATES: Array<{ name: string; baseUrl: string; model: string; contextWindow: number; note: string }> = [
  { name: 'DeepSeek 官方', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', contextWindow: 65536, note: '需 deepseek.com 充值/赠送 Key' },
  { name: 'OpenAI 官方', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', contextWindow: 128000, note: '需 OpenAI API Key' },
  { name: 'Moonshot Kimi', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k', contextWindow: 8192, note: '月之暗面开放平台 Key' },
  { name: '阿里云百炼 Qwen（OpenAI 兼容模式）', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', contextWindow: 131072, note: 'DashScope compatible-mode 接口，非所有 OpenAI 参数一致' },
  { name: '智谱 GLM 开放平台', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash', contextWindow: 128000, note: 'glm-4-flash 常有免费额度，以官方政策为准' },
  { name: 'SiliconFlow 硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct', contextWindow: 32768, note: '多模型聚合平台' },
  { name: 'Ollama 本机离线模型', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b', contextWindow: 32768, note: '本地运行 Ollama，需开启 OpenAI 兼容服务' },
  { name: '自定义 OpenAI 兼容接口', baseUrl: '', model: '', contextWindow: 128000, note: '任意支持 /v1/chat/completions 的服务' },
];

export default function AISettingsPage() {
  const { popRoute, toast } = useApp();
  const providers = useLiveQuery(async () => (await db.aiProviders.toArray()).sort((a, b) => a.priority - b.priority), []);
  const logs = useLiveQuery(async () => (await db.aiLogs.toArray()).sort((a, b) => (b.id || 0) - (a.id || 0)).slice(0, 40), []);
  const [editing, setEditing] = useState<AIProviderConfig | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, { ok: boolean; message: string }>>({});
  const [showLogs, setShowLogs] = useState(false);

  const toggleEnabled = async (p: AIProviderConfig) => {
    await db.aiProviders.update(p.id, { enabled: !p.enabled });
  };

  const runTest = async (id: string) => {
    setTestingId(id);
    try {
      const res = await aiService.testConnection(id);
      setTestResult((s) => ({ ...s, [id]: { ok: res.ok, message: res.message } }));
      toast(res.ok ? 'AI 连接测试成功' : 'AI 连接测试失败（详情已显示）');
    } finally {
      setTestingId(null);
    }
  };

  return (
    <div className="pb-28">
      <PageHeader title="AI 渠道管理" subtitle="统一 OpenAI 兼容接口 · 优先级故障切换 · 模块独立模型" onBack={popRoute} right={<button className="btn-primary px-3 py-1.5 text-xs flex items-center gap-1" onClick={() => setEditing(newProviderDraft())}><Plus size={14} />新增</button>} />

      <div className="px-4 pt-3 space-y-3">
        <div className="surface-card p-3.5 text-xs text-secondary leading-relaxed">
          配置保存在本机 IndexedDB，日志不会记录 API Key。启用多个 Provider 后，系统按优先级排列；连接失败、超时、5xx 或 429 自动切换下一个渠道，Key 错误或模型不存在立即换渠道而不空转重试。第三方 API 的免费额度与计费以各服务商官网条款为准。
        </div>

        {(providers || []).map((p) => (
          <div key={p.id} className="surface-card p-4 space-y-3" data-testid={`ai-provider-${p.id}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-semibold text-sm">{p.name}</span>
                  <Badge tone={p.enabled ? 'accent' : 'soft'}>{p.enabled ? '已启用' : '已停用'}</Badge>
                  <Badge>优先级 {p.priority}</Badge>
                </div>
                <p className="text-[11px] text-muted mt-1 break-all">{p.baseUrl}</p>
                <p className="text-xs text-secondary mt-1">默认模型：<span className="font-mono">{p.defaultModel}</span></p>
              </div>
              <label className="flex items-center text-xs text-secondary gap-1 shrink-0">
                <input type="checkbox" checked={p.enabled} onChange={() => toggleEnabled(p)} aria-label={`启用${p.name}`} />启用
              </label>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {p.models.map((m) => (
                <span key={m.id} className="text-[11px] bg-soft px-2 py-1 rounded-lg text-secondary font-mono">
                  {m.id}{m.supportsJson ? ' ·JSON' : ''}{m.supportsStream ? ' ·流式' : ''}
                </span>
              ))}
            </div>

            {(testResult[p.id] || p.lastTestMessage) && (
              <div className={`rounded-xl p-2.5 text-xs flex items-start gap-2 ${(testResult[p.id]?.ok ?? p.lastTestStatus === 'ok') ? 'bg-accent-soft text-accent' : 'bg-cinnabar-soft text-cinnabar'}`}>
                {(testResult[p.id]?.ok ?? p.lastTestStatus === 'ok') ? <CheckCircle2 size={15} className="shrink-0 mt-0.5" /> : <XCircle size={15} className="shrink-0 mt-0.5" />}
                <span className="break-all">{testResult[p.id]?.message || p.lastTestMessage}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button className="btn-accent-soft px-3 py-1.5" disabled={testingId === p.id} onClick={() => runTest(p.id)}>
                {testingId === p.id ? '测试中…' : '测试连接'}
              </button>
              <button className="btn-ghost px-3 py-1.5 flex items-center gap-1" onClick={() => setEditing(JSON.parse(JSON.stringify(p)))}><Edit3 size={12} />编辑</button>
              <button
                className="btn-ghost px-2.5 py-1.5 ml-auto"
                aria-label={`删除${p.name}`}
                onClick={async () => {
                  if (await confirmDialog({ title: '删除 AI 渠道？', message: `确定删除 AI 渠道「${p.name}」吗？保存的 API Key 也会一并移除。`, confirmText: '删除', destructive: true })) await db.aiProviders.delete(p.id);
                }}
              >
                <Trash2 size={13} className="text-cinnabar" />
              </button>
            </div>
          </div>
        ))}

        <div className="pt-2">
          <button className="btn-ghost w-full py-2.5 text-xs" onClick={() => setShowLogs(!showLogs)}>{showLogs ? '收起' : '查看'} AI 调用记录（最近 40 条）</button>
          {showLogs && (
            <div className="surface-card p-3 mt-2 space-y-2 max-h-80 overflow-y-auto">
              <button className="text-[11px] text-cinnabar underline" onClick={async () => { await db.aiLogs.clear(); }}>清空日志</button>
              {!logs?.length ? <p className="text-xs text-muted">暂无 AI 调用日志</p> : logs.map((l) => (
                <div key={l.id} className="text-[11px] border-b border-line pb-2">
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">{l.providerName} / {l.model}</span>
                    <span className={l.status === 'success' ? 'text-accent' : 'text-cinnabar'}>{l.status === 'success' ? '成功' : '失败'}</span>
                  </div>
                  <div className="text-muted mt-0.5">{l.at.slice(11, 19)} · {l.moduleId} · {l.durationMs}ms {l.totalTokens !== undefined ? `· Tokens ${l.totalTokens}${l.usageEstimated ? '(估算)' : ''}` : ''}</div>
                  {l.errorMessage && <p className="text-cinnabar mt-1 break-all">{l.errorMessage}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {editing && <AIProviderEditModal provider={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function newProviderDraft(): AIProviderConfig {
  return {
    id: `ai-custom-${Date.now()}`,
    name: '',
    type: 'openai-compatible',
    baseUrl: '',
    apiKey: '',
    models: [makeModel('gpt-4o-mini')],
    defaultModel: 'gpt-4o-mini',
    enabled: true,
    priority: 5,
    timeoutMs: 150000,
    maxRetries: 1,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function AIProviderEditModal({ provider, onClose }: { provider: AIProviderConfig; onClose: () => void }) {
  const { toast } = useApp();
  const [draft, setDraft] = useState<AIProviderConfig>(provider);
  const [showKey, setShowKey] = useState(false);
  const [modelsText, setModelsText] = useState(provider.models.map((m) => m.id).join(', '));

  const save = async () => {
    if (!draft.name.trim() || !draft.baseUrl.trim()) return toast('名称与 Base URL 不能为空');
    const ids = modelsText.split(',').map((s) => s.trim()).filter(Boolean);
    if (!ids.length) return toast('请至少填写一个模型名称');
    const models = ids.map((id) => draft.models.find((m) => m.id === id) || makeModel(id, { supportsJson: !/reasoner|o1/i.test(id) }));
    const defaultModel = models.some((m) => m.id === draft.defaultModel) ? draft.defaultModel : models[0].id;
    await db.aiProviders.put({ ...draft, models, defaultModel, updatedAt: new Date().toISOString() });
    toast('AI 渠道配置已保存');
    onClose();
  };

  return (
    <Modal open={true} title={provider.name ? `编辑 AI 渠道 · ${provider.name}` : '新增 AI Provider'} onClose={onClose} wide>
      <div className="space-y-3 text-xs">
        <div>
          <label className="block mb-1 text-secondary">从模板快速填充（不会覆盖已填 Key）</label>
          <select className="w-full px-2.5 py-2" defaultValue="" onChange={(e) => {
            const t = TEMPLATES[Number(e.target.value)];
            if (!t) return;
            setDraft({ ...draft, name: draft.name || t.name, baseUrl: t.baseUrl, defaultModel: t.model, models: [makeModel(t.model, { contextWindow: t.contextWindow })] });
            setModelsText(t.model);
          }}>
            <option value="" disabled>选择服务商模板…</option>
            {TEMPLATES.map((t, i) => <option key={t.name} value={i}>{t.name} — {t.note}</option>)}
          </select>
        </div>
        <Field label="渠道名称"><input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="w-full px-2.5 py-2" placeholder="例如：我的 DeepSeek" /></Field>
        <Field label="Base URL（OpenAI 兼容根路径，可带 /v1）"><input value={draft.baseUrl} onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })} className="w-full px-2.5 py-2 font-mono" placeholder="https://api.example.com/v1" /></Field>
        <Field label="API Key（留空仅适用于免 Key 的本机网关）">
          <div className="flex gap-2">
            <input type={showKey ? 'text' : 'password'} value={draft.apiKey} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} className="flex-1 px-2.5 py-2 font-mono" placeholder="sk-..." autoComplete="off" />
            <button className="btn-ghost px-2.5" onClick={() => setShowKey(!showKey)} aria-label="显示或隐藏密钥">{showKey ? <EyeOff size={14} /> : <Eye size={14} />}</button>
          </div>
        </Field>
        <Field label="模型列表（英文逗号分隔多个模型，首项默认模型可下方指定）"><input value={modelsText} onChange={(e) => setModelsText(e.target.value)} className="w-full px-2.5 py-2 font-mono" /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="默认模型">
            <select value={draft.defaultModel} onChange={(e) => setDraft({ ...draft, defaultModel: e.target.value })} className="w-full px-2 py-2">
              {modelsText.split(',').map((s) => s.trim()).filter(Boolean).map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </Field>
          <Field label="优先级（数字越小越优先）"><input type="number" value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: Number(e.target.value) })} className="w-full px-2 py-2" /></Field>
          <Field label="超时（毫秒）"><input type="number" value={draft.timeoutMs} onChange={(e) => setDraft({ ...draft, timeoutMs: Number(e.target.value) })} className="w-full px-2 py-2" /></Field>
          <Field label="瞬时错误单渠道重试次数"><input type="number" min={0} max={3} value={draft.maxRetries} onChange={(e) => setDraft({ ...draft, maxRetries: Number(e.target.value) })} className="w-full px-2 py-2" /></Field>
        </div>
        <label className="flex items-center gap-2"><input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} />启用此渠道</label>
        <div className="flex justify-end gap-2 pt-2">
          <button className="btn-ghost px-4 py-2" onClick={onClose}>取消</button>
          <button className="btn-primary px-4 py-2" onClick={save}>保存配置</button>
        </div>
      </div>
    </Modal>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block mb-1 text-secondary">{label}</span>
      {children}
    </label>
  );
}
