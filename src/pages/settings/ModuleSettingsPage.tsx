import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/database';
import { PageHeader, Badge } from '../../components/Shared';
import { useApp } from '../../context/AppContext';
import { MODULE_CAPABILITIES } from '../../services/scheduler/capabilities';
import { MODULE_NAMES, type ModuleId, type ModuleAISetting } from '../../types';

export default function ModuleSettingsPage() {
  const { popRoute, settings, updateSettings, toast } = useApp();
  const aiProviders = useLiveQuery(async () => (await db.aiProviders.toArray()).sort((a, b) => a.priority - b.priority), []);
  const searchProviders = useLiveQuery(async () => (await db.searchProviders.toArray()).sort((a, b) => a.priority - b.priority), []);

  const aiModules: ModuleId[] = ['idiom', 'news', 'fable', 'logic', 'interview'];

  const patchModule = async (id: ModuleId, patch: Partial<ModuleAISetting>) => {
    const cur = settings.defaultAIModuleModels[id] || { fallbackProviderIds: [], onDemandSearch: false };
    await updateSettings({ defaultAIModuleModels: { ...settings.defaultAIModuleModels, [id]: { ...cur, ...patch } } });
  };

  return (
    <div className="pb-28">
      <PageHeader title="模块调用配置" subtitle="统一任务调度中心读取的能力声明与渠道规则" onBack={popRoute} />

      <div className="px-4 pt-3 space-y-4">
        {/* Capability declaration table */}
        <div className="surface-card p-4 overflow-x-auto">
          <div className="font-semibold text-sm mb-3">各模块能力声明（调度中心严格执行）</div>
          <table className="w-full text-xs text-left border-collapse min-w-[520px]">
            <thead>
              <tr className="text-muted border-b border-line">
                <th className="py-2 pr-2">模块</th>
                <th className="py-2 pr-2">AI</th>
                <th className="py-2 pr-2">搜索策略</th>
                <th className="py-2 pr-2">强制联网</th>
                <th className="py-2 pr-2">缓存</th>
              </tr>
            </thead>
            <tbody>
              {(['timer', 'idiom', 'news', 'fable', 'logic', 'interview'] as ModuleId[]).map((id) => {
                const c = MODULE_CAPABILITIES[id];
                return (
                  <tr key={id} className="border-b border-line last:border-0">
                    <td className="py-2.5 font-medium pr-2">{MODULE_NAMES[id]}</td>
                    <td className="py-2.5 pr-2">{c.ai ? '是' : '否'}</td>
                    <td className="py-2.5 pr-2">{c.search === 'no' ? '否' : c.search === 'yes' ? '是' : '按需'}</td>
                    <td className="py-2.5 pr-2">{c.forceOnline ? <Badge tone="cinnabar">强制联网</Badge> : '否'}</td>
                    <td className="py-2.5 pr-2">{c.allowCache ? `${settings.cacheTtlHours[id] || 24}h` : '不缓存'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="text-[11px] text-muted mt-3 leading-relaxed">业务模块页面与调度中心均通过统一 aiService / searchService 调用，禁止模块私自直连第三方接口。</p>
        </div>

        {/* Per-module model & channel assignment */}
        {aiModules.map((id) => {
          const ms = settings.defaultAIModuleModels[id] || { fallbackProviderIds: [], onDemandSearch: false };
          const chosenProvider = (aiProviders || []).find((p) => p.id === ms.providerId);
          const cap = MODULE_CAPABILITIES[id];
          return (
            <div key={id} className="surface-card p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-sm">{MODULE_NAMES[id]}</h3>
                <Badge tone={cap.forceOnline ? 'cinnabar' : 'accent'}>{cap.forceOnline ? '强制联网+核验' : cap.search === 'on-demand' ? '联网按需' : '纯 AI'}</Badge>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-secondary block mb-1">指定主 AI 渠道（可选）</span>
                  <select className="w-full px-2 py-1.5" value={ms.providerId || ''} onChange={(e) => patchModule(id, { providerId: e.target.value || undefined, model: undefined })}>
                    <option value="">自动（按全局优先级）</option>
                    {(aiProviders || []).filter((p) => p.enabled).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="text-secondary block mb-1">指定模型（可选）</span>
                  <select
                    value={ms.model || ''}
                    onChange={(e) => patchModule(id, { model: e.target.value || undefined })}
                    className="w-full px-2 py-1.5"
                  >
                    <option value="">跟随渠道默认模型</option>
                    {Array.from(new Set((chosenProvider ? chosenProvider.models : (aiProviders || []).filter((p) => p.enabled).flatMap((p) => p.models)).map((m) => m.id))).map((mid) => (
                      <option key={mid} value={mid}>{mid}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div>
                <span className="text-secondary block mb-1">备用 AI 渠道（主渠道失败时优先尝试，已勾选 {(ms.fallbackProviderIds || []).length} 个）</span>
                <div className="flex flex-wrap gap-2">
                  {(aiProviders || []).filter((p) => p.enabled && p.id !== ms.providerId).map((p) => {
                    const on = ms.fallbackProviderIds?.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        onClick={() => patchModule(id, { fallbackProviderIds: on ? ms.fallbackProviderIds.filter((x) => x !== p.id) : [...(ms.fallbackProviderIds || []), p.id] })}
                        className={`px-2.5 py-1 rounded-lg border ${on ? 'bg-accent-soft text-accent border-[var(--accent)]' : 'bg-soft border-line'}`}
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {cap.search !== 'no' && (
                <div className="space-y-2 pt-2 border-t border-line">
                  {cap.search === 'on-demand' && (
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={Boolean(ms.onDemandSearch)} onChange={(e) => patchModule(id, { onDemandSearch: e.target.checked })} />
                      每次生成默认先联网检索资料核查（也可在页面单独点「联网核查生成」）
                    </label>
                  )}
                  <div>
                    <span className="text-secondary block mb-1">指定搜索渠道优先级（不选则按全局搜索优先级自动切换）</span>
                    <div className="flex flex-wrap gap-1.5">
                      {(searchProviders || []).filter((p) => p.enabled).map((p) => {
                        const curList = ms.searchProviderIds || [];
                        const orderIdx = curList.indexOf(p.id);
                        const on = orderIdx !== -1;
                        return (
                          <button
                            key={p.id}
                            title={on ? '再次点击取消；点击右侧上下箭头调整优先级' : '点击加入模块优先搜索渠道'}
                            className={`px-2 py-1 rounded-lg border ${on ? 'bg-accent-soft text-accent border-[var(--accent)]' : 'bg-soft border-line'}`}
                            onClick={() => patchModule(id, { searchProviderIds: on ? curList.filter((x) => x !== p.id) : [...curList, p.id] })}
                          >
                            {on ? `#${orderIdx + 1} ` : '+ '}{p.name}
                          </button>
                        );
                      })}
                    </div>
                    {ms.searchProviderIds && ms.searchProviderIds.length > 1 && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
                        调整顺序：
                        {ms.searchProviderIds.map((pid, idx, arr) => (
                          <span key={pid} className="inline-flex items-center gap-0.5 bg-soft rounded px-1.5 py-0.5">
                            {idx + 1}.{(searchProviders || []).find((x) => x.id === pid)?.name.slice(0, 8)}
                            <button className="px-0.5 text-accent" disabled={idx === 0} onClick={() => { const next = [...arr]; [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]]; patchModule(id, { searchProviderIds: next }); }}>↑</button>
                            <button className="px-0.5 text-accent" disabled={idx === arr.length - 1} onClick={() => { const next = [...arr]; [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]]; patchModule(id, { searchProviderIds: next }); }}>↓</button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {cap.allowCache && (
                <label className="flex items-center justify-between pt-2 border-t border-line">
                  <span className="text-secondary">每日内容缓存有效期（小时）</span>
                  <input
                    type="number"
                    min={1}
                    max={72}
                    value={settings.cacheTtlHours[id] ?? 24}
                    onChange={async (e) => {
                      const v = Math.max(1, Number(e.target.value));
                      await updateSettings({ cacheTtlHours: { ...settings.cacheTtlHours, [id]: v } });
                    }}
                    className="w-20 px-2 py-1"
                  />
                </label>
              )}
            </div>
          );
        })}

        {/* Advanced CORS proxy */}
        <details className="surface-card p-4 text-xs">
          <summary className="font-semibold cursor-pointer">高级：静态网页部署跨域代理前缀</summary>
          <p className="text-muted mt-2 leading-relaxed">在 Vite 开发/预览或安卓 APK（原生网络栈）下通常无需配置。若将纯静态 Web 版部署到不支持 /__cors-proxy 的静态托管上，且某搜索源不允许 CORS，可填写自建 CORS 代理前缀（如 https://your-proxy.example/?url=）。</p>
          <input value={settings.corsProxyPrefix || ''} onChange={async (e) => updateSettings({ corsProxyPrefix: e.target.value })} className="w-full px-2.5 py-2 mt-2 font-mono" placeholder="留空自动使用本地代理" />
        </details>

        <button className="btn-accent-soft w-full py-2.5" onClick={() => toast('模块调用配置已实时保存并生效')}>确认保存</button>
      </div>
    </div>
  );
}
