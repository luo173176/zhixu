import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/database';
import { PageHeader, Badge } from '../../components/Shared';
import { useApp } from '../../context/AppContext';
import { MODULE_NAMES, TASK_STATUS_LABELS, type ModuleId } from '../../types';

export default function MonitorSettingsPage() {
  const { popRoute } = useApp();
  const aiProviders = useLiveQuery(async () => db.aiProviders.toArray(), []);
  const searchProviders = useLiveQuery(async () => db.searchProviders.toArray(), []);
  const aiLogs = useLiveQuery(async () => db.aiLogs.toArray(), []);
  const searchLogs = useLiveQuery(async () => db.searchLogs.toArray(), []);
  const tasks = useLiveQuery(async () => {
    const t = await db.tasks.toArray();
    return t.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 15);
  }, []);
  const [expandedTask, setExpandedTask] = useState<string | null>(null);

  const dayAgo = Date.now() - 86400000;
  const recentAiLogs = (aiLogs || []).filter((l) => Date.parse(l.at) >= dayAgo);
  const aiOk = recentAiLogs.filter((l) => l.status === 'success');
  const aiTokens = aiOk.reduce((a, l) => a + (l.totalTokens || 0), 0);
  const recentSearchLogs = (searchLogs || []).filter((l) => Date.parse(l.at) >= dayAgo);
  const searchOk = recentSearchLogs.filter((l) => l.status === 'success');

  const errors = [
    ...(aiLogs || []).filter((l) => l.status === 'error').map((l) => ({ at: l.at, source: `AI · ${l.providerName}`, msg: l.errorMessage || l.errorKind || '错误' })),
    ...(searchLogs || []).filter((l) => l.status === 'error').map((l) => ({ at: l.at, source: `搜索 · ${l.providerName}`, msg: l.errorMessage || '搜索错误' })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);

  return (
    <div className="pb-28">
      <PageHeader title="服务运行监控" subtitle="AI 与搜索健康度、近期任务步骤轨迹与错误日志" onBack={popRoute} />

      <div className="px-4 pt-3 space-y-4 text-xs">
        <div className="grid grid-cols-2 gap-3">
          <div className="surface-card p-4">
            <div className="font-semibold text-sm mb-2">AI 服务状态（24h）</div>
            <p className="text-secondary">启用渠道：{(aiProviders || []).filter((p) => p.enabled).length} 个</p>
            <p className="text-secondary mt-1">24h 调用：{recentAiLogs.length} 次</p>
            <p className="text-accent font-semibold mt-1">成功率：{recentAiLogs.length ? `${Math.round((aiOk.length / recentAiLogs.length) * 100)}%` : '暂无调用'}</p>
            <p className="text-muted mt-1">累计 Tokens：{aiTokens}</p>
          </div>
          <div className="surface-card p-4">
            <div className="font-semibold text-sm mb-2">搜索服务状态（24h）</div>
            <p className="text-secondary">启用渠道：{(searchProviders || []).filter((p) => p.enabled).length} 个</p>
            <p className="text-secondary mt-1">检索/提取请求：{recentSearchLogs.length} 次</p>
            <p className="text-accent font-semibold mt-1">成功率：{recentSearchLogs.length ? `${Math.round((searchOk.length / recentSearchLogs.length) * 100)}%` : '暂无调用'}</p>
            <p className="text-muted mt-1">熔断中：{(searchProviders || []).filter((p) => p.circuitOpenUntil && p.circuitOpenUntil > Date.now()).length} 个</p>
          </div>
        </div>

        <div className="surface-card p-4">
          <h3 className="font-semibold text-sm mb-2.5">Provider 健康状态</h3>
          <div className="space-y-2">
            {(searchProviders || []).map((p) => (
              <div key={p.id} className="bg-soft rounded-xl p-2.5 flex items-center justify-between gap-2">
                <span className="truncate font-medium">{p.name}</span>
                <Badge tone={p.healthStatus === 'healthy' ? 'accent' : p.healthStatus === 'open' || p.healthStatus === 'unhealthy' ? 'cinnabar' : 'soft'}>
                  {p.healthStatus}{p.consecutiveFailures ? ` · 连败${p.consecutiveFailures}` : ''}
                </Badge>
              </div>
            ))}
            {(aiProviders || []).map((p) => (
              <div key={p.id} className="bg-soft rounded-xl p-2.5 flex items-center justify-between gap-2">
                <span className="truncate font-medium">{p.name}（AI）</span>
                <Badge tone={p.lastTestStatus === 'ok' ? 'accent' : p.enabled ? 'gold' : 'soft'}>{p.enabled ? (p.lastTestStatus === 'ok' ? '已测通过' : '已启用待测') : '停用'}</Badge>
              </div>
            ))}
          </div>
        </div>

        <div className="surface-card p-4">
          <h3 className="font-semibold text-sm mb-2.5">最近任务与处理步骤</h3>
          {!tasks?.length ? <p className="text-muted">暂无任务记录</p> : (
            <div className="space-y-2">
              {tasks.map((t) => (
                <div key={t.id} className="bg-soft rounded-xl p-3">
                  <div className="flex items-center justify-between cursor-pointer" onClick={() => setExpandedTask(expandedTask === t.id ? null : t.id)}>
                    <span className="font-semibold">{MODULE_NAMES[t.moduleId as ModuleId]} · {t.dateKey}</span>
                    <Badge tone={t.status === 'completed' ? 'accent' : t.status === 'failed' ? 'cinnabar' : t.status === 'partial' ? 'gold' : 'soft'}>{TASK_STATUS_LABELS[t.status]}</Badge>
                  </div>
                  <div className="text-[11px] text-muted mt-1 flex justify-between">
                    <span>{t.steps.at(-1)?.message}</span>
                    <span>{t.steps.length} 步</span>
                  </div>
                  {expandedTask === t.id && (
                    <div className="mt-2 pt-2 border-t border-line space-y-1.5 text-[11px]">
                      {t.steps.map((s, i) => (
                        <div key={i} className="flex flex-col">
                          <span><span className="font-mono text-muted">{s.at.slice(11, 19)}</span> <Badge tone="soft">{TASK_STATUS_LABELS[s.status]}</Badge> {s.message}</span>
                          {s.detail && <span className="text-muted pl-16 mt-0.5 break-all">{s.detail}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="surface-card p-4">
          <h3 className="font-semibold text-sm mb-2">最近错误记录</h3>
          {!errors.length ? <p className="text-muted">最近暂无错误，运行良好。</p> : (
            <div className="space-y-2 text-[11px]">
              {errors.map((e, i) => (
                <div key={i} className="border-b border-line pb-2">
                  <div className="flex justify-between text-muted"><span>{e.source}</span><span>{e.at.slice(11, 19)}</span></div>
                  <p className="text-cinnabar break-all mt-0.5">{e.msg}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
