import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { RefreshCw, Download, ExternalLink, CheckCircle2, AlertCircle, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import { kvGet, kvSet } from '../db/database';
import { checkForUpdates, getCachedUpdateInfo, getDefaultRepoFullName, type UpdateInfo } from '../services/update/updateChecker';
import { Badge, Modal } from './Shared';

const SETTINGS_KV = '{{SECRET_gpa2hnha}}';

export function useAvailableUpdateBadge(): boolean {
  const info = useLiveQuery(async () => getCachedUpdateInfo(), []);
  return Boolean(info && !info.prerelease && info.hasUpdate);
}

export function UpdateCheckerCard() {
  const [info, setInfo] = useState<UpdateInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [includePrerelease, setIncludePrerelease] = useState(false);
  const [repoInput, setRepoInput] = useState(getDefaultRepoFullName());
  const [notesOpen, setNotesOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    (async () => {
      const cached = await getCachedUpdateInfo();
      if (cached) {
        setInfo(cached);
        setRepoInput(cached.repoFullName || getDefaultRepoFullName());
      }
      const prefs = await kvGet<{ includePrerelease?: boolean; repoInput?: string }>('update_checker_prefs', {});
      if (prefs.includePrerelease !== undefined) setIncludePrerelease(Boolean(prefs.includePrerelease));
      if (prefs.repoInput) setRepoInput(prefs.repoInput);
    })();
  }, []);

  const savePrefs = (p: Partial<{ includePrerelease: boolean; repoInput: string }>) => {
    kvGet<{ includePrerelease?: boolean; repoInput?: string }>('update_checker_prefs', {}).then((cur) => {
      kvSet('update_checker_prefs', { ...cur, ...p });
    });
  };

  const manualCheck = async () => {
    setChecking(true);
    setError(null);
    try {
      const result = await checkForUpdates({
        repoFullName: repoInput,
        includePrerelease,
        force: true,
      });
      setInfo(result);
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setChecking(false);
    }
  };

  const openExternal = (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const releasesPageUrl = info?.repoFullName
    ? `https://github.com/${info.repoFullName}/releases`
    : repoInput.includes('github.com')
      ? `${repoInput.replace(/\.git$/, '')}/releases`
      : `https://github.com/${repoInput}/releases`;

  return (
    <div className="surface-card p-4 mb-4 space-y-3 text-xs" data-testid="update-checker-card">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles size={16} className="text-accent" />
          <span className="font-semibold text-sm">版本与更新</span>
        </div>
        <button className="btn-accent-soft px-3 py-1.5 flex items-center gap-1" disabled={checking} onClick={manualCheck} data-testid="check-update-btn">
          <RefreshCw size={13} className={checking ? 'animate-spin' : ''} />
          {checking ? '正在检查…' : '检查新版本'}
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-secondary">
        <span>当前版本：<strong className="text-ink font-mono">v{info?.currentVersion || ''}</strong></span>
        {info && (
          <span>最新版本：<strong className="text-ink font-mono">{info.tagName}</strong></span>
        )}
        {info && !error && (
          <Badge tone={info.hasUpdate ? 'cinnabar' : 'accent'}>{info.hasUpdate ? '发现新版本' : '已是最新版本'}</Badge>
        )}
        {info && error && <Badge tone="soft">下方为上次缓存记录（本次检查未完成）</Badge>}
      </div>

      {info?.hasUpdate && !error && (
        <div className="rounded-xl bg-cinnabar-soft p-3 space-y-2" data-testid="update-available-box">
          <div className="font-semibold text-cinnabar">
            可升级至 {info.tagName}（{info.releaseName}）
          </div>
          <p className="text-muted text-[11px]">
            发布于 {info.publishedAt ? new Date(info.publishedAt).toLocaleDateString('zh-CN') : '未知日期'} · 来源：{info.repoFullName}
          </p>
          {info.releaseNotes && (
            <div>
              <button className="text-accent underline flex items-center gap-1" onClick={() => setNotesOpen(!notesOpen)}>
                {notesOpen ? '收起更新日志' : '查看更新日志'} {notesOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              </button>
              {notesOpen && <pre className="mt-2 whitespace-pre-wrap font-sans text-[11px] text-ink bg-surface rounded-lg p-2.5 max-h-48 overflow-y-auto">{info.releaseNotes}</pre>}
            </div>
          )}
          <div className="flex flex-wrap gap-2 pt-1">
            {info.apkAssetUrl ? (
              <button className="btn-primary px-3 py-2 flex items-center gap-1" onClick={() => setConfirmOpen(true)} data-testid="download-apk-btn">
                <Download size={13} /> 浏览器下载 APK
              </button>
            ) : null}
            <button className="btn-ghost px-3 py-2 flex items-center gap-1" onClick={() => openExternal(info.releaseUrl)}>
              <ExternalLink size={13} /> Release 页面
            </button>
          </div>
        </div>
      )}

      {info && !info.hasUpdate && !error && (
        <p className="text-muted text-[11px] flex items-center gap-1">
          <CheckCircle2 size={12} className="text-accent" />
          上次检查：{new Date(info.checkedAt).toLocaleString('zh-CN', { hour12: false })}
          {info.sourceLabel ? ` · 来源：${info.sourceLabel}` : ''}
        </p>
      )}

      {error && (
        <div className="rounded-xl bg-cinnabar-soft p-3 text-cinnabar space-y-2" data-testid="update-error-box">
          <div className="flex items-start gap-1.5"><AlertCircle size={14} className="shrink-0 mt-0.5" /><span className="leading-relaxed">{error}</span></div>
          <button className="btn-ghost px-2.5 py-1 text-xs text-ink" onClick={() => openExternal(releasesPageUrl)}>直接打开发布页</button>
        </div>
      )}

      <details className="border-t border-line pt-2">
        <summary className="cursor-pointer text-muted text-[11px]">检查更新设置（仓库源 / 预发布版）</summary>
        <div className="space-y-2 mt-2">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={includePrerelease} onChange={(e) => { setIncludePrerelease(e.target.checked); savePrefs({ includePrerelease: e.target.checked }); }} />
            包含预发布版本（Beta / RC，可能不稳定）
          </label>
          <div className="flex items-center gap-2">
            <span className="text-muted shrink-0">GitHub 源</span>
            <input value={repoInput} onChange={(e) => { setRepoInput(e.target.value); savePrefs({ repoInput: e.target.value }); }} className="flex-1 px-2 py-1 font-mono text-[11px]" placeholder="owner/repo" />
          </div>
          <p className="text-[10px] text-muted leading-relaxed">默认每天最多自动静默检查一次最新正式版；手动点击立即联网查询。版本号与发布说明来自 GitHub Releases API，应用下载和安装均由你确认后在外部浏览器完成，不会自动替换安装包。</p>
        </div>
      </details>

      <Modal open={confirmOpen} title="下载新版本 APK" onClose={() => setConfirmOpen(false)}>
        <div className="space-y-3 text-xs text-secondary leading-relaxed">
          <p>将通过系统浏览器下载 GitHub Release 安装包：<strong className="text-ink">{info?.tagName}</strong></p>
          <p className="font-mono break-all bg-soft p-2 rounded-lg text-[11px]">{info?.apkAssetUrl}</p>
          <p>安卓提示：安装覆盖旧版前请确认签名来源一致；安装未知来源应用需系统授权（建议备份学习数据后再升级）。</p>
          <div className="flex justify-end gap-2 pt-2">
            <button className="btn-ghost px-3 py-2" onClick={() => setConfirmOpen(false)}>取消</button>
            <button className="btn-primary px-4 py-2" onClick={() => { if (info?.apkAssetUrl) openExternal(info.apkAssetUrl); setConfirmOpen(false); }}>打开浏览器下载</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
