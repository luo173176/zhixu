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

  try {
    let res = await transport({ url: endpoint, method: 'GET', headers, timeoutMs: 15000 });

    // If latest returns 404 (repo has releases only marked prerelease, or no latest), fall back to list for inspection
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
          throw new Error('该仓库目前尚未发布任何 Release 版本。你可以点击「查看发布页」确认后续版本发布。');
        }
      }
      res = listRes;
    }

    if (res.status === 403 || res.status === 429) {
      const remaining = res.headers['x-ratelimit-remaining'];
      if (remaining === '0' || /rate limit|API rate/i.test(res.text)) {
        throw new Error('GitHub API 未登录访问频率已达上限（每 IP 每小时 60 次），请约 1 小时后重试，或直接点击下方「打开发布页」查看最新版本。');
      }
      throw new Error(`GitHub 拒绝了本次请求（HTTP ${res.status}，可能是访问限制或私有仓库权限不足）`);
    }
    if (res.status === 404) {
      throw new Error('未在 GitHub 找到该仓库的 Release（请确认仓库为公开且已发布 Release，或修改上方自定义仓库地址）');
    }
    if (res.status >= 500) {
      throw new Error(`GitHub 服务暂时异常（HTTP ${res.status}），请稍后重试`);
    }
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`检查更新请求失败（HTTP ${res.status}）：${redactSecrets(res.text.slice(0, 120))}`);
    }

    const json = JSON.parse(res.text);
    let releaseObj: any = json;
    if (opts.includePrerelease) {
      if (!Array.isArray(json)) throw new Error('Release 列表返回格式异常');
      releaseObj = json.find((r: any) => r && !r.draft);
      if (!releaseObj) throw new Error('该仓库暂无可用的非草稿 Release');
    }
    const info = parseReleaseJson(releaseObj, currentVersion, fullName);
    await kvSet(KV_KEY, info);
    return info;
  } catch (e: any) {
    if (e instanceof SyntaxError) throw new Error('GitHub 返回了非 JSON 内容（可能被代理拦截），请稍后重试');
    throw e;
  }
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
