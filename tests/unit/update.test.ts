import { describe, expect, it, beforeEach } from 'vitest';
import { compareVersions, parseRepoFullName, parseReleaseJson, checkForUpdates, getCachedUpdateInfo } from '../../src/services/update/updateChecker';
import { kvSet } from '../../src/db/database';

describe('检查新版本功能（语义版本比较、解析与 GitHub API / Atom 行为）', () => {
  beforeEach(async () => {
    await kvSet('{{SECRET_gpa2hnha}}', null);
  });

  it('语义版本比较支持 v 前缀、多位次与预发布版本', () => {
    expect(compareVersions('1.2.0', '1.1.0')).toBeGreaterThan(0);
    expect(compareVersions('1.10.0', '1.9.9')).toBeGreaterThan(0);
    expect(compareVersions('v1.1.0', '1.1.0')).toBe(0);
    expect(compareVersions('1.0.9', '1.1.0')).toBeLessThan(0);
    expect(compareVersions('1.2.0-beta.1', '1.2.0')).toBeLessThan(0);
    expect(compareVersions('1.2.0-beta.2', '1.2.0-beta.1')).toBeGreaterThan(0);
    expect(compareVersions('1.2.0-rc.1', '1.2.0-beta.9')).toBeGreaterThan(0);
  });

  it('仓库地址解析支持完整 URL 与 owner/repo 简写，非法输入返回 null', () => {
    expect(parseRepoFullName('https://github.com/luo173176/zhixu')?.fullName).toBe('luo173176/zhixu');
    expect(parseRepoFullName('https://github.com/luo173176/zhixu.git')?.fullName).toBe('luo173176/zhixu');
    expect(parseRepoFullName('luo173176/zhixu')?.fullName).toBe('luo173176/zhixu');
    expect(parseRepoFullName('not a repo')).toBeNull();
    expect(parseRepoFullName('https://gitlab.com/a/b')).toBeNull();
  });

  it('解析 Release 并提取 APK 附件链接与更新日志', () => {
    const info = parseReleaseJson(
      {
        tag_name: 'v1.2.0',
        name: '知序 v1.2.0',
        body: '## 新增\n- 检查更新功能',
        html_url: 'https://github.com/luo173176/zhixu/releases/tag/v1.2.0',
        prerelease: false,
        published_at: '2026-12-25T00:00:00Z',
        assets: [{ name: 'zhixu-1.2.0.apk', browser_download_url: 'https://github.com/luo173176/zhixu/releases/download/v1.2.0/zhixu-1.2.0.apk' }],
      },
      '1.1.0',
      'luo173176/zhixu',
    );
    expect(info.hasUpdate).toBe(true);
    expect(info.latestVersion).toBe('1.2.0');
    expect(info.apkAssetUrl).toContain('.apk');
    expect(info.releaseNotes).toContain('检查更新');
  });

  it('新版本发现、已是最新、预发布列表选择与缓存复用', async () => {
    let hits = 0;
    const mockTransport = async (req: any) => {
      hits++;
      if (req.url.includes('/releases?')) {
        return {
          status: 200,
          headers: {},
          text: JSON.stringify([
            { tag_name: 'v1.2.0-beta.1', draft: false, prerelease: true, body: 'beta', html_url: 'https://github.com/luo173176/zhixu/releases/tag/v1.2.0-beta.1', assets: [] },
            { tag_name: 'v1.1.0', draft: false, prerelease: false, body: 'stable', html_url: 'https://github.com/luo173176/zhixu/releases/tag/v1.1.0', assets: [] },
          ]),
        };
      }
      return {
        status: 200,
        headers: {},
        text: JSON.stringify({ tag_name: 'v1.1.0', name: '知序 v1.1.0', prerelease: false, body: '首个正式版', html_url: 'https://github.com/luo173176/zhixu/releases/tag/v1.1.0', assets: [] }),
      };
    };

    const r1 = await checkForUpdates({ transport: mockTransport, repoFullName: 'luo173176/zhixu', currentVersion: '1.1.0', force: true });
    expect(r1.hasUpdate).toBe(false);
    expect(r1.latestVersion).toBe('1.1.0');
    const cached = await getCachedUpdateInfo();
    expect(cached?.tagName).toBe('v1.1.0');

    const r2 = await checkForUpdates({ transport: mockTransport, repoFullName: 'luo173176/zhixu' });
    expect(r2.fromCache).toBe(true);
    expect(hits).toBe(1);

    const r3 = await checkForUpdates({ transport: mockTransport, repoFullName: 'luo173176/zhixu', includePrerelease: true, force: true, currentVersion: '1.1.0' });
    expect(r3.latestVersion).toBe('1.2.0-beta.1');
    expect(r3.hasUpdate).toBe(true);
  });

  it('REST API 网络/限流失败时自动回退 github.com 的 releases.atom 备用源', async () => {
    const atomXml = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <id>tag:github.com,2008:Repository/1509897831/v1.2.0-beta.1</id>
    <link rel="alternate" type="text/html" href="https://github.com/luo173176/zhixu/releases/tag/v1.2.0-beta.1"/>
    <title>v1.2.0-beta.1</title>
    <updated>2026-12-25T00:00:00Z</updated>
  </entry>
  <entry>
    <id>tag:github.com,2008:Repository/1509897831/v1.1.0</id>
    <link rel="alternate" type="text/html" href="https://github.com/luo173176/zhixu/releases/tag/v1.1.0"/>
    <title>知序 v1.1.0</title>
    <updated>2026-12-24T08:00:00Z</updated>
    <content type="html">&lt;p&gt;修复若干问题&lt;/p&gt;</content>
  </entry>
</feed>`;
    const urls: string[] = [];
    const info = await checkForUpdates({
      repoFullName: 'luo173176/zhixu',
      force: true,
      currentVersion: '1.1.0',
      transport: async (req) => {
        urls.push(req.url);
        if (req.url.includes('atom')) return { status: 200, headers: {}, text: atomXml };
        throw new Error('Unable to resolve host "api.github.com"');
      },
    });
    expect(info.tagName).toBe('v1.1.0'); // beta skipped when includePrerelease=false
    expect(info.hasUpdate).toBe(false);
    expect(info.releaseUrl).toContain('v1.1.0');
    expect(urls.some((u) => u.includes('releases.atom'))).toBe(true);

    const pre = await checkForUpdates({
      repoFullName: 'luo173176/zhixu',
      includePrerelease: true,
      force: true,
      currentVersion: '1.1.0',
      transport: async (req): Promise<{ status: number; headers: Record<string, string>; text: string }> =>
        req.url.includes('atom') ? { status: 200, headers: {}, text: atomXml } : { status: 403, headers: { 'x-ratelimit-remaining': '0' }, text: 'rate limit' },
    });
    expect(pre.tagName).toBe('v1.2.0-beta.1');
    expect(pre.hasUpdate).toBe(true);
  });

  it('限流 403 且 Atom 备用也失败、无 Release 404、网络失败与格式异常均返回明确错误不伪造结果', async () => {
    await expect(
      checkForUpdates({
        force: true,
        transport: async (req): Promise<{ status: number; headers: Record<string, string>; text: string }> =>
          req.url.includes('atom')
            ? { status: 403, headers: {}, text: 'blocked' }
            : { status: 403, headers: { 'x-ratelimit-remaining': '0' }, text: '{"message":"API rate limit exceeded"}' },
      }),
    ).rejects.toThrow(/频率已达上限/);

    await expect(
      checkForUpdates({
        force: true,
        repoFullName: 'luo173176/empty-repo-test',
        transport: async (req) => (req.url.includes('/latest') ? { status: 404, headers: {}, text: '{"message":"Not Found"}' } : { status: 200, headers: {}, text: '[]' }),
      }),
    ).rejects.toThrow(/尚未发布任何 Release/);

    await expect(
      checkForUpdates({
        force: true,
        transport: async (req) => {
          if (req.url.includes('atom')) throw new Error('atom network down');
          throw new Error('network down');
        },
      }),
    ).rejects.toThrow(/GitHub API 连接失败/);

    await expect(
      checkForUpdates({
        force: true,
        transport: async () => ({ status: 200, headers: {}, text: '<html>proxy block</html>' }),
      }),
    ).rejects.toThrow(/非 JSON/);
  });
});
