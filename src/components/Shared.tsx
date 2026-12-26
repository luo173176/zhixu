import React from 'react';
import { X, ExternalLink, Heart } from 'lucide-react';
import { useApp } from '../context/AppContext';
import pkg from '../../package.json';

export function Modal({
  open,
  title,
  onClose,
  children,
  wide,
}: {
  open: boolean;
  title: string;
  onClose?: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  if (!open) return null;
  return (
    <div className="backdrop-enter fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/35 backdrop-blur-[2px] p-0 sm:p-4" onClick={onClose}>
      <div
        className={`sheet-enter bg-surface text-ink w-full ${wide ? 'sm:max-w-xl' : 'sm:max-w-md'} rounded-t-[28px] sm:rounded-[28px] shadow-2xl max-h-[88dvh] flex flex-col overflow-hidden border border-line`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="w-9 h-1.5 rounded-full mx-auto mt-2.5 mb-1 shrink-0" style={{ backgroundColor: 'var(--line)' }} aria-hidden="true" />
        <div className="flex items-center justify-between px-5 py-3 border-b border-line">
          <h3 className="t-headline">{title}</h3>
          {onClose && (
            <button onClick={onClose} aria-label="关闭弹窗" className="icon-btn">
              <X size={20} />
            </button>
          )}
        </div>
        <div className="px-5 py-4 overflow-y-auto prose-zh">{children}</div>
      </div>
    </div>
  );
}

export function Badge({ children, tone = 'soft' }: { children: React.ReactNode; tone?: 'soft' | 'accent' | 'cinnabar' | 'gold' }) {
  const cls =
    tone === 'accent'
      ? 'bg-accent-soft'
      : tone === 'cinnabar'
        ? 'bg-cinnabar-soft'
        : tone === 'gold'
          ? 'bg-gold-soft'
          : 'bg-soft text-secondary';
  return <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium ${cls}`}>{children}</span>;
}

export function PageHeader({ title, subtitle, onBack, right }: { title: string; subtitle?: string; onBack?: () => void; right?: React.ReactNode }) {
  return (
    <header className="glass-bar sticky top-0 z-20 px-4 py-2 flex items-center gap-2 border-b border-line">
      {onBack && (
        <button onClick={onBack} aria-label="返回" className="btn-ghost px-3 min-h-[40px] text-sm flex items-center gap-0.5 shrink-0">
          ‹ 返回
        </button>
      )}
      <div className="flex-1 min-w-0">
        <h1 className="text-[19px] font-bold tracking-tight truncate">{title}</h1>
        {subtitle && <p className="text-xs text-secondary mt-0.5 truncate">{subtitle}</p>}
      </div>
      {right}
    </header>
  );
}

export function FavoriteButton({ active, onClick, label = '收藏' }: { active: boolean; onClick: (e?: any) => void; label?: string }) {
  return (
    <button
      type="button"
      aria-label={active ? '取消收藏' : label}
      title={active ? '取消收藏' : label}
      onClick={(e) => {
        e?.stopPropagation?.();
        onClick(e);
      }}
      className={`icon-btn transition ${active ? 'bg-cinnabar-soft text-cinnabar' : 'bg-soft text-secondary'}`}
    >
      <Heart size={18} fill={active ? 'currentColor' : 'none'} />
    </button>
  );
}

export function OnboardingModal() {
  const { openSourceModalOpen, setOpenSourceModalOpen, updateSettings, toast } = useApp();
  const meta = (pkg as any).zhixu;
  const repoUrl: string = meta.repoUrl;

  const close = (dontRemind: boolean) => {
    updateSettings({ onboardingSeen: true, ...(dontRemind ? { onboardingDontRemind: true } : {}) });
    setOpenSourceModalOpen(false);
  };

  return (
    <Modal open={openSourceModalOpen} title={`${meta.appName} · 开源与隐私说明`}>
      <div className="space-y-4 text-sm text-secondary">
        <div className="rounded-2xl bg-accent-soft p-4">
          <div className="text-xl font-serif-zh font-bold text-accent">知序</div>
          <div className="text-xs mt-1 font-medium" style={{ color: 'var(--accent)' }}>{meta.slogan}</div>
          <p className="text-xs mt-2 text-ink">面向公务员考试考生的免费开源 AI 综合学习工具。本项目源码免费开放，欢迎学习、审计与二次开发。</p>
        </div>
        <div className="space-y-2 text-xs leading-relaxed">
          <p><strong className="text-ink">开源许可证：</strong>{meta.license}（{meta.licenseStatus}）</p>
          <div>
            <p><strong className="text-ink">项目仓库地址：</strong></p>
            <p className="font-mono break-all mt-1 px-2 py-1 rounded bg-soft">{repoUrl}</p>
            {meta.repoUrlIsPlaceholder && (
              <p className="mt-1 text-cinnabar">⚠ 说明：开发者尚未提供真实开源仓库地址，上方为明确占位符，发布前请替换为真实仓库地址。</p>
            )}
          </div>
          <p><strong className="text-ink">隐私与数据：</strong>学习记录、训练计时、日报/练习内容、题目模板均保存在你当前设备浏览器的 IndexedDB 本地数据库中，<strong className="text-ink">不上传到我们的服务器</strong>（本应用无自建后端账号系统）。导出备份默认不包含 API Key。</p>
          <p><strong className="text-ink">API Key 与第三方服务说明：</strong>你配置的 AI 与搜索请求会直接发往对应服务商（如 OpenAI 兼容接口、Tavily、Firecrawl 等），调用时按其规则使用你的 API Key。Key 保存在本机数据库中，应用内日志已做脱敏处理；请勿在公共设备上留存重要密钥。免费开源不代表第三方 API 永久免费：第三方服务可能设有免费额度、速率限制、付费标准或封禁条款，请自行查阅其官网协议。</p>
        </div>
        <div className="flex flex-wrap gap-2 pt-2">
          <button
            className="btn-ghost px-3 py-2 text-xs flex items-center gap-1"
            onClick={() => {
              if (meta.repoUrlIsPlaceholder) {
                toast('当前仓库地址为明确占位符，请发布前在 package.json 中替换为真实仓库地址');
                return;
              }
              window.open(repoUrl, '_blank', 'noopener,noreferrer');
            }}
          >
            <ExternalLink size={14} /> 查看项目仓库
          </button>
          <button className="btn-ghost px-3 py-2 text-xs" onClick={() => close(true)}>
            不再提醒
          </button>
          <button className="btn-primary px-4 py-2 text-xs ml-auto" onClick={() => close(false)}>
            关闭，开始学习
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function LiveStatusPill({ text }: { text: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-accent bg-accent-soft px-2 py-0.5 rounded-full">
      <span className="w-1.5 h-1.5 rounded-full bg-current live-dot inline-block" style={{ backgroundColor: 'var(--accent)' }} />
      {text}
    </span>
  );
}
