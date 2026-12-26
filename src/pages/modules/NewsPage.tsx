import { useState } from 'react';
import { ExternalLink, Search, ShieldCheck, Clock } from 'lucide-react';
import { useDailyModule } from '../../hooks/useDailyModule';
import { DailyModuleShell } from '../../components/ModuleShell';
import { Badge } from '../../components/Shared';
import { useApp } from '../../context/AppContext';
import type { DailyContentRecord, NewsReportContent, SourceCitation } from '../../types';

export default function NewsPage() {
  const m = useDailyModule('news');
  const { toast } = useApp();
  const [customTopic, setCustomTopic] = useState('');

  const triggerRefresh = async (customQuery?: string) => {
    try {
      const r = await m.run({ forceRefresh: true, customQuery });
      if (r) toast(r.content.partial ? '已联网更新（部分完成，请查看核验提示）' : '已真实联网检索并更新今日时政日报（旧版本已保留）');
    } catch (e: any) {
      toast(`时政检索失败：${String(e.message).slice(0, 120)}`);
    }
  };

  const report = m.record?.content as NewsReportContent | undefined;

  return (
    <DailyModuleShell
      moduleId="news"
      subtitle="真实联网检索 · 权威来源核验 · 事实与 AI 解读分离"
      record={m.record}
      isToday={m.isToday}
      activeTask={m.activeTask}
      busy={m.busy}
      failedTask={m.latestFailedTask}
      onRefresh={() => triggerRefresh()}
      onGenerate={() => triggerRefresh()}
      favoriteTitle={report ? `时政日报 ${m.record!.dateKey}：${report.overview.slice(0, 24)}` : undefined}
      favoriteSubtitle={report ? `精选 ${report.items.length} 条` : undefined}
      historyCount={m.historyCount}
      isViewingHistory={m.isViewingHistory}
      prevHistoryId={m.prevHistoryId}
      nextHistoryId={m.nextHistoryId}
      onSelectHistory={(id) => { if (id) m.viewHistory(id); }}
      onBackToLatest={() => m.viewHistory(null)}
    >
      {report && (
        <div className="space-y-4">
          {/* Search topic bar */}
          <div className="surface-card p-3.5 flex gap-2 text-xs">
            <input
              placeholder="定制专题检索（如：中央经济工作会议 / 民营经济促进法），留空为综合日报"
              value={customTopic}
              onChange={(e) => setCustomTopic(e.target.value)}
              className="flex-1 px-2.5 py-2 min-w-0"
            />
            <button
              className="btn-accent-soft px-3 py-2 shrink-0 flex items-center gap-1"
              disabled={m.busy}
              onClick={() => triggerRefresh(customTopic.trim() || undefined)}
            >
              <Search size={14} /> 检索专题
            </button>
          </div>

          <div className="surface-card p-5 bg-soft">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="font-serif-zh text-xl font-bold">知序 · 时政日报</span>
              <span className="text-xs text-muted">{m.record!.dateKey} · 精选 {report.items.length} 条</span>
            </div>
            <p className="text-xs text-secondary mt-2 leading-relaxed">{report.overview}</p>
            <div className="mt-3 pt-3 border-t border-line flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted">
              <span>真实检索来源：{m.record!.sourceRefs.length} 个</span>
              <span>已正文核验链接：{m.record!.sourceRefs.filter((c) => c.linkChecked).length} 个</span>
              <span>最近更新时间：{new Date(m.record!.updatedAt).toLocaleString('zh-CN', { hour12: false })}</span>
            </div>
          </div>

          {/* Headline index */}
          <div className="surface-card p-4">
            <div className="text-xs font-semibold text-secondary mb-2">今日标题速览</div>
            <ol className="space-y-1.5 text-xs">
              {report.items.map((it, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="text-accent font-bold shrink-0">{i + 1}.</span>
                  <a href={`#news-item-${i}`} className="text-ink hover:underline">{it.title}</a>
                </li>
              ))}
            </ol>
          </div>

          {report.items.map((item, idx) => (
            <NewsItemCard key={idx} idx={idx} item={item} record={m.record!} />
          ))}
        </div>
      )}
    </DailyModuleShell>
  );
}

function NewsItemCard({ idx, item, record }: { idx: number; item: NewsReportContent['items'][number]; record: DailyContentRecord }) {
  const primaryRef: SourceCitation | undefined =
    item.sourceRefIds.map((id) => record.sourceRefs.find((c) => c.refId === id)).find(Boolean) || record.sourceRefs[0];
  const allCited = item.sourceRefIds.map((id) => record.sourceRefs.find((c) => c.refId === id)).filter(Boolean) as SourceCitation[];

  return (
    <article id={`news-item-${idx}`} className="surface-card p-5 space-y-4 scroll-mt-24">
      <div>
        <div className="flex flex-wrap items-center gap-2 mb-2">
          <Badge tone="accent">{item.category}</Badge>
          {primaryRef?.linkChecked ? (
            <Badge tone="accent"><ShieldCheck size={11} /> 链接正文已核验</Badge>
          ) : (
            <Badge tone="gold">据检索摘要整理</Badge>
          )}
          {primaryRef && (primaryRef.verifiedByDomains?.length || 0) > 0 && (
            <Badge tone="soft">交叉印证：另有 {primaryRef.verifiedByDomains.length} 个来源</Badge>
          )}
        </div>
        <h2 className="text-lg font-bold leading-snug">{item.title}</h2>
        <div className="mt-2.5 space-y-1 text-xs text-secondary bg-soft rounded-xl p-3">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <span><strong>来源名称：</strong>{item.sourceName || primaryRef?.sourceName || '权威来源'}</span>
            <span className="flex items-center gap-1">
              <Clock size={12} />
              <strong>发布时间：</strong>
              {item.publishedAt || '来源未明确标注'}
            </span>
          </div>
          <div><strong>事件发生时间：</strong>{item.eventTime || '以正文资料为准'} <span className="text-muted">（与新闻发布时间区分）</span></div>
        </div>
        {allCited.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {allCited.map((c) => (
              <a
                key={c.refId}
                href={c.url}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-accent-soft px-2.5 py-1 text-[11px] inline-flex items-center gap-1 break-all"
              >
                原文链接：{c.domain} <ExternalLink size={11} />
              </a>
            ))}
          </div>
        )}
      </div>

      {/* Objective facts */}
      <div className="rounded-2xl border border-line p-4 bg-surface">
        <div className="text-xs font-semibold text-secondary mb-2 flex items-center gap-2">
          客观新闻事实
          <span className="font-normal text-[11px] text-muted">基于对应检索资料整理</span>
        </div>
        <p className="text-base font-medium leading-relaxed mb-2.5">{item.summary}</p>
        <p className="t-subhead text-secondary leading-relaxed">{item.coreContent}</p>
      </div>

      {/* AI interpretation */}
      <div className="rounded-2xl bg-accent-soft p-4 space-y-3">
        <div className="text-xs font-semibold text-accent">AI 分析解读（教学参考，非新闻原文）</div>
        <div className="text-xs leading-relaxed">
          <strong className="text-ink">政策意义：</strong>
          <p className="text-secondary mt-0.5">{item.policySignificance}</p>
        </div>
        <div>
          <div className="text-xs font-semibold text-ink mb-1.5">公考知识点</div>
          <div className="flex flex-wrap gap-1.5">
            {item.examPoints.map((ep, i) => (
              <span key={i} className="text-[11px] bg-surface px-2.5 py-1 rounded-lg text-secondary">{ep}</span>
            ))}
          </div>
        </div>
        <div className="text-xs leading-relaxed">
          <strong className="text-ink">申论素材：</strong>
          <p className="text-secondary mt-0.5">{item.essayMaterial}</p>
        </div>
        <div className="text-xs leading-relaxed">
          <strong className="text-ink">面试应用：</strong>
          <p className="text-secondary mt-0.5">{item.interviewUsage}</p>
        </div>
      </div>
    </article>
  );
}
