import { useLiveQuery } from 'dexie-react-hooks';
import {
  Cpu, Globe, Layers, Activity, Database, Moon, Sun, Info, Heart, AlertCircle, FileText, ChevronRight,
} from 'lucide-react';
import { db } from '../db/database';
import { useApp } from '../context/AppContext';
import { UpdateCheckerCard } from '../components/UpdateCheckerCard';
import pkg from '../../package.json';

export default function MePage() {
  const { pushRoute, toggleTheme, showOpenSourceModal, resolvedTheme } = useApp();
  const aiCount = useLiveQuery(async () => db.aiProviders.filter((p) => p.enabled).count(), []);
  const spCount = useLiveQuery(async () => db.searchProviders.filter((p) => p.enabled).count(), []);
  const meta = (pkg as any).zhixu;

  const items: Array<{ icon: any; title: string; sub: string; onClick: () => void }> = [
    { icon: Cpu, title: 'AI 渠道管理', sub: `已启用 ${aiCount || 0} 个 Provider · Key/模型/测试/调用日志`, onClick: () => pushRoute({ name: 'settings-ai' }) },
    { icon: Globe, title: '搜索渠道管理', sub: `已启用 ${spCount || 0} 个渠道 · 搜索与提取分离 · 健康与熔断`, onClick: () => pushRoute({ name: 'settings-search' }) },
    { icon: Layers, title: '模块调用配置', sub: '模块模型指定、备用渠道、按需核查与缓存策略', onClick: () => pushRoute({ name: 'settings-modules' }) },
    { icon: Activity, title: '服务运行监控', sub: '渠道状态、最近任务步骤、最近错误与统计', onClick: () => pushRoute({ name: 'settings-monitor' }) },
    { icon: Database, title: '数据导出与备份恢复', sub: 'JSON 导入导出 · 默认不含 API Key · 密钥说明', onClick: () => pushRoute({ name: 'settings-data' }) },
    { icon: FileText, title: '训练计时报告', sub: '按日期查询、查看历史、收藏与删除', onClick: () => pushRoute({ name: 'reports' }) },
    { icon: Heart, title: '收藏内容管理', sub: '各模块收藏的学习内容集中查看与取消', onClick: () => pushRoute({ name: 'favorites' }) },
    { icon: AlertCircle, title: '错题与复习', sub: '成语/逻辑错题支持重新作答判分与掌握标记', onClick: () => pushRoute({ name: 'wrong' }) },
    { icon: Info, title: '关于与开源说明', sub: `${meta.license} · ${meta.repoUrl}`, onClick: showOpenSourceModal },
  ];

  return (
    <div className="px-4 pt-5 pb-28">
      <div className="surface-card p-5 mb-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="font-serif-zh text-2xl font-bold">知序 <span className="text-xs font-sans font-normal text-muted">v{pkg.version}</span></div>
            <p className="text-xs text-secondary mt-1 font-serif-zh">知其理，明其序。</p>
          </div>
          <button className="btn-ghost px-3 py-2 rounded-xl text-xs flex items-center gap-1.5" onClick={toggleTheme} data-testid="me-theme-toggle">
            {resolvedTheme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            {resolvedTheme === 'dark' ? '浅色模式' : '深色模式'}
          </button>
        </div>
        <p className="text-[11px] text-muted mt-3 leading-relaxed">
          本应用免费开源（{meta.license}），你的学习数据完全保存在本地，由你掌控。免费开源不代表第三方 AI / 搜索 API 永远免费，请自行关注所配 Key 服务商的额度与计费条款。
        </p>
        <a href={meta.repoUrl} target="_blank" rel="noopener noreferrer" className="text-[11px] text-accent underline mt-2 inline-block break-all">{meta.repoUrl}</a>
      </div>

      <UpdateCheckerCard />

      <div className="surface-card divide-y overflow-hidden" style={{ borderColor: 'var(--line)' }}>
        {items.map((it) => {
          const Icon = it.icon;
          return (
            <button key={it.title} onClick={it.onClick} className="w-full flex items-center gap-3.5 p-4 text-left hover:bg-soft transition" style={{ borderColor: 'var(--line)' }}>
              <span className="p-2 rounded-xl bg-accent-soft text-accent shrink-0"><Icon size={17} /></span>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm">{it.title}</div>
                <div className="text-[11px] text-muted mt-0.5 truncate">{it.sub}</div>
              </div>
              <ChevronRight size={16} className="text-muted shrink-0" />
            </button>
          );
        })}
      </div>

      <div className="mt-5 text-center text-[11px] text-muted">
        <p>知序 v{pkg.version} · 免费开源 · 本地优先</p>
        <p className="mt-1">训练计时不依赖 AI 与网络 · 时政内容必须真实检索核验</p>
      </div>
    </div>
  );
}
