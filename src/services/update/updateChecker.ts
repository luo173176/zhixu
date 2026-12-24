import { kvGet, kvSet } from '../../db/database';
import { defaultTransport, redactSecrets, type TransportFn } from '../transport';
import pkg from '../../../package.json';

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string; // semver without v
  tagName: string;
  releaseName: string;
  releaseNotes: string;
  releaseUrl: string;
  apkAssetUrl?: string;
  publishedAt?: string;
  prerelease: boolean;
  hasUpdate: boolean;
  checkedAt: string;
  repoFullName: string;
  fromCache?: boolean;
  sourceLabel?: string;
}

const KV_KEY = '{{SECRET_gpa2hnha}}';
export const AUTO_CHECK_INTERVAL_MS = 24 * 3600 * 1000;

/** Parse GitHub repo URL (https://github.com/owner/repo(.git)) or owner/repo shorthand into { owner, repo, fullName }. */
export function parseRepoFullName(input: string): { owner: string; repo: string; fullName: string } | null {
  const raw = (input || '').trim();
  if (!raw) return null;
  let pathPart = raw;
  try {
    if (raw.startsWith('http://') || raw.startsWith('https://')) {
      const u = new URL(raw);
      if (!u.hostname.endsWith('github.com')) return null;
      pathPart = u.pathname;
    }
  } catch {
    return null;
  }
  const parts = pathPart.replace(/^\/+|\/+$/g, '').replace(/\.git$/i, '').split('/').filter(Boolean);
  if (parts.length !== 2) return null;
  const [owner, repo] = parts;
  if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) return null;
  return { owner, repo, fullName: `${owner}/${repo}` };
}

/** Semver comparison (supports v prefix and pre-release identifiers). Positive => a is newer than b. */
export function compareVersions(a: string, b: string): number {
  const clean = (s: string) => String(s || '').trim().replace(/^v/i, '').split('+')[0];
  const [coreA, preA] = clean(a).split('-');
  const [coreB, preB] = clean(b).split('-');
  const numsA = (coreA || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const numsB = (coreB || '0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(numsA.length, numsB.length, 3); i++) {
    const x = numsA[i] || 0;
    const y = numsB[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  // No prerelease > prerelease (semver 11.4)
  if (!preA && !preB) return 0;
  if (!preA) return 1;
  if (!preB) return -1;
  const pa = preA.split('.');
  const pb = preB.split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if (pa[i] === undefined) return -1;
    if (pb[i] === undefined) return 1;
    if (pa[i] === pb[i]) continue;
    const na = Number(pa[i]);
    const nb = Number(pb[i]);
    const ia = Number.isInteger(na) && String(na) === pa[i];
    const ib = Number.isInteger(nb) && String(nb) === pb[i];
    if (ia && ib) return na > nb ? 1 : -1;
    if (ia) return -1;
    if (ib) return 1;
    return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

export function getDefaultRepoFullName(): string {
  const meta = (pkg as any).zhixu || {};
  const parsed = parseRepoFullName(meta.repoUrl || '');
  return parsed ? parsed.fullName : '';
}

export function getCurrentAppVersion(): string {
  return (pkg as any).version || '1.0.0';
}

export function parseReleaseJson(raw: any, currentVersion: string, repoFullName: string): UpdateInfo {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.tag_name !== 'string') {
    throw new Error('Release 返回数据格式不符合 GitHub Releases API 规范');
  }
  const tag = raw.tag_name.trim();
  const latestVersion = tag.replace(/^v/i, '');
  const assets = Array.isArray(raw.assets) ? raw.assets : [];
  const apkAsset = assets.find((a: any) => typeof a?.name === 'string' && a.name.toLowerCase().endsWith('.apk') && typeof a.browser_download_url === 'string');
  return {
    currentVersion,
    latestVersion,
    tagName: tag,
    releaseName: String(raw.name || tag),
    releaseNotes: typeof raw.body === 'string' ? raw.body.slice(0, 12000) : '',
    releaseUrl: typeof raw.html_url === 'string' ? raw.html_url : `https://github.com/${repoFullName}/releases/tag/${encodeURIComponent(tag)}`,
    apkAssetUrl: apkAsset?.browser_download_url,
    publishedAt: typeof raw.published_at === 'string' ? raw.published_at : undefined,
    prerelease: Boolean(raw.prerelease),
    hasUpdate: compareVersions(latestVersion, currentVersion) > 0,
    checkedAt: new Date().toISOString(),
    repoFullName,
  };
}

export interface CheckUpdateOptions {
  repoFullName?: string;
  includePrerelease?: boolean;
  force?: boolean; // manual click ignores cache
  transport?: TransportFn;
  currentVersion?: string;
}

export async function getCachedUpdateInfo(): Promise<UpdateInfo | null> {
  return kvGet<UpdateInfo | null>(KV_KEY, null);
}

export async function checkForUpdates(opts: CheckUpdateOptions = {}): Promise<UpdateInfo> {
  const repoInput = (opts.repoFullName || '').trim() || getDefaultRepoFullName();
  const parsedRepo = parseRepoFullName(repoInput);
  if (!parsedRepo) throw new Error(`仓库地址格式不正确：「${repoInput}」，应为 GitHub 仓库地址（如 https://github.com/owner/repo）或 owner/repo`);

  const currentVersion = opts.currentVersion || getCurrentAppVersion();
  const transport = opts.transport || defaultTransport;
  const fullName = parsedRepo.fullName;

  if (!opts.force) {
    const cached = await getCachedUpdateInfo();
    if (cached && cached.repoFullName === fullName && cached.prerelease === Boolean(opts.includePrerelease)) {
      return { ...cached, fromCache: true };
    }
  }

  const headers = {
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const endpoint = opts.includePrerelease
    ? `https://api.github.com/repos/${fullName}/releases?per_page=10`
    : `https://api.github.com/repos/${fullName}/releases/latest`;

  let restFailureReason = '';
  try {
    const doRequest = (url: string) => transport({ url, method: 'GET', headers, timeoutMs: 15000 });
    const doRequestWithRetry = async (url: string) => {
      try {
        return await doRequest(url);
      } catch (e: any) {
        if (opts.transport) throw e; // custom/mock transports keep exact single-call semantics
        await new Promise((r) => setTimeout(r, 1200));
        return doRequest(url);
      }
    };
    let res = await doRequestWithRetry(endpoint);

    if (res.status === 404 && !opts.includePrerelease) {
      const listRes = await transport({
        url: `https://api.github.com/repos/${fullName}/releases?per_page=10`,
        method: 'GET',
        headers,
        timeoutMs: 15000,
      });
      if (listRes.status === 200) {
        const list = JSON.parse(listRes.text);
        if (Array.isArray(list) && list.length === 0) {
          throw new Error('该仓库目前尚未发布任何 Release 版本。你可以点击「直接打开发布页」确认后续版本发布。');
        }
      }
      res = listRes;
    }

    if (res.status === 403 || res.status === 429) {
      const remaining = res.headers['x-ratelimit-remaining'];
      if (remaining === '0' || /rate limit|API rate/i.test(res.text)) {
        restFailureReason = 'GitHub API 未登录访问频率已达上限（每 IP 每小时 60 次）';
      } else {
        throw new Error(`GitHub 拒绝了本次请求（HTTP ${res.status}，可能是访问限制或私有仓库权限不足）`);
      }
    } else if (res.status === 404) {
      throw new Error('未在 GitHub 找到该仓库的 Release（请确认仓库为公开且已发布 Release，或修改上方自定义仓库地址）');
    } else if (res.status >= 500 || res.status < 200 || res.status >= 300) {
      restFailureReason = `GitHub API 暂时不可用（HTTP ${res.status}）`;
    } else {
      const json = JSON.parse(res.text);
      let releaseObj: any = json;
      if (opts.includePrerelease) {
        if (!Array.isArray(json)) throw new Error('Release 列表返回格式异常');
        releaseObj = json.find((r: any) => r && !r.draft);
        if (!releaseObj) throw new Error('该仓库暂无可用的非草稿 Release');
      }
      const info = parseReleaseJson(releaseObj, currentVersion, fullName);
      info.sourceLabel = 'GitHub Releases API';
      await kvSet(KV_KEY, info);
      return info;
    }
  } catch (e: any) {
    if (e instanceof SyntaxError) throw new Error('GitHub 返回了非 JSON 内容（可能被代理拦截），请稍后重试');
    const msg = String(e?.message || e);
    if (/尚未发布任何 Release|未在 GitHub 找到|拒绝本次请求|返回格式异常/.test(msg)) throw e;
    restFailureReason = `GitHub API 连接失败（${msg.slice(0, 80)}）`;
  }

  // Fallback: public Atom feed on github.com (works even when api.github.com is DNS-blocked or rate-limited)
  try {
    const atomUrl = `https://github.com/${fullName}/releases.atom`;
    const atomRes = await transport({ url: atomUrl, method: 'GET', headers: { Accept: 'application/atom+xml, text/xml' }, timeoutMs: 15000 });
    if (atomRes.status === 200) {
      const parsed = parseAtomReleases(atomRes.text, currentVersion, fullName, Boolean(opts.includePrerelease));
      parsed.sourceLabel = `GitHub Atom 备用订阅（${restFailureReason || 'API 未返回结果'}）`;
      await kvSet(KV_KEY, parsed);
      return parsed;
    }
    restFailureReason += `；Atom 备用源也返回 HTTP ${atomRes.status}`;
  } catch (atomErr: any) {
    restFailureReason += `；Atom 备用源也不可达（${String(atomErr?.message || atomErr).slice(0, 60)}）`;
  }

  throw new Error(`${restFailureReason}。你可以点击下方「直接打开发布页」在浏览器中查看最新版本。`);
}

/** Parse GitHub public Atom release feed when REST API is unavailable or rate-limited. */
export function parseAtomReleases(xml: string, currentVersion: string, repoFullName: string, includePrerelease: boolean): UpdateInfo {
  if (!/<feed\b/i.test(xml)) throw new Error('Atom 订阅返回不是合法 XML');
  const entries: Array<{ tag: string; title: string; url: string; updated?: string; content?: string; prerelease: boolean }> = [];
  const re = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) !== null) {
    const block = m[1];
    const linkMatch = block.match(/<link\b[^>]*href="([^"]+)"/i);
    const url = linkMatch ? linkMatch[1] : '';
    const tagFromUrl = (() => {
      try {
        const parts = new URL(url).pathname.split('/').filter(Boolean);
        const tagIdx = parts.indexOf('tag');
        return tagIdx >= 0 && parts[tagIdx + 1] ? decodeURIComponent(parts[tagIdx + 1]) : '';
      } catch {
        return '';
      }
    })();
    const tag = tagFromUrl || tagFromText(block, 'id');
    if (!tag) continue;
    const title = (block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || tag).replace(/<!\[CDATA\[|\]\]>/g, '').trim();
    const updated = block.match(/<updated>([\s\S]*?)<\/updated>/i)?.[1];
    const rawContent = block.match(/<content[^>]*>([\s\S]*?)<\/content>/i)?.[1] || '';
    const plainNotes = rawContent
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
      .replace(/<br\s*\/?>|<\/p>|<\/li>|<\/h[1-6]>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, 8000);
    const cleanTag = tag.replace(/^v/i, '');
    const prerelease = cleanTag.includes('-');
    if (!includePrerelease && prerelease) continue;
    entries.push({ tag, title, url, updated, content: plainNotes, prerelease });
  }
  if (!entries.length) {
    throw new Error('Atom 备用订阅中未找到匹配的已发布版本（或仓库尚无 Release）');
  }
  // Atom entries are newest-first; take first matching entry
  const first = entries[0];
  const latestVersion = first.tag.replace(/^v/i, '');
  return {
    currentVersion,
    latestVersion,
    tagName: first.tag,
    releaseName: first.title || first.tag,
    releaseNotes: first.content || '（Atom 备用订阅未附带完整更新日志，请点击下方 Release 页面查看详情）',
    releaseUrl: first.url.startsWith('http') ? first.url : `https://github.com/${repoFullName}/releases/tag/${encodeURIComponent(first.tag)}`,
    // Atom feed does not list binary asset URLs; never guess APK download links — send user to release page
    apkAssetUrl: undefined,
    publishedAt: first.updated,
    prerelease: first.prerelease,
    hasUpdate: compareVersions(latestVersion, currentVersion) > 0,
    checkedAt: new Date().toISOString(),
    repoFullName,
  };
}

function tagFromText(block: string, tagName: string): string {
  const raw = block.match(new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, 'i'))?.[1] || '';
  const mm = raw.match(/tag=([^&<]+)|\/tag\/([^&<]+)$/);
  return mm ? decodeURIComponent(mm[1] || mm[2] || '') : '';
}

/** Silent auto-check on startup (at most once per 24h); never throws to caller, never spams toast on failure. */
export async function maybeAutoCheckUpdates(): Promise<void> {
  try {
    const cached = await getCachedUpdateInfo();
    if (cached && Date.now() - new Date(cached.checkedAt).getTime() < AUTO_CHECK_INTERVAL_MS) return;
    await checkForUpdates({ force: false });
  } catch {
    // Silent on startup auto-check: user can manually click to see detailed error reason
  }
}
