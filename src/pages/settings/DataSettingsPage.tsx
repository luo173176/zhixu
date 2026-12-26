import { useRef, useState } from 'react';
import { Download, Upload, Shield, Trash2 } from 'lucide-react';
import { db } from '../../db/database';
import { PageHeader, confirmDialog } from '../../components/Shared';
import { useApp } from '../../context/AppContext';
import { buildBackup, restoreBackup, validateBackup, type BackupPayload } from '../../services/data/backup';

export default function DataSettingsPage() {
  const { popRoute, toast, refreshSettings } = useApp();
  const [includeKeys, setIncludeKeys] = useState(false);
  const [exportPreview, setExportPreview] = useState<string>('');
  const [restoreText, setRestoreText] = useState('');
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [validation, setValidation] = useState<{ ok: boolean; msg: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const doExport = async () => {
    const data = await buildBackup(includeKeys);
    const json = JSON.stringify(data, null, 2);
    setExportPreview(`已生成备份：包含 ${Object.keys(data.tables).length} 张表，共 ${Object.values(data.tables).reduce((a, r) => a + r.length, 0)} 行数据，${includeKeys ? '包含 API Key（明文！请妥善保管）' : '不含 API Key（已自动抹除密钥字段）'}。`);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zhixu-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    toast('JSON 备份文件已生成并开始下载');
  };

  const parseAndValidate = (text: string) => {
    try {
      const obj = JSON.parse(text);
      const v = validateBackup(obj);
      if (!v.ok) {
        setValidation({ ok: false, msg: v.errors.join('；') });
        toast('备份校验未通过');
        return null;
      }
      const summary = Object.entries(obj.tables).map(([k, v]) => `${k}:${(v as any[]).length}`).join('、');
      setValidation({ ok: true, msg: `备份有效（导出于 ${obj.exportedAt}，${obj.includesApiKeys ? '含 Key' : '不含 Key'}）：${summary}` });
      return obj as BackupPayload;
    } catch (e: any) {
      setValidation({ ok: false, msg: `JSON 解析失败：${e.message}` });
      return null;
    }
  };

  return (
    <div className="pb-28">
      <PageHeader title="数据管理与备份" subtitle="数据自主掌控 · 本地持久化 · 导出与恢复" onBack={popRoute} />

      <div className="px-4 pt-3 space-y-4 text-xs">
        <div className="surface-card p-4 space-y-3">
          <div className="flex items-center gap-2 font-semibold text-sm text-accent"><Shield size={16} /> 密钥安全说明</div>
          <p className="text-secondary leading-relaxed">API Key 仅保存在本机 IndexedDB，不写入普通调用日志（日志自动脱敏），数据导出默认剔除 apiKey 与认证头。Web 浏览器/安卓 WebView 没有同等系统级 Keychain 强度的通用纯前端加密方案，请勿在共用电脑上保存高权限付费密钥；安卓原生环境可配合设备锁屏密码保护本机数据库。如需更高隔离，可使用本地自建网关（如本机 Magpie）而不在 App 内填云端 Key。</p>
        </div>

        <div className="surface-card p-4 space-y-3">
          <h3 className="font-semibold text-sm flex items-center gap-1.5"><Download size={15} /> 导出数据 / 备份</h3>
          <label className="flex items-center gap-2 text-secondary">
            <input type="checkbox" checked={includeKeys} onChange={(e) => setIncludeKeys(e.target.checked)} />
            导出时包含 API Key（明文存储在 JSON 中，谨慎勾选）
          </label>
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary px-4 py-2" onClick={doExport} data-testid="backup-export-btn">导出 JSON 备份文件</button>
            <button
              className="btn-ghost px-3 py-2"
              onClick={async () => {
                const b = await buildBackup(false);
                try {
                  await navigator.clipboard.writeText(JSON.stringify(b));
                  toast('不含 Key 的备份 JSON 已复制到剪贴板');
                } catch {
                  toast('浏览器限制剪贴板写入，请使用下载文件');
                }
              }}
            >
              复制备份 JSON
            </button>
          </div>
          {exportPreview && <p className="text-accent bg-accent-soft p-2.5 rounded-xl">{exportPreview}</p>}
        </div>

        <div className="surface-card p-4 space-y-3">
          <h3 className="font-semibold text-sm flex items-center gap-1.5"><Upload size={15} /> 恢复备份 / 导入数据</h3>
          <input ref={fileRef} type="file" accept=".json,application/json" className="w-full text-xs" onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const text = await f.text();
            setRestoreText(text);
            parseAndValidate(text);
          }} />
          <textarea value={restoreText} onChange={(e) => setRestoreText(e.target.value)} placeholder="或在此粘贴备份 JSON 文本…" className="w-full h-28 p-2.5 font-mono text-[11px]" />
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5"><input type="radio" checked={mode === 'merge'} onChange={() => setMode('merge')} />合并恢复（保留现有数据）</label>
            <label className="flex items-center gap-1.5 text-cinnabar"><input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} />覆盖恢复（替换对应表）</label>
          </div>
          {validation && <p className={`p-2.5 rounded-xl ${validation.ok ? 'bg-accent-soft text-accent' : 'bg-cinnabar-soft text-cinnabar'}`}>{validation.msg}</p>}
          <div className="flex gap-2">
            <button className="btn-ghost px-3 py-2" onClick={() => parseAndValidate(restoreText)}>仅校验</button>
            <button
              className="btn-primary px-4 py-2"
              data-testid="backup-restore-btn"
              onClick={async () => {
                const parsed = parseAndValidate(restoreText);
                if (!parsed) return;
                if (mode === 'replace' && !(await confirmDialog({ title: '覆盖恢复数据？', message: '覆盖恢复将清空备份中所含数据表的现有记录（AI 与搜索渠道的 Key 仍保留本机值）。确认继续？', confirmText: '继续覆盖', destructive: true }))) return;
                try {
                  const res = await restoreBackup(parsed, mode);
                  await refreshSettings();
                  toast(`恢复成功：${res.restoredTables} 张表，共 ${res.rowsCount} 行记录`);
                  setValidation({ ok: true, msg: `恢复完成：${res.restoredTables} 张表 / ${res.rowsCount} 行。${res.warnings.join(' ')}` });
                } catch (e: any) {
                  toast(`恢复失败：${e.message}`);
                }
              }}
            >
              执行恢复
            </button>
          </div>
        </div>

        <div className="surface-card p-4 space-y-2.5">
          <h3 className="font-semibold text-sm text-cinnabar flex items-center gap-1.5"><Trash2 size={14} /> 数据清理</h3>
          <p className="text-secondary leading-relaxed">仅清除学习记录、每日内容、计时报告、错题和收藏，保留你的 AI / 搜索 Provider 与模板配置。</p>
          <button
            className="btn-ghost px-4 py-2 text-cinnabar"
            onClick={async () => {
              if (!(await confirmDialog({ title: '清除全部学习数据？', message: '将清除学习记录、训练报告、错题、收藏与每日生成内容，此操作不可撤销（建议先导出备份）。AI 与搜索渠道配置会保留。', confirmText: '确认清空', destructive: true }))) return;
              await Promise.all([db.timerSessions.clear(), db.studyRecords.clear(), db.wrongQuestions.clear(), db.favorites.clear(), db.dailyContents.clear(), db.tasks.clear()]);
              toast('学习数据已清空，渠道配置已保留');
            }}
          >
            清除学习数据（保留渠道配置）
          </button>
        </div>
      </div>
    </div>
  );
}
